import { Module } from '@nestjs/common';
import { PARTICIPANT_DIRECTORY } from './core/application/ports/participant-directory.port';
import { participantsProviders } from './participants.provider';

@Module({
  providers: participantsProviders,
  exports: [PARTICIPANT_DIRECTORY],
})
export class ParticipantsModule {}
