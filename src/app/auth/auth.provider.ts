import { Provider } from '@nestjs/common';
import { createRemoteJWKSet } from 'jose';
import { APP_CONFIG, AppConfig } from '@vendor/infrastructure/config/config';
import {
  SWITCH_KEY,
  SwitchKey,
} from '@vendor/infrastructure/crypto/switch-keys';
import { Clock, CLOCK } from '@vendor/domain';
import {
  AUTH_AUDIENCE,
  AuthGuard,
  SIGNATURE_VERIFIER,
  TOKEN_INTROSPECTOR,
  TOKEN_VERIFIER,
} from './interface/guards/auth.guard';
import { IntrospectionClient } from './infrastructure/adapters/introspection.client';
import { JwtVerifier } from './infrastructure/adapters/jwt-verifier';
import {
  cachedJwksFetcher,
  SignatureVerifier,
} from './infrastructure/adapters/signature-verifier';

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
    provide: SIGNATURE_VERIFIER,
    useFactory: (cfg: AppConfig, clock: Clock) =>
      new SignatureVerifier(cachedJwksFetcher(), clock, cfg.signatureWindowSec),
    inject: [APP_CONFIG, CLOCK],
  },
  {
    provide: AUTH_AUDIENCE,
    useFactory: (cfg: AppConfig) => cfg.keycloakAudience,
    inject: [APP_CONFIG],
  },
  AuthGuard,
];
