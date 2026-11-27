import { DomainError } from '@vendor/domain';
import { Participant } from '../../domain/entities/participant.entity';
import { ParticipantDirectory } from '../ports/participant-directory.port';

/**
 * Suspension côté switch (complément de la désactivation dans Keycloak) : le participant ne peut plus envoyer
 * ni annuler ; ses paiements acceptés restent dans le cycle et il figure au fichier de règlement.
 */
export class SuspendParticipantService {
  constructor(private readonly participants: ParticipantDirectory) {}

  async execute(code: string): Promise<Participant> {
    const p = await this.participants.findByCode(code);
    if (!p) throw new DomainError('NOT_FOUND', `participant ${code} not found`);
    p.suspend();
    await this.participants.save(p);
    return p;
  }
}
