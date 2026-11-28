import { Provider } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PARTICIPANT_LOOKUP } from '@app/auth';
import { APP_CONFIG, AppConfig } from '@vendor/infrastructure/config/config';
import {
  SWITCH_KEY,
  SwitchKey,
} from '@vendor/infrastructure/crypto/switch-keys';
import { DATA_SOURCE } from '@vendor/infrastructure/database/database.module';
import { DEFAULT_EXPOSURE_LIMIT } from '@src/database/seeds';
import {
  IDENTITY_PROVIDER_ADMIN,
  IdentityProviderAdmin,
} from './core/application/ports/identity-provider.port';
import {
  PARTICIPANT_DIRECTORY,
  ParticipantDirectory,
} from './core/application/ports/participant-directory.port';
import { GetParticipantService } from './core/application/services/get-participant.service';
import { ListParticipantsService } from './core/application/services/list-participants.service';
import { RegisterParticipantService } from './core/application/services/register-participant.service';
import { SuspendParticipantService } from './core/application/services/suspend-participant.service';
import {
  ReactivateParticipantService,
  UpdateParticipantService,
} from './core/application/services/update-participant.service';
import { KeycloakAdminClient } from './infrastructure/adapters/keycloak-admin.client';
import { TypeOrmParticipantRepository } from './infrastructure/persistence/repositories/participant.repository';
import {
  ReactivateParticipantCommandHandler,
  RegisterParticipantCommandHandler,
  UpdateParticipantCommandHandler,
} from './interface/commands/participant-admin.commands';
import { SuspendParticipantCommandHandler } from './interface/commands/suspend-participant.command';
import {
  GetParticipantQueryHandler,
  ListParticipantsQueryHandler,
} from './interface/queries/list-participants.query';

export const participantDirectoryProvider: Provider = {
  provide: PARTICIPANT_DIRECTORY,
  useFactory: (ds: DataSource) => new TypeOrmParticipantRepository(ds),
  inject: [DATA_SOURCE],
};

const withDirectory = <T>(
  provide: new (...args: never[]) => T,
  build: (d: ParticipantDirectory) => T,
): Provider => ({
  provide,
  useFactory: build,
  inject: [PARTICIPANT_DIRECTORY],
});

export const participantsProviders: Provider[] = [
  participantDirectoryProvider,
  // Le guard d'auth retrouve les participants par ce port (auth ne dépend pas
  // de participants).
  { provide: PARTICIPANT_LOOKUP, useExisting: PARTICIPANT_DIRECTORY },
  {
    provide: IDENTITY_PROVIDER_ADMIN,
    useFactory: (cfg: AppConfig, key: SwitchKey) =>
      new KeycloakAdminClient({
        baseUrl: cfg.keycloakInternalUrl,
        realm: cfg.keycloakRealm,
        issuer: cfg.keycloakIssuer,
        clientId: cfg.keycloakAudience,
        privateJwk: key.privateJwk,
      }),
    inject: [APP_CONFIG, SWITCH_KEY],
  },
  withDirectory(
    SuspendParticipantService,
    (d) => new SuspendParticipantService(d),
  ),
  withDirectory(
    ReactivateParticipantService,
    (d) => new ReactivateParticipantService(d),
  ),
  withDirectory(ListParticipantsService, (d) => new ListParticipantsService(d)),
  withDirectory(GetParticipantService, (d) => new GetParticipantService(d)),
  {
    provide: RegisterParticipantService,
    useFactory: (d: ParticipantDirectory, idp: IdentityProviderAdmin) =>
      new RegisterParticipantService(d, idp, DEFAULT_EXPOSURE_LIMIT),
    inject: [PARTICIPANT_DIRECTORY, IDENTITY_PROVIDER_ADMIN],
  },
  {
    provide: UpdateParticipantService,
    useFactory: (d: ParticipantDirectory, idp: IdentityProviderAdmin) =>
      new UpdateParticipantService(d, idp),
    inject: [PARTICIPANT_DIRECTORY, IDENTITY_PROVIDER_ADMIN],
  },
  SuspendParticipantCommandHandler,
  ReactivateParticipantCommandHandler,
  RegisterParticipantCommandHandler,
  UpdateParticipantCommandHandler,
  ListParticipantsQueryHandler,
  GetParticipantQueryHandler,
];
