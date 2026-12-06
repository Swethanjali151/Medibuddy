import { getRuntimeConfig } from './config.js';
import { startServer } from './app.js';

const config = getRuntimeConfig();
let serverInstance = null;

async function shutdown(signal) {
  console.log(`[MediBuddy] Received ${signal}, shutting down gracefully...`);
  try {
    await serverInstance?.stop();
    process.exit(0);
  } catch (err) {
    console.error('[MediBuddy] Error during shutdown:', err);
    process.exit(1);
  }
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

startServer(config)
  .then((started) => {
    serverInstance = started;
    const { baseUrl, listenHost, port, emailService, dbMeta } = started;
    console.log(`[MediBuddy] Server listening on ${listenHost}:${port} (${baseUrl})`);
    console.log(`[MediBuddy] Database: ${dbMeta.driver} -> ${dbMeta.target}`);
    console.log(`[MediBuddy] Email delivery mode: ${emailService.getMode()}`);
    console.log(`[MediBuddy] Webhook endpoint: POST ${baseUrl}/api/webhook/call-outcome`);
  })
  .catch((err) => {
    console.error('[MediBuddy] Failed to start server:', err);
    process.exit(1);
  });
