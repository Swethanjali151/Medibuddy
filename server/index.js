import { getRuntimeConfig } from './config.js';
import { startServer } from './app.js';

const config = getRuntimeConfig();

startServer(config)
  .then(({ baseUrl, emailService }) => {
    console.log(`[MediBuddy] Server running at ${baseUrl}`);
    console.log(`[MediBuddy] Email delivery mode: ${emailService.getMode()}`);
    console.log(`[MediBuddy] Webhook endpoint: POST ${baseUrl}/api/webhook/call-outcome`);
  })
  .catch((err) => {
    console.error('[MediBuddy] Failed to start server:', err);
    process.exit(1);
  });
