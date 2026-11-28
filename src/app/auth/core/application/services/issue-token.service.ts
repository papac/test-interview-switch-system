import { DomainError } from '@vendor/domain';
import { ParticipantLookup } from '../ports/participant-lookup.port';
import { IssuedToken, TokenIssuer } from '../ports/token.ports';

export type IssueTokenInput = { clientId?: unknown; clientSecret?: unknown };

const nonEmpty = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0;

/**
 * Connexion d'un participant : il donne son client_id et son secret, il reçoit
 * un JWT valable 5 minutes. Seuls les clients des participants sont acceptés.
 * Le même message est renvoyé pour un client inconnu et pour un mauvais
 * secret : on ne révèle pas quels clients existent.
 */
export class IssueTokenService {
  constructor(
    private readonly participants: ParticipantLookup,
    private readonly issuer: TokenIssuer,
  ) {}

  async execute(input: IssueTokenInput): Promise<IssuedToken> {
    const { clientId, clientSecret } = input ?? {};
    if (!nonEmpty(clientId) || !nonEmpty(clientSecret))
      throw new DomainError(
        'VALIDATION_FAILED',
        'body: clientId et clientSecret (texte) obligatoires',
      );
    if (!(await this.participants.findByClientId(clientId)))
      throw new DomainError('UNAUTHENTICATED', 'invalid client credentials');
    return this.issuer.issue(clientId, clientSecret);
  }
}
