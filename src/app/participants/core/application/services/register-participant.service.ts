import { DomainError, newId } from '@vendor/domain';
import { Participant } from '../../domain/entities/participant.entity';
import { IdentityProviderAdmin } from '../ports/identity-provider.port';
import { ParticipantDirectory } from '../ports/participant-directory.port';
import {
  checkCode,
  checkLimit,
  checkName,
  checkType,
  checkUrl,
} from './participant-input';

export type RegisterParticipantInput = {
  code: string;
  name: string;
  type: string;
  webhookUrl: string;
  exposureLimit?: number;
  onboardingGated?: boolean;
};

export type RegisterParticipantResult = {
  participant: Participant;
  /** Secret du client Keycloak : donné une seule fois, à l'inscription. */
  clientSecret: string;
};

/**
 * Inscrit un participant : d'abord son client Keycloak (client_id = code, plus
 * un secret), puis sa fiche. Dans cet ordre, un échec de Keycloak ne laisse
 * rien derrière lui, et un échec après Keycloak se rattrape en réessayant (le
 * client existant reçoit un nouveau secret).
 * Par défaut, le participant est soumis au flag `participant.onboarding` : il
 * reçoit tout de suite, mais n'envoie qu'une fois le flag activé pour lui.
 */
export class RegisterParticipantService {
  constructor(
    private readonly participants: ParticipantDirectory,
    private readonly identityProvider: IdentityProviderAdmin,
    private readonly defaultLimit: bigint,
  ) {}

  async execute(
    input: RegisterParticipantInput,
  ): Promise<RegisterParticipantResult> {
    const code = checkCode(input.code);
    const name = checkName(input.name);
    const type = checkType(input.type);
    const webhookUrl = checkUrl('webhookUrl', input.webhookUrl);
    const exposureLimit =
      input.exposureLimit === undefined
        ? this.defaultLimit
        : checkLimit(input.exposureLimit);
    if (
      input.onboardingGated !== undefined &&
      typeof input.onboardingGated !== 'boolean'
    )
      throw new DomainError('VALIDATION_FAILED', 'onboardingGated: booléen');

    if (await this.participants.findByCode(code))
      throw new DomainError('ALREADY_EXISTS', `participant ${code} exists`);

    const { clientSecret } =
      await this.identityProvider.createParticipantClient({
        clientId: code,
        name,
      });
    const participant = Participant.restore({
      id: newId(),
      code,
      name,
      type,
      keycloakClientId: code,
      status: 'ACTIVE',
      webhookUrl,
      exposureLimit,
      onboardingGated: input.onboardingGated ?? true,
    });
    await this.participants.save(participant);
    return { participant, clientSecret };
  }
}
