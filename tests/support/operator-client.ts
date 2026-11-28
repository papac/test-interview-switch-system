import { API, http, TOKEN_URL } from './stack';

/**
 * Client back-office pour les tests (client Keycloak `backoffice-e2e`, réservé
 * au développement).
 */
export class OperatorClient {
  private constructor(
    readonly username: string,
    readonly token: string,
    readonly userId: string,
  ) {}

  static async as(username: string): Promise<OperatorClient> {
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'password',
        client_id: 'backoffice-e2e',
        username,
        password: 'dev-only-password',
      }),
    });
    const json = (await res.json()) as {
      access_token?: string;
      error_description?: string;
    };
    if (!json.access_token)
      throw new Error(
        `operator login failed for ${username}: ${json.error_description}`,
      );
    const sub = JSON.parse(
      Buffer.from(json.access_token.split('.')[1]!, 'base64url').toString(),
    ).sub as string;
    return new OperatorClient(username, json.access_token, sub);
  }

  private call(method: string, path: string, body?: unknown) {
    return http(method, `${API}${path}`, {
      headers: {
        authorization: `Bearer ${this.token}`,
        'content-type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  get(path: string) {
    return this.call('GET', path);
  }
  post(path: string, body?: unknown) {
    return this.call('POST', path, body ?? {});
  }
  put(path: string, body: unknown) {
    return this.call('PUT', path, body);
  }
  patch(path: string, body: unknown) {
    return this.call('PATCH', path, body);
  }
}
