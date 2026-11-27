import { createApp } from './bootstrap';

/** Processus switch-cycles : récupération des paiements en attente et clôtures planifiées (pas d'API publique). */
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
