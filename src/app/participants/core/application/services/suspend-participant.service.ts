import { DomainError } from '@vendor/domain';
import { Participant } from '../../domain/entities/participant.entity';
import { ParticipantDirectory } from '../ports/participant-directory.port';

/**
 * Suspend un participant côté switch (en plus de sa désactivation dans
 * Keycloak). Il ne peut plus envoyer ni annuler. Ses paiements déjà acceptés
 * restent dans le cycle et apparaissent dans le fichier de règlement.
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
