import { DynamicModule, Global, Module } from '@nestjs/common';
import { CLOCK, SystemClock } from '../kernel';
import { LEDGER } from '../ports';
import { APP_CONFIG, AppConfig } from './config/config';
import { BlnkLedgerAdapter } from './ledger/blnk-ledger.adapter';

/** Adaptateurs partagés par toutes les fonctionnalités : configuration, horloge, ledger. */
@Global()
@Module({})
export class SharedInfrastructureModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: SharedInfrastructureModule,
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: CLOCK, useClass: SystemClock },
        { provide: LEDGER, useFactory: () => new BlnkLedgerAdapter({ baseUrl: config.blnkUrl, apiKey: config.blnkApiKey }) },
      ],
      exports: [APP_CONFIG, CLOCK, LEDGER],
    };
  }
}
