import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  InMemoryParticipants,
  participant,
} from '@tests/fakes/in-memory-cycles';
import { DomainError } from '@vendor/domain';
import {
  AuditEntry,
  AuditRecorder,
} from '../../core/application/ports/audit-recorder.port';
import { AuthGuard } from './auth.guard';
import {
  AuditAction,
  OperatorAuth,
  ParticipantAuth,
  SignedRequest,
} from '../decorators/auth.decorators';

class Routes {
  @ParticipantAuth('payments:send') @SignedRequest() send() {}
  @ParticipantAuth('payments:read') read() {}
  @OperatorAuth('ops-settlement') @AuditAction('cycles.close') close() {}
}

class RecordingAudit implements AuditRecorder {
  entries: AuditEntry[] = [];
  async record(e: AuditEntry) {
    this.entries.push(e);
  }
}

function context(
  handler: keyof Routes,
  headers: Record<string, string> = { authorization: 'Bearer t' },
): { ctx: ExecutionContext; req: any } {
  const req: any = {
    headers,
    method: 'POST',
    originalUrl: '/x',
    rawBody: Buffer.from('{}'),
  };
  const ctx = {
    getHandler: () => Routes.prototype[handler],
    getClass: () => Routes,
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
  return { ctx, req };
}

const participantClaims = {
  azp: 'alpha-pay',
  resource_access: {
    'switch-api': { roles: ['payments:send', 'payments:read'] },
  },
};
const operatorClaims = (role: string) => ({
  azp: 'backoffice',
  sub: 'user-1',
  preferred_username: 'op-viewer',
  realm_access: { roles: [role, 'offline_access'] },
});

function guard(
  opts: {
    claims?: Record<string, unknown>;
    active?: boolean | Error;
    signatureError?: DomainError;
    suspended?: boolean;
  } = {},
) {
  const audit = new RecordingAudit();
  const alpha = participant('alpha-pay');
  if (opts.suspended) alpha.suspend();
  const g = new AuthGuard(
    new Reflector(),
    { verify: async () => opts.claims ?? participantClaims },
    {
      isActive: async () => {
        if (opts.active instanceof Error) throw opts.active;
        return opts.active ?? true;
      },
    },
    {
      verify: async () => {
        if (opts.signatureError) throw opts.signatureError;
      },
    },
    new InMemoryParticipants([alpha]),
    audit,
    'switch-api',
  );
  return { g, audit };
}

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'ALLOWED';
  } catch (e) {
    return (e as DomainError).code;
  }
}

describe('AuthGuard', () => {
  it('admits a participant with the required role and attaches the principal', async () => {
    const { g } = guard();
    const { ctx, req } = context('send');
    await expect(g.canActivate(ctx)).resolves.toBe(true);
    expect(req.principal).toMatchObject({
      kind: 'participant',
      participantCode: 'alpha-pay',
    });
  });

  it('rejects a revoked token (introspection inactive)', async () => {
    const { g } = guard({ active: false });
    expect(await codeOf(g.canActivate(context('read').ctx))).toBe(
      'UNAUTHENTICATED',
    );
  });

  it('fails closed when introspection is unreachable', async () => {
    const { g } = guard({ active: new DomainError('AUTH_UNAVAILABLE') });
    expect(await codeOf(g.canActivate(context('read').ctx))).toBe(
      'AUTH_UNAVAILABLE',
    );
  });

  it('rejects a request without bearer token', async () => {
    const { g } = guard();
    expect(await codeOf(g.canActivate(context('read', {}).ctx))).toBe(
      'UNAUTHENTICATED',
    );
  });

  it('refuses a suspended participant to send', async () => {
    const { g, audit } = guard({ suspended: true });
    expect(await codeOf(g.canActivate(context('send').ctx))).toBe('FORBIDDEN');
    expect(audit.entries[0]).toMatchObject({
      outcome: 'DENIED',
      actorType: 'participant',
    });
  });

  it('propagates signature failures', async () => {
    const { g } = guard({
      signatureError: new DomainError('INVALID_SIGNATURE'),
    });
    expect(await codeOf(g.canActivate(context('send').ctx))).toBe(
      'INVALID_SIGNATURE',
    );
  });

  it('refuses and audits an operator without the required role', async () => {
    const { g, audit } = guard({ claims: operatorClaims('ops-viewer') });
    expect(await codeOf(g.canActivate(context('close').ctx))).toBe('FORBIDDEN');
    expect(audit.entries).toEqual([
      expect.objectContaining({
        actorType: 'operator',
        actorId: 'user-1',
        action: 'cycles.close',
        outcome: 'DENIED',
      }),
    ]);
  });

  it('admits an operator with the required role', async () => {
    const { g } = guard({ claims: operatorClaims('ops-settlement') });
    const { ctx, req } = context('close');
    await expect(g.canActivate(ctx)).resolves.toBe(true);
    expect(req.principal).toMatchObject({
      kind: 'operator',
      username: 'op-viewer',
      roles: ['ops-settlement'],
    });
  });

  it('refuses a participant token on an operator route', async () => {
    const { g } = guard();
    expect(await codeOf(g.canActivate(context('close').ctx))).toBe('FORBIDDEN');
  });
});
