import { Global, Module } from '@nestjs/common';
import { authProviders } from './auth.provider';
import { IssueTokenService } from './core/application/services/issue-token.service';
import {
  AUTH_AUDIENCE,
  AuthGuard,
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
    AUTH_AUDIENCE,
    AuthGuard,
    IssueTokenService,
  ],
})
export class AuthModule {}
