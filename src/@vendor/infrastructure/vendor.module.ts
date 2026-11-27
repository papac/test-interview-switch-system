import { DynamicModule, Global, Module } from '@nestjs/common';
import { CLOCK, SystemClock } from '@vendor/domain';
import { LEDGER } from '@vendor/domain/ports';
import { APP_CONFIG, AppConfig } from '@vendor/infrastructure/config/config';
import { loadSwitchKey, SWITCH_KEY } from '@vendor/infrastructure/crypto/switch-keys';
import { BlnkLedgerAdapter } from '@vendor/infrastructure/adapters/ledger/blnk-ledger.adapter';

/** Adaptateurs partagés par toutes les fonctionnalités : configuration, horloge, ledger, clé du switch. */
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
        { provide: SWITCH_KEY, useFactory: () => loadSwitchKey(config.switchKeyPath) },
      ],
      exports: [APP_CONFIG, CLOCK, LEDGER, SWITCH_KEY],
    };
  }
}
