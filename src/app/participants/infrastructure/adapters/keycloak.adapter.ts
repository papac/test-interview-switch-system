import { randomBytes, randomUUID } from 'node:crypto';
import { DomainError } from '@vendor/domain';
import { Jwk, signCompactJwt } from '@vendor/infrastructure/crypto/jws';
import {
  IdentityProviderAdmin,
  ParticipantClientSpec,
} from '../../core/application/ports/identity-provider.port';

export type KeycloakAdminOptions = {
  /** Adresse interne de Keycloak, ex. http://keycloak:8080. */
  baseUrl: string;
  realm: string;
  /** Émetteur public des jetons : audience de l'assertion client. */
  issuer: string;
  /** Client du switch (switch-api), qui porte aussi les rôles payments:*. */
  clientId: string;
  privateJwk: Jwk;
  timeoutMs?: number;
};

const PARTICIPANT_ROLES = ['payments:send', 'payments:cancel', 'payments:read'];

type ClientRep = { id: string; clientId: string };

/**
 * Crée les clients Keycloak des participants par l'API d'administration : un
 * client confidentiel (client_id + secret) avec les rôles payments:*. Le
 * secret est tiré au hasard ici (32 octets) et renvoyé une seule fois. Le
 * switch s'authentifie auprès de Keycloak avec son propre client `switch-api`,
 * dont le compte de service a les rôles realm-management manage-clients,
 * view-clients et manage-users (voir infra/keycloak/realm-switch.json).
 * Keycloak injoignable → AUTH_UNAVAILABLE.
 */
export class KeycloakAdapter implements IdentityProviderAdmin {
  constructor(private readonly opts: KeycloakAdminOptions) {}

  async createParticipantClient(
    spec: ParticipantClientSpec,
  ): Promise<{ clientSecret: string }> {
    const token = await this.token();
    const clientSecret = randomBytes(32).toString('base64url');
    let client = await this.findClient(token, spec.clientId);
    if (client) {
      // Inscription rejouée après un échec : nouveau secret.
      await this.call(token, 'PUT', `/clients/${client.id}`, {
        ...(await this.call<Record<string, unknown>>(
          token,
          'GET',
          `/clients/${client.id}`,
        )),
        name: spec.name,
        clientAuthenticatorType: 'client-secret',
        secret: clientSecret,
      });
    } else {
      await this.call(token, 'POST', '/clients', {
        clientId: spec.clientId,
        name: spec.name,
        enabled: true,
        publicClient: false,
        standardFlowEnabled: false,
        directAccessGrantsEnabled: false,
        serviceAccountsEnabled: true,
        clientAuthenticatorType: 'client-secret',
        secret: clientSecret,
        protocolMappers: [
          {
            name: 'audience-switch-api',
            protocol: 'openid-connect',
            protocolMapper: 'oidc-audience-mapper',
            config: {
              'included.client.audience': this.opts.clientId,
              'access.token.claim': 'true',
              'id.token.claim': 'false',
              'introspection.token.claim': 'true',
            },
          },
        ],
      });
      client = (await this.findClient(token, spec.clientId))!;
    }

    const serviceAccount = await this.call<{ id: string }>(
      token,
      'GET',
      `/clients/${client.id}/service-account-user`,
    );
    const api = (await this.findClient(token, this.opts.clientId))!;
    const roles = await Promise.all(
      PARTICIPANT_ROLES.map((r) =>
        this.call(
          token,
          'GET',
          `/clients/${api.id}/roles/${encodeURIComponent(r)}`,
        ),
      ),
    );
    await this.call(
      token,
      'POST',
      `/users/${serviceAccount.id}/role-mappings/clients/${api.id}`,
      roles,
    );
    return { clientSecret };
  }

  private async findClient(
    token: string,
    clientId: string,
  ): Promise<ClientRep | null> {
    const found = await this.call<ClientRep[]>(
      token,
      'GET',
      `/clients?clientId=${encodeURIComponent(clientId)}`,
    );
    return found.find((c) => c.clientId === clientId) ?? null;
  }

  private async token(): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const assertion = signCompactJwt(
      {
        iss: this.opts.clientId,
        sub: this.opts.clientId,
        aud: this.opts.issuer,
        jti: randomUUID(),
        iat: now,
        exp: now + 60,
      },
      this.opts.privateJwk,
    );
    const res = await this.fetch(
      `${this.opts.baseUrl}/realms/${this.opts.realm}/protocol/openid-connect/token`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: this.opts.clientId,
          client_assertion_type:
            'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
          client_assertion: assertion,
        }),
      },
    );
    return ((await res.json()) as { access_token: string }).access_token;
  }

  private async call<T = unknown>(
    token: string,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> {
    const res = await this.fetch(
      `${this.opts.baseUrl}/admin/realms/${this.opts.realm}${path}`,
      {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
    );
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  private async fetch(url: string, init: RequestInit): Promise<Response> {
    let res: Response;
    try {
      res = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(this.opts.timeoutMs ?? 5000),
      });
    } catch (e) {
      throw new DomainError(
        'AUTH_UNAVAILABLE',
        `identity provider unavailable: ${(e as Error).message}`,
      );
    }
    if (!res.ok)
      throw new DomainError(
        'AUTH_UNAVAILABLE',
        `identity provider refused ${init.method} ${new URL(url).pathname}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`,
      );
    return res;
  }
}
