import { Global, Module } from '@nestjs/common';
import { authProviders } from './auth.provider';
import {
  AUTH_AUDIENCE,
  AuthGuard,
  SIGNATURE_VERIFIER,
  TOKEN_INTROSPECTOR,
  TOKEN_VERIFIER,
} from './interface/guards/auth.guard';

/**
 * Module global : toute route marquée @ParticipantAuth ou @OperatorAuth peut
 * utiliser le guard. Le guard retrouve les participants par PARTICIPANT_LOOKUP,
 * fourni par le module participants (lui aussi global).
 */
@Global()
@Module({
  providers: authProviders,
  exports: [
    TOKEN_VERIFIER,
    TOKEN_INTROSPECTOR,
    SIGNATURE_VERIFIER,
    AUTH_AUDIENCE,
    AuthGuard,
  ],
})
export class AuthModule {}
