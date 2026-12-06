import { useMemo, useState } from 'react';
import { Check, Copy, Download, GitMerge, RotateCcw, ShieldCheck, Sliders } from 'lucide-react';
import { copyToClipboard } from '../utils/clipboard';
import {
  CONSULTATION_METRICS,
  DEFAULT_PERSONAL_ANSWER,
  DELIVERY_METRICS,
  EXCLUDED_METRICS,
  FAIRNESS_GUARDRAILS,
  ISSUE_TREE_BRANCHES,
  POOR_CONSULT_SIGNALS,
} from '../data/caseStudyData';

interface PartnerProfile {
  name: string;
  availableSkus: number;
  totalSkus: number;
  otdSla: number;
  etaHours: 24 | 48 | 72;
  marginScore: number;
  accuracyScore: number;
  serviceable: boolean;
}

const SCENARIO_PRESETS: Record<string, { label: string; orderValue: number; isAcute: boolean; partners: PartnerProfile[] }> = {
  full: {
    label: 'Scenario A: Full Inventory Available',
    orderValue: 1250,
    isAcute: true,
    partners: [
      { name: 'PharmaExpress', availableSkus: 4, totalSkus: 4, otdSla: 96, etaHours: 24, marginScore: 76, accuracyScore: 99, serviceable: true },
      { name: 'MedPlus Hub', availableSkus: 4, totalSkus: 4, otdSla: 91, etaHours: 48, marginScore: 88, accuracyScore: 98, serviceable: true },
      { name: 'CareMeds Local', availableSkus: 3, totalSkus: 4, otdSla: 89, etaHours: 24, marginScore: 84, accuracyScore: 97, serviceable: true },
    ],
  },
  split: {
    label: 'Scenario B: No Single Partner Has All Medicines',
    orderValue: 1480,
    isAcute: true,
    partners: [
      { name: 'PharmaExpress', availableSkus: 3, totalSkus: 4, otdSla: 95, etaHours: 24, marginScore: 78, accuracyScore: 99, serviceable: true },
      { name: 'MedPlus Hub', availableSkus: 2, totalSkus: 4, otdSla: 92, etaHours: 48, marginScore: 88, accuracyScore: 99, serviceable: true },
      { name: 'CareMeds Local', availableSkus: 1, totalSkus: 4, otdSla: 86, etaHours: 48, marginScore: 82, accuracyScore: 96, serviceable: true },
    ],
  },
  lowValueSplit: {
    label: 'Scenario C: Low-Value Order with Missing SKU',
    orderValue: 290,
    isAcute: false,
    partners: [
      { name: 'PharmaExpress', availableSkus: 2, totalSkus: 3, otdSla: 94, etaHours: 24, marginScore: 74, accuracyScore: 99, serviceable: true },
      { name: 'MedPlus Hub', availableSkus: 2, totalSkus: 3, otdSla: 90, etaHours: 48, marginScore: 86, accuracyScore: 98, serviceable: true },
      { name: 'CareMeds Local', availableSkus: 1, totalSkus: 3, otdSla: 85, etaHours: 72, marginScore: 80, accuracyScore: 96, serviceable: true },
    ],
  },
};

const SLA_SERIES = [
  { day: 'Mon', baseline: 93, current: 91 },
  { day: 'Tue', baseline: 92, current: 88 },
  { day: 'Wed', baseline: 92, current: 82 },
  { day: 'Thu', baseline: 91, current: 77 },
  { day: 'Fri', baseline: 93, current: 74 },
  { day: 'Sat', baseline: 91, current: 71 },
  { day: 'Sun', baseline: 92, current: 63 },
];

interface ControlTowerTabProps {
  onNotify?: (message: string, tone?: 'success' | 'info') => void;
}

