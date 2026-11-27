import { Column, Entity, PrimaryColumn } from 'typeorm';
import { bigintTransformer } from '../../../shared/infrastructure/database/transformers';

@Entity('participants')
export class ParticipantOrmEntity {
  @PrimaryColumn('uuid') id!: string;
  @Column('text') code!: string;
  @Column('text') name!: string;
  @Column('text') type!: 'FINTECH' | 'MMO' | 'BANK';
  @Column('text', { name: 'keycloak_client_id' }) keycloakClientId!: string;
  @Column('text') status!: 'ACTIVE' | 'SUSPENDED';
  @Column('text', { name: 'webhook_url' }) webhookUrl!: string;
  @Column('text', { name: 'jwks_url' }) jwksUrl!: string;
  @Column('bigint', { name: 'exposure_limit', transformer: bigintTransformer }) exposureLimit!: bigint;
  @Column('boolean', { name: 'onboarding_gated' }) onboardingGated!: boolean;
  @Column('text', { name: 'blnk_identity_id', nullable: true }) blnkIdentityId!: string | null;
  @Column('timestamptz', { name: 'updated_at', default: () => 'now()' }) updatedAt!: Date;
}
