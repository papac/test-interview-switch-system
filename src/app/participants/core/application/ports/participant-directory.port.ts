import { Participant } from '../../domain/entities/participant.entity';

export interface ParticipantDirectory {
  findByClientId(clientId: string): Promise<Participant | null>;
  findByCode(code: string): Promise<Participant | null>;
  findById(id: string): Promise<Participant | null>;
  listActive(): Promise<Participant[]>;
  listAll(): Promise<Participant[]>;
  save(p: Participant): Promise<void>;
}

export const PARTICIPANT_DIRECTORY = Symbol('PARTICIPANT_DIRECTORY');
