import {
  Activity,
  Database,
  FileSpreadsheet,
  GitBranch,
  Mail,
  RefreshCw,
  ShieldCheck,
  Stethoscope,
} from 'lucide-react';
import type { DashboardStats, HealthResponse } from '../types';

export type TabKey = 'router' | 'doctor-bot' | 'sheets' | 'n8n' | 'control-tower';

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
  const tabs: Array<{
    key: TabKey;
    label: string;
    subtitle: string;
    icon: typeof Activity;
    badge?: number;
  }> = [
    {
      key: 'doctor-bot',
      label: 'AI Doctor Voice Bot',
      subtitle: 'Speak or ask symptoms',
      icon: Stethoscope,
    },
    {
      key: 'router',
      label: 'Voice AI Router',
      subtitle: '12-call test & webhook',
      icon: Activity,
    },
    {
      key: 'sheets',
      label: 'Sheets & Inbox',
      subtitle: 'Logs, emails & Excel',
      icon: FileSpreadsheet,
      badge: stats.totalProcessed > 0 ? stats.totalProcessed : undefined,
    },
    {
      key: 'n8n',
      label: 'n8n Export & Setup',
      subtitle: 'Workflow JSON & guide',
      icon: GitBranch,
    },
    {
      key: 'control-tower',
      label: 'Control Tower Case Study',
      subtitle: 'Metrics & partner sim',
      icon: ShieldCheck,
    },
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 shadow-sm backdrop-blur-xl">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="flex items-center gap-3">
            <div className="relative flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-600 via-cyan-600 to-teal-500 text-white shadow-md">
              <svg viewBox="0 0 36 24" className="h-6 w-7" fill="none" aria-hidden="true">
                <path
                  d="M2 13h6l3-8 4 15 4-10 3 3h12"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="animate-ekg"
                />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-extrabold tracking-tight text-slate-900 sm:text-lg">
                  MediBuddy AI &amp; Control Tower
                </h1>
                <span className="hidden items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700 ring-1 ring-emerald-200/70 sm:inline-flex">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                  Live Workspace
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Voice Doctor Consultation &bull; Post-Call Routing &bull; Operations Analytics
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {health?.dbDriver && (
              <span
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-medium text-slate-700"
                title={health.dbTarget || ''}
              >
                <Database className="h-3 w-3 text-slate-500" />
                DB: <span className="font-mono font-semibold">{health.dbDriver.toUpperCase()}</span>
              </span>
            )}
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-medium ${
                health?.emailMode === 'smtp'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-sky-200 bg-sky-50 text-sky-700'
              }`}
            >
              <Mail className="h-3 w-3" />
              {health?.emailMode === 'smtp' ? 'SMTP Live Mode' : 'Inbox Simulator Mode'}
            </span>

            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
              title="Refresh live state"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Clean, self-explanatory segmented pill navigation */}
        <nav
          className="grid grid-cols-2 gap-2 pb-3 sm:grid-cols-3 lg:grid-cols-5"
          aria-label="Primary navigation"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => onSelectTab(tab.key)}
                className={`group flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-all duration-200 active:scale-[0.98] ${
                  active
                    ? 'border-sky-300 bg-gradient-to-r from-sky-50 to-teal-50/80 text-sky-900 shadow-sm ring-1 ring-sky-200/80'
                    : 'border-slate-200/80 bg-white/90 text-slate-700 hover:-translate-y-0.5 hover:border-slate-300 hover:bg-white hover:shadow-sm'
                }`}
              >
                <div
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition ${
                    active
                      ? 'bg-sky-600 text-white shadow-sm'
                      : 'bg-slate-100 text-slate-600 group-hover:bg-slate-200/70'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="truncate text-xs font-bold">{tab.label}</span>
                    {tab.badge !== undefined && (
                      <span
                        className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                          active ? 'bg-sky-600 text-white' : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {tab.badge}
                      </span>
                    )}
                  </div>
                  <div
                    className={`truncate text-[11px] ${
                      active ? 'text-sky-700' : 'text-slate-500'
                    }`}
                  >
                    {tab.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
