import { Activity, FileSpreadsheet, GitBranch, HeartPulse, RefreshCw, ShieldCheck } from 'lucide-react';
import type { DashboardStats, HealthResponse } from '../types';

export type TabKey = 'router' | 'sheets' | 'n8n' | 'control-tower';

interface NavbarProps {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  stats: DashboardStats;
  health: HealthResponse | null;
  onRefresh: () => void;
  refreshing: boolean;
}

export function Navbar({
  activeTab,
  onSelectTab,
  stats,
  health,
  onRefresh,
  refreshing,
}: NavbarProps) {
  const tabs: Array<{ key: TabKey; label: string; icon: typeof Activity; badge?: number }> = [
    { key: 'router', label: 'Voice AI Router', icon: Activity },
    {
      key: 'sheets',
      label: 'Sheets & Inbox',
      icon: FileSpreadsheet,
      badge: stats.totalProcessed > 0 ? stats.totalProcessed : undefined,
    },
    { key: 'n8n', label: 'n8n Export & Setup', icon: GitBranch },
    { key: 'control-tower', label: 'Control Tower Case Study', icon: ShieldCheck },
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-600 text-white shadow-sm">
              <HeartPulse className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                MediBuddy AI & Control Tower
              </h1>
              <p className="text-xs text-slate-500">
                Voice AI Post-Call Routing Engine &bull; MT Assignment Suite
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                health?.emailMode === 'smtp'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-sky-200 bg-sky-50 text-sky-700'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  health?.emailMode === 'smtp' ? 'bg-emerald-500' : 'bg-sky-500'
                }`}
              />
              {health?.emailMode === 'smtp' ? 'SMTP Live Mode' : 'Inbox Simulator Mode'}
            </span>

            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
              title="Refresh live state"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        <nav className="-mb-px flex gap-1 overflow-x-auto" aria-label="Primary navigation">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => onSelectTab(tab.key)}
                className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition ${
                  active
                    ? 'border-sky-600 text-sky-700'
                    : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${
                      active ? 'bg-sky-100 text-sky-700' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
