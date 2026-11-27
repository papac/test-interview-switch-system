import { Provider } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DATA_SOURCE } from '@vendor/infrastructure/database/database.module';
import { PARTICIPANT_DIRECTORY } from './core/application/ports/participant-directory.port';
import { TypeOrmParticipantRepository } from './infrastructure/persistence/repositories/participant.repository';

export const participantDirectoryProvider: Provider = {
  provide: PARTICIPANT_DIRECTORY,
  useFactory: (ds: DataSource) => new TypeOrmParticipantRepository(ds),
  inject: [DATA_SOURCE],
};

export const participantsProviders: Provider[] = [participantDirectoryProvider];
