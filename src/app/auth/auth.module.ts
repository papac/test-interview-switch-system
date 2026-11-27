import { Global, Module } from '@nestjs/common';
import { ParticipantsModule } from '@app/participants';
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
 * utiliser le guard.
 */
@Global()
@Module({
  imports: [ParticipantsModule],
  providers: authProviders,
  exports: [
    TOKEN_VERIFIER,
    TOKEN_INTROSPECTOR,
    SIGNATURE_VERIFIER,
    AUTH_AUDIENCE,
    AuthGuard,
    ParticipantsModule,
  ],
})
export class AuthModule {}
