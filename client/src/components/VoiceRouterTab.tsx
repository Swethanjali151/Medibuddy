import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Lock,
  Mail,
  Play,
  Send,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { api } from '../api';
import { AnimatedNumber } from './AnimatedNumber';
import type {
  AppStateResponse,
  BatchResultItem,
  BatchRunResponse,
  HealthResponse,
  IssueType,
  ServiceType,
} from '../types';

interface VoiceRouterTabProps {
  state: AppStateResponse;
  health: HealthResponse | null;
  onStateUpdated: () => Promise<void>;
  onNavigateSheets: () => void;
  onNotify?: (message: string, tone?: 'success' | 'info') => void;
}

const ISSUES: IssueType[] = [
  'APPOINTMENT_STATUS',
  'APPOINTMENT_RESCHEDULE',
  'DIAGNOSTIC_CENTRE_CHANGE',
  'FACILITIES_COMPLAINT',
  'HUMAN_AGENT_REQUEST',
];

const SERVICES: ServiceType[] = [
  'IN_CLINIC_CONSULTATION',
  'LAB_TESTS',
  'SURGERY',
  'ONLINE_CONSULTATION',
];

const PIPELINE_STEPS = [
  {
    step: '1. Auth Guard',
    desc: 'Timing-safe x-webhook-secret check. Rejects 401 before writes.',
    detail:
      'Every incoming POST must match the server secret using SHA-256 timing-safe comparison. Invalid requests stop here and log to Rejected Audit with zero Sheet or Email writes.',
    icon: Lock,
  },
  {
    step: '2. Validate + IST',
    desc: 'Checks enums & ISO-8601 offset; maps timestamp to Asia/Kolkata.',
    detail:
      'Verifies customer_number is non-empty text, checks the 5 allowed issues and 4 allowed services, validates real calendar dates, and converts UTC/any offset into India date (YYYY-MM-DD).',
    icon: ShieldAlert,
  },
  {
    step: '3. Route Decision',
    desc: 'Reschedule/Status -> FCR. Centre/Facilities/Agent -> Non-FCR.',
    detail:
      'Resolved self-service calls (APPOINTMENT_STATUS, APPOINTMENT_RESCHEDULE) log directly into FCR_Requests including repeats. Escalations move into Non-FCR dedup.',
    icon: Sparkles,
  },
  {
    step: '4. Atomic Dedup',
    desc: 'Database key lock prevents parallel double-sends.',
    detail:
      'Claims an atomic lock on (customer_number, issue, service, day_ist) before sending email. Near-simultaneous same-day repeats immediately log DUPLICATE_SUPPRESSED.',
    icon: CheckCircle2,
  },
  {
    step: '5. Ack + Log',
    desc: 'Marks SENT only after provider confirms; else FAILED.',
    detail:
      'Waits for provider confirmation before setting Email Status = SENT and Email Sent At. On failure, releases the IN_FLIGHT lock and marks FAILED so retries never lose alerts.',
    icon: Mail,
  },
];

