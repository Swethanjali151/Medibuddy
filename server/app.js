import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { ALLOWED_ISSUES, ALLOWED_SERVICES } from './config.js';
import { initializeDatabase } from './dbFactory.js';
import { createEmailService } from './emailService.js';
import { buildCsvString, buildSanitizedN8nWorkflowJson, buildWorkbookBuffer } from './exportService.js';
import { askCloudOrFallbackDoctor, getCloudAiStatus } from './clinicalFallback.js';
import { createOllamaService } from './ollamaService.js';
import { processWebhookRequest } from './routerEngine.js';
import { EXPECTED_SAMPLE_SUMMARY, SAMPLE_CALL_OUTCOMES } from './sampleData.js';
import {
  buildCaseStudy1Markdown,
  buildImplementationNoteMarkdown,
  buildSubmissionChecklistMarkdown,
} from './submissionDocs.js';
import { formatIstIsoTimestamp } from './validator.js';

/**
 * Create the Express application with injected config/dependencies for clean testing and runtime use.
 */
export function createApp({ config, db, emailService, ollamaService, getBaseUrl }) {
  const activeOllama = ollamaService || createOllamaService(config);
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));

  async function dispatchInternalWebhook({ payload, secretToSend, simulateFailure = false }) {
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
      return { statusCode: response.status, body: await response.json() };
    }

    return processWebhookRequest({
      headers: { 'x-webhook-secret': secretToSend },
      body: payload,
      config,
      db,
      emailService,
      testOptions: { simulateFailure: Boolean(simulateFailure) },
    });
  }

  // Catch malformed JSON bodies cleanly instead of falling back to HTML error responses
  app.use((err, _req, res, next) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      Promise.resolve(db.recordRejection(400, 'Malformed JSON request body', err.body || '')).catch(() => {});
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

  // Safe health & metadata (never exposes WEBHOOK_SECRET, SMTP, or MySQL passwords)
  app.get('/api/health', (_req, res) => {
    const dbMeta = db.getMeta?.() || { driver: 'sqlite', target: config.dbPath };
    res.json({
      ok: true,
      service: 'MediBuddy Voice AI Post-Call Router',
      emailMode: emailService.getMode(),
      testRecipientEmail: config.testRecipientEmail,
      authConfigured: Boolean(config.webhookSecret),
      ollamaModel: config.ollamaModel,
      dbDriver: dbMeta.driver,
      dbTarget: dbMeta.target,
      allowedIssues: ALLOWED_ISSUES,
      allowedServices: ALLOWED_SERVICES,
    });
  });

  // Standard cloud platform / Kubernetes health probe
  app.get('/healthz', (_req, res) => {
    const dbMeta = db.getMeta?.() || { driver: 'sqlite', target: config.dbPath };
    res.json({
      ok: true,
      status: 'healthy',
      driver: dbMeta.driver,
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  // Ollama AI Doctor Voice Bot routes (with Cloud LLM & Built-in Clinical Triage fallback)
  app.get('/api/doctor-bot/status', async (_req, res) => {
    const status = await activeOllama.getStatus();
    if (status.connected) {
      return res.status(200).json({
        ...status,
        engine: 'ollama',
        providerLabel: 'Ollama LLM Engine',
        fallbackAvailable: true,
      });
    }

    const cloud = getCloudAiStatus(config);
    if (cloud.configured) {
      return res.status(200).json({
        ok: true,
        connected: true,
        engine: 'cloud-llm',
        providerLabel: cloud.label,
        baseUrl: status.baseUrl,
        defaultModel: cloud.model,
        models: [
          {
            name: cloud.model,
            sizeMb: null,
            family: cloud.provider,
            parameterSize: 'Cloud API',
          },
        ],
        fallbackAvailable: true,
      });
    }

    return res.status(200).json({
      ok: true,
      connected: false,
      fallbackAvailable: true,
      engine: 'clinical-fallback',
      providerLabel: cloud.label,
      baseUrl: status.baseUrl,
      defaultModel: cloud.model,
      models: [
        {
          name: cloud.model,
          sizeMb: null,
          family: 'clinical-triage',
          parameterSize: 'Built-in',
        },
      ],
      ollamaOfflineReason: status.error,
    });
  });

  app.get('/api/doctor-bot/history', async (req, res) => {
    const rows = (await db.getDoctorConsultations?.(req.query.limit)) || [];
    res.json({ ok: true, consultations: rows });
  });

  app.post('/api/doctor-bot/chat', async (req, res) => {
    const body = req.body || {};
    let result = await activeOllama.askDoctor(body);
    if (result.statusCode === 502 || result.statusCode === 503) {
      result = await askCloudOrFallbackDoctor({
        message: body.message,
        history: body.history,
        serviceHint: body.serviceHint,
        config,
      });
    }
    if (result.statusCode === 200 && result.body?.ok && db.insertDoctorConsultation) {
      await db.insertDoctorConsultation({
        customer_number: typeof body.customer_number === 'string' && body.customer_number.trim() ? body.customer_number.trim() : 'VOICE-PT-1001',
        model_used: result.body.model,
        patient_message: String(body.message || '').trim(),
        doctor_reply: result.body.reply,
        spoken_text: result.body.spokenText,
        urgency: result.body.urgency,
        red_flags: result.body.redFlags,
        suggested_issue: result.body.suggestedRoute?.issue,
        suggested_service: result.body.suggestedRoute?.service,
        latency_ms: result.body.latencyMs,
      });
    }
    return res.status(result.statusCode).json(result.body);
  });

  app.post('/api/doctor-bot/complete-call', async (req, res) => {
    const { customer_number, issue, service, timestamp } = req.body || {};
    const payload = {
      customer_number,
      issue,
      service,
      timestamp: typeof timestamp === 'string' && timestamp.trim() ? timestamp.trim() : formatIstIsoTimestamp(new Date()),
    };
    const out = await dispatchInternalWebhook({
      payload,
      secretToSend: config.webhookSecret,
    });
    return res.status(out.statusCode).json(out.body);
  });

  app.get('/api/state', async (_req, res) => {
    const state = await db.getState();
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
      await db.resetAll();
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

    const state = await db.getState();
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
    const out = await dispatchInternalWebhook({
      payload,
      secretToSend,
      simulateFailure,
    });
    return res.status(out.statusCode).json(out.body);
  });

  app.post('/api/simulator/reset', async (_req, res) => {
    await db.resetAll();
    res.json({ ok: true, state: await db.getState() });
  });

  // Export 2-tab Excel workbook ready for Google Sheets import
  app.get('/api/export/xlsx', async (_req, res) => {
    const buffer = await buildWorkbookBuffer(await db.getState());
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', 'attachment; filename="MediBuddy_Voice_AI_Logs.xlsx"');
    res.send(buffer);
  });

  // Export CSV per sub-sheet
  app.get('/api/export/csv/:sheet', async (req, res) => {
    const sheet = req.params.sheet;
    if (sheet !== 'fcr' && sheet !== 'non-fcr') {
      return res.status(400).json({ ok: false, error: 'sheet must be fcr or non-fcr' });
    }
    const csv = buildCsvString(await db.getState(), sheet);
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
  const clientIndexHtml = path.join(clientDistDir, 'index.html');
  if (fs.existsSync(clientIndexHtml)) {
    app.use(express.static(clientDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      return res.sendFile(clientIndexHtml);
    });
  } else {
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      return res.status(503).json({
        ok: false,
        error: 'Frontend build (client/dist) not found. Run "npm run build" before starting the server.',
      });
    });
  }

  return app;
}

/**
 * Convenience helper to start an HTTP server with full wiring.
 */
export async function startServer(config, deps = {}) {
  const db = deps.db || (await initializeDatabase(config));
  const emailService = createEmailService(config);
  const ollamaService = deps.ollamaService || createOllamaService(config);
  let activeBaseUrl = '';

  const app = createApp({
    config,
    db,
    emailService,
    ollamaService,
    getBaseUrl: () => activeBaseUrl,
  });

  const listenHost = config.host || '127.0.0.1';
  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(config.port, listenHost, () => resolve(instance));
    instance.on('error', reject);
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : config.port;
  const connectHost = listenHost === '0.0.0.0' || listenHost === '::' ? '127.0.0.1' : listenHost;
  activeBaseUrl = `http://${connectHost}:${actualPort}`;

  if (!deps.ollamaService && config.nodeEnv !== 'test') {
    void ollamaService.warmUp?.();
  }

  return {
    app,
    server,
    db,
    dbMeta: db.getMeta?.() || { driver: 'sqlite', target: config.dbPath },
    emailService,
    listenHost,
    port: actualPort,
    baseUrl: activeBaseUrl,
    async stop() {
      server.closeAllConnections?.();
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
      await db.close();
    },
  };
}
