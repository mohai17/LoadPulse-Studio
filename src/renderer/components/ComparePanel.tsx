import React, { useEffect, useState } from 'react';
import { GitCompare } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { RunComparisonDiff, TestRun } from '@shared/types';

interface Props {
  runs: TestRun[];
}

export const ComparePanel: React.FC<Props> = ({ runs }) => {
  const defaultBase = runs.find((r) => r.isBaseline)?.id || runs[1]?.id || '';
  const defaultTarget = runs[0]?.id || '';
  const [baselineId, setBaselineId] = useState(defaultBase);
  const [targetId, setTargetId] = useState(defaultTarget);
  const [diff, setDiff] = useState<RunComparisonDiff | null>(null);

  useEffect(() => {
    if (!baselineId || !targetId) {
      setDiff(null);
      return;
    }
    window.loadpulse.compareRuns(baselineId, targetId).then(setDiff);
  }, [baselineId, targetId]);

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-800 bg-surface-900 p-4 space-y-4">
        <div className="flex items-center gap-2">
          <GitCompare className="h-4 w-4 text-indigo-400" />
          <h2 className="text-base font-semibold text-white">Baseline Regression Comparison</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <label className="space-y-1">
            <span className="text-slate-400">Baseline Run (Reference)</span>
            <select
              value={baselineId}
              onChange={(e) => setBaselineId(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 text-slate-100"
            >
              <option value="">-- Select Baseline --</option>
              {runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.flowName} ({r.id}) {r.isBaseline ? '[Pinned]' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-slate-400">Target Run (Compare Against Baseline)</span>
            <select
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 text-slate-100"
            >
              <option value="">-- Select Target --</option>
              {runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.flowName} ({r.id})
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {!diff ? (
        <div className="rounded-xl border border-slate-800 bg-surface-900 p-10 text-center text-xs text-slate-500">
          Select two test runs to compute metric deltas and per-step latency regressions.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {diff.metrics.map((m) => (
              <div key={m.label} className="rounded-xl border border-slate-800 bg-surface-900 p-3.5 text-xs">
                <div className="text-slate-400">{m.label}</div>
                <div className="mt-1 flex items-baseline justify-between">
                  <span className="text-lg font-bold text-white">
                    {m.targetValue} {m.unit}
                  </span>
                  <span
                    className={`font-semibold ${
                      m.status === 'improved'
                        ? 'text-emerald-400'
                        : m.status === 'regressed'
                          ? 'text-rose-400'
                          : 'text-slate-400'
                    }`}
                  >
                    {m.deltaPct > 0 ? `+${m.deltaPct}%` : `${m.deltaPct}%`}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Baseline: {m.baselineValue} {m.unit}
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-slate-800 bg-surface-900 p-4">
            <h3 className="text-xs font-semibold text-slate-300 mb-3">Step P95 Latency Comparison (ms)</h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={diff.stepDiffs}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1f2738" />
                  <XAxis dataKey="label" stroke="#64748b" fontSize={11} />
                  <YAxis stroke="#64748b" fontSize={11} />
                  <Tooltip contentStyle={{ backgroundColor: '#0f131c', borderColor: '#334155', fontSize: 12 }} />
                  <Legend />
                  <Bar dataKey="baselineP95" name="Baseline P95 (ms)" fill="#64748b" />
                  <Bar dataKey="targetP95" name="Target P95 (ms)" fill="#818cf8" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