export function ControlTowerTab({ onNotify }: ControlTowerTabProps) {
  const [selectedBranchId, setSelectedBranchId] = useState(ISSUE_TREE_BRANCHES[1].id);
  const [activeSlaIdx, setActiveSlaIdx] = useState(6);
  const [scenarioKey, setScenarioKey] = useState<'full' | 'split' | 'lowValueSplit'>('split');
  const [weights, setWeights] = useState({
    fill: 35,
    otd: 25,
    eta: 20,
    margin: 12,
    accuracy: 8,
  });

  const [personalAnswer, setPersonalAnswer] = useState(DEFAULT_PERSONAL_ANSWER);
  const [copiedAnswer, setCopiedAnswer] = useState(false);

  const selectedBranch =
    ISSUE_TREE_BRANCHES.find((b) => b.id === selectedBranchId) || ISSUE_TREE_BRANCHES[0];

  const scenario = SCENARIO_PRESETS[scenarioKey];
  const totalWeight =
    weights.fill + weights.otd + weights.eta + weights.margin + weights.accuracy || 1;

  const scoredPartners = useMemo(() => {
    const etaToScore = (h: 24 | 48 | 72) => (h === 24 ? 100 : h === 48 ? 65 : 30);
    return scenario.partners
      .map((p) => {
        const fillPct = (p.availableSkus / p.totalSkus) * 100;
        const score =
          (fillPct * weights.fill +
            p.otdSla * weights.otd +
            etaToScore(p.etaHours) * weights.eta +
            p.marginScore * weights.margin +
            p.accuracyScore * weights.accuracy) /
          totalWeight;
        return { ...p, fillPct, score: Number(score.toFixed(1)) };
      })
      .sort((a, b) => b.score - a.score);
  }, [scenario, weights, totalWeight]);

  const anyFullPartner = scoredPartners.some((p) => p.availableSkus === p.totalSkus);
  const wordCount = personalAnswer.trim() ? personalAnswer.trim().split(/\s+/).length : 0;

  const handleCopyPersonal = async () => {
    const ok = await copyToClipboard(personalAnswer);
    if (ok) {
      setCopiedAnswer(true);
      onNotify?.('Personal Question answer copied to clipboard');
      setTimeout(() => setCopiedAnswer(false), 2000);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="card-interactive flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-700">
            Selected Case Study: Case Study 1 — Control Tower
          </span>
          <h2 className="mt-2 text-lg font-bold text-slate-900">
            Online Consultation &amp; Medicine Delivery Control Tower
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Structured answers for Tasks 1–5, interactive diagnostics &amp; partner allocation simulator, plus Personal Question (&le;200 words).
          </p>
        </div>

        <a
          href="/api/export/doc/case-study-1"
          download="case-study-1-control-tower.md"
          className="btn-shimmer inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-sky-700"
        >
          <Download className="h-4 w-4" />
          Download Case Study (.md)
        </a>
      </section>

      {/* Task 1: Consultation Metrics */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h3 className="text-base font-bold text-slate-900">
          Task 1: Top 5 Consultation Experience Metrics
        </h3>
        <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Metric</th>
                <th className="px-4 py-3 font-semibold">Definition</th>
                <th className="px-4 py-3 font-semibold">Why It Matters</th>
                <th className="px-4 py-3 font-semibold">Target Setting</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {CONSULTATION_METRICS.map((m) => (
                <tr key={m.name} className="align-top hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-semibold text-slate-900">{m.name}</td>
                  <td className="px-4 py-3 text-slate-700">{m.definition}</td>
                  <td className="px-4 py-3 text-slate-600">{m.whyItMatters}</td>
                  <td className="px-4 py-3 font-medium text-sky-800">{m.target}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="text-xs font-semibold text-slate-800">Why Other Metrics Were Excluded</div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {EXCLUDED_METRICS.map((ex) => (
              <div key={ex.metric} className="rounded-lg bg-white p-2.5 text-xs border border-slate-200/70">
                <span className="font-semibold text-slate-900">{ex.metric}:</span>{' '}
                <span className="text-slate-600">{ex.reason}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Task 2: Interactive Root Cause Issue Tree */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <GitMerge className="h-4 w-4 text-sky-600" />
              Task 2: Root Cause Issue Tree — 10-Min Call SLA Drop (92% &rarr; 78%)
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Select a day on the SLA trend or click a diagnostic branch below to inspect root causes and actions.
            </p>
          </div>
        </div>

        {/* Interactive SVG SLA Trend Visual */}
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-800">
              Weekly 10-Min Connect SLA Trend (Baseline 92% vs Last Week 78% avg)
            </span>
            <span className="rounded-full bg-white px-2.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700 shadow-sm">
              {SLA_SERIES[activeSlaIdx].day}: Baseline {SLA_SERIES[activeSlaIdx].baseline}% vs Actual{' '}
              <span className="text-rose-600">{SLA_SERIES[activeSlaIdx].current}%</span>
            </span>
          </div>

          <svg viewBox="0 0 600 130" className="h-32 w-full overflow-visible">
            {[60, 75, 90].map((val) => {
              const y = 110 - ((val - 55) / 45) * 90;
              return (
                <g key={val}>
                  <line x1="36" y1={y} x2="580" y2={y} stroke="#E2E8F0" strokeDasharray="3 3" />
                  <text x="6" y={y + 4} fontSize="10" fill="#64748B">
                    {val}%
                  </text>
                </g>
              );
            })}
            <polyline
              fill="none"
              stroke="#0284C7"
              strokeWidth="2.5"
              strokeDasharray="5 4"
              points={SLA_SERIES.map((d, i) => {
                const x = 60 + i * 84;
                const y = 110 - ((d.baseline - 55) / 45) * 90;
                return `${x},${y}`;
              }).join(' ')}
            />
            <polyline
              fill="none"
              stroke="#E11D48"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="animate-chart-draw"
              points={SLA_SERIES.map((d, i) => {
                const x = 60 + i * 84;
                const y = 110 - ((d.current - 55) / 45) * 90;
                return `${x},${y}`;
              }).join(' ')}
            />
            {SLA_SERIES.map((d, i) => {
              const x = 60 + i * 84;
              const yCur = 110 - ((d.current - 55) / 45) * 90;
              const yBase = 110 - ((d.baseline - 55) / 45) * 90;
              const selected = activeSlaIdx === i;
              return (
                <g
                  key={d.day}
                  onClick={() => setActiveSlaIdx(i)}
                  className="cursor-pointer"
                >
                  <circle cx={x} cy={yBase} r="3.5" fill="#0284C7" />
                  {selected && (
                    <circle cx={x} cy={yCur} r="8" fill="none" stroke="#E11D48" strokeWidth="1.5" opacity="0.6">
                      <animate attributeName="r" values="5;12;5" dur="2.2s" repeatCount="indefinite" />
                      <animate attributeName="opacity" values="0.7;0;0.7" dur="2.2s" repeatCount="indefinite" />
                    </circle>
                  )}
                  <circle
                    cx={x}
                    cy={yCur}
                    r={selected ? '6' : '4.5'}
                    fill={selected ? '#BE123C' : '#E11D48'}
                    stroke="#FFFFFF"
                    strokeWidth="2"
                    className="transition-all duration-200"
                  />
                  <text
                    x={x}
                    y="126"
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight={selected ? '700' : '500'}
                    fill={selected ? '#0F172A' : '#64748B'}
                  >
                    {d.day}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-12">
          <div className="space-y-2 md:col-span-5">
            {ISSUE_TREE_BRANCHES.map((branch) => {
              const active = branch.id === selectedBranch.id;
              return (
                <button
                  key={branch.id}
                  type="button"
                  onClick={() => setSelectedBranchId(branch.id)}
                  className={`w-full rounded-xl border p-3.5 text-left transition ${
                    active
                      ? 'border-sky-500 bg-sky-50/70 shadow-sm'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-bold text-slate-900">{branch.title}</div>
                  <div className="mt-1 text-[11px] font-medium text-sky-700">{branch.priority}</div>
                </button>
              );
            })}
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-5 md:col-span-7">
            <h4 className="text-sm font-bold text-slate-900">{selectedBranch.title}</h4>
            <div className="mt-3 space-y-3 text-xs">
              <div>
                <div className="font-semibold text-slate-800">What to Check First</div>
                <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-700">
                  {selectedBranch.firstChecks.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>
              <div>
                <div className="font-semibold text-slate-800">Data &amp; Tables Needed</div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {selectedBranch.dataNeeded.map((d) => (
                    <code key={d} className="rounded-md bg-white px-2 py-1 text-[11px] text-slate-700 border border-slate-200">
                      {d}
                    </code>
                  ))}
                </div>
              </div>
              <div>
                <div className="font-semibold text-slate-800">Likely Root Causes</div>
                <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-700">
                  {selectedBranch.likelyCauses.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sky-900">
                <strong>Control Tower Fix:</strong> {selectedBranch.actionPlan}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Task 3: Detecting Poor Consultations */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h3 className="text-base font-bold text-slate-900">
          Task 3: Flagging Poor Consultations Without Fair-Doctor Bias
        </h3>
        <div className="mt-4 grid gap-6 md:grid-cols-2">
          <div className="space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Multi-Signal Composite Quality Rubric
            </div>
            {POOR_CONSULT_SIGNALS.map((s) => (
              <div key={s.signal} className="rounded-xl border border-slate-200 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">{s.signal}</span>
                  <span className="rounded-full bg-amber-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-800">
                    {s.weight}
                  </span>
                </div>
                <p className="mt-1 text-slate-600">{s.detail}</p>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-emerald-800">
              <ShieldCheck className="h-4 w-4" />
              Fairness Guardrails Protecting Good Doctors
            </div>
            <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-slate-700">
              {FAIRNESS_GUARDRAILS.map((g) => (
                <li key={g} className="flex gap-2">
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600" />
                  <span>{g}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Task 4: Delivery Metrics */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h3 className="text-base font-bold text-slate-900">
          Task 4: Top 5 Medicine Delivery Experience Metrics
        </h3>
        <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Metric</th>
                <th className="px-4 py-3 font-semibold">Definition</th>
                <th className="px-4 py-3 font-semibold">Why It Matters</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {DELIVERY_METRICS.map((m) => (
                <tr key={m.name} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-semibold text-slate-900">{m.name}</td>
                  <td className="px-4 py-3 text-slate-700">{m.definition}</td>
                  <td className="px-4 py-3 text-slate-600">{m.whyItMatters}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Task 5: Interactive Pharmacy Partner Allocation Simulator */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Sliders className="h-4 w-4 text-sky-600" />
              Task 5: Pharmacy Partner Allocation Scoring Simulator
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Formula: Score(p) = weighted sum of Fill Probability, Historical OTD SLA, ETA Speed, Margin, and Accuracy (normalized to 100).
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['full', 'split', 'lowValueSplit'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setScenarioKey(k)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  scenarioKey === k
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {SCENARIO_PRESETS[k].label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 grid gap-6 lg:grid-cols-12">
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 lg:col-span-5">
            <div className="text-xs font-semibold text-slate-800">
              Adjust Scoring Weights (Raw Sum: {totalWeight}%)
            </div>
            {(
              [
                ['fill', 'Stock Fill Probability'],
                ['otd', 'Historical OTD SLA'],
                ['eta', 'Promised ETA Speed'],
                ['margin', 'Partner Margin Score'],
                ['accuracy', 'Order Accuracy'],
              ] as const
            ).map(([key, label]) => (
              <div key={key}>
                <div className="flex justify-between text-xs text-slate-700">
                  <span>{label}</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {weights[key]} ({Math.round((weights[key] / totalWeight) * 100)}%)
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={60}
                  value={weights[key]}
                  onChange={(e) => setWeights((prev) => ({ ...prev, [key]: Number(e.target.value) }))}
                  className="mt-1 w-full accent-sky-600"
                />
              </div>
            ))}
          </div>

          <div className="space-y-4 lg:col-span-7">
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3.5 py-2.5 font-semibold">Rank &amp; Partner</th>
                    <th className="px-3.5 py-2.5 font-semibold">SKU Fill</th>
                    <th className="px-3.5 py-2.5 font-semibold">OTD SLA</th>
                    <th className="px-3.5 py-2.5 font-semibold">ETA</th>
                    <th className="px-3.5 py-2.5 font-semibold">Composite Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {scoredPartners.map((p, idx) => (
                    <tr
                      key={p.name}
                      className={`transition-colors duration-300 ${
                        idx === 0 ? 'bg-sky-50/70' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="px-3.5 py-2.5 font-semibold text-slate-900">
                        #{idx + 1} {p.name}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono tabular-nums">
                        {p.availableSkus}/{p.totalSkus} ({Math.round(p.fillPct)}%)
                      </td>
                      <td className="px-3.5 py-2.5 font-mono tabular-nums">{p.otdSla}%</td>
                      <td className="px-3.5 py-2.5 font-mono tabular-nums">{p.etaHours}h</td>
                      <td className="px-3.5 py-2.5 font-mono font-bold text-sky-700 tabular-nums">
                        <div className="flex items-center gap-2">
                          <div className="h-2 w-16 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ease-out ${
                                idx === 0 ? 'bg-sky-600' : 'bg-slate-400'
                              }`}
                              style={{ width: `${Math.min(100, Math.max(0, p.score))}%` }}
                            />
                          </div>
                          <span>{p.score} / 100</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4 text-xs leading-relaxed text-slate-800">
              <div className="font-bold text-sky-900">Automated Allocation Decision:</div>
              {anyFullPartner ? (
                <p className="mt-1">
                  <strong>Single-Partner Fulfillment:</strong> Allocate 100% of order (₹{scenario.orderValue}) to{' '}
                  <strong>{scoredPartners[0].name}</strong> (Score {scoredPartners[0].score}/100, full SKU fill in {scoredPartners[0].etaHours}h).
                </p>
              ) : scenario.orderValue >= 500 || scenario.isAcute ? (
                <p className="mt-1">
                  <strong>Smart 2-Partner Split Fulfillment:</strong> No single partner holds all SKUs, and order value (₹{scenario.orderValue}) / acute priority clears margin guardrails. Route primary SKUs to{' '}
                  <strong>{scoredPartners[0].name}</strong> ({scoredPartners[0].availableSkus}/{scoredPartners[0].totalSkus} SKUs, {scoredPartners[0].etaHours}h) and remaining SKU to{' '}
                  <strong>{scoredPartners[1].name}</strong> under a unified in-app tracker with no extra fee.
                </p>
              ) : (
                <p className="mt-1">
                  <strong>Customer Substitution / Partial Confirm:</strong> Order value (₹{scenario.orderValue}) is below split-shipping viability. Prompt customer in-app with approved generic/brand-equivalent substitution at{' '}
                  <strong>{scoredPartners[0].name}</strong> or confirm partial fulfillment before dispatch.
                </p>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Personal Question (Max 200 Words) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Personal Question (Max 200 Words)
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              &ldquo;Out of all the startups in the ecosystem, why do you want to join MediBuddy, and what would you like to achieve here?&rdquo;
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`rounded-full px-3 py-1 font-mono text-xs font-semibold tabular-nums ${
                wordCount <= 200 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
              }`}
            >
              {wordCount} / 200 words
            </span>
            <button
              type="button"
              onClick={() => {
                setPersonalAnswer(DEFAULT_PERSONAL_ANSWER);
                onNotify?.('Personal answer restored to default draft', 'info');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Draft
            </button>
            <button
              type="button"
              onClick={handleCopyPersonal}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {copiedAnswer ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedAnswer ? 'Copied!' : 'Copy Text'}
            </button>
          </div>
        </div>

        <textarea
          rows={7}
          value={personalAnswer}
          onChange={(e) => setPersonalAnswer(e.target.value)}
          className="mt-3 w-full rounded-xl border border-slate-300 p-3.5 text-sm leading-relaxed text-slate-800 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
        />
      </section>
    </div>
  );
}
