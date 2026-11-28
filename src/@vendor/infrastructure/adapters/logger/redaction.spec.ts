import { Writable } from 'node:stream';
import pino from 'pino';
import { runWithContext } from '@vendor/infrastructure/adapters/logger/context';
import {
  buildLoggerOptions,
  maskPii,
} from '@vendor/infrastructure/adapters/logger/redaction';

function capture(): { stream: Writable; lines: () => string } {
  let out = '';
  const stream = new Writable({
    write(chunk, _enc, cb) {
      out += chunk.toString();
      cb();
    },
  });
  return { stream, lines: () => out };
}

describe('structured logs', () => {
  const secrets = {
    authorization: 'Bearer eyJhbGciOiJFUzI1NiJ9.secret-token',
    signature: 'eyJhbGciOiJFUzI1NiIsImtpZCI6ImsxIn0..sig-value',
    name: 'Awa Traoré',
    phone: '+2250700000001',
    account: 'CI0010000000000000001',
    clientSecret: 'client-secret-value-123',
  };

  it('never writes tokens, signatures or personal data', () => {
    const { stream, lines } = capture();
    const logger = pino(
      buildLoggerOptions({ serviceName: 'switch-api', appEnv: 'test' }),
      stream,
    );
    logger.info(
      {
        req: {
          headers: {
            authorization: secrets.authorization,
            'x-switch-signature': secrets.signature,
          },
        },
        payer: { name: secrets.name, phone: secrets.phone },
        payee: { account: secrets.account },
        body: {
          client_assertion: secrets.signature,
          access_token: secrets.authorization,
          clientSecret: secrets.clientSecret,
          accessToken: secrets.authorization,
        },
        clientSecret: secrets.clientSecret,
      },
      'payment.received',
    );
    const out = lines();
    for (const value of Object.values(secrets))
      expect(out).not.toContain(value);
    expect(out).toContain('[REDACTED]');
  });

  it('adds service, env and the correlation context to every line', () => {
    const { stream, lines } = capture();
    const logger = pino(
      buildLoggerOptions({ serviceName: 'switch-api', appEnv: 'test' }),
      stream,
    );
    runWithContext(
      { trace_id: 'trace-1', payment_ref: 'PAY-20261127-000001' },
      () => logger.info('payment.accepted'),
    );
    const line = JSON.parse(lines().trim());
    expect(line).toMatchObject({
      service: 'switch-api',
      env: 'test',
      trace_id: 'trace-1',
      payment_ref: 'PAY-20261127-000001',
      msg: 'payment.accepted',
    });
  });

  it('masks personal data keeping the last two characters', () => {
    expect(maskPii('+2250700000001')).toBe('************01');
    expect(maskPii('A')).toBe('*');
  });
});