export function VoiceRouterTab({
  state,
  health,
  onStateUpdated,
  onNavigateSheets,
  onNotify,
}: VoiceRouterTabProps) {
  const [activeStageIdx, setActiveStageIdx] = useState(3);
  const [selectedSampleLabel, setSelectedSampleLabel] = useState<string | null>(null);

  const [batchRunning, setBatchRunning] = useState(false);
  const [batchResult, setBatchResult] = useState<BatchRunResponse | null>(null);
  const [batchError, setBatchError] = useState<string | null>(null);

  const [customerNumber, setCustomerNumber] = useState('TEST-CUST-3001');
  const [issue, setIssue] = useState<string>('DIAGNOSTIC_CENTRE_CHANGE');
  const [service, setService] = useState<string>('LAB_TESTS');
  const [timestamp, setTimestamp] = useState('2026-10-25T14:30:00+05:30');
  const [useValidSecret, setUseValidSecret] = useState(true);
  const [customSecret, setCustomSecret] = useState('wrong-secret-test');
  const [simulateFailure, setSimulateFailure] = useState(false);

  const [singleRunning, setSingleRunning] = useState(false);
  const [singleOutput, setSingleOutput] = useState<{
    statusCode: number;
    data: unknown;
  } | null>(null);

  const handleRunBatch = async () => {
    setBatchRunning(true);
    setBatchError(null);
    try {
      const res = await api.runSampleBatch(true);
      setBatchResult(res);
      await onStateUpdated();
      onNotify?.(
        `12 concurrent calls processed: ${res.summary.fcrCount} FCR, ${res.summary.nonFcrCount} Non-FCR, ${res.summary.emailsSent} emails sent`,
      );
    } catch (err) {
      setBatchError(err instanceof Error ? err.message : 'Batch execution failed');
    } finally {
      setBatchRunning(false);
    }
  };

  const handleSendSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    setSingleRunning(true);
    try {
      const res = await api.sendSimulatedCall({
        payload: {
          customer_number: customerNumber,
          issue,
          timestamp,
          service,
        },
        useValidSecret,
        customSecret,
        simulateFailure,
      });
      setSingleOutput(res);
      await onStateUpdated();
      onNotify?.(
        res.statusCode >= 200 && res.statusCode < 300
          ? 'Webhook call processed cleanly'
          : `Request blocked (HTTP ${res.statusCode})`,
        res.statusCode >= 400 ? 'info' : 'success',
      );
    } catch (err) {
      setSingleOutput({
        statusCode: 0,
        data: { error: err instanceof Error ? err.message : 'Network error reaching server' },
      });
    } finally {
      setSingleRunning(false);
    }
  };

  const applyPreset = (preset: string) => {
    setSimulateFailure(false);
    setUseValidSecret(true);
    if (preset === 'fcr') {
      setCustomerNumber('TEST-CUST-1001');
      setIssue('APPOINTMENT_STATUS');
      setService('IN_CLINIC_CONSULTATION');
      setTimestamp('2026-10-24T09:00:00+05:30');
    } else if (preset === 'non-fcr') {
      setCustomerNumber('TEST-CUST-2001');
      setIssue('DIAGNOSTIC_CENTRE_CHANGE');
      setService('LAB_TESTS');
      setTimestamp('2026-10-24T23:58:00+05:30');
    } else if (preset === 'utc-ist') {
      setCustomerNumber('TEST-CUST-9001');
      setIssue('FACILITIES_COMPLAINT');
      setService('SURGERY');
      setTimestamp('2026-10-24T18:35:00Z');
    } else if (preset === 'bad-auth') {
      setUseValidSecret(false);
      setCustomSecret('invalid-secret-header');
    } else if (preset === 'bad-issue') {
      setIssue('UNKNOWN_ISSUE_TYPE');
    } else if (preset === 'bad-ts') {
      setTimestamp('2026-10-24T10:00:00');
    } else if (preset === 'fail-email') {
      setCustomerNumber('TEST-CUST-8888');
      setIssue('HUMAN_AGENT_REQUEST');
      setService('ONLINE_CONSULTATION');
      setTimestamp('2026-10-25T15:00:00+05:30');
      setSimulateFailure(true);
    }
  };

  const { stats, expectedSummary } = state;
  const batchSummary = batchResult?.summary;
  const specMatched = Boolean(
    batchSummary &&
      batchSummary.fcrCount === expectedSummary.fcrRows &&
      batchSummary.nonFcrCount === expectedSummary.nonFcrRows &&
      batchSummary.emailsSent === expectedSummary.emailsSent &&
      batchSummary.duplicatesSuppressed === expectedSummary.duplicatesSuppressed,
  );

  const displayRows = batchResult
    ? batchResult.results
    : state.sampleOutcomes.map(
        (s): BatchResultItem => ({
          label: s.label,
          note: s.note,
          statusCode: 0,
          durationMs: 0,
          response: {
            ok: true,
            data: {
              customer_number: s.payload.customer_number,
              issue: s.payload.issue,
              timestamp: s.payload.timestamp,
              service: s.payload.service,
              day_ist: s.payload.timestamp.slice(0, 10),
            },
          },
        }),
      );

  const selectedSample = displayRows.find((r) => r.label === selectedSampleLabel) || null;
  const totalCalls = Math.max(stats.totalProcessed, 1);

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <KpiCard label="Total Processed" value={stats.totalProcessed} tone="slate" />
        <KpiCard label="FCR Logged" value={stats.fcrCount} tone="teal" />
        <KpiCard label="Non-FCR Logged" value={stats.nonFcrCount} tone="sky" />
        <KpiCard label="Emails Sent" value={stats.emailsSent} tone="emerald" />
        <KpiCard label="Suppressed" value={stats.duplicatesSuppressed} tone="amber" />
        <KpiCard label="Rejected (4xx)" value={stats.rejectedCount} tone="rose" />
      </div>

      {/* Live Proportional Routing Ratio Bar */}
      {stats.totalProcessed > 0 && (
        <section className="rounded-2xl border border-slate-200/90 bg-white px-5 py-3.5 shadow-sm">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-800">Live Outcome Mix</span>
            <div className="flex flex-wrap gap-4 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-teal-500" />
                FCR ({Math.round((stats.fcrCount / totalCalls) * 100)}%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                Email Sent ({Math.round((stats.emailsSent / totalCalls) * 100)}%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                Suppressed ({Math.round((stats.duplicatesSuppressed / totalCalls) * 100)}%)
              </span>
            </div>
          </div>
          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="bg-teal-500 transition-all duration-500"
              style={{ width: `${(stats.fcrCount / totalCalls) * 100}%` }}
            />
            <div
              className="bg-emerald-500 transition-all duration-500"
              style={{ width: `${(stats.emailsSent / totalCalls) * 100}%` }}
            />
            <div
              className="bg-amber-500 transition-all duration-500"
              style={{ width: `${(stats.duplicatesSuppressed / totalCalls) * 100}%` }}
            />
            <div
              className="bg-rose-500 transition-all duration-500"
              style={{ width: `${(stats.emailsFailed / totalCalls) * 100}%` }}
            />
          </div>
        </section>
      )}

      {/* Interactive 5-Step Pipeline Overview */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Interactive Post-Call Routing Pipeline
            </h2>
            <p className="text-xs text-slate-500">
              Click any step to inspect how <code className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">/api/webhook/call-outcome</code> handles it &bull;
              Destination: <span className="font-medium text-slate-700">{health?.testRecipientEmail || 'configured test inbox'}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateSheets}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-700 transition hover:bg-sky-100"
          >
            Inspect Sheets &amp; Inbox
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="relative">
          {/* Animated live packet stream indicator */}
          <div className="mb-3 hidden items-center justify-between px-4 sm:flex" aria-hidden="true">
            {[0, 1, 2, 3].map((seg) => (
              <div key={seg} className="flex flex-1 items-center">
                <span className="h-2 w-2 rounded-full bg-sky-500 shadow-sm" />
                <div className="relative mx-1 h-1 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <svg viewBox="0 0 120 4" className="h-full w-full" preserveAspectRatio="none">
                    <line
                      x1="0"
                      y1="2"
                      x2="120"
                      y2="2"
                      stroke={batchRunning || singleRunning ? '#0284C7' : '#38BDF8'}
                      strokeWidth="3"
                      className={batchRunning || singleRunning ? 'animate-flow-line-fast' : 'animate-flow-line'}
                    />
                  </svg>
                  {(batchRunning || singleRunning) && (
                    <span className="animate-packet-stream absolute inset-y-0 left-0 w-8 rounded-full bg-gradient-to-r from-transparent via-teal-400 to-sky-600" />
                  )}
                </div>
              </div>
            ))}
            <span className="h-2 w-2 rounded-full bg-emerald-500 shadow-sm" />
          </div>

          <div className="grid gap-2.5 sm:grid-cols-5">
            {PIPELINE_STEPS.map((node, idx) => {
              const Icon = node.icon;
              const active = activeStageIdx === idx;
              return (
                <button
                  key={node.step}
                  type="button"
                  onClick={() => setActiveStageIdx(idx)}
                  className={`card-interactive rounded-xl border p-3.5 text-left transition-all ${
                    active
                      ? 'border-sky-400 bg-sky-50/80 shadow-sm ring-1 ring-sky-200'
                      : 'border-slate-200/80 bg-slate-50/70 hover:border-slate-300 hover:bg-white'
                  }`}
                >
                  <div className="mb-1.5 flex items-center gap-2 text-xs font-bold text-slate-800">
                    <Icon className={`h-4 w-4 ${active ? 'text-sky-600' : 'text-slate-500'}`} />
                    {node.step}
                  </div>
                  <p className="text-xs leading-relaxed text-slate-600">{node.desc}</p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-3 rounded-xl border border-sky-100 bg-sky-50/50 px-4 py-2.5 text-xs text-sky-950">
          <strong>{PIPELINE_STEPS[activeStageIdx].step}:</strong>{' '}
          {PIPELINE_STEPS[activeStageIdx].detail}
        </div>
      </section>

      {/* Main Split Workspace */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: 12-Request Concurrent Test Runner */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                12-Response Concurrent Assignment Verification
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Fires all 12 sample responses simultaneously via parallel HTTP POST requests (resets test data first).
              </p>
            </div>

            <button
              type="button"
              onClick={handleRunBatch}
              disabled={batchRunning}
              className="btn-shimmer inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-600 to-cyan-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:from-sky-700 hover:to-cyan-700 disabled:opacity-60"
            >
              <Play className="h-4 w-4" />
              {batchRunning ? 'Running Concurrent Burst...' : 'Run 12-Request Concurrent Test'}
            </button>
          </div>

          {batchError && (
            <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              {batchError}
            </div>
          )}

          {batchResult && (
            <div
              className={`mt-4 rounded-xl border p-3.5 ${
                specMatched
                  ? 'border-emerald-200 bg-emerald-50/80'
                  : 'border-amber-200 bg-amber-50'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  {specMatched
                    ? 'All MediBuddy Assignment Invariants Verified'
                    : 'Completed with Custom Totals'}
                </div>
                <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-slate-600 shadow-sm tabular-nums">
                  {batchResult.elapsedMs} ms total (parallel)
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-700 tabular-nums">
                <span>FCR Rows: <strong>{batchResult.summary.fcrCount}/5</strong></span>
                <span>Non-FCR Rows: <strong>{batchResult.summary.nonFcrCount}/7</strong></span>
                <span>Emails Sent: <strong>{batchResult.summary.emailsSent}/6</strong></span>
                <span>Duplicate Suppressed: <strong>{batchResult.summary.duplicatesSuppressed}/1</strong></span>
              </div>
            </div>
          )}

          <div className="mt-4 max-h-[380px] overflow-auto rounded-xl border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Sample</th>
                  <th className="px-3 py-2.5 font-semibold">Customer &amp; Issue</th>
                  <th className="px-3 py-2.5 font-semibold">IST Day</th>
                  <th className="px-3 py-2.5 font-semibold">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {displayRows.map((item, rowIdx) => {
                  const res = item.response;
                  const isSelected = selectedSampleLabel === item.label;
                  return (
                    <tr
                      key={item.label}
                      style={{ animationDelay: `${rowIdx * 30}ms` }}
                      onClick={() =>
                        setSelectedSampleLabel((prev) => (prev === item.label ? null : item.label))
                      }
                      className={`animate-msg-in cursor-pointer transition ${
                        isSelected ? 'bg-sky-50/80' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="whitespace-nowrap px-3 py-2.5 font-semibold text-slate-800">
                        {item.label}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-mono text-[11px] font-medium text-slate-900">
                          {res.data?.customer_number} &bull; {res.data?.service}
                        </div>
                        <div className="text-[11px] text-slate-500">{res.data?.issue}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-slate-600">
                        {res.data?.day_ist || '—'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {item.statusCode === 0 ? (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                            Ready
                          </span>
                        ) : res.route === 'FCR' ? (
                          <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-700">
                            FCR Logged
                          </span>
                        ) : res.emailStatus === 'SENT' ? (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                            SENT
                          </span>
                        ) : res.emailStatus === 'DUPLICATE_SUPPRESSED' ? (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                            DUPLICATE_SUPPRESSED
                          </span>
                        ) : (
                          <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                            {res.emailStatus || 'ERROR'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {selectedSample && (
            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
              <div className="font-semibold text-slate-900">
                {selectedSample.label}: {selectedSample.note}
              </div>
              <pre className="mt-1.5 overflow-x-auto font-mono text-[11px] text-slate-600">
                {JSON.stringify(selectedSample.response.data, null, 2)}
              </pre>
            </div>
          )}
        </section>

        {/* Right: Single Payload & Security Tester */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm lg:col-span-5">
          <h2 className="text-base font-bold text-slate-900">
            Webhook &amp; Security Edge-Case Tester
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Test single calls, timezone conversions (UTC &rarr; IST), invalid credentials, bad fields, or email provider failures.
          </p>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {[
              { id: 'fcr', label: 'Valid FCR' },
              { id: 'non-fcr', label: 'Valid Non-FCR' },
              { id: 'utc-ist', label: 'UTC -> Next IST Day' },
              { id: 'bad-auth', label: 'Bad Secret (401)' },
              { id: 'bad-issue', label: 'Unknown Issue (400)' },
              { id: 'bad-ts', label: 'No TZ Offset (400)' },
              { id: 'fail-email', label: 'Provider Failure' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p.id)}
                className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
              >
                {p.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleSendSingle} className="mt-4 space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Customer Number (stored as text)
              </label>
              <input
                type="text"
                value={customerNumber}
                onChange={(e) => setCustomerNumber(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">Issue</label>
                <input
                  list="allowed-issues"
                  value={issue}
                  onChange={(e) => setIssue(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
                />
                <datalist id="allowed-issues">
                  {ISSUES.map((i) => (
                    <option key={i} value={i} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">Service</label>
                <input
                  list="allowed-services"
                  value={service}
                  onChange={(e) => setService(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
                />
                <datalist id="allowed-services">
                  {SERVICES.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Timestamp (ISO 8601 with offset)
              </label>
              <input
                type="text"
                value={timestamp}
                onChange={(e) => setTimestamp(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs">
              <label className="inline-flex items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={useValidSecret}
                  onChange={(e) => setUseValidSecret(e.target.checked)}
                  className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                />
                Send valid secret header
              </label>

              <label className="inline-flex items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={simulateFailure}
                  onChange={(e) => setSimulateFailure(e.target.checked)}
                  className="rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                />
                Simulate email failure
              </label>
            </div>

            {!useValidSecret && (
              <div>
                <label className="block text-xs font-medium text-rose-700">
                  Custom Secret Header (x-webhook-secret)
                </label>
                <input
                  type="text"
                  value={customSecret}
                  onChange={(e) => setCustomSecret(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-rose-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-rose-500 focus:outline-none"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={singleRunning}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
            >
              <Send className="h-4 w-4" />
              {singleRunning ? 'Dispatching Webhook...' : 'Send Webhook Request'}
            </button>
          </form>

          {singleOutput && (
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-900 p-3.5 text-xs text-slate-100">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-semibold text-slate-300">Webhook Response</span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold ${
                    singleOutput.statusCode >= 200 && singleOutput.statusCode < 300
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-rose-500/20 text-rose-300'
                  }`}
                >
                  {singleOutput.statusCode === 0 || singleOutput.statusCode >= 400 ? (
                    <AlertCircle className="h-3 w-3" />
                  ) : null}
                  {singleOutput.statusCode === 0
                    ? 'OFFLINE / UNREACHABLE'
                    : `HTTP ${singleOutput.statusCode}`}
                </span>
              </div>
              <pre className="max-h-48 overflow-auto font-mono text-[11px] leading-relaxed text-slate-200">
                {JSON.stringify(singleOutput.data, null, 2)}
              </pre>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: 'slate' | 'teal' | 'sky' | 'emerald' | 'amber' | 'rose';
}) {
  const toneStyles = {
    slate: 'border-slate-200 bg-white text-slate-900',
    teal: 'border-teal-200/80 bg-teal-50/40 text-teal-900',
    sky: 'border-sky-200/80 bg-sky-50/40 text-sky-900',
    emerald: 'border-emerald-200/80 bg-emerald-50/40 text-emerald-900',
    amber: 'border-amber-200/80 bg-amber-50/40 text-amber-900',
    rose: 'border-rose-200/80 bg-rose-50/40 text-rose-900',
  };

  return (
    <div className={`card-interactive rounded-2xl border p-4 shadow-sm ${toneStyles[tone]}`}>
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-extrabold tracking-tight tabular-nums">
        <AnimatedNumber value={value} />
      </div>
    </div>
  );
}
