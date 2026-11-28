import { Participant } from '../../domain/entities/participant.entity';
import { ParticipantDirectory } from '../ports/participant-directory.port';

export type ParticipantView = {
  code: string;
  name: string;
  type: Participant['type'];
  status: Participant['status'];
  exposureLimit: string;
  onboardingGated: boolean;
  webhookUrl: string;
  jwksUrl: string;
};

export function toParticipantView(p: Participant): ParticipantView {
  return {
    code: p.code,
    name: p.name,
    type: p.type,
    status: p.status,
    exposureLimit: p.exposureLimit.toString(),
    onboardingGated: p.onboardingGated,
    webhookUrl: p.webhookUrl,
    jwksUrl: p.jwksUrl,
  };
}

/** Tous les participants, suspendus compris, triés par code (back-office). */
export class ListParticipantsService {
  constructor(private readonly directory: ParticipantDirectory) {}

  async execute(): Promise<ParticipantView[]> {
    const all = await this.directory.listAll();
    return all
      .map(toParticipantView)
      .sort((a, b) => a.code.localeCompare(b.code));
  }
}
