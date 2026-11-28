import { DomainError } from '@vendor/domain';
import { Participant } from '../../domain/entities/participant.entity';
import { IdentityProviderAdmin } from '../ports/identity-provider.port';
import { ParticipantDirectory } from '../ports/participant-directory.port';
import { checkName, checkUrl } from './participant-input';

export type UpdateParticipantInput = {
  name?: unknown;
  webhookUrl?: unknown;
  jwksUrl?: unknown;
};

async function find(participants: ParticipantDirectory, code: string) {
  const p = await participants.findByCode(code);
  if (!p) throw new DomainError('NOT_FOUND', `participant ${code} not found`);
  return p;
}

/**
 * Modifie le nom, l'adresse des webhooks ou celle de la clé publique. Le nom et
 * la clé publique sont aussi reportés dans Keycloak, avant la fiche.
 */
export class UpdateParticipantService {
  constructor(
    private readonly participants: ParticipantDirectory,
    private readonly identityProvider: IdentityProviderAdmin,
  ) {}

  async execute(
    code: string,
    input: UpdateParticipantInput,
  ): Promise<Participant> {
    const changes = {
      name: input.name === undefined ? undefined : checkName(input.name),
      webhookUrl:
        input.webhookUrl === undefined
          ? undefined
          : checkUrl('webhookUrl', input.webhookUrl),
      jwksUrl:
        input.jwksUrl === undefined
          ? undefined
          : checkUrl('jwksUrl', input.jwksUrl),
    };
    if (Object.values(changes).every((v) => v === undefined))
      throw new DomainError(
        'VALIDATION_FAILED',
        'body: au moins un champ parmi name, webhookUrl, jwksUrl',
      );
    const p = await find(this.participants, code);
    if (changes.name !== undefined || changes.jwksUrl !== undefined)
      await this.identityProvider.upsertParticipantClient({
        clientId: p.keycloakClientId,
        name: changes.name ?? p.name,
        jwksUrl: changes.jwksUrl ?? p.jwksUrl,
      });
    p.update(changes);
    await this.participants.save(p);
    return p;
  }
}

/**
 * Lève la suspension : le participant peut de nouveau envoyer et annuler.
 */
export class ReactivateParticipantService {
  constructor(private readonly participants: ParticipantDirectory) {}

  async execute(code: string): Promise<Participant> {
    const p = await find(this.participants, code);
    p.reactivate();
    await this.participants.save(p);
    return p;
  }
}
