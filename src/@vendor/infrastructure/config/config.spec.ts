import { loadConfig } from '@vendor/infrastructure/config/config';

const PLACEHOLDER = 'placeholder-not-a-secret';

describe('loadConfig', () => {
  const minimal = {
    SERVICE_NAME: 'switch-api',
    DATABASE_URL: 'postgres://switch_app:x@postgres:5432/switch',
    BLNK_URL: 'http://blnk-server:5001',
    BLNK_API_KEY: PLACEHOLDER,
    KEYCLOAK_ISSUER: 'http://localhost:18080/realms/switch',
    KEYCLOAK_INTERNAL_URL: 'http://keycloak:8080',
  };

  it('applies the documented defaults', () => {
    const c = loadConfig(minimal);
    expect(c).toMatchObject({
      appEnv: 'development',
      introspectionCacheMs: 5000,
      signatureWindowSec: 60,
      cycleCloseCron: '0 11,17 * * *',
      usdcXofRate: 600,
    });
  });

  it('refuses to start without a required variable', () => {
    const { BLNK_URL, ...missing } = minimal;
    expect(() => loadConfig(missing)).toThrow(/BLNK_URL/);
  });
});
