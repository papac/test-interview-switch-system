import { DomainError } from '@vendor/domain';
import { assertCanCancel, assertCanView } from './payment-access.policy';
import { Principal } from '../entities/principal';

const as = (participantId: string): Principal => ({
  kind: 'participant',
  participantId,
  participantCode: participantId,
  clientId: participantId,
  roles: ['payments:read', 'payments:cancel'],
});
const payment = { senderId: 'alpha', receiverId: 'beta' };

describe('payment ownership rules', () => {
  it('lets the sender view and cancel', () => {
    expect(() => assertCanView(as('alpha'), payment)).not.toThrow();
    expect(() => assertCanCancel(as('alpha'), payment)).not.toThrow();
  });

  it('lets the receiver view but not cancel', () => {
    expect(() => assertCanView(as('beta'), payment)).not.toThrow();
    expect(() => assertCanCancel(as('beta'), payment)).toThrow(DomainError);
  });

  it('refuses a third participant both actions', () => {
    for (const check of [assertCanView, assertCanCancel]) {
      try {
        check(as('gamma'), payment);
        fail('expected FORBIDDEN');
      } catch (e) {
        expect((e as DomainError).code).toBe('FORBIDDEN');
      }
    }
  });

  it('refuses operators on participant routes', () => {
    const op: Principal = {
      kind: 'operator',
      userId: 'u1',
      username: 'op-viewer',
      roles: ['ops-viewer'],
    };
    expect(() => assertCanCancel(op, payment)).toThrow(DomainError);
  });
});
