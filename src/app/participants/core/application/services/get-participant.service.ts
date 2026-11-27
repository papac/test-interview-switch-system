import { DomainError } from '@vendor/domain';
import { Participant } from '../../domain/entities/participant.entity';
import { ParticipantDirectory } from '../ports/participant-directory.port';

export class GetParticipantService {
  constructor(private readonly directory: ParticipantDirectory) {}

  async byCode(code: string): Promise<Participant> {
    const p = await this.directory.findByCode(code);
    if (!p) throw new DomainError('NOT_FOUND', `participant ${code} not found`);
    return p;
  }
}
