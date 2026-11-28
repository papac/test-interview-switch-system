/**
 * Ce dont le guard a besoin pour reconnaître un participant à partir de son
 * jeton. Le module participants le fournit : auth ne dépend donc pas de lui.
 */
export type ParticipantIdentity = {
  id: string;
  code: string;
  jwksUrl: string;
  canSend(): boolean;
};

export interface ParticipantLookup {
  findByClientId(clientId: string): Promise<ParticipantIdentity | null>;
  findById(id: string): Promise<ParticipantIdentity | null>;
}

export const PARTICIPANT_LOOKUP = Symbol('PARTICIPANT_LOOKUP');
