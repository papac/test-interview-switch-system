import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { parse } from 'yaml';
import { AuditController } from '@app/audit';
import { AuthController } from '@app/auth';
import {
  AdminCyclesController,
  AdminLimitsController,
  PositionsController,
} from '@app/cycles';
import { AdminOutboxController, EventsController } from '@app/notifications';
import { AdminPaymentsController, PaymentsController } from '@app/payments';
import { AdminParticipantsController } from '@app/participants';
import { HealthController } from '@vendor/interface/controllers/health.controller';
import { JwksController } from '@vendor/interface/controllers/jwks.controller';

const CONTROLLERS = [
  AuthController,
  PaymentsController,
  AdminPaymentsController,
  EventsController,
  AdminOutboxController,
  AuditController,
  AdminCyclesController,
  AdminLimitsController,
  AdminParticipantsController,
  PositionsController,
  HealthController,
  JwksController,
];

function nestRoutes(): string[] {
  const routes: string[] = [];
  for (const c of CONTROLLERS) {
    const base = String(Reflect.getMetadata(PATH_METADATA, c) ?? '');
    for (const name of Object.getOwnPropertyNames(c.prototype)) {
      const handler = (c.prototype as unknown as Record<string, unknown>)[
        name
      ] as object;
      const path = Reflect.getMetadata(PATH_METADATA, handler);
      const method = Reflect.getMetadata(METHOD_METADATA, handler);
      if (path === undefined || method === undefined) continue;
      const full = `/${[base, path].filter((p) => p && p !== '/').join('/')}`
        .replace(/\/+/g, '/')
        .replace(/:([A-Za-z]+)/g, '{$1}');
      routes.push(`${RequestMethod[method]} ${full}`);
    }
  }
  return routes.sort();
}

describe('docs/openapi.yaml', () => {
  const spec = parse(
    readFileSync(join(__dirname, '..', '..', 'docs', 'openapi.yaml'), 'utf8'),
  );
  const documented = Object.entries(
    spec.paths as Record<string, Record<string, unknown>>,
  )
    .flatMap(([path, ops]) =>
      Object.keys(ops)
        .filter((m) => ['get', 'post', 'put', 'delete', 'patch'].includes(m))
        .map((m) => `${m.toUpperCase()} ${path}`),
    )
    .sort();

  it('documents exactly the routes exposed by the controllers', () => {
    expect(documented).toEqual(nestRoutes());
  });

  it('declares problem+json errors, the idempotency key on payments, and a public token route', () => {
    expect(spec.components.schemas.Problem).toBeDefined();
    const params = spec.paths['/v1/payments'].post.parameters.map(
      (p: any) => p.$ref ?? p.name,
    );
    expect(params).toEqual(['#/components/parameters/IdempotencyKey']);
    expect(spec.paths['/v1/auth/token'].post.security).toEqual([]);
  });
});
