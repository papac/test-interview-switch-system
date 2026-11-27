import { createServer, IncomingMessage, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { generateKeyPairSync } from 'node:crypto';
import { Jwk, verifyDetached } from '@vendor/infrastructure/crypto/jws';
import { HttpWebhookSender } from './http-webhook-sender';

describe('HttpWebhookSender', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', {
    namedCurve: 'P-256',
  });
  const privateJwk = {
    ...(privateKey.export({ format: 'jwk' }) as Jwk),
    kid: 'switch-1',
  };
  const publicJwk = {
    ...(publicKey.export({ format: 'jwk' }) as Jwk),
    kid: 'switch-1',
  };
  let server: Server;
  let url: string;
  let status = 204;
  let received:
    { headers: IncomingMessage['headers']; body: string } | undefined;

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        received = { headers: req.headers, body };
        res.statusCode = status;
        res.end();
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/webhooks/alpha-pay`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  const event = () => ({
    id: 'evt-1',
    participantId: 'p1',
    seq: 7,
    type: 'payment.accepted' as const,
    payload: { reference: 'PAY-20261127-000001' },
    paymentRef: 'PAY-20261127-000001',
    traceContext: '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01',
    attempts: 0,
    createdAt: new Date('2026-11-27T10:00:00Z'),
    targetUrl: url,
  });

  it('posts a signed envelope carrying id, sequence and trace context', async () => {
    status = 204;
    const sender = new HttpWebhookSender(privateJwk);
    expect(await sender.send(event())).toBe('OK');
    const body = JSON.parse(received!.body);
    expect(body).toMatchObject({
      id: 'evt-1',
      seq: 7,
      type: 'payment.accepted',
      data: { reference: 'PAY-20261127-000001' },
    });
    expect(received!.headers['x-event-id']).toBe('evt-1');
    expect(received!.headers['x-event-seq']).toBe('7');
    expect(received!.headers['traceparent']).toMatch(
      /^00-0af7651916cd43dd8448eb211c80319c-[0-9a-f]{16}-01$/,
    );
    expect(
      verifyDetached(
        received!.headers['x-switch-signature'] as string,
        received!.body,
        [publicJwk],
      ),
    ).toBe(true);
  });

  it('reports a non-2xx answer as FAILED', async () => {
    status = 500;
    expect(await new HttpWebhookSender(privateJwk).send(event())).toBe(
      'FAILED',
    );
  });

  it('reports an unreachable endpoint as FAILED', async () => {
    expect(
      await new HttpWebhookSender(privateJwk, 300).send({
        ...event(),
        targetUrl: 'http://127.0.0.1:1/x',
      }),
    ).toBe('FAILED');
  });
});
