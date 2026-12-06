import type {
  AppStateResponse,
  BatchRunResponse,
  DoctorBotStatusResponse,
  DoctorChatResponse,
  DoctorChatTurn,
  DoctorConsultationRecord,
  HealthResponse,
} from './types';

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
  const raw = await res.text();
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return { error: raw.slice(0, 200) };
  }
}

async function safeFetch(
  url: string,
  init?: RequestInit,
): Promise<{ statusCode: number; ok: boolean; data: Record<string, unknown> }> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new Error(
      'Cannot reach MediBuddy API server (connection refused). Make sure the backend server is running and reachable.',
    );
  }
  const data = await parseJsonSafe(res);
  return { statusCode: res.status, ok: res.ok, data };
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const { statusCode, ok, data } = await safeFetch(url, init);
  if (!ok) {
    const msg =
      typeof data?.error === 'string' && data.error
        ? data.error
        : `Request failed (HTTP ${statusCode})`;
    const err = new Error(msg) as Error & { status?: number; payload?: unknown };
    err.status = statusCode;
    err.payload = data;
    throw err;
  }
  return data as T;
}

export const api = {
  getHealth: () => requestJson<HealthResponse>('/api/health'),
  getState: () => requestJson<AppStateResponse>('/api/state'),
  runSampleBatch: (resetFirst = true) =>
    requestJson<BatchRunResponse>('/api/simulator/run-batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resetFirst }),
    }),
  sendSimulatedCall: async (params: {
    payload: unknown;
    useValidSecret: boolean;
    customSecret?: string;
    simulateFailure?: boolean;
  }) => {
    const { statusCode, data } = await safeFetch('/api/simulator/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return { statusCode, data };
  },
  resetAll: () =>
    requestJson<{ ok: boolean; state: AppStateResponse }>('/api/simulator/reset', {
      method: 'POST',
    }),
  fetchN8nJsonText: async () => {
    let res: Response;
    try {
      res = await fetch('/api/export/n8n');
    } catch {
      throw new Error('Cannot reach MediBuddy API server to load n8n workflow JSON.');
    }
    if (!res.ok) throw new Error(`Failed to fetch n8n workflow JSON (HTTP ${res.status})`);
    return res.text();
  },
  getDoctorBotStatus: async () => {
    const { data } = await safeFetch('/api/doctor-bot/status');
    return data as unknown as DoctorBotStatusResponse;
  },
  getDoctorHistory: (limit = 20) =>
    requestJson<{ ok: boolean; consultations: DoctorConsultationRecord[] }>(
      `/api/doctor-bot/history?limit=${limit}`,
    ),
  askDoctorBot: (params: {
    message: string;
    history: DoctorChatTurn[];
    model?: string;
    serviceHint?: string;
    customer_number?: string;
  }) =>
    requestJson<DoctorChatResponse>('/api/doctor-bot/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    }),
  completeDoctorVoiceCall: (params: {
    customer_number: string;
    issue: string;
    service: string;
    timestamp?: string;
  }) =>
    requestJson<{
      ok: boolean;
      route?: 'FCR' | 'Non-FCR';
      sheet?: string;
      emailStatus?: string;
      emailSentAt?: string;
      data?: Record<string, string>;
    }>('/api/doctor-bot/complete-call', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    }),
};
