import type { LoggerOptions } from 'pino';
import { currentContext } from '@vendor/infrastructure/adapters/logger/context';

/**
 * Champs jamais écrits dans les logs : jetons, secrets et assertions client,
 * signatures, données personnelles. Les objets payer et payee sont masqués en entier :
 * aucun nom, téléphone ou compte n'arrive dans Loki.
 */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers["x-switch-signature"]',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'headers.authorization',
  'authorization',
  'payer',
  'payee',
  '*.payer',
  '*.payee',
  '*.*.payer',
  '*.*.payee',
  'access_token',
  'client_assertion',
  '*.access_token',
  '*.client_assertion',
  'clientSecret',
  'client_secret',
  'accessToken',
  '*.clientSecret',
  '*.client_secret',
  '*.accessToken',
];

export function maskPii(value: string): string {
  if (value.length <= 2) return '*'.repeat(value.length);
  return '*'.repeat(value.length - 2) + value.slice(-2);
}

export function buildLoggerOptions(cfg: {
  serviceName: string;
  appEnv: string;
  level?: string;
}): LoggerOptions {
  return {
    level: cfg.level ?? 'info',
    base: { service: cfg.serviceName, env: cfg.appEnv },
    timestamp: () => `,"ts":"${new Date().toISOString()}"`,
    messageKey: 'msg',
    formatters: { level: (label) => ({ level: label }) },
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
    mixin: () => currentContext(),
  };
}
