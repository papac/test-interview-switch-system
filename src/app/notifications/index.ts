// Ce que la fonctionnalité Notifications expose aux autres modules.
export { OUTBOX } from './core/application/ports/outbox.port';
export type { Outbox } from './core/application/ports/outbox.port';
export type {
  EventType,
  NewEvent,
  EventEnvelope,
} from './core/domain/entities/outbox-event';
export { NotificationsModule } from './notifications.module';
export { EventsController } from './interface/controllers/events.controller';
export { AdminOutboxController } from './interface/controllers/admin-outbox.controller';
