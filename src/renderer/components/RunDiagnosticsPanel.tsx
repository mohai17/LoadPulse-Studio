import React, { useState } from 'react';
import {
  Activity,
  AlertCircle,
  BookmarkCheck,
  CheckCircle2,
  Download,
  Gauge,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { FailureArtifact, SelfHealingEvent, TestRun } from '@shared/types';

interface Props {
  runs: TestRun[];
  selectedRun: TestRun | null;
  onSelectRun: (run: TestRun) => void;
  onSetBaseline: (runId: string) => Promise<void>;
  onDeleteRun: (runId: string) => Promise<void>;
  onApproveHealed: (flowId: string, event: SelfHealingEvent) => Promise<void>;
  onExportHtml: (runId: string) => Promise<void>;
  onExportWebVitalsCsv: (runId: string) => Promise<void>;
}

function getVitalBadge(metric: 'lcp' | 'fcp' | 'inp' | 'cls' | 'ttfb', val: number): {
  label: string;
  classes: string;
} {
  const limits: Record<string, [number, number]> = {
    lcp: [2500, 4000],
    fcp: [1800, 3000],
    inp: [200, 500],
    cls: [0.1, 0.25],
    ttfb: [800, 1800],
  };
  const [good, poor] = limits[metric];
  if (val <= good) {
    return { label: 'Good', classes: 'bg-emerald-950 text-emerald-300 border-emerald-500/40' };
  }
  if (val <= poor) {
    return { label: 'Needs Improvement', classes: 'bg-amber-950 text-amber-300 border-amber-500/40' };
  }
  return { label: 'Poor', classes: 'bg-rose-950 text-rose-300 border-rose-500/40' };
}

export const RunDiagnosticsPanel: React.FC<Props> = ({
  runs,
  selectedRun,
  onSelectRun,
  onSetBaseline,
  onDeleteRun,
  onApproveHealed,
  onExportHtml,
  onExportWebVitalsCsv,
}) => {
  const [activeFailure, setActiveFailure] = useState<FailureArtifact | null>(null);
  const [subTab, setSubTab] = useState<'overview' | 'vitals' | 'failures'>('overview');

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Run History List */}
      <div className="lg:col-span-4 rounded-xl border border-slate-800 bg-surface-900 p-4 space-y-3">
        <h2 className="text-sm font-semibold text-white">Test Run History ({runs.length})</h2>
        {runs.length === 0 ? (
          <p className="text-xs text-slate-500 py-8 text-center">No test runs yet.</p>
        ) : (
          <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
            {runs.map((r) => {
              const active = selectedRun?.id === r.id;
              return (
                <div
                  key={r.id}
                  onClick={() => {
                    onSelectRun(r);
                    setActiveFailure(null);
                  }}
                  className={`cursor-pointer rounded-lg border p-3 transition ${
                    active
                      ? 'border-indigo-500 bg-indigo-950/30'
                      : 'border-slate-800 bg-surface-950 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-white flex items-center gap-1.5">
                        {r.flowName}
                        {r.isBaseline && (
                          <span className="rounded bg-amber-900/60 border border-amber-500/40 px-1.5 py-0.5 text-[10px] text-amber-200">
                            Baseline
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {new Date(r.startedAt).toLocaleString()} • {r.config.mode.toUpperCase()}
                      </div>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteRun(r.id);
                      }}
                      className="text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="mt-2 flex items-center justify-between text-[11px]">
                    <span className={r.slaPassed ? 'text-emerald-400 font-medium' : 'text-rose-400 font-medium'}>
                      {r.slaPassed ? 'SLA Passed' : 'SLA Failed'}
                    </span>
                    <span className="text-slate-400">
                      P95: {r.summary.stepLatencyP95Ms}ms | Err: {r.summary.errorRatePct}%
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Selected Run Diagnostics */}
      <div className="lg:col-span-8 space-y-4">
        {!selectedRun ? (
          <div className="rounded-xl border border-slate-800 bg-surface-900 p-12 text-center text-sm text-slate-500">
            Select a test run to inspect step breakdown, backend/frontend split, Blazor SignalR health, and failure captures.
          </div>
        ) : (
          <>
            {/* Top Summary Header */}
            <div className="rounded-xl border border-slate-800 bg-surface-900 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-white flex items-center gap-2">
                    {selectedRun.flowName}
                    {selectedRun.slaPassed ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-950 border border-emerald-500/40 px-2.5 py-0.5 text-xs text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" /> SLA Passed
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-950 border border-rose-500/40 px-2.5 py-0.5 text-xs text-rose-300">
                        <XCircle className="h-3.5 w-3.5" /> SLA Failed
                      </span>
                    )}
                    {selectedRun.summary.hostConfidence && (
                      <span
                        title={selectedRun.summary.hostConfidenceReason}
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs ${
                          selectedRun.summary.hostConfidence === 'skewed'
                            ? 'bg-rose-950 border-rose-500/40 text-rose-300'
                            : selectedRun.summary.hostConfidence === 'caution'
                            ? 'bg-amber-950 border-amber-500/40 text-amber-300'
                            : 'bg-sky-950 border-sky-500/40 text-sky-300'
                        }`}
                      >
                        Host: {selectedRun.summary.hostConfidence === 'skewed' ? 'Skewed' : selectedRun.summary.hostConfidence === 'caution' ? 'Caution' : 'Valid'}
                      </span>
                    )}
                  </h3>
                  <p className="text-xs text-slate-400">
                    Run {selectedRun.id} • Status: {selectedRun.status}
                    {selectedRun.abortReason ? ` (${selectedRun.abortReason})` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => onSetBaseline(selectedRun.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-950/30 hover:bg-amber-950/60 px-3 py-1.5 text-xs font-medium text-amber-200"
                  >
                    <BookmarkCheck className="h-3.5 w-3.5" />
                    {selectedRun.isBaseline ? 'Pinned Baseline' : 'Pin as Baseline'}
                  </button>
                  <button
                    onClick={() => onExportHtml(selectedRun.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <Download className="h-3.5 w-3.5" /> Export HTML
                  </button>
                </div>
              </div>

              {selectedRun.slaFailures.length > 0 && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-950/30 p-2.5 text-xs text-rose-200 space-y-1">
                  {selectedRun.slaFailures.map((f, i) => (
                    <div key={i}>• {f}</div>
                  ))}
                </div>
              )}

              {/* Backend vs Frontend Split Bar */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Backend / Network Wait ({selectedRun.summary.backendWaitPct}%)</span>
                  <span>Browser JS & Rendering ({selectedRun.summary.frontendRenderPct}%)</span>
                </div>
                <div className="h-2.5 w-full rounded-full overflow-hidden bg-slate-800 flex">
                  <div
                    className="bg-sky-500 h-full"
                    style={{ width: `${selectedRun.summary.backendWaitPct}%` }}
                  />
                  <div
                    className="bg-amber-500 h-full"
                    style={{ width: `${selectedRun.summary.frontendRenderPct}%` }}
                  />
                </div>
              </div>

              {/* Metrics Grid */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5 text-xs">
                <div className="rounded-lg bg-surface-950 border border-slate-800 p-2.5">
                  <div className="text-slate-400">Avg RPS</div>
                  <div className="text-base font-bold text-white">{selectedRun.summary.avgRps}</div>
                </div>
                <div className="rounded-lg bg-surface-950 border border-slate-800 p-2.5">
                  <div className="text-slate-400">Step P95</div>
                  <div className="text-base font-bold text-indigo-300">{selectedRun.summary.stepLatencyP95Ms} ms</div>
                </div>
                <div className="rounded-lg bg-surface-950 border border-slate-800 p-2.5">
                  <div className="text-slate-400">LCP P95</div>
                  <div className="text-base font-bold text-amber-300">{selectedRun.summary.lcpP95Ms} ms</div>
                </div>
                <div className="rounded-lg bg-surface-950 border border-slate-800 p-2.5">
                  <div className="text-slate-400">Blazor DOM Patch</div>
                  <div className="text-base font-bold text-purple-300">{selectedRun.summary.blazorDomPatchAvgMs} ms</div>
                </div>
                <div className="rounded-lg bg-surface-950 border border-slate-800 p-2.5">
                  <div className="text-slate-400">WS Disconnects</div>
                  <div className="text-base font-bold text-rose-300">{selectedRun.summary.signalRDisconnects}</div>
                </div>
              </div>
            </div>

            {/* Sub-navigation inside Selected Run */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-surface-900 p-2 text-xs">
              <div className="flex gap-1.5">
                {[
                  { id: 'overview', label: 'Overview & Steps', icon: Activity },
                  { id: 'vitals', label: 'Web Vitals Report', icon: Gauge },
                  { id: 'failures', label: `Failures & Healing (${selectedRun.failures.length})`, icon: AlertCircle },
                ].map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      onClick={() => setSubTab(t.id as typeof subTab)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
                        subTab === t.id
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-300 hover:bg-surface-800'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {t.label}
                    </button>
                  );
                })}
              </div>
              <button
                onClick={() => onExportWebVitalsCsv(selectedRun.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 hover:border-indigo-500 px-3 py-1.5 text-slate-200"
              >
                <Download className="h-3.5 w-3.5" /> Export Web Vitals CSV
              </button>
            </div>

            {subTab === 'vitals' && (
              <div className="space-y-4">
                {/* Core Web Vitals Scorecard */}
                <div className="rounded-xl border border-slate-800 bg-surface-900 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                      <Gauge className="h-4 w-4 text-amber-400" />
                      Core Web Vitals Report (Google P95 Thresholds)
                    </h4>
                    <span className="text-[11px] text-slate-400">
                      DCL Avg: {selectedRun.summary.domContentLoadedAvgMs ?? 0} ms | Page Load Avg: {selectedRun.summary.pageLoadAvgMs ?? 0} ms
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                    {[
                      {
                        key: 'lcp' as const,
                        title: 'LCP (Largest Paint)',
                        p95: selectedRun.summary.lcpP95Ms,
                        avg: selectedRun.summary.lcpAvgMs ?? selectedRun.summary.lcpP95Ms,
                        unit: 'ms',
                        target: '<= 2500 ms',
                      },
                      {
                        key: 'fcp' as const,
                        title: 'FCP (First Paint)',
                        p95: selectedRun.summary.fcpP95Ms ?? selectedRun.summary.fcpAvgMs ?? 0,
                        avg: selectedRun.summary.fcpAvgMs ?? 0,
                        unit: 'ms',
                        target: '<= 1800 ms',
                      },
                      {
                        key: 'inp' as const,
                        title: 'INP (Interaction)',
                        p95: selectedRun.summary.inpP95Ms ?? selectedRun.summary.inpAvgMs,
                        avg: selectedRun.summary.inpAvgMs,
                        unit: 'ms',
                        target: '<= 200 ms',
                      },
                      {
                        key: 'cls' as const,
                        title: 'CLS (Layout Shift)',
                        p95: selectedRun.summary.clsP95 ?? selectedRun.summary.clsAvg ?? 0,
                        avg: selectedRun.summary.clsAvg ?? 0,
                        unit: '',
                        target: '<= 0.1',
                      },
                      {
                        key: 'ttfb' as const,
                        title: 'TTFB (First Byte)',
                        p95: selectedRun.summary.ttfbP95Ms ?? selectedRun.summary.ttfbAvgMs,
                        avg: selectedRun.summary.ttfbAvgMs,
                        unit: 'ms',
                        target: '<= 800 ms',
                      },
                    ].map((card) => {
                      const badge = getVitalBadge(card.key, card.p95);
                      return (
                        <div key={card.key} className="rounded-lg border border-slate-800 bg-surface-950 p-3 space-y-1.5">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-slate-400 font-medium">{card.title}</span>
                          </div>
                          <div className="text-lg font-bold text-white">
                            {card.key === 'cls' ? card.p95.toFixed(4) : `${card.p95} ${card.unit}`}
                          </div>
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-slate-400">
                              Avg: {card.key === 'cls' ? card.avg.toFixed(4) : `${card.avg} ${card.unit}`}
                            </span>
                            <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.classes}`}>
                              {badge.label}
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-500">Good target: {card.target}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Web Vitals Timeline Chart */}
                <div className="rounded-xl border border-slate-800 bg-surface-900 p-4">
                  <h4 className="text-xs font-semibold text-slate-300 mb-3">
                    Web Vitals Over Load Timeline (ms)
                  </h4>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={selectedRun.timeline}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1f2738" />
                        <XAxis dataKey="elapsedSec" stroke="#64748b" fontSize={11} unit="s" />
                        <YAxis stroke="#64748b" fontSize={11} />
                        <Tooltip contentStyle={{ backgroundColor: '#0f131c', borderColor: '#334155', fontSize: 12 }} />
                        <Legend />
                        <Area type="monotone" dataKey="lcpAvgMs" name="LCP (ms)" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.14} />
                        <Area type="monotone" dataKey="fcpAvgMs" name="FCP (ms)" stroke="#10b981" fill="#10b981" fillOpacity={0.12} />
                        <Area type="monotone" dataKey="ttfbAvgMs" name="TTFB (ms)" stroke="#38bdf8" fill="#38bdf8" fillOpacity={0.12} />
                        <Area type="monotone" dataKey="inpAvgMs" name="INP (ms)" stroke="#f43f5e" fill="#f43f5e" fillOpacity={0.12} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Per-Page Web Vitals Table */}
                <div className="rounded-xl border border-slate-800 bg-surface-900 p-4">
                  <h4 className="text-xs font-semibold text-slate-300 mb-2">
                    Per-Page Web Vitals Breakdown (Avg / P95)
                  </h4>
                  {!selectedRun.pageWebVitals || selectedRun.pageWebVitals.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4">
                      Per-page Web Vitals breakdown is captured on newly executed browser runs.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="text-slate-400 border-b border-slate-800">
                          <tr>
                            <th className="py-2 pr-3">Page URL</th>
                            <th className="py-2 pr-3">Samples</th>
                            <th className="py-2 pr-3">TTFB (Avg/P95)</th>
                            <th className="py-2 pr-3">FCP (Avg/P95)</th>
                            <th className="py-2 pr-3">LCP (Avg/P95)</th>
                            <th className="py-2 pr-3">INP (Avg/P95)</th>
                            <th className="py-2 pr-3">CLS (Avg/P95)</th>
                            <th className="py-2">DCL Avg</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60 text-slate-200">
                          {selectedRun.pageWebVitals.map((p) => {
                            const lcpB = getVitalBadge('lcp', p.lcpP95Ms);
                            return (
                              <tr key={p.pageUrl}>
                                <td className="py-2 pr-3 font-mono text-indigo-300 max-w-[230px] truncate" title={p.pageUrl}>
                                  {p.pageUrl}
                                </td>
                                <td className="py-2 pr-3">{p.samples}</td>
                                <td className="py-2 pr-3">{p.ttfbAvgMs} / {p.ttfbP95Ms} ms</td>
                                <td className="py-2 pr-3">{p.fcpAvgMs} / {p.fcpP95Ms} ms</td>
                                <td className="py-2 pr-3">
                                  <span>{p.lcpAvgMs} / {p.lcpP95Ms} ms</span>{' '}
                                  <span className={`ml-1 rounded-full border px-1.5 py-0.5 text-[10px] ${lcpB.classes}`}>
                                    {lcpB.label}
                                  </span>
                                </td>
                                <td className="py-2 pr-3">{p.inpAvgMs} / {p.inpP95Ms} ms</td>
                                <td className="py-2 pr-3">{p.clsAvg.toFixed(4)} / {p.clsP95.toFixed(4)}</td>
                                <td className="py-2">{p.domContentLoadedAvgMs} ms</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Step Breakdown Table */}
            {subTab === 'overview' && (
            <div className="rounded-xl border border-slate-800 bg-surface-900 p-4">
              <h4 className="text-xs font-semibold text-slate-300 mb-2">Per-Step Latency Breakdown</h4>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="py-2 pr-3">Step</th>
                      <th className="py-2 pr-3">Action</th>
                      <th className="py-2 pr-3">Runs</th>
                      <th className="py-2 pr-3">Fail</th>
                      <th className="py-2 pr-3">Avg</th>
                      <th className="py-2 pr-3">P95</th>
                      <th className="py-2">Blazor Patch</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-slate-200">
                    {selectedRun.stepStats.map((s) => (
                      <tr key={s.stepId}>
                        <td className="py-2 pr-3 font-medium">{s.label}</td>
                        <td className="py-2 pr-3 font-mono text-indigo-300">{s.action}</td>
                        <td className="py-2 pr-3">{s.executions}</td>
                        <td className={`py-2 pr-3 ${s.failures > 0 ? 'text-rose-400 font-semibold' : ''}`}>{s.failures}</td>
                        <td className="py-2 pr-3">{s.avgMs} ms</td>
                        <td className="py-2 pr-3">{s.p95Ms} ms</td>
                        <td className="py-2 text-purple-300">{s.blazorDomPatchAvgMs} ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            )}

            {/* Self-Healed Selectors */}
            {subTab === 'failures' && selectedRun.healedSelectors.length > 0 && (
              <div className="rounded-xl border border-amber-500/30 bg-surface-900 p-4 space-y-2">
                <h4 className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" /> Self-Healed Locators Detected ({selectedRun.healedSelectors.length})
                </h4>
                {selectedRun.healedSelectors.map((ev, i) => (
                  <div key={i} className="flex items-center justify-between gap-2 rounded-lg bg-surface-950 p-2.5 text-xs">
                    <div>
                      <div className="text-slate-200 font-medium">{ev.stepLabel}</div>
                      <div className="text-slate-400 font-mono">
                        {ev.originalSelector} → <span className="text-emerald-300">{ev.healedSelector}</span> ({ev.strategy})
                      </div>
                    </div>
                    <button
                      onClick={() => onApproveHealed(selectedRun.flowId, ev)}
                      className="rounded bg-amber-600 hover:bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-white shrink-0"
                    >
                      Approve Selector
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Failure Black Box */}
            {subTab === 'failures' && (
            <div className="space-y-4">
            <div className="rounded-xl border border-slate-800 bg-surface-900 p-4 space-y-3">
              <h4 className="text-xs font-semibold text-slate-300 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <AlertCircle className="h-3.5 w-3.5 text-amber-400" />
                  Error &amp; Aborted Request Breakdown ({selectedRun.errorBreakdown?.length || 0})
                </span>
                {Boolean(selectedRun.summary.abortedRequestsCount) && (
                  <span className="text-[11px] text-slate-400">
                    Aborted nav sub-requests (excluded from error rate): {selectedRun.summary.abortedRequestsCount}
                  </span>
                )}
              </h4>
              {!selectedRun.errorBreakdown || selectedRun.errorBreakdown.length === 0 ? (
                <p className="text-xs text-slate-500">No HTTP 4xx/5xx or network failures recorded.</p>
              ) : (
                <div className="overflow-x-auto max-h-60 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="py-1.5 pr-2">Category</th>
                        <th className="py-1.5 pr-2">Target</th>
                        <th className="py-1.5 pr-2">Status</th>
                        <th className="py-1.5 pr-2">Count</th>
                        <th className="py-1.5">Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {selectedRun.errorBreakdown.map((e, i) => (
                        <tr key={i}>
                          <td className="py-1.5 pr-2">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                e.category === 'aborted' || e.category === 'client-4xx'
                                  ? 'bg-amber-950 text-amber-300'
                                  : 'bg-rose-950 text-rose-300'
                              }`}
                            >
                              {e.category}
                            </span>
                          </td>
                          <td className="py-1.5 pr-2 font-mono text-slate-300 truncate max-w-[260px]">{e.key}</td>
                          <td className="py-1.5 pr-2 text-slate-400">{e.sampleStatus ?? '-'}</td>
                          <td className="py-1.5 pr-2 font-semibold text-white">{e.count}</td>
                          <td className="py-1.5 text-slate-400 truncate max-w-[180px]">{e.sampleReason || ''}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-800 bg-surface-900 p-4 space-y-3">
              <h4 className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <AlertCircle className="h-3.5 w-3.5 text-rose-400" />
                Failure Black-Box Captures ({selectedRun.failures.length})
              </h4>
              {selectedRun.failures.length === 0 ? (
                <p className="text-xs text-slate-500">Zero failures captured during this run.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {selectedRun.failures.map((f) => (
                      <div
                        key={f.id}
                        onClick={() => setActiveFailure(f)}
                        className={`cursor-pointer rounded-lg border p-2.5 text-xs ${
                          activeFailure?.id === f.id
                            ? 'border-rose-500 bg-rose-950/30'
                            : 'border-slate-800 bg-surface-950'
                        }`}
                      >
                        <div className="font-semibold text-rose-300">{f.stepLabel}</div>
                        <div className="text-slate-400 truncate">{f.errorMessage}</div>
                        <div className="text-[10px] text-slate-500 mt-1">{f.vuId}</div>
                      </div>
                    ))}
                  </div>
                  {activeFailure && (
                    <div className="rounded-lg border border-slate-800 bg-surface-950 p-3 text-xs space-y-2">
                      <div className="font-semibold text-white">{activeFailure.stepLabel}</div>
                      <div className="text-rose-300 break-words">{activeFailure.errorMessage}</div>
                      {activeFailure.screenshotBase64 && (
                        <img
                          src={`data:image/png;base64,${activeFailure.screenshotBase64}`}
                          alt="Failure screenshot"
                          className="rounded border border-slate-700 max-h-44 object-contain"
                        />
                      )}
                      {activeFailure.consoleErrors.length > 0 && (
                        <div className="text-[11px] text-amber-300 font-mono">
                          Console: {activeFailure.consoleErrors.join(' | ')}
                        </div>
                      )}
                      {activeFailure.wsEvents.length > 0 && (
                        <div className="text-[11px] text-purple-300 font-mono">
                          WS: {activeFailure.wsEvents.join(' | ')}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
            </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
