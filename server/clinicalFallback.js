import { ALLOWED_SERVICES } from './config.js';
import {
  buildPatientPromptContent,
  detectRedFlags,
  DOCTOR_SYSTEM_PROMPT,
  sanitizeDoctorReply,
  suggestPostCallRoute,
} from './ollamaService.js';

/**
 * Inspect configured optional cloud LLM providers when local Ollama is not reachable.
 * Zero extra dependencies required (uses native Node 22 fetch).
 */
export function getCloudAiStatus(config) {
  const ai = config?.aiProvider || {};
  if (ai.groqApiKey) {
    return {
      configured: true,
      provider: 'groq',
      label: 'Groq Cloud LLM',
      model: ai.cloudModel || 'llama-3.1-8b-instant',
    };
  }
  if (ai.geminiApiKey) {
    return {
      configured: true,
      provider: 'gemini',
      label: 'Google Gemini Cloud',
      model: ai.cloudModel || 'gemini-2.0-flash',
    };
  }
  if (ai.openaiApiKey) {
    return {
      configured: true,
      provider: 'openai',
      label: 'OpenAI-Compatible Cloud LLM',
      model: ai.cloudModel || 'gpt-4o-mini',
    };
  }
  return {
    configured: false,
    provider: 'clinical-fallback',
    label: 'MediBuddy Cloud Clinical Triage AI',
    model: 'medibuddy-clinical-triage',
  };
}

