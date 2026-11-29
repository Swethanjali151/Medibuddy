import type { AppStateResponse, BatchRunResponse, HealthResponse } from './types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`) as Error & {
      status?: number;
      payload?: unknown;
    };
    err.status = res.status;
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
    const res = await fetch('/api/simulator/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await res.json();
    return { statusCode: res.status, data };
  },
  resetAll: () =>
    requestJson<{ ok: boolean; state: AppStateResponse }>('/api/simulator/reset', {
      method: 'POST',
    }),
  fetchN8nJsonText: async () => {
    const res = await fetch('/api/export/n8n');
    if (!res.ok) throw new Error('Failed to fetch n8n workflow JSON');
    return res.text();
  },
};
