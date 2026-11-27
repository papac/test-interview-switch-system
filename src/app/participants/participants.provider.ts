import { Provider } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DATA_SOURCE } from '@vendor/infrastructure/database/database.module';
import {
  PARTICIPANT_DIRECTORY,
  ParticipantDirectory,
} from './core/application/ports/participant-directory.port';
import { ListParticipantsService } from './core/application/services/list-participants.service';
import { SuspendParticipantService } from './core/application/services/suspend-participant.service';
import { SuspendParticipantCommandHandler } from './interface/commands/suspend-participant.command';
import { ListParticipantsQueryHandler } from './interface/queries/list-participants.query';
import { TypeOrmParticipantRepository } from './infrastructure/persistence/repositories/participant.repository';

export const participantDirectoryProvider: Provider = {
  provide: PARTICIPANT_DIRECTORY,
  useFactory: (ds: DataSource) => new TypeOrmParticipantRepository(ds),
  inject: [DATA_SOURCE],
};

export const participantsProviders: Provider[] = [
  participantDirectoryProvider,
  {
    provide: SuspendParticipantService,
    useFactory: (d: ParticipantDirectory) => new SuspendParticipantService(d),
    inject: [PARTICIPANT_DIRECTORY],
  },
  {
    provide: ListParticipantsService,
    useFactory: (d: ParticipantDirectory) => new ListParticipantsService(d),
    inject: [PARTICIPANT_DIRECTORY],
  },
  SuspendParticipantCommandHandler,
  ListParticipantsQueryHandler,
];
