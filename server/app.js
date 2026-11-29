import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { ALLOWED_ISSUES, ALLOWED_SERVICES } from './config.js';
import { createDatabase } from './db.js';
import { createEmailService } from './emailService.js';
import { buildCsvString, buildSanitizedN8nWorkflowJson, buildWorkbookBuffer } from './exportService.js';
import { processWebhookRequest } from './routerEngine.js';
import { EXPECTED_SAMPLE_SUMMARY, SAMPLE_CALL_OUTCOMES } from './sampleData.js';
import {
  buildCaseStudy1Markdown,
  buildImplementationNoteMarkdown,
  buildSubmissionChecklistMarkdown,
} from './submissionDocs.js';

/**
 * Create the Express application with injected config/dependencies for clean testing and runtime use.
 */
export function createApp({ config, db, emailService, getBaseUrl }) {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  // Catch malformed JSON bodies cleanly instead of falling back to HTML error responses
  app.use((err, _req, res, next) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      db.recordRejection(400, 'Malformed JSON request body', err.body || '');
      return res.status(400).json({ ok: false, error: 'Malformed JSON request body' });
    }
    return next(err);
  });

  // Primary Voice AI Post-Call Routing Webhook (enforces x-webhook-secret)
  app.post('/api/webhook/call-outcome', async (req, res) => {
    const result = await processWebhookRequest({
      headers: req.headers,
      body: req.body,
      config,
      db,
      emailService,
    });
    return res.status(result.statusCode).json(result.body);
  });

  // Safe health & metadata (never exposes WEBHOOK_SECRET or SMTP credentials)
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'MediBuddy Voice AI Post-Call Router',
      emailMode: emailService.getMode(),
      testRecipientEmail: config.testRecipientEmail,
      authConfigured: Boolean(config.webhookSecret),
      allowedIssues: ALLOWED_ISSUES,
      allowedServices: ALLOWED_SERVICES,
    });
  });

  app.get('/api/state', (_req, res) => {
    const state = db.getState();
    res.json({
      ...state,
      sampleOutcomes: SAMPLE_CALL_OUTCOMES,
      expectedSummary: EXPECTED_SAMPLE_SUMMARY,
    });
  });

  // Simulator: fire all 12 assignment payloads concurrently through the real HTTP webhook or engine
  app.post('/api/simulator/run-batch', async (req, res) => {
    const resetFirst = req.body?.resetFirst !== false;
    if (resetFirst) {
      db.resetAll();
    }

    const baseUrl = getBaseUrl?.();
    const startedAt = Date.now();

    const results = await Promise.all(
      SAMPLE_CALL_OUTCOMES.map(async (item) => {
        const t0 = Date.now();
        if (baseUrl) {
          const response = await fetch(`${baseUrl}/api/webhook/call-outcome`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-webhook-secret': config.webhookSecret,
            },
            body: JSON.stringify(item.payload),
          });
          const json = await response.json();
          return {
            label: item.label,
            note: item.note,
            statusCode: response.status,
            durationMs: Date.now() - t0,
            response: json,
          };
        }

        const out = await processWebhookRequest({
          headers: { 'x-webhook-secret': config.webhookSecret },
          body: item.payload,
          config,
          db,
          emailService,
        });
        return {
          label: item.label,
          note: item.note,
          statusCode: out.statusCode,
          durationMs: Date.now() - t0,
          response: out.body,
        };
      }),
    );

    const state = db.getState();
    res.json({
      ok: true,
      elapsedMs: Date.now() - startedAt,
      results,
      summary: state.stats,
      expected: EXPECTED_SAMPLE_SUMMARY,
    });
  });

  // Simulator: send a single request (using valid configured secret OR testing explicit invalid secret)
  app.post('/api/simulator/send', async (req, res) => {
    const { payload, useValidSecret = true, customSecret = '', simulateFailure = false } = req.body || {};
    const secretToSend = useValidSecret ? config.webhookSecret : customSecret;
    const baseUrl = getBaseUrl?.();

    if (baseUrl && !simulateFailure) {
      const response = await fetch(`${baseUrl}/api/webhook/call-outcome`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-webhook-secret': secretToSend,
        },
        body: JSON.stringify(payload),
      });
      const json = await response.json();
      return res.status(response.status).json(json);
    }

    const out = await processWebhookRequest({
      headers: { 'x-webhook-secret': secretToSend },
      body: payload,
      config,
      db,
      emailService,
      testOptions: { simulateFailure: Boolean(simulateFailure) },
    });
    return res.status(out.statusCode).json(out.body);
  });

  app.post('/api/simulator/reset', (_req, res) => {
    db.resetAll();
    res.json({ ok: true, state: db.getState() });
  });

  // Export 2-tab Excel workbook ready for Google Sheets import
  app.get('/api/export/xlsx', async (_req, res) => {
    const buffer = await buildWorkbookBuffer(db.getState());
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', 'attachment; filename="MediBuddy_Voice_AI_Logs.xlsx"');
    res.send(buffer);
  });

  // Export CSV per sub-sheet
  app.get('/api/export/csv/:sheet', (req, res) => {
    const sheet = req.params.sheet;
    if (sheet !== 'fcr' && sheet !== 'non-fcr') {
      return res.status(400).json({ ok: false, error: 'sheet must be fcr or non-fcr' });
    }
    const csv = buildCsvString(db.getState(), sheet);
    const filename = sheet === 'fcr' ? 'FCR_Requests.csv' : 'Non_FCR_Requests.csv';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(csv);
  });

  // Export sanitized n8n workflow JSON (zero secrets)
  app.get('/api/export/n8n', (_req, res) => {
    const workflow = buildSanitizedN8nWorkflowJson();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="medibuddy-voice-ai-routing.n8n.json"',
    );
    res.send(JSON.stringify(workflow, null, 2));
  });

  // Export submission documents
  app.get('/api/export/doc/:name', (req, res) => {
    const name = req.params.name;
    const docs = {
      'implementation-note': {
        filename: 'implementation-note.md',
        content: buildImplementationNoteMarkdown(),
      },
      'case-study-1': {
        filename: 'case-study-1-control-tower.md',
        content: buildCaseStudy1Markdown(),
      },
      checklist: {
        filename: 'SUBMISSION_CHECKLIST.md',
        content: buildSubmissionChecklistMarkdown(),
      },
    };
    const match = docs[name];
    if (!match) {
      return res.status(404).json({ ok: false, error: 'Unknown submission document' });
    }
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${match.filename}"`);
    return res.send(match.content);
  });

  // Clean JSON 404 for unknown /api/* routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ ok: false, error: 'API endpoint not found' });
  });

  // Serve built React SPA when client/dist exists
  const clientDistDir = path.resolve(process.cwd(), 'client', 'dist');
  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      return res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  return app;
}

/**
 * Convenience helper to start an HTTP server with full wiring.
 */
export async function startServer(config) {
  const db = createDatabase(config.dbPath);
  const emailService = createEmailService(config);
  let activeBaseUrl = '';

  const app = createApp({
    config,
    db,
    emailService,
    getBaseUrl: () => activeBaseUrl,
  });

  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(config.port, '127.0.0.1', () => resolve(instance));
    instance.on('error', reject);
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : config.port;
  activeBaseUrl = `http://127.0.0.1:${actualPort}`;

  return {
    app,
    server,
    db,
    emailService,
    port: actualPort,
    baseUrl: activeBaseUrl,
    async stop() {
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
      db.close();
    },
  };
}
