import { newId } from '@vendor/domain';
import { ParticipantDirectory } from '@app/participants/core/application/ports/participant-directory.port';
import {
  Participant,
  ParticipantType,
} from '@app/participants/core/domain/entities/participant.entity';

/**
 * Participants de démo (aucune donnée réelle). delta-wallet est un nouveau
 * participant : il ne peut payer que si le flag d'onboarding est actif pour
 * lui.
 */
const SEED: {
  code: string;
  name: string;
  type: ParticipantType;
  onboardingGated: boolean;
}[] = [
  {
    code: 'alpha-pay',
    name: 'Alpha Pay (simulé)',
    type: 'FINTECH',
    onboardingGated: false,
  },
  {
    code: 'beta-mobile',
    name: 'Beta Mobile Money (simulé)',
    type: 'MMO',
    onboardingGated: false,
  },
  {
    code: 'gamma-bank',
    name: 'Gamma Bank (simulée)',
    type: 'BANK',
    onboardingGated: false,
  },
  {
    code: 'delta-wallet',
    name: 'Delta Wallet (simulé)',
    type: 'FINTECH',
    onboardingGated: true,
  },
];

export const DEFAULT_EXPOSURE_LIMIT = 1_000_000n;

/**
 * Crée seulement les participants qui manquent. Ne modifie jamais un
 * participant existant.
 */
export async function seedParticipants(
  directory: ParticipantDirectory,
  simBaseUrl = 'http://participant-sim:4000',
): Promise<string[]> {
  const created: string[] = [];
  for (const s of SEED) {
    if (await directory.findByCode(s.code)) continue;
    await directory.save(
      Participant.restore({
        id: newId(),
        code: s.code,
        name: s.name,
        type: s.type,
        keycloakClientId: s.code,
        status: 'ACTIVE',
        webhookUrl: `${simBaseUrl}/webhooks/${s.code}`,
        jwksUrl: `${simBaseUrl}/participants/${s.code}/jwks`,
        exposureLimit: DEFAULT_EXPOSURE_LIMIT,
        onboardingGated: s.onboardingGated,
      }),
    );
    created.push(s.code);
  }
  return created;
}
