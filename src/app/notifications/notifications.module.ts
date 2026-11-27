import { DynamicModule, Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { OUTBOX } from './core/application/ports/outbox.port';
import { NotifierWorker } from './interface/workers/notifier.worker';
import { notificationsProviders } from './notifications.provider';

@Module({})
export class NotificationsModule {
  /** `worker: true` uniquement dans le processus switch-notifier. */
  static forRoot(opts: { worker: boolean }): DynamicModule {
    return {
      module: NotificationsModule,
      imports: [CqrsModule],
      providers: [
        ...notificationsProviders,
        ...(opts.worker ? [NotifierWorker] : []),
      ],
      exports: [OUTBOX],
    };
  }
}
