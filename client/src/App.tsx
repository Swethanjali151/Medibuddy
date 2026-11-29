import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { ControlTowerTab } from './components/ControlTowerTab';
import { N8nExportTab } from './components/N8nExportTab';
import { Navbar, type TabKey } from './components/Navbar';
import { SheetsInboxTab } from './components/SheetsInboxTab';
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
  const [activeTab, setActiveTab] = useState<TabKey>('router');
  const [state, setState] = useState<AppStateResponse>(EMPTY_STATE);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
    <div className="min-h-screen bg-slate-50 text-slate-900">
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
          <div className="mb-6 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
            <strong>Connection Notice:</strong> {error}. Make sure the backend server is running.
          </div>
        )}

        {activeTab === 'router' && (
          <VoiceRouterTab
            state={state}
            health={health}
            onStateUpdated={loadData}
            onNavigateSheets={() => setActiveTab('sheets')}
          />
        )}
        {activeTab === 'sheets' && <SheetsInboxTab state={state} onStateUpdated={loadData} />}
        {activeTab === 'n8n' && <N8nExportTab />}
        {activeTab === 'control-tower' && <ControlTowerTab />}
      </main>
    </div>
  );
}

export default App;
