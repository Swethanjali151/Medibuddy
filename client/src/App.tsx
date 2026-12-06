import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Sparkles, X } from 'lucide-react';
import { api } from './api';
import { ControlTowerTab } from './components/ControlTowerTab';
import { N8nExportTab } from './components/N8nExportTab';
import { Navbar, type TabKey } from './components/Navbar';
import { SheetsInboxTab } from './components/SheetsInboxTab';
import { ToastBanner, type ToastNotice } from './components/ToastBanner';
import { VoiceDoctorTab } from './components/VoiceDoctorTab';
import { VoiceRouterTab } from './components/VoiceRouterTab';
import type { AppStateResponse, HealthResponse } from './types';

const EMPTY_STATE: AppStateResponse = {
  stats: {
    totalProcessed: 0,
    fcrCount: 0,
    nonFcrCount: 0,
    emailsSent: 0,
    duplicatesSuppressed: 0,
    emailsFailed: 0,
    rejectedCount: 0,
    doctorConsultationsCount: 0,
  },
  fcrRequests: [],
  nonFcrRequests: [],
  emails: [],
  rejections: [],
  sampleOutcomes: [],
  expectedSummary: {
    totalCalls: 12,
    fcrRows: 5,
    nonFcrRows: 7,
    emailsSent: 6,
    duplicatesSuppressed: 1,
  },
};

export function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('doctor-bot');
  const [state, setState] = useState<AppStateResponse>(EMPTY_STATE);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showGuideStrip, setShowGuideStrip] = useState(true);
  const [toast, setToast] = useState<ToastNotice | null>(null);

  const notify = useCallback((message: string, tone: 'success' | 'info' = 'success') => {
    const id = Date.now();
    setToast({ id, message, tone });
    setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, 3500);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [h, s] = await Promise.all([api.getHealth(), api.getState()]);
      setHealth(h);
      setState(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach MediBuddy API server');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[#F4F7FB] text-slate-900">
      {/* Ambient floating healthcare-gradient orbs */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
        <div className="animate-orb-slow absolute -left-24 -top-24 h-96 w-96 rounded-full bg-sky-200/40 blur-3xl" />
        <div className="animate-orb-reverse absolute -right-24 top-1/4 h-[28rem] w-[28rem] rounded-full bg-teal-200/35 blur-3xl" />
        <div className="animate-orb-slow absolute bottom-0 left-1/3 h-80 w-80 rounded-full bg-cyan-100/40 blur-3xl" />
      </div>

      <div className="relative z-10">
        <Navbar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        stats={state.stats}
        health={health}
        onRefresh={() => void loadData()}
        refreshing={loading}
      />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {error && (
          <div className="mb-5 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 shadow-sm">
            <strong>Connection Notice:</strong> {error}. Make sure the backend server is running.
          </div>
        )}

        {/* Friendly 3-Step Guided Tour Strip */}
        {showGuideStrip && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200/80 bg-gradient-to-r from-white via-sky-50/60 to-teal-50/50 px-4 py-3 shadow-sm">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                <Sparkles className="h-3 w-3" />
                Quick Flow
              </span>
              <button
                type="button"
                onClick={() => setActiveTab('doctor-bot')}
                className={`rounded-lg px-2 py-1 font-semibold transition ${
                  activeTab === 'doctor-bot'
                    ? 'bg-sky-100 text-sky-900'
                    : 'text-slate-600 hover:bg-white hover:text-slate-900'
                }`}
              >
                1. Ask AI Doctor
              </button>
              <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
              <button
                type="button"
                onClick={() => setActiveTab('router')}
                className={`rounded-lg px-2 py-1 font-semibold transition ${
                  activeTab === 'router'
                    ? 'bg-sky-100 text-sky-900'
                    : 'text-slate-600 hover:bg-white hover:text-slate-900'
                }`}
              >
                2. Test 12-Call Router
              </button>
              <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
              <button
                type="button"
                onClick={() => setActiveTab('sheets')}
                className={`rounded-lg px-2 py-1 font-semibold transition ${
                  activeTab === 'sheets'
                    ? 'bg-sky-100 text-sky-900'
                    : 'text-slate-600 hover:bg-white hover:text-slate-900'
                }`}
              >
                3. View Sheets &amp; Inbox
              </button>
              <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
              <button
                type="button"
                onClick={() => setActiveTab('control-tower')}
                className={`rounded-lg px-2 py-1 font-semibold transition ${
                  activeTab === 'control-tower'
                    ? 'bg-sky-100 text-sky-900'
                    : 'text-slate-600 hover:bg-white hover:text-slate-900'
                }`}
              >
                4. Control Tower &amp; n8n
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowGuideStrip(false)}
              aria-label="Hide quick flow guide"
              className="rounded-lg p-1 text-slate-400 transition hover:bg-white hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div key={activeTab} className="animate-fade-in">
          {activeTab === 'doctor-bot' && (
            <VoiceDoctorTab
              onCallRouted={loadData}
              onNavigateSheets={() => setActiveTab('sheets')}
              onNotify={notify}
            />
          )}
          {activeTab === 'router' && (
            <VoiceRouterTab
              state={state}
              health={health}
              onStateUpdated={loadData}
              onNavigateSheets={() => setActiveTab('sheets')}
              onNotify={notify}
            />
          )}
          {activeTab === 'sheets' && (
            <SheetsInboxTab state={state} onStateUpdated={loadData} onNotify={notify} />
          )}
          {activeTab === 'n8n' && <N8nExportTab onNotify={notify} />}
          {activeTab === 'control-tower' && <ControlTowerTab onNotify={notify} />}
        </div>
      </main>

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
      </div>
    </div>
  );
}

export default App;
