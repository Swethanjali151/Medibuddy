import { useEffect, useState } from 'react';
import { Check, Copy, Download, FileText, GitBranch, Lock, ShieldCheck } from 'lucide-react';
import { api } from '../api';

export function N8nExportTab() {
  const [n8nJson, setN8nJson] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [showJson, setShowJson] = useState(false);

  useEffect(() => {
    api
      .fetchN8nJsonText()
      .then(setN8nJson)
      .catch(() => setN8nJson(''));
  }, []);

  const handleCopy = async () => {
    if (!n8nJson) return;
    await navigator.clipboard.writeText(n8nJson);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
              <ShieldCheck className="h-3.5 w-3.5" />
              Sanitized &bull; Zero Hardcoded Secrets or Credentials
            </div>
            <h2 className="mt-2.5 text-lg font-bold text-slate-900">
              Exportable n8n Workflow &amp; Submission Artifacts
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-600">
              Ready to import into n8n Cloud or Self-Hosted. Uses n8n Header Auth credentials, Google Sheets OAuth2,
              Gmail OAuth2, and <code className="rounded bg-slate-100 px-1 text-xs">$vars.TEST_ALERT_EMAIL</code>.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <a
              href="/api/export/n8n"
              download="medibuddy-voice-ai-routing.n8n.json"
              className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-sky-700"
            >
              <Download className="h-4 w-4" />
              Download n8n Workflow JSON
            </a>
            <a
              href="/api/export/doc/implementation-note"
              download="implementation-note.md"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <FileText className="h-4 w-4" />
              Implementation Note (.md)
            </a>
            <a
              href="/api/export/doc/checklist"
              download="SUBMISSION_CHECKLIST.md"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <FileText className="h-4 w-4" />
              Submission Checklist
            </a>
          </div>
        </div>

        {/* Visual Node Map */}
        <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            <GitBranch className="h-4 w-4 text-sky-600" />
            n8n Canvas Node Topology
          </div>
          <div className="grid gap-3 md:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-xs font-bold text-slate-900">1. Webhook + Validation</div>
              <p className="mt-1 text-xs text-slate-600">
                Header Auth check &rarr; Code node validates enums &amp; converts ISO-8601 timestamp to{' '}
                <code className="text-[11px]">Asia/Kolkata</code> &rarr; 400 Bad Request on invalid payloads.
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-xs font-bold text-teal-800">2. FCR Branch</div>
              <p className="mt-1 text-xs text-slate-600">
                <code className="text-[11px]">APPOINTMENT_STATUS</code> &amp;{' '}
                <code className="text-[11px]">APPOINTMENT_RESCHEDULE</code> append directly to{' '}
                <strong>FCR_Requests</strong> with retry-on-fail.
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-xs font-bold text-amber-800">3. Non-FCR Dedup Guard</div>
              <p className="mt-1 text-xs text-slate-600">
                Checks existing Sheet rows + <code className="text-[11px]">$getWorkflowStaticData</code> atomic lock on{' '}
                <code className="text-[11px]">[customer, issue, service, day_ist]</code>.
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-xs font-bold text-emerald-800">4. Send &amp; Confirm</div>
              <p className="mt-1 text-xs text-slate-600">
                Gmail sends <code className="text-[11px]">service | issue</code>. Marks <strong>SENT</strong> only if
                provider returns message ID; else releases lock &amp; logs <strong>FAILED</strong>.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Setup Steps & Concurrency Explanation */}
      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Lock className="h-4 w-4 text-sky-600" />
            Import &amp; Credential Setup in n8n
          </h3>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-xs leading-relaxed text-slate-700">
            <li>
              Import <strong>medibuddy-voice-ai-routing.n8n.json</strong> via <em>Workflows &rarr; Import from File</em>.
            </li>
            <li>
              Create a <strong>Header Auth</strong> credential named <code className="rounded bg-slate-100 px-1">x-webhook-secret</code> and attach it to the Webhook node.
            </li>
            <li>
              Connect your <strong>Google Sheets OAuth2</strong> and <strong>Gmail OAuth2</strong> credentials to the Sheet &amp; Gmail nodes.
            </li>
            <li>
              Upload <code className="rounded bg-slate-100 px-1">sample-google-sheet.xlsx</code> (from Sheets &amp; Inbox export) into Google Sheets, ensure Column A is formatted as <strong>Plain Text</strong>, and set <code className="rounded bg-slate-100 px-1">GOOGLE_SHEET_ID</code> + <code className="rounded bg-slate-100 px-1">TEST_ALERT_EMAIL</code> in n8n Variables.
            </li>
            <li>Activate the workflow and send the 12 test webhooks concurrently to demo live!</li>
          </ol>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="text-sm font-semibold text-slate-900">
            Handling 100+ Calls/Min, Concurrency &amp; Retries
          </h3>
          <ul className="mt-3 space-y-2 text-xs leading-relaxed text-slate-700">
            <li>
              <strong>Race-Condition Protection:</strong> Reading Google Sheets before writing is non-atomic under parallel bursts. Our local backend acquires an atomic SQLite <code className="rounded bg-slate-100 px-1">BEGIN IMMEDIATE</code> lock before emailing; the n8n workflow enforces a pre-send <code className="rounded bg-slate-100 px-1">staticData</code> lock (upgradable to Redis <code className="rounded bg-slate-100 px-1">SET NX EX 172800</code> in multi-worker clusters).
            </li>
            <li>
              <strong>Rate-Limit Resilience:</strong> Google Sheets &amp; Gmail nodes configure exponential <code className="rounded bg-slate-100 px-1">retryOnFail</code> for <code className="rounded bg-slate-100 px-1">429</code> throttling.
            </li>
            <li>
              <strong>Safe Failure Semantics:</strong> Only provider-confirmed deliveries transition the lock to <code className="rounded bg-slate-100 px-1">SENT</code>; hard send failures release the in-flight lock and log <code className="rounded bg-slate-100 px-1">FAILED</code> so retries never silently lose alerts or duplicate-send.
            </li>
          </ul>
        </section>
      </div>

      {/* Collapsible Sanitized JSON Preview */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Sanitized n8n Workflow JSON Preview
            </h3>
            <p className="text-xs text-slate-500">
              Verified free of API tokens, webhook secrets, spreadsheet IDs, or personal emails.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied!' : 'Copy JSON'}
            </button>
            <button
              type="button"
              onClick={() => setShowJson((v) => !v)}
              className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200"
            >
              {showJson ? 'Hide JSON' : 'Inspect JSON'}
            </button>
          </div>
        </div>

        {showJson && (
          <pre className="mt-4 max-h-96 overflow-auto rounded-xl bg-slate-900 p-4 font-mono text-[11px] leading-relaxed text-slate-100">
            {n8nJson || 'Loading workflow JSON...'}
          </pre>
        )}
      </section>
    </div>
  );
}
