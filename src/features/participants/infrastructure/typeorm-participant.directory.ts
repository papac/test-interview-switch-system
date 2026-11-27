import { DataSource } from 'typeorm';
import { currentManager } from '../../../shared/infrastructure/database/transaction-runner';
import { ParticipantDirectory } from '../application/participant-directory.port';
import { Participant } from '../domain/participant';
import { ParticipantOrmEntity } from './participant.orm-entity';

const toDomain = (e: ParticipantOrmEntity): Participant =>
  Participant.restore({
    id: e.id,
    code: e.code,
    name: e.name,
    type: e.type,
    keycloakClientId: e.keycloakClientId,
    status: e.status,
    webhookUrl: e.webhookUrl,
    jwksUrl: e.jwksUrl,
    exposureLimit: e.exposureLimit,
    onboardingGated: e.onboardingGated,
  });

export class TypeOrmParticipantDirectory implements ParticipantDirectory {
  constructor(private readonly ds: DataSource) {}

  private repo() {
    return currentManager(this.ds).getRepository(ParticipantOrmEntity);
  }

  async findByClientId(clientId: string) {
    const e = await this.repo().findOneBy({ keycloakClientId: clientId });
    return e ? toDomain(e) : null;
  }

  async findByCode(code: string) {
    const e = await this.repo().findOneBy({ code });
    return e ? toDomain(e) : null;
  }

  async findById(id: string) {
    const e = await this.repo().findOneBy({ id });
    return e ? toDomain(e) : null;
  }

  async listActive() {
    return (await this.repo().find({ where: { status: 'ACTIVE' }, order: { code: 'ASC' } })).map(toDomain);
  }

  async listAll() {
    return (await this.repo().find({ order: { code: 'ASC' } })).map(toDomain);
  }

  async save(p: Participant) {
    await this.repo().save({ ...p.toProps(), blnkIdentityId: null, updatedAt: new Date() });
  }
}
