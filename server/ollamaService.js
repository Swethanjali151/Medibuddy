import fs from 'node:fs';
import { ALLOWED_ISSUES, ALLOWED_SERVICES } from './config.js';

const EMBEDDING_MODEL_HINTS = ['embed', 'nomic-embed', 'mxbai-embed', 'bge-', 'snowflake-arctic-embed'];
const PREFERRED_CHAT_MODELS = ['gemma3:1b', 'llama3.2', 'llama3.1', 'qwen2.5', 'mistral', 'deepseek-r1:1.5b', 'gemma3:270m'];

const RED_FLAG_PATTERNS = [
  { label: 'Chest pain or pressure', regex: /\b(chest\s*(pain|ache|tightness|pressure|heaviness)|angina|heart\s*attack)\b/i },
  { label: 'Severe breathing difficulty', regex: /\b(can'?t\s*breathe|cannot\s*breathe|breathless|shortness\s*of\s*breath|difficulty\s*breathing|gasping|choking)\b/i },
  { label: 'Stroke warning signs', regex: /\b(slurred\s*speech|face\s*droop|sudden\s*weakness|numbness\s*on\s*one\s*side|paralysis)\b/i },
  { label: 'Severe bleeding or trauma', regex: /\b(heavy\s*bleeding|uncontrolled\s*bleeding|vomiting\s*blood|coughing\s*blood|head\s*injury)\b/i },
  { label: 'Loss of consciousness or seizure', regex: /\b(unconscious|fainted|fainting|passed\s*out|seizure|convulsion)\b/i },
  { label: 'Severe allergic reaction', regex: /\b(anaphylaxis|throat\s*swelling|tongue\s*swelling|lips\s*swelling)\b/i },
  { label: 'Mental health crisis', regex: /\b(suicid|self[-\s]*harm|kill\s*myself|end\s*my\s*life)\b/i },
];

const SHORTHAND_HINTS = [
  [/\bhae\b/gi, 'have'],
  [/\bfevr\b/gi, 'fever'],
  [/\bheadach\b/gi, 'headache'],
  [/\bbp\b/gi, 'blood pressure (BP)'],
  [/\bsugar\b/gi, 'blood sugar'],
  [/\bloose\s*motion\b/gi, 'diarrhea / loose stools'],
];

export const DOCTOR_SYSTEM_PROMPT = `You are Dr. MediBuddy AI, a warm, senior physician advising a patient in voice conversation.

RULES:
1. Understand ANY input: single words ("fever", "headache", "cough"), short phrases ("i have fever", "sugar high"), minor typos, or full questions. Always give practical solutions first—never say the input is too short.
2. Speak naturally without markdown (no **, #, bullets, tables, or code). Keep replies ~75-130 words so voice playback feels natural.
3. Include: warm acknowledgment, immediate safe home-care relief steps, likely common causes, red-flag signs needing urgent care, helpful tests/MediBuddy consult options, and 1 brief clarifying question.
4. Safety: Never invent controlled prescription dosages; advise licensed MediBuddy doctor review for prescriptions. For chest pain, breathing trouble, stroke signs, heavy bleeding, or fainting, urge immediate ER care or 108/112.`;

/**
 * Normalize minor patient typos/shorthand and enrich short single-word queries so
 * lightweight local models always deliver immediate, actionable medical solutions.
 * @param {string} trimmedMessage
 * @param {string[]} redFlags
 * @returns {string}
 */
export function buildPatientPromptContent(trimmedMessage, redFlags = []) {
  let normalized = trimmedMessage;
  for (const [pattern, replacement] of SHORTHAND_HINTS) {
    normalized = normalized.replace(pattern, replacement);
  }

  const wordCount = trimmedMessage.split(/\s+/).filter(Boolean).length;
  const parts = [];

  if (redFlags.length > 0) {
    parts.push(
      `[CLINICAL SAFETY ALERT: Patient mentioned potential emergency indicators: ${redFlags.join(', ')}. Prioritize urgent emergency evaluation guidance.]`,
    );
  }

  if (wordCount <= 6) {
    parts.push(
      `[PATIENT BRIEF QUERY: The patient asked briefly ("${normalized}"). Immediately provide a clear, practical medical solution, safe home-care relief steps, common causes, red-flag warning signs, and 1 brief clarifying question.]`,
    );
  }

  const normalizedNote =
    normalized.toLowerCase() !== trimmedMessage.toLowerCase()
      ? ` (Interpreted symptom: ${normalized})`
      : '';

  parts.push(`Patient says: ${trimmedMessage}${normalizedNote}`);
  return parts.join('\n\n');
}

/**
 * Identify embedding-only models that cannot be used for chat generation.
 * @param {string} modelName
 * @returns {boolean}
 */
export function isEmbeddingModel(modelName) {
  const lower = String(modelName || '').toLowerCase();
  return EMBEDDING_MODEL_HINTS.some((hint) => lower.includes(hint));
}

/**
 * Detect critical red-flag symptoms in patient input so urgent triage triggers deterministically.
 * @param {string} text
 * @returns {string[]}
 */
export function detectRedFlags(text) {
  const input = String(text || '');
  const matched = [];
  for (const item of RED_FLAG_PATTERNS) {
    if (item.regex.test(input)) {
      matched.push(item.label);
    }
  }
  return matched;
}

/**
 * Strip model thinking blocks (<think>...</think>) and markdown syntax so voice TTS reads naturally.
 * @param {string} rawText
 * @returns {{ reply: string, spokenText: string }}
 */
export function sanitizeDoctorReply(rawText) {
  let cleaned = String(rawText || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, ' ')
    .replace(/<\/?think>/gi, ' ')
    .trim();

  // Preserve readable line breaks for display while stripping heavy markdown tokens
  const displayReply = cleaned
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Normalize bullets/newlines for smooth natural speech synthesis
  const spokenText = displayReply
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/\s*\n+\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return {
    reply: displayReply,
    spokenText,
  };
}

/**
 * Suggest the best MediBuddy post-call routing (issue + service) from the consultation context.
 * Strictly constrained to valid ALLOWED_ISSUES and ALLOWED_SERVICES.
 */
export function suggestPostCallRoute({ message, redFlags, serviceHint }) {
  const text = String(message || '').toLowerCase();

  let service = ALLOWED_SERVICES.includes(serviceHint) ? serviceHint : 'ONLINE_CONSULTATION';
  if (/\b(lab|blood\s*test|cbc|thyroid|diagnostic|hba1c|urine|scan|x-ray|mri)\b/i.test(text)) {
    service = 'LAB_TESTS';
  } else if (/\b(surgery|operation|biopsy|appendic|hernia|gallbladder)\b/i.test(text)) {
    service = 'SURGERY';
  } else if (/\b(in[-\s]?clinic|hospital\s*visit|clinic\s*visit|physical\s*exam)\b/i.test(text)) {
    service = 'IN_CLINIC_CONSULTATION';
  }

  let issue = 'APPOINTMENT_STATUS';
  if (redFlags.length > 0 || /\b(human\s*doctor|real\s*doctor|speak\s*to\s*a\s*doctor|escalate|agent|emergency)\b/i.test(text)) {
    issue = 'HUMAN_AGENT_REQUEST';
  } else if (/\b(change\s*(lab|centre|center)|diagnostic\s*cent(re|er))\b/i.test(text)) {
    issue = 'DIAGNOSTIC_CENTRE_CHANGE';
  } else if (/\b(complaint|rude|dirty|wait\s*time|facility|bad\s*experience)\b/i.test(text)) {
    issue = 'FACILITIES_COMPLAINT';
  } else if (/\b(reschedule|postpone|move\s*my\s*appointment|change\s*slot|change\s*time)\b/i.test(text)) {
    issue = 'APPOINTMENT_RESCHEDULE';
  } else if (/\b(book|doctor|consult|specialist|follow[-\s]?up|prescription)\b/i.test(text)) {
    // Unresolved medical consultation needing doctor follow-up routes to HUMAN_AGENT_REQUEST
    issue = 'HUMAN_AGENT_REQUEST';
  }

  if (!ALLOWED_ISSUES.includes(issue)) {
    issue = 'APPOINTMENT_STATUS';
  }

  return {
    issue,
    service,
    route: issue === 'APPOINTMENT_STATUS' || issue === 'APPOINTMENT_RESCHEDULE' ? 'FCR' : 'Non-FCR',
  };
}

function sortChatModels(models) {
  return [...models].sort((a, b) => {
    const idxA = PREFERRED_CHAT_MODELS.findIndex((p) => a.name.toLowerCase().startsWith(p));
    const idxB = PREFERRED_CHAT_MODELS.findIndex((p) => b.name.toLowerCase().startsWith(p));
    const rankA = idxA === -1 ? 999 : idxA;
    const rankB = idxB === -1 ? 999 : idxB;
    if (rankA !== rankB) return rankA - rankB;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Create an Ollama healthcare agent client with clean error handling and fetch injection for testing.
 * @param {object} config
 * @param {typeof fetch} [fetchImpl]
 */
export function createOllamaService(config, fetchImpl = fetch) {
  const baseUrl = config.ollamaBaseUrl || 'http://127.0.0.1:11434';
  const configuredModel = config.ollamaModel || 'gemma3:1b';
  let activeBaseUrl = baseUrl;

  function getCandidateUrls() {
    if (fetchImpl !== fetch) return [activeBaseUrl];
    if (baseUrl !== 'http://127.0.0.1:11434') {
      return [...new Set([activeBaseUrl, baseUrl])];
    }
    const candidates = [activeBaseUrl, 'http://127.0.0.1:11434', 'http://localhost:11434'];
    try {
      if (fs.existsSync('/.dockerenv')) {
        candidates.push('http://host.docker.internal:11434');
      }
    } catch {
      // Ignore container check errors
    }
    return [...new Set(candidates)];
  }

  async function probeEndpoint(candidateUrl) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetchImpl(`${candidateUrl}/api/tags`, { signal: controller.signal });
      if (!res.ok) {
        return { ok: false, error: `Ollama responded with HTTP ${res.status}` };
      }
      const data = await res.json();
      return { ok: true, data };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Connection failed',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async function getStatus() {
    const candidates = getCandidateUrls();
    let lastError = 'Connection failed';

    for (const candidateUrl of candidates) {
      const probe = await probeEndpoint(candidateUrl);
      if (!probe.ok) {
        lastError = probe.error;
        continue;
      }

      activeBaseUrl = candidateUrl;
      const rawModels = Array.isArray(probe.data?.models) ? probe.data.models : [];
      const chatModels = sortChatModels(
        rawModels
          .filter((m) => m?.name && !isEmbeddingModel(m.name))
          .map((m) => ({
            name: m.name,
            sizeMb: m.size ? Math.round(m.size / (1024 * 1024)) : null,
            family: m.details?.family || null,
            parameterSize: m.details?.parameter_size || null,
          })),
      );

      const hasConfigured = chatModels.some((m) => m.name === configuredModel);
      const activeDefault = hasConfigured ? configuredModel : chatModels[0]?.name || configuredModel;

      return {
        ok: true,
        connected: true,
        baseUrl: activeBaseUrl,
        defaultModel: activeDefault,
        models: chatModels,
        excludedEmbeddingModels: rawModels
          .filter((m) => m?.name && isEmbeddingModel(m.name))
          .map((m) => m.name),
      };
    }

    return {
      ok: false,
      connected: false,
      baseUrl: activeBaseUrl,
      defaultModel: configuredModel,
      models: [],
      error: `Cannot reach Ollama at ${activeBaseUrl} (${lastError}). Start Ollama with "ollama serve".`,
    };
  }

  async function askDoctor({ message, history = [], model, serviceHint }) {
    if (typeof message !== 'string' || !message.trim()) {
      return {
        statusCode: 400,
        body: { ok: false, error: 'Patient message must be a non-empty string' },
      };
    }
    const trimmedMessage = message.trim();
    if (trimmedMessage.length > 2000) {
      return {
        statusCode: 400,
        body: { ok: false, error: 'Patient message must be 2000 characters or fewer' },
      };
    }

    const chosenModel = typeof model === 'string' && model.trim() ? model.trim() : configuredModel;
    if (isEmbeddingModel(chosenModel)) {
      return {
        statusCode: 400,
        body: {
          ok: false,
          error: `Model "${chosenModel}" is an embedding model and cannot generate medical voice replies. Choose a chat model such as gemma3:1b.`,
        },
      };
    }

    const redFlags = detectRedFlags(trimmedMessage);
    const sanitizedHistory = Array.isArray(history)
      ? history
          .filter(
            (turn) =>
              turn &&
              (turn.role === 'user' || turn.role === 'assistant') &&
              typeof turn.content === 'string' &&
              turn.content.trim(),
          )
          .slice(-10)
          .map((turn) => ({
            role: turn.role,
            content: turn.content.trim().slice(0, 1500),
          }))
      : [];

    const messages = [
      { role: 'system', content: DOCTOR_SYSTEM_PROMPT },
      ...sanitizedHistory,
      {
        role: 'user',
        content: buildPatientPromptContent(trimmedMessage, redFlags),
      },
    ];

    const t0 = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 180000);
    try {
      const res = await fetchImpl(`${activeBaseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: chosenModel,
          messages,
          stream: false,
          keep_alive: '30m',
          options: {
            temperature: 0.3,
            top_p: 0.9,
            num_ctx: 1024,
            num_predict: 160,
          },
        }),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return {
          statusCode: 502,
          body: {
            ok: false,
            error: `Ollama returned HTTP ${res.status}${errText ? `: ${errText.slice(0, 200)}` : ''}`,
          },
        };
      }

      const payload = await res.json();
      const rawContent = payload?.message?.content || payload?.response || '';
      const { reply, spokenText } = sanitizeDoctorReply(rawContent);

      if (!reply) {
        return {
          statusCode: 502,
          body: {
            ok: false,
            error: `Model "${chosenModel}" returned an empty response. Try switching to gemma3:1b.`,
          },
        };
      }

      const suggestedRoute = suggestPostCallRoute({
        message: `${trimmedMessage}\n${reply}`,
        redFlags,
        serviceHint,
      });

      return {
        statusCode: 200,
        body: {
          ok: true,
          model: payload?.model || chosenModel,
          reply,
          spokenText,
          urgency: redFlags.length > 0 ? 'EMERGENCY' : 'ROUTINE',
          redFlags,
          suggestedRoute,
          latencyMs: Date.now() - t0,
        },
      };
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      return {
        statusCode: 503,
        body: {
          ok: false,
          error: isAbort
            ? `Ollama timed out loading "${chosenModel}" on CPU. Please click Ask Doctor again now that the model is warming up.`
            : err instanceof Error
              ? `Unable to reach Ollama at ${activeBaseUrl}: ${err.message}`
              : `Unable to reach Ollama at ${activeBaseUrl}`,
        },
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async function warmUp() {
    if (isEmbeddingModel(configuredModel)) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 120000);
    try {
      await fetchImpl(`${activeBaseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: configuredModel,
          messages: [{ role: 'user', content: 'hi' }],
          stream: false,
          keep_alive: '30m',
          options: { num_ctx: 1024, num_predict: 1 },
        }),
      });
    } catch {
      // Non-fatal background warm-up
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    getStatus,
    askDoctor,
    warmUp,
  };
}
