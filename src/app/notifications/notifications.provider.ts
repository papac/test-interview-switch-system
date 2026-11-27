import { Provider } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Clock, CLOCK } from '@vendor/domain';
import { TRANSACTION_RUNNER, TransactionRunner } from '@vendor/domain/ports';
import {
  SWITCH_KEY,
  SwitchKey,
} from '@vendor/infrastructure/crypto/switch-keys';
import { DATA_SOURCE } from '@vendor/infrastructure/database/database.module';
import { EVENT_FEED } from './core/application/ports/event-feed.port';
import { OUTBOX } from './core/application/ports/outbox.port';
import {
  OUTBOX_STORE,
  OutboxStore,
} from './core/application/ports/outbox-store.port';
import {
  WEBHOOK_SENDER,
  WebhookSender,
} from './core/application/ports/webhook-sender.port';
import { DeliverDueEventsService } from './core/application/services/deliver-due-events.service';
import { HttpWebhookSender } from './infrastructure/adapters/http-webhook-sender';
import { TypeOrmOutboxRepository } from './infrastructure/persistence/repositories/outbox.repository';
import { ReplayEventCommandHandler } from './interface/commands/replay-event.command';
import { ListEventsQueryHandler } from './interface/queries/list-events.query';

export const notificationsProviders: Provider[] = [
  {
    provide: TypeOrmOutboxRepository,
    useFactory: (ds: DataSource) => new TypeOrmOutboxRepository(ds),
    inject: [DATA_SOURCE],
  },
  { provide: OUTBOX, useExisting: TypeOrmOutboxRepository },
  { provide: OUTBOX_STORE, useExisting: TypeOrmOutboxRepository },
  { provide: EVENT_FEED, useExisting: TypeOrmOutboxRepository },
  {
    provide: WEBHOOK_SENDER,
    useFactory: (key: SwitchKey) => new HttpWebhookSender(key.privateJwk),
    inject: [SWITCH_KEY],
  },
  {
    provide: DeliverDueEventsService,
    useFactory: (
      store: OutboxStore,
      sender: WebhookSender,
      runner: TransactionRunner,
      clock: Clock,
    ) => new DeliverDueEventsService(store, sender, runner, clock),
    inject: [OUTBOX_STORE, WEBHOOK_SENDER, TRANSACTION_RUNNER, CLOCK],
  },
  ListEventsQueryHandler,
  ReplayEventCommandHandler,
];
