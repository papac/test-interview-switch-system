import { Inject } from '@nestjs/common';
import { CommandHandler } from '@nestjs/cqrs';
import { DomainError } from '@vendor/domain';
import { Command } from '@vendor/interface/base-classes/command.base';
import { CommandHandlerBase } from '@vendor/interface/base-classes/command-handler.base';
import { AUDIT_RECORDER, AuditRecorder } from '@app/auth';
import {
  EVENT_FEED,
  EventFeed,
} from '../../core/application/ports/event-feed.port';

export class ReplayEventCommand extends Command {
  constructor(
    readonly eventId: string,
    readonly actorId: string,
  ) {
    super();
  }
}

/**
 * Remet en file un événement DEAD, une fois le problème corrigé chez le
 * participant. Action d'opérateur, notée dans l'audit.
 */
@CommandHandler(ReplayEventCommand)
export class ReplayEventCommandHandler extends CommandHandlerBase<
  ReplayEventCommand,
  { eventId: string; status: 'PENDING' }
> {
  constructor(
    @Inject(EVENT_FEED) private readonly feed: EventFeed,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {
    super();
  }

  async process(c: ReplayEventCommand) {
    if (!(await this.feed.replay(c.eventId)))
      throw new DomainError('NOT_FOUND', `no DEAD event ${c.eventId}`);
    await this.audit.record({
      actorType: 'operator',
      actorId: c.actorId,
      action: 'outbox.replay',
      resource: c.eventId,
      outcome: 'ALLOWED',
    });
    return { eventId: c.eventId, status: 'PENDING' as const };
  }
}
