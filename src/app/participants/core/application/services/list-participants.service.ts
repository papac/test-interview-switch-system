import { Participant } from '../../domain/entities/participant.entity';
import { ParticipantDirectory } from '../ports/participant-directory.port';

export type ParticipantView = {
  code: string;
  name: string;
  type: Participant['type'];
  status: Participant['status'];
  exposureLimit: string;
  onboardingGated: boolean;
};

/** Tous les participants, suspendus compris, triés par code (back-office). */
export class ListParticipantsService {
  constructor(private readonly directory: ParticipantDirectory) {}

  async execute(): Promise<ParticipantView[]> {
    const all = await this.directory.listAll();
    return all
      .map((p) => ({
        code: p.code,
        name: p.name,
        type: p.type,
        status: p.status,
        exposureLimit: p.exposureLimit.toString(),
        onboardingGated: p.onboardingGated,
      }))
      .sort((a, b) => a.code.localeCompare(b.code));
  }
}
