import { randomUUID } from 'node:crypto';
import { fetchParticipantToken } from '../../tools/participant-token';
import { API, http } from './stack';

export type PaymentBody = {
  receiver: string;
  amount: number;
  currency?: string;
  type?: string;
  externalRef?: string;
  payer?: object;
  payee?: object;
};

/**
 * Client participant pour les tests : jeton obtenu avec client_id + secret
 * (POST /v1/auth/token) et clé d'idempotence, comme un vrai participant.
 */
export class ParticipantClient {
  private constructor(readonly code: string) {}

  static for(code: string): ParticipantClient {
    return new ParticipantClient(code);
  }

  token(): Promise<string> {
    return fetchParticipantToken(API, this.code);
  }

  /**
   * Prépare une requête qu'on peut renvoyer telle quelle (pour les tests de
   * rejeu).
   */
  async prepare(
    method: string,
    path: string,
    body?: unknown,
    opts: { idempotencyKey?: string } = {},
  ) {
    const raw = body === undefined ? '' : JSON.stringify(body);
    const headers: Record<string, string> = {
      authorization: `Bearer ${await this.token()}`,
      ...(raw ? { 'content-type': 'application/json' } : {}),
      ...(opts.idempotencyKey
        ? { 'idempotency-key': opts.idempotencyKey }
        : {}),
    };
    return {
      send: () =>
        http(method, `${API}${path}`, { headers, body: raw || undefined }),
      headers,
      raw,
    };
  }

  async sendPayment(body: PaymentBody, opts: { idempotencyKey?: string } = {}) {
    const req = await this.prepare(
      'POST',
      '/v1/payments',
      { currency: 'XOF', type: 'TRANSFER', ...body },
      {
        idempotencyKey: opts.idempotencyKey ?? randomUUID(),
      },
    );
    return req.send();
  }

  async cancel(id: string) {
    return (await this.prepare('POST', `/v1/payments/${id}/cancel`)).send();
  }

  async get(path: string) {
    return http('GET', `${API}${path}`, {
      headers: { authorization: `Bearer ${await this.token()}` },
    });
  }

  getPayment(id: string) {
    return this.get(`/v1/payments/${id}`);
  }

  events(after = 0) {
    return this.get(`/v1/events?after=${after}&limit=500`);
  }

  position() {
    return this.get('/v1/positions/current');
  }
}
