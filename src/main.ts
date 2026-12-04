import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FileConfigStore } from './config/store.ts';
import { buildServer } from './http/server.ts';
import { LogRing } from './log/ring.ts';
import { Bridge } from './runtime/bridge.ts';
import { VERSION } from './version.ts';
import { WabenwattClient } from './wabenwatt/client.ts';

const dataDir = resolve(process.env['WABENWATT_BRIDGE_DATA'] ?? '/data');
const port = Number(process.env['PORT'] ?? 8099);
const host = process.env['HOST'] ?? '0.0.0.0';
const webRoot = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', 'dist', 'web');

const logs = new LogRing();
const bridge = new Bridge(
  new FileConfigStore(dataDir),
  (config) => new WabenwattClient({ reportUrl: config.wabenwatt.reportUrl, apiUrl: config.wabenwatt.apiUrl }),
  logs.log,
);

await bridge.start();
const app = await buildServer({ bridge, logs, webRoot });
await app.listen({ port, host });
logs.log({ level: 'info', event: 'started', details: { version: VERSION, port, data: join(dataDir, 'config.json') } });

const shutdown = async () => {
  await app.close();
  await bridge.stop();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