const SYMPTOM_GUIDANCE = [
  {
    regex: /\b(fever|fevr|pyrexia|temp(erature)?|chills|shiver(ing)?)\b/i,
    reply:
      'It sounds like you are dealing with a fever, which is usually your body fighting off a viral or bacterial infection. Focus on staying well hydrated with water, clear soups, or ORS, rest in comfortable light clothing, and track your temperature every 4 to 6 hours. A lukewarm sponge bath can help you stay comfortable, and standard weight-appropriate paracetamol after food may help if advised by your doctor or pharmacist. Please seek urgent medical attention if your fever crosses 103 F, lasts more than 3 days, or brings severe headache, rash, neck stiffness, or confusion. On MediBuddy, a tele-consultation or CBC fever panel can help clarify the cause. How high is your temperature, and how many days has it lasted?',
    service: 'ONLINE_CONSULTATION',
  },
  {
    regex: /\b(headache|headach|migraine|head\s*ache|head\s*pain)\b/i,
    reply:
      'I understand headaches can be very draining. Most everyday headaches stem from tension, dehydration, screen strain, sinus congestion, or mild migraine triggers. Start by drinking a full glass of water, resting in a quiet dimly lit room, applying a cool compress on your forehead, and taking a break from bright screens. Please seek urgent care right away if this is the worst sudden headache of your life or comes with vision loss, weakness on one side, stiff neck, high fever, or repeated vomiting. Would you like me to connect you with a MediBuddy doctor if it persists beyond 48 hours? Is the pain throbbing on one side or mild across your forehead?',
    service: 'ONLINE_CONSULTATION',
  },
  {
    regex: /\b(cough|cold|throat|sore\s*throat|flu|sneez|runny\s*nose|sinus|congestion)\b/i,
    reply:
      'Cough, cold, or sore throat symptoms most commonly come from upper respiratory viral infections or seasonal allergies. Helpful immediate relief includes sipping warm fluids, honey with warm water for adults, saline nasal spray, steam inhalation, and warm salt-water gargles twice daily for throat soreness. Rest well and avoid cold drafts or smoke exposure. Seek prompt medical evaluation if you develop high persistent fever, breathing difficulty, wheezing, chest pain, or symptoms lasting longer than 7 days without improvement. A MediBuddy online physician can advise whether decongestants or clinical checks are needed. Is your cough dry or producing phlegm?',
    service: 'ONLINE_CONSULTATION',
  },
  {
    regex: /\b(stomach|abdom|acidity|heartburn|gas|indigestion|nausea|vomit|loose\s*motion|diarrhea|constipat)\b/i,
    reply:
      'Digestive discomfort such as acidity, nausea, cramping, or loose stools can happen due to food irritation, mild gastroenteritis, or gastritis. Take small, frequent sips of water or ORS oral rehydration salts, eat bland easily digestible foods like khichdi, bananas, toast, or curd rice, and avoid spicy, oily, or caffeinated items for 24 hours. Please seek urgent care immediately if you notice severe sharp right-lower belly pain, blood in stool or vomit, persistent inability to keep liquids down, high fever, or dizziness from dehydration. Can you share whether you have nausea, acidity, or loose stools, and since when?',
    service: 'ONLINE_CONSULTATION',
  },
  {
    regex: /\b(sugar|glucose|hba1c|diabet|fasting)\b/i,
    reply:
      'Monitoring blood sugar carefully is essential for long-term health. Generally, a fasting blood glucose at or above 126 mg/dL or HbA1c at or above 6.5 percent suggests diabetes, while 100 to 125 mg/dL fasting falls in the pre-diabetic range. Keep a log of fasting and 2-hour post-meal readings, prioritize balanced high-fiber meals with gentle post-meal walking, stay hydrated, and never adjust prescription doses abruptly without clinician guidance. Seek urgent help right away if blood sugar exceeds 300 mg/dL with nausea or confusion, or drops below 70 mg/dL with sweating or shakiness. A MediBuddy physician and HbA1c lab test can tailor your care plan. What readings are you seeing today?',
    service: 'LAB_TESTS',
  },
  {
    regex: /\b(bp|blood\s*pressure|hypertension|hypotension|dizz|vertigo|lightheaded)\b/i,
    reply:
      'Blood pressure fluctuations or dizziness deserve careful monitoring. Sit down comfortably for 5 minutes with feet flat before re-checking your BP cuff at heart level, drink water slowly if you may be dehydrated, and rise slowly from sitting or lying positions. Avoid excess salty packaged foods, caffeine, and missed routine prescriptions. Seek urgent medical care immediately if BP exceeds 180 over 120, drops very low with fainting, or accompanies chest pain, breathlessness, numbness, or vision changes. If needed, I can route you to a MediBuddy doctor for medication review. What BP reading are you observing right now?',
    service: 'ONLINE_CONSULTATION',
  },
  {
    regex: /\b(rash|itch|allerg|hives|skin|eczema|pimples)\b/i,
    reply:
      'Skin rashes or itching are commonly triggered by contact irritants, allergies, heat, or mild fungal or viral reactions. Avoid scratching to prevent secondary infection, wash gently with mild fragrance-free soap, apply a cool damp compress or soothing calamine or bland moisturizer, and wear breathable cotton clothing. Note any new foods, soaps, detergents, or medicines started recently. Seek urgent emergency care right away if hives spread rapidly alongside facial, lip, or throat swelling, fever, blistering, or breathing trouble. A MediBuddy dermatologist tele-consult can inspect the rash visually. Where on your body is the rash located and does it itch?',
    service: 'ONLINE_CONSULTATION',
  },
  {
    regex: /\b(back\s*pain|joint|knee|neck\s*pain|body\s*ache|muscle|sprain)\b/i,
    reply:
      'Musculoskeletal or back pain often stems from posture strain, mild inflammation, dehydration, or muscle overuse. Rest the painful area without staying completely immobile, alternate gentle warm compresses after 48 hours for stiffness or cold packs during the first 24 hours of a fresh strain, and maintain good ergonomic support while sitting. Seek urgent evaluation right away if back pain follows trauma or accompanies leg numbness, weakness, loss of bladder control, or fever. A MediBuddy orthopedic specialist or physiotherapy consult can guide targeted recovery exercises. Did the pain start suddenly after lifting something or develop gradually?',
    service: 'IN_CLINIC_CONSULTATION',
  },
  {
    regex: /\b(fatigue|tired|weakness|exhaust|sleep|insomnia|stress|anxi)\b/i,
    reply:
      'Persistent fatigue, poor sleep, or feeling run down can stem from stress, irregular sleep cycles, dehydration, nutritional gaps like low iron, vitamin B12, vitamin D, or thyroid imbalance. Prioritize a consistent sleep schedule, steady hydration, balanced protein-rich meals, reduced evening screen time, and light daytime movement. Consider seeking medical review if exhaustion persists beyond two weeks, wakes you breathless, or causes unexplained weight change. Through MediBuddy, a targeted CBC, thyroid profile, and vitamin checkup along with a general physician consult can quickly pinpoint treatable causes. How long have you felt fatigued or had trouble sleeping?',
    service: 'LAB_TESTS',
  },
  {
    regex: /\b(lab|blood\s*test|cbc|thyroid|diagnostic|urine|scan|x-ray|mri|report)\b/i,
    reply:
      'A preventive health or diagnostic lab panel is a great step for clear answers. Common baseline checks include CBC, fasting lipid profile, liver and kidney function tests, thyroid TSH, HbA1c, and vitamin D or B12 depending on your symptoms. Make sure you verify whether 8 to 12 hours of overnight fasting is needed before sample collection, stay well hydrated with plain water, and share current supplements with the technician. I can also help route a request if you need to check an appointment status or change a MediBuddy diagnostic centre. Which test or symptoms are you looking into?',
    service: 'LAB_TESTS',
  },
];

