import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  History,
  Mic,
  MicOff,
  PhoneOff,
  RefreshCw,
  RotateCcw,
  Send,
  Stethoscope,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api } from '../api';
import { VoiceOrbVisualizer, type VoiceOrbState } from './VoiceOrbVisualizer';
import type {
  DoctorBotStatusResponse,
  DoctorChatTurn,
  DoctorConsultationRecord,
  IssueType,
  ServiceType,
} from '../types';

interface VoiceDoctorTabProps {
  onCallRouted: () => Promise<void>;
  onNavigateSheets: () => void;
  onNotify?: (message: string, tone?: 'success' | 'info') => void;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  spokenText?: string;
  model?: string;
  urgency?: 'ROUTINE' | 'EMERGENCY';
  redFlags?: string[];
  latencyMs?: number;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  }
}

const INITIAL_GREETING: ChatMessage = {
  id: 'welcome',
  role: 'assistant',
  content:
    'Hello, I am Dr. MediBuddy AI. You can speak or type anything in simple words—even a single word like "fever" or "headache", or a full medical question—and I will give you clear advice and next steps right away.',
  spokenText:
    'Hello, I am Doctor MediBuddy A I. You can speak or type anything in simple words, even a single word like fever or headache, or a full medical question, and I will give you clear advice and next steps right away.',
};

const QUICK_SYMPTOMS = [
  'Fever',
  'Headache',
  'I have cough and cold',
  'High blood sugar',
  'Chest pain and dizziness',
  'Which lab tests for fatigue?',
];

const ISSUES: IssueType[] = [
  'HUMAN_AGENT_REQUEST',
  'APPOINTMENT_STATUS',
  'APPOINTMENT_RESCHEDULE',
  'DIAGNOSTIC_CENTRE_CHANGE',
  'FACILITIES_COMPLAINT',
];

const SERVICES: ServiceType[] = [
  'ONLINE_CONSULTATION',
  'IN_CLINIC_CONSULTATION',
  'LAB_TESTS',
  'SURGERY',
];

