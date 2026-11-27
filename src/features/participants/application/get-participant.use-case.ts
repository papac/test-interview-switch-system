import { DomainError } from '../../../shared/kernel';
import { Participant } from '../domain/participant';
import { ParticipantDirectory } from './participant-directory.port';

export class GetParticipantUseCase {
  constructor(private readonly directory: ParticipantDirectory) {}

  async byCode(code: string): Promise<Participant> {
    const p = await this.directory.findByCode(code);
    if (!p) throw new DomainError('NOT_FOUND', `participant ${code} not found`);
    return p;
  }
}
