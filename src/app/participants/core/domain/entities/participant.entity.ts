import { DomainError } from '@vendor/domain';

export type ParticipantType = 'FINTECH' | 'MMO' | 'BANK';
export type ParticipantStatus = 'ACTIVE' | 'SUSPENDED';

export type ParticipantProps = {
  id: string;
  code: string;
  name: string;
  type: ParticipantType;
  keycloakClientId: string;
  status: ParticipantStatus;
  webhookUrl: string;
  jwksUrl: string;
  /**
   * Limite configurée : appliquée à chaque nouveau cycle par une écriture dans
   * Blnk.
   */
  exposureLimit: bigint;
  /**
   * Nouveau participant : il ne peut envoyer que si le flag
   * `participant.onboarding` est actif pour lui.
   */
  onboardingGated: boolean;
};

export class Participant {
  private constructor(private props: ParticipantProps) {}

  static restore(props: ParticipantProps): Participant {
    return new Participant({ ...props });
  }

  get id() {
    return this.props.id;
  }
  get code() {
    return this.props.code;
  }
  get name() {
    return this.props.name;
  }
  get type() {
    return this.props.type;
  }
  get keycloakClientId() {
    return this.props.keycloakClientId;
  }
  get status() {
    return this.props.status;
  }
  get webhookUrl() {
    return this.props.webhookUrl;
  }
  get jwksUrl() {
    return this.props.jwksUrl;
  }
  get exposureLimit() {
    return this.props.exposureLimit;
  }
  get onboardingGated() {
    return this.props.onboardingGated;
  }

  canSend(): boolean {
    return this.props.status === 'ACTIVE';
  }

  suspend(): void {
    this.props.status = 'SUSPENDED';
  }

  reactivate(): void {
    this.props.status = 'ACTIVE';
  }

  /** Nom, adresse des webhooks, adresse de la clé publique. */
  update(changes: { name?: string; webhookUrl?: string; jwksUrl?: string }) {
    if (changes.name !== undefined) this.props.name = changes.name;
    if (changes.webhookUrl !== undefined)
      this.props.webhookUrl = changes.webhookUrl;
    if (changes.jwksUrl !== undefined) this.props.jwksUrl = changes.jwksUrl;
  }

  changeLimit(limit: bigint): void {
    if (limit <= 0n)
      throw new DomainError(
        'VALIDATION_FAILED',
        'exposure limit must be positive',
      );
    this.props.exposureLimit = limit;
  }

  toProps(): ParticipantProps {
    return { ...this.props };
  }
}
