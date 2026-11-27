import { Global, Module } from '@nestjs/common';
import { createRemoteJWKSet } from 'jose';
import { APP_CONFIG, AppConfig } from '../../../shared/infrastructure/config/config';
import { SWITCH_KEY, SwitchKey } from '../../../shared/infrastructure/crypto/switch-keys';
import { Clock, CLOCK } from '../../../shared/kernel';
import { ParticipantsModule } from '../../participants';
import { AUTH_AUDIENCE, AuthGuard, SIGNATURE_VERIFIER, TOKEN_INTROSPECTOR, TOKEN_VERIFIER } from './auth.guard';
import { IntrospectionClient } from './introspection.client';
import { JwtVerifier } from './jwt-verifier';
import { cachedJwksFetcher, SignatureVerifier } from './signature-verifier';

/** Global : toute route décorée par @ParticipantAuth / @OperatorAuth peut instancier le guard. */
@Global()
@Module({
  imports: [ParticipantsModule],
  providers: [
    {
      provide: TOKEN_VERIFIER,
      useFactory: (cfg: AppConfig) =>
        new JwtVerifier(
          createRemoteJWKSet(new URL(`${cfg.keycloakInternalUrl}/realms/${cfg.keycloakRealm}/protocol/openid-connect/certs`)),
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
      useFactory: (cfg: AppConfig, clock: Clock) => new SignatureVerifier(cachedJwksFetcher(), clock, cfg.signatureWindowSec),
      inject: [APP_CONFIG, CLOCK],
    },
    { provide: AUTH_AUDIENCE, useFactory: (cfg: AppConfig) => cfg.keycloakAudience, inject: [APP_CONFIG] },
    AuthGuard,
  ],
  exports: [TOKEN_VERIFIER, TOKEN_INTROSPECTOR, SIGNATURE_VERIFIER, AUTH_AUDIENCE, AuthGuard, ParticipantsModule],
})
export class AuthModule {}
