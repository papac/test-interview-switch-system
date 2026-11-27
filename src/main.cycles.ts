import { createApp } from './bootstrap';

/**
 * Processus switch-cycles : relance les paiements restés en attente et clôture
 * les cycles à heure fixe. Pas d'API publique.
 */
async function main(): Promise<void> {
  const { app, config } = await createApp('cycles');
  await app.listen(config.port, '0.0.0.0');
}

main().catch((e) => {
  const err = e as Error;
  console.error(
    JSON.stringify({
      level: 'fatal',
      msg: 'cycles.start_failed',
      err: err?.message || String(e),
      stack: err?.stack,
    }),
  );
  process.exit(1);
});
