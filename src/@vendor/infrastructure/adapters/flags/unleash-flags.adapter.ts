import { Logger } from '@nestjs/common';
import { Unleash } from 'unleash-client';
import { FeatureFlags, FlagName } from '@vendor/domain/ports';

export type UnleashOptions = {
  url: string;
  token: string;
  appName: string;
  refreshIntervalMs?: number;
};

/**
 * Feature flags Unleash (design §10) : l'environnement est porté par le jeton client (development / production),
 * le ciblage par participant par une contrainte sur `userId` (= code participant).
 * Rafraîchissement toutes les 5 s ; Unleash injoignable → dernière configuration connue, sinon tout désactivé.
 */
export class UnleashFlagsAdapter implements FeatureFlags {
  private readonly logger = new Logger('flags');
  private readonly client: Unleash;
  private lastError = 0;

  constructor(opts: UnleashOptions) {
    this.client = new Unleash({
      url: opts.url,
      appName: opts.appName,
      customHeaders: { Authorization: opts.token },
      refreshInterval: opts.refreshIntervalMs ?? 5_000,
      metricsInterval: 60_000,
      bootstrap: { data: [] },
      timeout: 2_000,
    });
    this.client.on('error', (e: Error) => {
      if (Date.now() - this.lastError > 60_000)
        this.logger.warn({ err: e.message }, 'flags.unleash_unavailable');
      this.lastError = Date.now();
    });
    this.client.on('changed', () => this.logger.log('flags.updated'));
  }

  isEnabled(flag: FlagName, ctx: { participantCode: string }): boolean {
    return this.client.isEnabled(
      flag,
      {
        userId: ctx.participantCode,
        properties: { participantId: ctx.participantCode },
      },
      false,
    );
  }

  destroy(): void {
    this.client.destroy();
  }
}