export function VoiceDoctorTab({
  onCallRouted,
  onNavigateSheets,
  onNotify,
}: VoiceDoctorTabProps) {
  const [status, setStatus] = useState<DoctorBotStatusResponse | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [selectedModel, setSelectedModel] = useState('gemma3:1b');

  const [messages, setMessages] = useState<ChatMessage[]>([INITIAL_GREETING]);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [speechRate, setSpeechRate] = useState(1.0);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceUri, setSelectedVoiceUri] = useState('');

  const [customerNumber, setCustomerNumber] = useState('VOICE-PT-1001');
  const [service, setService] = useState<ServiceType>('ONLINE_CONSULTATION');
  const [issue, setIssue] = useState<IssueType>('HUMAN_AGENT_REQUEST');
  const [routingCall, setRoutingCall] = useState(false);
  const [routeResult, setRouteResult] = useState<{
    route?: string;
    sheet?: string;
    emailStatus?: string;
    dayIst?: string;
    error?: string;
  } | null>(null);

  const [showHistory, setShowHistory] = useState(false);
  const [savedHistory, setSavedHistory] = useState<DoctorConsultationRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  const refreshOllamaStatus = useCallback(async (silent = false) => {
    if (!silent) setStatusLoading(true);
    try {
      const s = await api.getDoctorBotStatus();
      setStatus(s);
      if (s.models && s.models.length > 0) {
        setSelectedModel((prev) =>
          s.models.some((m) => m.name === prev) ? prev : s.defaultModel || s.models[0].name,
        );
      }
    } catch {
      if (!silent) {
        setStatus({
          ok: false,
          connected: false,
          fallbackAvailable: false,
          baseUrl: 'http://127.0.0.1:11434',
          defaultModel: 'gemma3:1b',
          models: [],
          error: 'Could not query backend /api/doctor-bot/status',
        });
      }
    } finally {
      if (!silent) setStatusLoading(false);
    }
  }, []);

  const loadSavedHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const res = await api.getDoctorHistory(10);
      setSavedHistory(res.consultations || []);
    } catch {
      setSavedHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshOllamaStatus();
  }, [refreshOllamaStatus]);

  // Periodically check if local Ollama comes online when running in fallback mode
  useEffect(() => {
    if (!status || status.connected) return;
    const timer = setInterval(() => {
      void refreshOllamaStatus(true);
    }, 15000);
    return () => clearInterval(timer);
  }, [status, refreshOllamaStatus]);

  useEffect(() => {
    if (!ttsSupported) return;
    const loadVoices = () => {
      const all = window.speechSynthesis.getVoices();
      const english = all.filter((v) => v.lang.toLowerCase().startsWith('en'));
      const list = english.length > 0 ? english : all;
      setVoices(list);
      if (list.length > 0) {
        setSelectedVoiceUri((prev) => {
          if (prev && list.some((v) => v.voiceURI === prev)) return prev;
          const preferred =
            list.find((v) => v.lang === 'en-IN') ||
            list.find((v) => /natural|google|samantha|aria|jenny|neerja/i.test(v.name)) ||
            list[0];
          return preferred.voiceURI;
        });
      }
    };
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
      window.speechSynthesis.cancel();
      recognitionRef.current?.stop();
    };
  }, [ttsSupported]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const stopSpeaking = useCallback(() => {
    if (!ttsSupported) return;
    window.speechSynthesis.cancel();
    setSpeaking(false);
  }, [ttsSupported]);

  const speakText = useCallback(
    (text: string) => {
      if (!ttsSupported || !text.trim()) return;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      const chosenVoice = voices.find((v) => v.voiceURI === selectedVoiceUri);
      if (chosenVoice) utterance.voice = chosenVoice;
      utterance.lang = chosenVoice?.lang || 'en-IN';
      utterance.rate = speechRate;
      utterance.pitch = 1.0;
      utterance.onstart = () => setSpeaking(true);
      utterance.onend = () => setSpeaking(false);
      utterance.onerror = () => setSpeaking(false);
      window.speechSynthesis.speak(utterance);
    },
    [ttsSupported, voices, selectedVoiceUri, speechRate],
  );

  const sendMessage = useCallback(
    async (textToSend: string) => {
      const trimmed = textToSend.trim();
      if (!trimmed || sending) return;

      setChatError(null);
      setRouteResult(null);
      stopSpeaking();

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        content: trimmed,
      };
      const historyPayload: DoctorChatTurn[] = messages
        .filter((m) => m.id !== 'welcome')
        .map((m) => ({ role: m.role, content: m.content }));

      setMessages((prev) => [...prev, userMsg]);
      setInputText('');
      setSending(true);

      try {
        const res = await api.askDoctorBot({
          message: trimmed,
          history: historyPayload,
          model: selectedModel,
          serviceHint: service,
          customer_number: customerNumber.trim() || 'VOICE-PT-1001',
        });

        const docMsg: ChatMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: res.reply,
          spokenText: res.spokenText,
          model: res.model,
          urgency: res.urgency,
          redFlags: res.redFlags,
          latencyMs: res.latencyMs,
        };
        setMessages((prev) => [...prev, docMsg]);

        if (res.suggestedRoute) {
          setIssue(res.suggestedRoute.issue);
          setService(res.suggestedRoute.service);
        }

        if (autoSpeak) {
          speakText(res.spokenText || res.reply);
        }
        if (showHistory) {
          void loadSavedHistory();
        }
      } catch (err) {
        setChatError(err instanceof Error ? err.message : 'Unable to reach Dr. MediBuddy AI');
      } finally {
        setSending(false);
      }
    },
    [
      sending,
      stopSpeaking,
      messages,
      selectedModel,
      service,
      customerNumber,
      autoSpeak,
      speakText,
      showHistory,
      loadSavedHistory,
    ],
  );

  const toggleListening = () => {
    if (!speechSupported) return;
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    stopSpeaking();
    setChatError(null);
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) return;

    const recognition = new SpeechRec();
    recognition.lang = 'en-IN';
    recognition.interimResults = true;
    recognition.continuous = false;

    let finalTranscript = '';
    let latestTranscript = '';
    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const part = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalTranscript += `${part} `;
        } else {
          interim += part;
        }
      }
      latestTranscript = (finalTranscript + interim).trim();
      setInputText(latestTranscript);
    };
    recognition.onerror = (ev) => {
      setListening(false);
      if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
        setChatError(`Microphone error: ${ev.error}. You can still type your question below.`);
      }
    };
    recognition.onend = () => {
      setListening(false);
      const spoken = (finalTranscript || latestTranscript).trim();
      if (spoken) {
        void sendMessage(spoken);
      }
    };

    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  };

  const handleResetChat = () => {
    stopSpeaking();
    setMessages([INITIAL_GREETING]);
    setChatError(null);
    setRouteResult(null);
    onNotify?.('Started a fresh patient consultation', 'info');
  };

  const handleEndCallAndRoute = async () => {
    setRoutingCall(true);
    setRouteResult(null);
    stopSpeaking();
    try {
      const res = await api.completeDoctorVoiceCall({
        customer_number: customerNumber.trim() || 'VOICE-PT-1001',
        issue,
        service,
      });
      setRouteResult({
        route: res.route,
        sheet: res.sheet,
        emailStatus: res.emailStatus,
        dayIst: res.data?.day_ist,
      });
      onNotify?.(
        `Consultation routed to ${res.sheet}${res.emailStatus ? ` (${res.emailStatus})` : ''}`,
      );
      await onCallRouted();
    } catch (err) {
      setRouteResult({
        error: err instanceof Error ? err.message : 'Failed to route completed voice call',
      });
    } finally {
      setRoutingCall(false);
    }
  };

  const latestEmergency = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant' && m.urgency === 'EMERGENCY');

  const orbMode: VoiceOrbState = listening
    ? 'listening'
    : sending
      ? 'thinking'
      : speaking
        ? 'speaking'
        : 'idle';

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left/Main Consultation Room */}
      <section className="card-interactive flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white/95 shadow-sm backdrop-blur lg:col-span-8">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-white via-teal-50/40 to-sky-50/40 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="relative flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-600 to-sky-600 text-white shadow-sm">
              <Stethoscope className="h-5 w-5" />
              {(status?.connected || status?.fallbackAvailable) && (
                <span
                  className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white ${
                    status.connected ? 'bg-emerald-500' : 'bg-teal-500'
                  }`}
                />
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  Dr. MediBuddy AI — Voice Medical Consultation
                </h2>
                {(listening || speaking) && (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      listening ? 'bg-rose-50 text-rose-700' : 'bg-teal-50 text-teal-700'
                    }`}
                  >
                    <span className="flex h-3 items-end gap-0.5">
                      <span className={`voice-bar h-3 w-0.5 rounded-full ${listening ? 'bg-rose-500' : 'bg-teal-600'}`} />
                      <span className={`voice-bar h-3 w-0.5 rounded-full ${listening ? 'bg-rose-500' : 'bg-teal-600'}`} />
                      <span className={`voice-bar h-3 w-0.5 rounded-full ${listening ? 'bg-rose-500' : 'bg-teal-600'}`} />
                      <span className={`voice-bar h-3 w-0.5 rounded-full ${listening ? 'bg-rose-500' : 'bg-teal-600'}`} />
                    </span>
                    {listening ? 'Listening...' : 'Speaking...'}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                {status?.providerLabel || 'Ollama / Cloud Physician Assistant'} &bull; Model:{' '}
                <span className="font-mono font-semibold text-slate-700">{selectedModel}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {speaking && (
              <button
                type="button"
                onClick={stopSpeaking}
                className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-700 transition hover:bg-sky-100"
              >
                <VolumeX className="h-3.5 w-3.5" />
                Stop Speaking
              </button>
            )}
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 shadow-sm">
              <input
                type="checkbox"
                checked={autoSpeak}
                onChange={(e) => {
                  setAutoSpeak(e.target.checked);
                  if (!e.target.checked) stopSpeaking();
                }}
                className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
              />
              Auto-Speak Doctor
            </label>
            <button
              type="button"
              onClick={handleResetChat}
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 shadow-sm transition hover:bg-slate-50"
              title="Start a new consultation"
            >
              <RotateCcw className="h-3 w-3" />
              New Chat
            </button>
          </div>
        </div>

        {/* Emergency Red-Flag Triage Alert */}
        {latestEmergency && (
          <div className="flex items-start gap-3 border-b border-rose-200 bg-rose-50 px-5 py-3 text-xs text-rose-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <div>
              <strong>Urgent Medical Warning Detected:</strong>{' '}
              {latestEmergency.redFlags?.join(', ')}. Please call emergency services (
              <strong>108 / 112</strong>) or go to the nearest emergency room immediately.
            </div>
          </div>
        )}

        {/* Live 60fps Voice Waveform Visualizer */}
        <div className="border-b border-slate-100 bg-white px-5 py-3">
          <VoiceOrbVisualizer mode={orbMode} modelName={selectedModel} />
        </div>

        {/* Consultation Transcript */}
        <div className="h-[380px] space-y-4 overflow-y-auto bg-slate-50/60 p-5">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`animate-msg-in flex flex-col ${
                msg.role === 'user' ? 'items-end' : 'items-start'
              }`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-sm ${
                  msg.role === 'user'
                    ? 'bg-gradient-to-br from-sky-600 to-sky-700 text-white'
                    : 'border border-slate-200/90 bg-white text-slate-800'
                }`}
              >
                <div className="whitespace-pre-wrap">{msg.content}</div>
                {msg.role === 'assistant' && (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                    <span>
                      Dr. MediBuddy AI
                      {msg.model ? ` (${msg.model})` : ''}
                      {msg.latencyMs ? ` • ${(msg.latencyMs / 1000).toFixed(1)}s` : ''}
                    </span>
                    {ttsSupported && (
                      <button
                        type="button"
                        onClick={() => speakText(msg.spokenText || msg.content)}
                        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold text-teal-700 transition hover:bg-teal-50 hover:text-teal-800"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                        Listen
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}

          {sending && (
            <div className="flex items-start">
              <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs font-medium text-slate-600 shadow-sm">
                <span className="h-2 w-2 animate-ping rounded-full bg-teal-500" />
                Dr. MediBuddy AI is reviewing your symptoms...
              </div>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Quick Symptom Chips */}
        <div className="border-t border-slate-100 bg-white px-5 pt-3">
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Quick Tap — Try 1 Word or Any Symptom
          </div>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_SYMPTOMS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={sending}
                onClick={() => void sendMessage(q)}
                className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        {chatError && (
          <div className="mx-5 mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-700">
            {chatError}
          </div>
        )}

        {/* Voice & Text Input Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(inputText);
          }}
          className="flex flex-wrap items-center gap-2.5 p-5 pt-3"
        >
          <button
            type="button"
            onClick={toggleListening}
            disabled={!speechSupported || sending}
            title={
              speechSupported
                ? listening
                  ? 'Stop listening'
                  : 'Speak your medical question'
                : 'Speech recognition requires Chrome/Edge; type below instead'
            }
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
              listening
                ? 'bg-rose-600 text-white shadow-sm hover:bg-rose-700'
                : 'border border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100 disabled:opacity-50'
            }`}
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            {listening ? 'Listening...' : 'Speak'}
          </button>

          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={
              listening
                ? 'Listening to your voice...'
                : 'Type or speak anything—even 1 word like "fever", "headache", or any question...'
            }
            className="min-w-[200px] flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 transition focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
          />

          <button
            type="submit"
            disabled={sending || !inputText.trim()}
            className="btn-shimmer inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-teal-600 to-sky-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:from-teal-700 hover:to-sky-700 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            Ask Doctor
          </button>
        </form>

        <div className="border-t border-slate-100 bg-slate-50 px-5 py-2.5 text-[11px] text-slate-500">
          Clinical Note: AI doctor advice supports patient guidance and triage—it does not replace an
          in-person physical exam or signed prescription.
        </div>
      </section>

      {/* Right Column: Ollama Config + Post-Call Webhook Handoff + Saved DB History */}
      <div className="space-y-5 lg:col-span-4">
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Cpu className="h-4 w-4 text-teal-600" />
              AI Doctor Engine &amp; Voice
            </h3>
            <button
              type="button"
              onClick={() => void refreshOllamaStatus()}
              disabled={statusLoading}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3 w-3 ${statusLoading ? 'animate-spin' : ''}`} />
              Check
            </button>
          </div>

          <div className="mt-3">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                status?.connected
                  ? 'bg-emerald-50 text-emerald-700'
                  : status?.fallbackAvailable
                    ? 'bg-teal-50 text-teal-800'
                    : 'bg-rose-50 text-rose-700'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  status?.connected
                    ? 'bg-emerald-500'
                    : status?.fallbackAvailable
                      ? 'bg-teal-500'
                      : 'bg-rose-500'
                }`}
              />
              {status?.connected
                ? status.engine === 'cloud-llm'
                  ? `${status.providerLabel || 'Cloud AI'} Connected`
                  : `Ollama Connected (${status.models.length} chat models)`
                : status?.fallbackAvailable
                  ? 'MediBuddy Clinical Triage AI Active'
                  : 'AI Engine Offline'}
            </span>
            {!status?.connected && status?.fallbackAvailable && (
              <p className="mt-2 rounded-lg bg-teal-50/70 p-2 text-[11px] leading-relaxed text-teal-900">
                Built-in Clinical Triage AI is handling voice &amp; symptom consultations automatically because no local/remote Ollama instance is reachable right now. To switch to Ollama or Cloud LLM on a hosted server, configure{' '}
                <code className="font-mono font-semibold">OLLAMA_BASE_URL</code> or{' '}
                <code className="font-mono font-semibold">GROQ_API_KEY</code> /{' '}
                <code className="font-mono font-semibold">GEMINI_API_KEY</code>.
              </p>
            )}
            {status?.error && (
              <p className="mt-2 rounded-lg bg-rose-50 p-2 text-[11px] text-rose-700">
                {status.error}
              </p>
            )}
          </div>

          <div className="mt-4 space-y-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700">Doctor Chat Model</label>
              <select
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-800 focus:border-teal-500 focus:outline-none"
              >
                {status?.models && status.models.length > 0 ? (
                  status.models.map((m) => (
                    <option key={m.name} value={m.name}>
                      {m.name} {m.sizeMb ? `(${m.sizeMb} MB)` : ''}
                    </option>
                  ))
                ) : (
                  <option value={selectedModel}>{selectedModel}</option>
                )}
              </select>
              {status?.excludedEmbeddingModels && status.excludedEmbeddingModels.length > 0 && (
                <p className="mt-1 text-[11px] text-slate-400">
                  Excluded embedding-only: {status.excludedEmbeddingModels.join(', ')}
                </p>
              )}
            </div>

            {ttsSupported && (
              <>
                <div>
                  <label className="block font-semibold text-slate-700">Doctor Voice</label>
                  <select
                    value={selectedVoiceUri}
                    onChange={(e) => setSelectedVoiceUri(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-teal-500 focus:outline-none"
                  >
                    {voices.map((v) => (
                      <option key={v.voiceURI} value={v.voiceURI}>
                        {v.name} ({v.lang})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex justify-between font-semibold text-slate-700">
                    <span>Speaking Pace</span>
                    <span className="font-mono">{speechRate.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.85}
                    max={1.2}
                    step={0.05}
                    value={speechRate}
                    onChange={(e) => setSpeechRate(Number(e.target.value))}
                    className="mt-1 w-full accent-teal-600"
                  />
                </div>
              </>
            )}
          </div>
        </section>

        {/* Post-Call Routing Integration Card */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <PhoneOff className="h-4 w-4 text-sky-600" />
            End Call &amp; Route Outcome
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Sends this finished Voice AI consultation straight to{' '}
            <code className="rounded bg-slate-100 px-1">/api/webhook/call-outcome</code>.
          </p>

          <div className="mt-3 space-y-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700">Customer Number</label>
              <input
                type="text"
                value={customerNumber}
                onChange={(e) => setCustomerNumber(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700">Detected Service</label>
              <select
                value={service}
                onChange={(e) => setService(e.target.value as ServiceType)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-800 focus:border-sky-500 focus:outline-none"
              >
                {SERVICES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700">Post-Call Issue Route</label>
              <select
                value={issue}
                onChange={(e) => setIssue(e.target.value as IssueType)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-800 focus:border-sky-500 focus:outline-none"
              >
                {ISSUES.map((i) => (
                  <option key={i} value={i}>
                    {i}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleEndCallAndRoute}
              disabled={routingCall}
              className="btn-shimmer inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-600 to-cyan-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:from-sky-700 hover:to-cyan-700 disabled:opacity-50"
            >
              <PhoneOff className="h-4 w-4" />
              {routingCall ? 'Routing Call Outcome...' : 'End Consultation & Route Call'}
            </button>
          </div>

          {routeResult && (
            <div
              className={`mt-4 rounded-xl border p-3 text-xs ${
                routeResult.error
                  ? 'border-rose-200 bg-rose-50 text-rose-700'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-900'
              }`}
            >
              {routeResult.error ? (
                <span>{routeResult.error}</span>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    Logged to {routeResult.sheet} ({routeResult.route})
                  </div>
                  <div className="text-[11px] text-slate-700">
                    IST Day: <span className="font-mono">{routeResult.dayIst}</span>
                    {routeResult.emailStatus ? ` • Email: ${routeResult.emailStatus}` : ' • No email'}
                  </div>
                  <button
                    type="button"
                    onClick={onNavigateSheets}
                    className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:text-sky-800"
                  >
                    View in Sheets &amp; Inbox
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Saved Consultations DB Inspector */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <History className="h-4 w-4 text-slate-500" />
              Saved DB Consultations
            </span>
            <button
              type="button"
              onClick={() => {
                const next = !showHistory;
                setShowHistory(next);
                if (next) void loadSavedHistory();
              }}
              className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-200"
            >
              {showHistory ? 'Hide' : 'Show History'}
            </button>
          </div>
          {showHistory && (
            <div className="mt-3 max-h-48 space-y-2 overflow-y-auto text-xs">
              {historyLoading ? (
                <p className="text-slate-400">Loading saved consultations...</p>
              ) : savedHistory.length === 0 ? (
                <p className="text-slate-400">No saved consultations in database yet.</p>
              ) : (
                savedHistory.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono font-semibold text-slate-700">
                        {item.customer_number}
                      </span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                          item.urgency === 'EMERGENCY'
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-teal-100 text-teal-700'
                        }`}
                      >
                        {item.urgency}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-1 font-medium text-slate-900">
                      Q: {item.patient_message}
                    </p>
                    <p className="line-clamp-2 text-[11px] text-slate-600">{item.doctor_reply}</p>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
