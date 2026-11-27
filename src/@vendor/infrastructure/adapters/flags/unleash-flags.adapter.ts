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
 * Feature flags lus dans Unleash. L'environnement (development ou production)
 * dépend du jeton client utilisé. Le ciblage par participant passe par
 * `userId`, qui vaut le code du participant. Les flags sont relus toutes les 5
 * s. Si Unleash ne répond pas, on garde la dernière configuration connue ; sans
 * configuration, tout est désactivé.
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
