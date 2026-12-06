import { useMemo, useState } from 'react';
import { Copy, Download, Mail, Search, ShieldOff, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { AppStateResponse, EmailStatus } from '../types';
import { copyToClipboard } from '../utils/clipboard';

interface SheetsInboxTabProps {
  state: AppStateResponse;
  onStateUpdated: () => Promise<void>;
  onNotify?: (message: string, tone?: 'success' | 'info') => void;
}

type SubView = 'fcr' | 'non-fcr' | 'inbox' | 'rejections';

export function SheetsInboxTab({ state, onStateUpdated, onNotify }: SheetsInboxTabProps) {
  const [subView, setSubView] = useState<SubView>('fcr');
  const [selectedEmailId, setSelectedEmailId] = useState<number | null>(null);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | EmailStatus>('ALL');

  const q = searchQuery.trim().toLowerCase();

  const filteredFcr = useMemo(() => {
    if (!q) return state.fcrRequests;
    return state.fcrRequests.filter(
      (r) =>
        r.customer_number.toLowerCase().includes(q) ||
        r.issue.toLowerCase().includes(q) ||
        r.service.toLowerCase().includes(q) ||
        r.day_ist.toLowerCase().includes(q),
    );
  }, [state.fcrRequests, q]);

  const filteredNonFcr = useMemo(() => {
    return state.nonFcrRequests.filter((r) => {
      if (statusFilter !== 'ALL' && r.email_status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.customer_number.toLowerCase().includes(q) ||
        r.issue.toLowerCase().includes(q) ||
        r.service.toLowerCase().includes(q) ||
        r.day_ist.toLowerCase().includes(q)
      );
    });
  }, [state.nonFcrRequests, statusFilter, q]);

  const filteredEmails = useMemo(() => {
    if (!q) return state.emails;
    return state.emails.filter(
      (e) =>
        e.customer_number.toLowerCase().includes(q) ||
        e.subject.toLowerCase().includes(q) ||
        e.service.toLowerCase().includes(q) ||
        e.day_ist.toLowerCase().includes(q),
    );
  }, [state.emails, q]);

  const selectedEmail =
    filteredEmails.find((e) => e.id === selectedEmailId) || filteredEmails[0] || null;

  const handleReset = async () => {
    setResetting(true);
    setResetError(null);
    try {
      await api.resetAll();
      await onStateUpdated();
      onNotify?.('Cleared all sheet logs, emails, and rejections', 'info');
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Failed to clear logs');
    } finally {
      setResetting(false);
    }
  };

  const handleCopyEmail = async (body: string) => {
    const ok = await copyToClipboard(body);
    if (ok) onNotify?.('Email body copied to clipboard');
  };

  return (
    <div className="space-y-4">
      {resetError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700">
          {resetError}
        </div>
      )}

      {/* Navigation & Export Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'fcr' as const, label: `FCR_Requests (${state.fcrRequests.length})` },
            { id: 'non-fcr' as const, label: `Non_FCR_Requests (${state.nonFcrRequests.length})` },
            { id: 'inbox' as const, label: `Test Email Inbox (${state.emails.length})` },
            { id: 'rejections' as const, label: `Rejected Audit (${state.rejections.length})` },
          ].map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setSubView(pill.id)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                subView === pill.id
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/export/xlsx"
            download="MediBuddy_Voice_AI_Logs.xlsx"
            className="btn-shimmer inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700"
          >
            <Download className="h-3.5 w-3.5" />
            Export .xlsx (2 Sub-Sheets)
          </a>
          <a
            href="/api/export/csv/fcr"
            download="FCR_Requests.csv"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            FCR CSV
          </a>
          <a
            href="/api/export/csv/non-fcr"
            download="Non_FCR_Requests.csv"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Non-FCR CSV
          </a>
          <button
            type="button"
            onClick={handleReset}
            disabled={resetting}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear Logs
          </button>
        </div>
      </div>

      {/* Live Search & Filter Strip */}
      {subView !== 'rejections' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by Customer Number, Issue, Service, or IST Day..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs text-slate-900 transition focus:border-sky-500 focus:bg-white focus:outline-none"
            />
          </div>

          {subView === 'non-fcr' && (
            <div className="flex flex-wrap items-center gap-1.5">
              {(['ALL', 'SENT', 'DUPLICATE_SUPPRESSED', 'FAILED'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                    statusFilter === st
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Sub-view Content */}
      {subView === 'fcr' && (
        <section className="card-interactive overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
          <div className="border-b border-slate-100 px-5 py-3.5">
            <h3 className="text-sm font-bold text-slate-900">Sub-sheet: FCR_Requests</h3>
            <p className="text-xs text-slate-500">
              Logs every valid APPOINTMENT_RESCHEDULE &amp; APPOINTMENT_STATUS call including repeats (no email sent).
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Customer Number</th>
                  <th className="px-4 py-3 font-semibold">Issue</th>
                  <th className="px-4 py-3 font-semibold">Timestamp</th>
                  <th className="px-4 py-3 font-semibold">Service</th>
                  <th className="px-4 py-3 font-semibold">Day (IST)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredFcr.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-slate-500">
                      {state.fcrRequests.length === 0
                        ? 'No FCR rows logged yet. Run the 12-request test in the Voice AI Router tab.'
                        : 'No matching FCR rows for your search.'}
                    </td>
                  </tr>
                ) : (
                  filteredFcr.map((r, idx) => (
                    <tr
                      key={r.id}
                      style={{ animationDelay: `${Math.min(idx, 12) * 35}ms` }}
                      className="animate-msg-in transition-colors hover:bg-slate-50/70"
                    >
                      <td className="whitespace-nowrap px-4 py-3 font-mono font-medium text-slate-900">
                        {r.customer_number}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className="rounded-full bg-teal-50 px-2.5 py-0.5 font-medium text-teal-800">
                          {r.issue}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-600">
                        {r.timestamp}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-700">{r.service}</td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-700">
                        {r.day_ist}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {subView === 'non-fcr' && (
        <section className="card-interactive overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
          <div className="border-b border-slate-100 px-5 py-3.5">
            <h3 className="text-sm font-bold text-slate-900">Sub-sheet: Non_FCR_Requests</h3>
            <p className="text-xs text-slate-500">
              Logs Non-FCR escalations with deduplication per (Customer Number, Issue, Service, Day IST).
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Customer Number</th>
                  <th className="px-4 py-3 font-semibold">Issue</th>
                  <th className="px-4 py-3 font-semibold">Timestamp</th>
                  <th className="px-4 py-3 font-semibold">Service</th>
                  <th className="px-4 py-3 font-semibold">Day (IST)</th>
                  <th className="px-4 py-3 font-semibold">Email Status</th>
                  <th className="px-4 py-3 font-semibold">Email Sent At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredNonFcr.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                      {state.nonFcrRequests.length === 0
                        ? 'No Non-FCR rows logged yet. Run the 12-request test in the Voice AI Router tab.'
                        : 'No matching Non-FCR rows for your filter.'}
                    </td>
                  </tr>
                ) : (
                  filteredNonFcr.map((r, idx) => (
                    <tr
                      key={r.id}
                      style={{ animationDelay: `${Math.min(idx, 12) * 35}ms` }}
                      className="animate-msg-in transition-colors hover:bg-slate-50/70"
                    >
                      <td className="whitespace-nowrap px-4 py-3 font-mono font-medium text-slate-900">
                        {r.customer_number}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-800">
                        {r.issue}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-600">
                        {r.timestamp}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-700">{r.service}</td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-700">
                        {r.day_ist}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            r.email_status === 'SENT'
                              ? 'bg-emerald-50 text-emerald-700'
                              : r.email_status === 'DUPLICATE_SUPPRESSED'
                                ? 'bg-amber-50 text-amber-700'
                                : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {r.email_status}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-600">
                        {r.email_sent_at || '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {subView === 'inbox' && (
        <section className="grid overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm md:grid-cols-12">
          <div className="border-b border-slate-200 md:col-span-5 md:border-b-0 md:border-r">
            <div className="border-b border-slate-100 px-4 py-3 text-xs font-bold text-slate-700">
              Captured Non-FCR Email Alerts ({filteredEmails.length})
            </div>
            <div className="max-h-[460px] divide-y divide-slate-100 overflow-y-auto">
              {filteredEmails.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No matching emails dispatched yet.
                </div>
              ) : (
                filteredEmails.map((email, idx) => (
                  <button
                    key={email.id}
                    type="button"
                    onClick={() => setSelectedEmailId(email.id)}
                    style={{ animationDelay: `${Math.min(idx, 10) * 30}ms` }}
                    className={`animate-msg-in w-full px-4 py-3 text-left transition ${
                      selectedEmail?.id === email.id ? 'bg-sky-50 shadow-inner' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-slate-900">
                        {email.subject}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          email.status === 'SENT'
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {email.status}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                      <span className="font-mono">{email.customer_number}</span>
                      <span>IST {email.day_ist}</span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="p-5 md:col-span-7">
            {selectedEmail ? (
              <div key={selectedEmail.id} className="animate-fade-in space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <Mail className="h-3.5 w-3.5 text-sky-600" />
                      To: <span className="font-medium text-slate-800">{selectedEmail.recipient}</span>
                    </div>
                    <h4 className="mt-1 text-base font-bold text-slate-900">
                      {selectedEmail.subject}
                    </h4>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] text-slate-600">
                      mode: {selectedEmail.delivery_mode}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyEmail(selectedEmail.body)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Copy className="h-3 w-3" />
                      Copy
                    </button>
                  </div>
                </div>

                <pre className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-800">
                  {selectedEmail.body}
                </pre>

                <div className="grid grid-cols-1 gap-2 text-[11px] text-slate-500 sm:grid-cols-2">
                  <div>
                    Provider Message ID:{' '}
                    <span className="font-mono text-slate-700">
                      {selectedEmail.provider_message_id || 'N/A'}
                    </span>
                  </div>
                  <div>
                    Created:{' '}
                    <span className="font-mono text-slate-700">{selectedEmail.created_at}</span>
                  </div>
                </div>
                {selectedEmail.error_message && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                    Failure reason: {selectedEmail.error_message}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex h-64 items-center justify-center text-xs text-slate-400">
                Select an email message to inspect headers and body
              </div>
            )}
          </div>
        </section>
      )}

      {subView === 'rejections' && (
        <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
          <div className="border-b border-slate-100 px-5 py-3.5">
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <ShieldOff className="h-4 w-4 text-rose-600" />
              Rejected Webhook Requests (Zero Sheet Writes, Zero Emails)
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">HTTP</th>
                  <th className="px-4 py-3 font-semibold">Rejection Reason</th>
                  <th className="px-4 py-3 font-semibold">Payload Preview</th>
                  <th className="px-4 py-3 font-semibold">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.rejections.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-10 text-center text-slate-500">
                      No rejected requests yet. Try sending a Bad Secret or Invalid Issue test.
                    </td>
                  </tr>
                ) : (
                  state.rejections.map((rej) => (
                    <tr key={rej.id}>
                      <td className="whitespace-nowrap px-4 py-3 font-mono font-semibold text-rose-700">
                        {rej.status_code}
                      </td>
                      <td className="px-4 py-3 text-slate-800">{rej.reason}</td>
                      <td className="max-w-md truncate px-4 py-3 font-mono text-[11px] text-slate-500">
                        {rej.payload_preview}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-500">
                        {rej.created_at}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
