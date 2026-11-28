import { Body, Controller, HttpCode, Inject, Post } from '@nestjs/common';
import {
  IssueTokenInput,
  IssueTokenService,
} from '../../core/application/services/issue-token.service';

/** Connexion des participants. Route publique : c'est elle qui donne le jeton. */
@Controller('v1/auth')
export class AuthController {
  constructor(
    @Inject(IssueTokenService) private readonly issueToken: IssueTokenService,
  ) {}

  /**
   * `{ clientId, clientSecret }` → `{ accessToken, tokenType, expiresIn }`.
   * Le jeton s'envoie ensuite dans l'en-tête `Authorization: Bearer …`.
   * Mauvais identifiants → 401 ; Keycloak injoignable → 503.
   */
  @Post('token')
  @HttpCode(200)
  token(@Body() body: IssueTokenInput) {
    return this.issueToken.execute(body);
  }
}
