import { z } from 'zod';

const schema = z.object({
  SERVICE_NAME: z.string().min(1),
  APP_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().default(3000),
  LOG_LEVEL: z.string().default('info'),
  DATABASE_URL: z.string().min(1),
  MIGRATIONS_DATABASE_URL: z.string().optional(),
  BLNK_URL: z.string().url(),
  BLNK_API_KEY: z.string().min(1),
  BLNK_LEDGER_NAME: z.string().default('switch-positions'),
  KEYCLOAK_ISSUER: z.string().url(),
  KEYCLOAK_INTERNAL_URL: z.string().url(),
  KEYCLOAK_REALM: z.string().default('switch'),
  KEYCLOAK_AUDIENCE: z.string().default('switch-api'),
  SWITCH_KEY_PATH: z.string().default('/keys/switch.private.jwk.json'),
  UNLEASH_URL: z.string().optional(),
  UNLEASH_TOKEN: z.string().optional(),
  FLAGS_STATIC: z.string().optional(),
  CYCLE_CLOSE_CRON: z.string().default('0 11,17 * * *'),
  INTROSPECTION_CACHE_MS: z.coerce.number().int().default(5000),
  SIGNATURE_WINDOW_SEC: z.coerce.number().int().default(60),
  USDC_XOF_RATE: z.coerce.number().positive().default(600),
});

export type AppConfig = {
  serviceName: string;
  appEnv: 'development' | 'production' | 'test';
  port: number;
  logLevel: string;
  databaseUrl: string;
  migrationsDatabaseUrl: string;
  blnkUrl: string;
  blnkApiKey: string;
  blnkLedgerName: string;
  keycloakIssuer: string;
  keycloakInternalUrl: string;
  keycloakRealm: string;
  keycloakAudience: string;
  switchKeyPath: string;
  unleashUrl?: string;
  unleashToken?: string;
  flagsStatic?: string;
  cycleCloseCron: string;
  introspectionCacheMs: number;
  signatureWindowSec: number;
  usdcXofRate: number;
};

export const APP_CONFIG = Symbol('APP_CONFIG');

/**
 * Lit et vérifie la configuration. Si elle est fausse, le processus s'arrête au
 * démarrage au lieu de mal fonctionner.
 */
export function loadConfig(
  env: Record<string, string | undefined> = process.env,
): AppConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid configuration: ${fields}`);
  }
  const e = parsed.data;
  return {
    serviceName: e.SERVICE_NAME,
    appEnv: e.APP_ENV,
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    databaseUrl: e.DATABASE_URL,
    migrationsDatabaseUrl: e.MIGRATIONS_DATABASE_URL ?? e.DATABASE_URL,
    blnkUrl: e.BLNK_URL,
    blnkApiKey: e.BLNK_API_KEY,
    blnkLedgerName: e.BLNK_LEDGER_NAME,
    keycloakIssuer: e.KEYCLOAK_ISSUER,
    keycloakInternalUrl: e.KEYCLOAK_INTERNAL_URL,
    keycloakRealm: e.KEYCLOAK_REALM,
    keycloakAudience: e.KEYCLOAK_AUDIENCE,
    switchKeyPath: e.SWITCH_KEY_PATH,
    unleashUrl: e.UNLEASH_URL,
    unleashToken: e.UNLEASH_TOKEN,
    flagsStatic: e.FLAGS_STATIC,
    cycleCloseCron: e.CYCLE_CLOSE_CRON,
    introspectionCacheMs: e.INTROSPECTION_CACHE_MS,
    signatureWindowSec: e.SIGNATURE_WINDOW_SEC,
    usdcXofRate: e.USDC_XOF_RATE,
  };
}
