import { createApp } from './bootstrap';

/** Processus switch-notifier : livre l'outbox par webhooks signés (pas d'API publique, santé sur PORT). */
async function main(): Promise<void> {
  const { app, config } = await createApp('notifier');
  await app.listen(config.port, '0.0.0.0');
}

main().catch((e) => {
  const err = e as Error;
  console.error(
    JSON.stringify({
      level: 'fatal',
      msg: 'notifier.start_failed',
      err: err?.message || String(e),
      stack: err?.stack,
    }),
  );
  process.exit(1);
});
