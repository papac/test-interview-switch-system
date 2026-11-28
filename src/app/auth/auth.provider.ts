import { Provider } from '@nestjs/common';
import { createRemoteJWKSet } from 'jose';
import { APP_CONFIG, AppConfig } from '@vendor/infrastructure/config/config';
import {
  SWITCH_KEY,
  SwitchKey,
} from '@vendor/infrastructure/crypto/switch-keys';
import {
  AUTH_AUDIENCE,
  AuthGuard,
  TOKEN_INTROSPECTOR,
  TOKEN_VERIFIER,
} from './interface/guards/auth.guard';
import { IntrospectionClient } from './infrastructure/adapters/introspection.client';
import { JwtVerifier } from './infrastructure/adapters/jwt-verifier';
import { KeycloakTokenClient } from './infrastructure/adapters/keycloak-token.client';
import { IssueTokenService } from './core/application/services/issue-token.service';
import {
  PARTICIPANT_LOOKUP,
  ParticipantLookup,
} from './core/application/ports/participant-lookup.port';

export const authProviders: Provider[] = [
  {
    provide: TOKEN_VERIFIER,
    useFactory: (cfg: AppConfig) =>
      new JwtVerifier(
        createRemoteJWKSet(
          new URL(
            `${cfg.keycloakInternalUrl}/realms/${cfg.keycloakRealm}/protocol/openid-connect/certs`,
          ),
        ),
        cfg.keycloakIssuer,
        cfg.keycloakAudience,
      ),
    inject: [APP_CONFIG],
  },
  {
    provide: TOKEN_INTROSPECTOR,
    useFactory: (cfg: AppConfig, key: SwitchKey) =>
      new IntrospectionClient({
        endpoint: `${cfg.keycloakInternalUrl}/realms/${cfg.keycloakRealm}/protocol/openid-connect/token/introspect`,
        issuer: cfg.keycloakIssuer,
        clientId: cfg.keycloakAudience,
        privateJwk: key.privateJwk,
        cacheMs: cfg.introspectionCacheMs,
      }),
    inject: [APP_CONFIG, SWITCH_KEY],
  },
  {
    provide: IssueTokenService,
    useFactory: (cfg: AppConfig, participants: ParticipantLookup) =>
      new IssueTokenService(
        participants,
        new KeycloakTokenClient(
          `${cfg.keycloakInternalUrl}/realms/${cfg.keycloakRealm}/protocol/openid-connect/token`,
        ),
      ),
    inject: [APP_CONFIG, PARTICIPANT_LOOKUP],
  },
  {
    provide: AUTH_AUDIENCE,
    useFactory: (cfg: AppConfig) => cfg.keycloakAudience,
    inject: [APP_CONFIG],
  },
  AuthGuard,
];
