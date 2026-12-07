import assert from 'node:assert/strict';
import test from 'node:test';
import { startServer } from '../server/app.js';
import { getRuntimeConfig } from '../server/config.js';
import {
  buildPatientPromptContent,
  createOllamaService,
  detectRedFlags,
  isEmbeddingModel,
  sanitizeDoctorReply,
  suggestPostCallRoute,
} from '../server/ollamaService.js';

function createTestConfig() {
  return {
    ...getRuntimeConfig({ NODE_ENV: 'test' }),
    port: 0,
    webhookSecret: 'doctor-bot-test-secret',
    emailMode: 'simulator',
    testRecipientEmail: 'doctor-test@medibuddy-demo.local',
    dbPath: ':memory:',
    ollamaBaseUrl: 'http://127.0.0.1:11434',
    ollamaModel: 'gemma3:1b',
  };
}

test('isEmbeddingModel detects embedding models and filters them from chat models', async () => {
  assert.equal(isEmbeddingModel('mxbai-embed-large:latest'), true);
  assert.equal(isEmbeddingModel('nomic-embed-text'), true);
  assert.equal(isEmbeddingModel('gemma3:1b'), false);
  assert.equal(isEmbeddingModel('deepseek-r1:1.5b'), false);

  const mockFetch = async () => ({
    ok: true,
    json: async () => ({
      models: [
        { name: 'mxbai-embed-large:latest', size: 669 * 1024 * 1024 },
        { name: 'deepseek-r1:1.5b', size: 1100 * 1024 * 1024 },
        { name: 'gemma3:1b', size: 815 * 1024 * 1024 },
      ],
    }),
  });

  const svc = createOllamaService(createTestConfig(), mockFetch);
  const status = await svc.getStatus();
  assert.equal(status.connected, true);
  assert.equal(status.defaultModel, 'gemma3:1b');
  assert.deepEqual(
    status.models.map((m) => m.name),
    ['gemma3:1b', 'deepseek-r1:1.5b'],
  );
  assert.deepEqual(status.excludedEmbeddingModels, ['mxbai-embed-large:latest']);
});

test('sanitizeDoctorReply strips <think> blocks and markdown formatting for smooth speech', () => {
  const raw = `<think>Check differential diagnosis for pharyngitis vs viral URI.</think>
### Recommended Care
**Stay hydrated** and rest your voice.
- Gargle with warm salt water twice daily.
- Seek urgent care if you develop high fever or trouble swallowing.`;

  const { reply, spokenText } = sanitizeDoctorReply(raw);
  assert.equal(reply.includes('<think>'), false);
  assert.equal(reply.includes('**'), false);
  assert.equal(reply.includes('###'), false);
  assert.ok(reply.includes('Stay hydrated'));
  assert.equal(spokenText.includes('\n'), false);
  assert.equal(spokenText.includes('- '), false);
});

test('detectRedFlags and suggestPostCallRoute identify emergency symptoms and MediBuddy routes', () => {
  const flags = detectRedFlags('I have severe chest pain and shortness of breath since 20 minutes');
  assert.ok(flags.includes('Chest pain or pressure'));
  assert.ok(flags.includes('Severe breathing difficulty'));

  const typoEmergency = detectRedFlags('breathless and chest ache');
  assert.ok(typoEmergency.includes('Chest pain or pressure'));
  assert.ok(typoEmergency.includes('Severe breathing difficulty'));

  const singleWordPrompt = buildPatientPromptContent('fever', []);
  assert.ok(singleWordPrompt.includes('PATIENT BRIEF QUERY'));
  assert.ok(singleWordPrompt.includes('practical medical solution'));

  const typoPrompt = buildPatientPromptContent('i hae fevr', []);
  assert.ok(typoPrompt.includes('have fever'));

  const emergencyRoute = suggestPostCallRoute({
    message: 'I have chest pain right now',
    redFlags: flags,
  });
  assert.equal(emergencyRoute.issue, 'HUMAN_AGENT_REQUEST');
  assert.equal(emergencyRoute.route, 'Non-FCR');

  const labRoute = suggestPostCallRoute({
    message: 'Please change my diagnostic centre for my thyroid blood test',
    redFlags: [],
  });
  assert.equal(labRoute.service, 'LAB_TESTS');
  assert.equal(labRoute.issue, 'DIAGNOSTIC_CENTRE_CHANGE');
  assert.equal(labRoute.route, 'Non-FCR');
});

test('askDoctor validates input, blocks embedding models, and gracefully reports offline Ollama', async () => {
  const offlineFetch = async () => {
    throw new Error('ECONNREFUSED');
  };
  const svc = createOllamaService(createTestConfig(), offlineFetch);

  const emptyRes = await svc.askDoctor({ message: '   ' });
  assert.equal(emptyRes.statusCode, 400);

  const embedRes = await svc.askDoctor({ message: 'What causes fever?', model: 'mxbai-embed-large:latest' });
  assert.equal(embedRes.statusCode, 400);

  const offlineRes = await svc.askDoctor({ message: 'I have a fever' });
  assert.equal(offlineRes.statusCode, 503);
  assert.equal(offlineRes.body.ok, false);
});

