import { createApp } from './bootstrap';
import { StartupService } from './startup.service';

async function main(): Promise<void> {
  const { app, config } = await createApp('api');
  await app.get(StartupService).bootstrapApi();
  await app.listen(config.port, '0.0.0.0');
}

main().catch((e) => {
  console.error(JSON.stringify({ level: 'fatal', msg: 'api.start_failed', err: (e as Error).message }));
  process.exit(1);
});
