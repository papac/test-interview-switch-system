import { randomUUID } from 'node:crypto';
import {
  fetchParticipantToken,
  signRequestHeaders,
} from '../../tools/participant-sim/signing';
import { API, http, ISSUER, KEYS_DIR, TOKEN_URL } from './stack';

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
 * Client participant pour les tests : jeton private_key_jwt et requêtes
 * signées, comme un vrai participant.
 */
export class ParticipantClient {
  private constructor(readonly code: string) {}

  static for(code: string): ParticipantClient {
    return new ParticipantClient(code);
  }

  token(): Promise<string> {
    return fetchParticipantToken(this.code, {
      tokenUrl: TOKEN_URL,
      issuer: ISSUER,
      keysDir: KEYS_DIR,
    });
  }

  /**
   * Prépare une requête signée qu'on peut renvoyer telle quelle (pour les tests
   * de rejeu).
   */
  async prepare(
    method: string,
    path: string,
    body?: unknown,
    opts: { idempotencyKey?: string; timestamp?: number } = {},
  ) {
    const raw = body === undefined ? '' : JSON.stringify(body);
    const headers = {
      authorization: `Bearer ${await this.token()}`,
      ...signRequestHeaders(this.code, KEYS_DIR, {
        method,
        path,
        body: raw,
        idempotencyKey: opts.idempotencyKey,
        timestamp: opts.timestamp,
      }),
    };
    return {
      send: () =>
        http(method, `${API}${path}`, { headers, body: raw || undefined }),
      headers,
      raw,
    };
  }

  async sendPayment(
    body: PaymentBody,
    opts: { idempotencyKey?: string; timestamp?: number } = {},
  ) {
    const req = await this.prepare(
      'POST',
      '/v1/payments',
      { currency: 'XOF', type: 'TRANSFER', ...body },
      {
        idempotencyKey: opts.idempotencyKey ?? randomUUID(),
        timestamp: opts.timestamp,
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
