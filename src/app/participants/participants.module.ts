import { Global, Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { PARTICIPANT_LOOKUP } from '@app/auth';
import { PARTICIPANT_DIRECTORY } from './core/application/ports/participant-directory.port';
import { participantsProviders } from './participants.provider';

/**
 * Global : le guard d'auth (module global lui aussi) y trouve
 * PARTICIPANT_LOOKUP sans importer ce module.
 */
@Global()
@Module({
  imports: [CqrsModule],
  providers: participantsProviders,
  exports: [PARTICIPANT_DIRECTORY, PARTICIPANT_LOOKUP],
})
export class ParticipantsModule {}