async function callCloudLlm({ trimmedMessage, sanitizedHistory, redFlags, config, fetchImpl }) {
  const ai = config?.aiProvider || {};
  const userContent = buildPatientPromptContent(trimmedMessage, redFlags);
  const chatMessages = [
    { role: 'system', content: DOCTOR_SYSTEM_PROMPT },
    ...sanitizedHistory,
    { role: 'user', content: userContent },
  ];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    if (ai.groqApiKey) {
      const model = ai.cloudModel || 'llama-3.1-8b-instant';
      const res = await fetchImpl('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ai.groqApiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({ model, messages: chatMessages, temperature: 0.3, max_tokens: 260 }),
      });
      if (!res.ok) return null;
      const json = await res.json();
      const text = json?.choices?.[0]?.message?.content;
      return text ? { model: `groq/${model}`, text } : null;
    }

    if (ai.geminiApiKey) {
      const model = ai.cloudModel || 'gemini-2.0-flash';
      const contents = [
        ...sanitizedHistory.map((turn) => ({
          role: turn.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: turn.content }],
        })),
        { role: 'user', parts: [{ text: userContent }] },
      ];
      const res = await fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(ai.geminiApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: DOCTOR_SYSTEM_PROMPT }] },
            contents,
            generationConfig: { temperature: 0.3, maxOutputTokens: 260 },
          }),
        },
      );
      if (!res.ok) return null;
      const json = await res.json();
      const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
      return text ? { model: `gemini/${model}`, text } : null;
    }

    if (ai.openaiApiKey) {
      const model = ai.cloudModel || 'gpt-4o-mini';
      const res = await fetchImpl(`${ai.openaiBaseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ai.openaiApiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({ model, messages: chatMessages, temperature: 0.3, max_tokens: 260 }),
      });
      if (!res.ok) return null;
      const json = await res.json();
      const text = json?.choices?.[0]?.message?.content;
      return text ? { model: `cloud/${model}`, text } : null;
    }

    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Generates an expert doctor-style clinical response via configured Cloud LLM (Groq/Gemini/OpenAI)
 * or MediBuddy's deterministic Clinical Triage Engine when local Ollama is offline (e.g. cloud servers).
 */
export async function askCloudOrFallbackDoctor({
  message,
  history = [],
  serviceHint,
  config,
  fetchImpl = fetch,
}) {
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

  const t0 = Date.now();
  let modelUsed = 'medibuddy-clinical-triage';
  let engine = 'clinical-fallback';
  let rawReply = '';
  let effectiveServiceHint = ALLOWED_SERVICES.includes(serviceHint) ? serviceHint : 'ONLINE_CONSULTATION';

  if (redFlags.length > 0) {
    rawReply = `Please listen carefully: you mentioned urgent warning signs (${redFlags.join(', ')}). This needs immediate in-person emergency evaluation and should not wait for an online reply. Call emergency medical services at 108 or 112 right away or have someone take you to the nearest emergency room. Sit upright or rest comfortably, avoid driving yourself, and keep medications handy. Would you like me to also escalate this consultation to a live MediBuddy care agent right now?`;
  } else {
    const cloudResult = await callCloudLlm({
      trimmedMessage,
      sanitizedHistory,
      redFlags,
      config,
      fetchImpl,
    });
    if (cloudResult?.text) {
      rawReply = cloudResult.text;
      modelUsed = cloudResult.model;
      engine = 'cloud-llm';
    } else {
      const normalizedQuery = buildPatientPromptContent(trimmedMessage, redFlags);
      const matched = SYMPTOM_GUIDANCE.find(
        (item) => item.regex.test(trimmedMessage) || item.regex.test(normalizedQuery),
      );
      if (matched) {
        rawReply = matched.reply;
        effectiveServiceHint = matched.service;
      } else {
        rawReply = `Thank you for sharing "${trimmedMessage}". Even with brief details, a good starting step is to note when this began, stay comfortably hydrated, rest, and track any fever, severe pain, breathing difficulty, or sudden changes. Mild everyday issues often ease with rest and simple supportive care, whereas persistent or worsening symptoms are best reviewed directly by a licensed MediBuddy doctor so the right exam or lab checks can be ordered safely. Seek urgent emergency care if you ever experience chest pain, shortness of breath, fainting, or severe bleeding. How long have you noticed this symptom, and how intense is it on a 1 to 10 scale?`;
      }
    }
  }

  const { reply, spokenText } = sanitizeDoctorReply(rawReply);
  const suggestedRoute = suggestPostCallRoute({
    message: `${trimmedMessage}\n${reply}`,
    redFlags,
    serviceHint: effectiveServiceHint,
  });

  return {
    statusCode: 200,
    body: {
      ok: true,
      model: modelUsed,
      engine,
      fallbackUsed: engine !== 'cloud-llm',
      reply,
      spokenText,
      urgency: redFlags.length > 0 ? 'EMERGENCY' : 'ROUTINE',
      redFlags,
      suggestedRoute,
      latencyMs: Date.now() - t0,
    },
  };
}
