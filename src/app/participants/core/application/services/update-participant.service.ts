import { DomainError } from '@vendor/domain';
import { Participant } from '../../domain/entities/participant.entity';
import { ParticipantDirectory } from '../ports/participant-directory.port';
import { checkName, checkUrl } from './participant-input';

export type UpdateParticipantInput = {
  name?: unknown;
  webhookUrl?: unknown;
};

async function find(participants: ParticipantDirectory, code: string) {
  const p = await participants.findByCode(code);
  if (!p) throw new DomainError('NOT_FOUND', `participant ${code} not found`);
  return p;
}

/** Modifie le nom ou l'adresse des webhooks d'un participant. */
export class UpdateParticipantService {
  constructor(private readonly participants: ParticipantDirectory) {}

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
    };
    if (Object.values(changes).every((v) => v === undefined))
      throw new DomainError(
        'VALIDATION_FAILED',
        'body: au moins un champ parmi name, webhookUrl',
      );
    const p = await find(this.participants, code);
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