test('Full HTTP flow: Doctor Voice Bot advises patient, strips reasoning, and routes finished call to Non_FCR_Requests + Inbox', async () => {
  const config = createTestConfig();
  let capturedPrompt = '';

  const mockFetch = async (url, init) => {
    if (String(url).endsWith('/api/tags')) {
      return {
        ok: true,
        json: async () => ({ models: [{ name: 'gemma3:1b', size: 815 * 1024 * 1024 }] }),
      };
    }
    const body = JSON.parse(init.body);
    capturedPrompt = JSON.stringify(body.messages);
    return {
      ok: true,
      json: async () => ({
        model: body.model,
        message: {
          content:
            '<think>Evaluate urgent chest symptoms.</think>**Please seek immediate emergency care** by calling 108 or 112 right now, as chest tightness with sweating requires urgent ECG evaluation.',
        },
      }),
    };
  };

  const mockOllama = createOllamaService(config, mockFetch);
  const srv = await startServer(config, { ollamaService: mockOllama });

  try {
    const statusRes = await fetch(`${srv.baseUrl}/api/doctor-bot/status`);
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.connected, true);

    const chatRes = await fetch(`${srv.baseUrl}/api/doctor-bot/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'I have chest pain and sweating right now',
        model: 'gemma3:1b',
      }),
    });
    assert.equal(chatRes.status, 200);
    const chatJson = await chatRes.json();
    assert.equal(chatJson.ok, true);
    assert.equal(chatJson.urgency, 'EMERGENCY');
    assert.ok(chatJson.redFlags.length >= 1);
    assert.equal(chatJson.reply.includes('<think>'), false);
    assert.equal(chatJson.spokenText.includes('**'), false);
    assert.equal(chatJson.suggestedRoute.issue, 'HUMAN_AGENT_REQUEST');
    assert.ok(capturedPrompt.includes('Dr. MediBuddy AI'));

    // Route the completed consultation through the authenticated post-call webhook
    const completeRes = await fetch(`${srv.baseUrl}/api/doctor-bot/complete-call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer_number: 'VOICE-PT-9901',
        issue: chatJson.suggestedRoute.issue,
        service: chatJson.suggestedRoute.service,
        timestamp: '2026-10-25T11:30:00+05:30',
      }),
    });
    assert.equal(completeRes.status, 200);
    const completeJson = await completeRes.json();
    assert.equal(completeJson.route, 'Non-FCR');
    assert.equal(completeJson.emailStatus, 'SENT');

    const state = srv.db.getState();
    assert.equal(state.nonFcrRequests.length, 1);
    assert.equal(state.nonFcrRequests[0].customer_number, 'VOICE-PT-9901');
    assert.equal(state.emails.length, 1);
  } finally {
    await srv.stop();
  }
});

test('Deployed server fallback: status stays ready and single-word/emergency chats succeed when Ollama is offline', async () => {
  const config = createTestConfig();
  const offlineFetch = async () => {
    throw new Error('ECONNREFUSED');
  };
  const offlineOllama = createOllamaService(config, offlineFetch);
  const srv = await startServer(config, { ollamaService: offlineOllama });

  try {
    const statusRes = await fetch(`${srv.baseUrl}/api/doctor-bot/status`);
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.ok, true);
    assert.equal(statusJson.connected, false);
    assert.equal(statusJson.fallbackAvailable, true);
    assert.equal(statusJson.engine, 'clinical-fallback');
    assert.equal(statusJson.defaultModel, 'medibuddy-clinical-triage');

    const feverRes = await fetch(`${srv.baseUrl}/api/doctor-bot/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'i hae fevr', customer_number: 'CLOUD-PT-1' }),
    });
    assert.equal(feverRes.status, 200);
    const feverJson = await feverRes.json();
    assert.equal(feverJson.ok, true);
    assert.equal(feverJson.model, 'medibuddy-clinical-triage');
    assert.equal(feverJson.urgency, 'ROUTINE');
    assert.ok(feverJson.reply.toLowerCase().includes('fever'));
    assert.ok(feverJson.spokenText.length > 30);

    const emergencyRes = await fetch(`${srv.baseUrl}/api/doctor-bot/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'chest pain', customer_number: 'CLOUD-PT-2' }),
    });
    assert.equal(emergencyRes.status, 200);
    const emergencyJson = await emergencyRes.json();
    assert.equal(emergencyJson.urgency, 'EMERGENCY');
    assert.equal(emergencyJson.suggestedRoute.issue, 'HUMAN_AGENT_REQUEST');

    const historyRes = await fetch(`${srv.baseUrl}/api/doctor-bot/history`);
    const historyJson = await historyRes.json();
    assert.equal(historyJson.consultations.length, 2);
  } finally {
    await srv.stop();
  }
});
