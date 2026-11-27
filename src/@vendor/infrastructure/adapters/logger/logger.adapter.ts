import { Logger } from '@nestjs/common';
import { LoggerPort } from '@vendor/domain/ports';
import { setLogField } from './context';

/**
 * Branche le logger du cœur applicatif sur le logger Nest (pino). Les champs de
 * corrélation sont gardés dans le contexte asynchrone.
 */
export class NestLoggerAdapter implements LoggerPort {
  private readonly logger = new Logger('app');

  info(msg: string, fields: Record<string, unknown> = {}): void {
    this.logger.log(fields, msg);
  }

  warn(msg: string, fields: Record<string, unknown> = {}): void {
    this.logger.warn(fields, msg);
  }

  bindContext(fields: {
    payment_ref?: string;
    cycle?: string;
    participant?: string;
  }): void {
    for (const [k, v] of Object.entries(fields))
      if (v !== undefined)
        setLogField(k as 'payment_ref' | 'cycle' | 'participant', v);
  }
}
