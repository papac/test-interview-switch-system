import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { PARTICIPANT_DIRECTORY } from './core/application/ports/participant-directory.port';
import { participantsProviders } from './participants.provider';

@Module({
  imports: [CqrsModule],
  providers: participantsProviders,
  exports: [PARTICIPANT_DIRECTORY],
})
export class ParticipantsModule {}
