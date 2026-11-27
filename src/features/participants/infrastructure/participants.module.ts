import { Module } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DATA_SOURCE } from '../../../shared/infrastructure/database/database.module';
import { PARTICIPANT_DIRECTORY } from '../application/participant-directory.port';
import { TypeOrmParticipantDirectory } from './typeorm-participant.directory';

@Module({
  providers: [
    { provide: PARTICIPANT_DIRECTORY, useFactory: (ds: DataSource) => new TypeOrmParticipantDirectory(ds), inject: [DATA_SOURCE] },
  ],
  exports: [PARTICIPANT_DIRECTORY],
})
export class ParticipantsModule {}
