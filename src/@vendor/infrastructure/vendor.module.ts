import { DynamicModule, Global, Module } from '@nestjs/common';
import { CLOCK, SystemClock } from '@vendor/domain';
import { FEATURE_FLAGS, LEDGER, LOGGER } from '@vendor/domain/ports';
import { StaticFlagsAdapter } from '@vendor/infrastructure/adapters/flags/static-flags.adapter';
import { UnleashFlagsAdapter } from '@vendor/infrastructure/adapters/flags/unleash-flags.adapter';
import { NestLoggerAdapter } from '@vendor/infrastructure/adapters/logger/logger.adapter';
import { APP_CONFIG, AppConfig } from '@vendor/infrastructure/config/config';
import {
  loadSwitchKey,
  SWITCH_KEY,
} from '@vendor/infrastructure/crypto/switch-keys';
import { BlnkLedgerAdapter } from '@vendor/infrastructure/adapters/ledger/blnk-ledger.adapter';

/**
 * Services communs à toutes les fonctionnalités : configuration, horloge,
 * ledger et clé du switch.
 */
@Global()
@Module({})
export class SharedInfrastructureModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: SharedInfrastructureModule,
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: CLOCK, useClass: SystemClock },
        {
          provide: LEDGER,
          useFactory: () =>
            new BlnkLedgerAdapter({
              baseUrl: config.blnkUrl,
              apiKey: config.blnkApiKey,
            }),
        },
        {
          provide: SWITCH_KEY,
          useFactory: () => loadSwitchKey(config.switchKeyPath),
        },
        { provide: LOGGER, useClass: NestLoggerAdapter },
        {
          provide: FEATURE_FLAGS,
          useFactory: () =>
            config.unleashUrl && config.unleashToken
              ? new UnleashFlagsAdapter({
                  url: config.unleashUrl,
                  token: config.unleashToken,
                  appName: config.serviceName,
                })
              : new StaticFlagsAdapter(config.flagsStatic),
        },
      ],
      exports: [APP_CONFIG, CLOCK, LEDGER, SWITCH_KEY, LOGGER, FEATURE_FLAGS],
    };
  }
}
