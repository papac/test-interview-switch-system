export type ParticipantRole =
  'payments:send' | 'payments:cancel' | 'payments:read';
export type OperatorRole =
  'ops-viewer' | 'ops-settlement' | 'ops-risk' | 'ops-auditor' | 'ops-admin';

export const PARTICIPANT_ROLES: ParticipantRole[] = [
  'payments:send',
  'payments:cancel',
  'payments:read',
];
export const OPERATOR_ROLES: OperatorRole[] = [
  'ops-viewer',
  'ops-settlement',
  'ops-risk',
  'ops-auditor',
  'ops-admin',
];

/** Identité vérifiée de l'appelant, construite à partir du jeton Keycloak. */
export type Principal =
  | {
      kind: 'participant';
      participantId: string;
      participantCode: string;
      clientId: string;
      roles: ParticipantRole[];
    }
  | {
      kind: 'operator';
      userId: string;
      username: string;
      roles: OperatorRole[];
    };

export function actorOf(p: Principal): {
  actorType: 'participant' | 'operator';
  actorId: string;
} {
  return p.kind === 'participant'
    ? { actorType: 'participant', actorId: p.participantCode }
    : { actorType: 'operator', actorId: p.userId };
}
