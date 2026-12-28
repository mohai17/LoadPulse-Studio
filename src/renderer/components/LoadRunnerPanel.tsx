import React from 'react';
import { AlertTriangle, Cpu, Eye, EyeOff, Play, ShieldAlert, Square, Wifi } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  EnvironmentProfile,
  LiveMetricsTick,
  LoadTestConfig,
  RecordedFlow,
  WorkerNode,
} from '@shared/types';

interface Props {
  flows: RecordedFlow[];
  selectedFlowId: string;
  onSelectFlowId: (id: string) => void;
  environments: EnvironmentProfile[];
  selectedEnvId: string;
  onSelectEnvId: (id: string) => void;
  workers: WorkerNode[];
  config: LoadTestConfig;
  onChangeConfig: (cfg: LoadTestConfig) => void;
  isRunning: boolean;
  liveTicks: LiveMetricsTick[];
  onStartRun: () => Promise<void>;
  onAbortRun: () => Promise<void>;
}

export const LoadRunnerPanel: React.FC<Props> = ({
  flows,
  selectedFlowId,
  onSelectFlowId,
  environments,
  selectedEnvId,
  onSelectEnvId,
  workers,
  config,
  onChangeConfig,
  isRunning,
  liveTicks,
  onStartRun,
  onAbortRun,
}) => {
  const latest = liveTicks[liveTicks.length - 1];

  const updateSla = (patch: Partial<LoadTestConfig['sla']>) => {
    onChangeConfig({ ...config, sla: { ...config.sla, ...patch } });
  };

  return (
    <div className="space-y-5">
      {/* Configuration Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-5 rounded-xl border border-slate-800 bg-surface-900 p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">Load Profile Configuration</h2>
            {!isRunning ? (
              <button
                onClick={onStartRun}
                disabled={!selectedFlowId}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-4 py-2 text-sm font-semibold text-white transition"
              >
                <Play className="h-4 w-4" /> Start Load Test
              </button>
            ) : (
              <button
                onClick={onAbortRun}
                className="inline-flex items-center gap-2 rounded-lg bg-rose-600 hover:bg-rose-500 px-4 py-2 text-sm font-semibold text-white transition"
              >
                <Square className="h-4 w-4" /> Abort Run
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">Target Flow</span>
              <select
                value={selectedFlowId}
                onChange={(e) => onSelectFlowId(e.target.value)}
                disabled={isRunning}
                className="w-full rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-2 text-slate-100"
              >
                <option value="">-- Select Flow --</option>
                {flows.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} {f.isBlazorDetected ? '(Blazor)' : ''}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">Environment</span>
              <select
                value={selectedEnvId}
                onChange={(e) => onSelectEnvId(e.target.value)}
                disabled={isRunning}
                className="w-full rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-2 text-slate-100"
              >
                <option value="">Recorded Base URL</option>
                {environments.map((env) => (
                  <option key={env.id} value={env.id}>
                    {env.name} ({env.baseUrl})
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Mode Selector */}
          <div className="space-y-1.5 text-xs">
            <span className="text-slate-400">Execution Mode</span>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'browser', label: 'Universal UI', desc: 'Blazor & All Apps' },
                { id: 'hybrid', label: 'Hybrid (HTTP+UI)', desc: 'Best for HTTP/SPA' },
                { id: 'http', label: 'Protocol HTTP', desc: 'Max RPS API Only' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={isRunning}
                  onClick={() => onChangeConfig({ ...config, mode: m.id as LoadTestConfig['mode'] })}
                  className={`rounded-lg border p-2 text-left transition ${
                    config.mode === m.id
                      ? 'border-indigo-500 bg-indigo-950/40 text-white'
                      : 'border-slate-800 bg-surface-950 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <div className="font-semibold">{m.label}</div>
                  <div className="text-[10px] text-slate-400">{m.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 text-xs">
            {(config.mode === 'browser' || config.mode === 'hybrid') && (
              <label className="space-y-1">
                <span className="text-slate-400">Browser VUs</span>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={config.browserVUs}
                  onChange={(e) => onChangeConfig({ ...config, browserVUs: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-1.5 text-slate-100"
                />
              </label>
            )}
            {(config.mode === 'http' || config.mode === 'hybrid') && (
              <label className="space-y-1">
                <span className="text-slate-400">HTTP VUs</span>
                <input
                  type="number"
                  min={1}
                  max={5000}
                  value={config.httpVUs}
                  onChange={(e) => onChangeConfig({ ...config, httpVUs: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-1.5 text-slate-100"
                />
              </label>
            )}
            <label className="space-y-1">
              <span className="text-slate-400">Ramp-up (s)</span>
              <input
                type="number"
                min={0}
                value={config.rampUpSec}
                onChange={(e) => onChangeConfig({ ...config, rampUpSec: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-1.5 text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Duration (s)</span>
              <input
                type="number"
                min={5}
                value={config.durationSec}
                onChange={(e) => onChangeConfig({ ...config, durationSec: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-1.5 text-slate-100"
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">Network Throttling</span>
              <select
                value={config.networkProfile}
                onChange={(e) =>
                  onChangeConfig({ ...config, networkProfile: e.target.value as LoadTestConfig['networkProfile'] })
                }
                className="w-full rounded-lg border border-slate-700 bg-surface-950 px-2 py-1.5 text-slate-100"
              >
                <option value="unlimited">Unlimited</option>
                <option value="fast4g">Fast 4G</option>
                <option value="slow4g">Slow 4G</option>
                <option value="3g">Regular 3G</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Cold Cache %</span>
              <input
                type="number"
                min={0}
                max={100}
                value={config.coldCachePct}
                onChange={(e) => onChangeConfig({ ...config, coldCachePct: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-700 bg-surface-950 px-2 py-1.5 text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Circuit Hold (s)</span>
              <input
                type="number"
                min={0}
                value={config.idleCircuitHoldSec}
                onChange={(e) => onChangeConfig({ ...config, idleCircuitHoldSec: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-700 bg-surface-950 px-2 py-1.5 text-slate-100"
              />
            </label>
          </div>

          {/* Execution Target & Server Metrics */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">Execution Target</span>
              <select
                value={config.executionTarget}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    executionTarget: e.target.value as LoadTestConfig['executionTarget'],
                    workerIds: workers.filter((w) => w.status === 'online').map((w) => w.id),
                  })
                }
                className="w-full rounded-lg border border-slate-700 bg-surface-950 px-2 py-1.5 text-slate-100"
              >
                <option value="local">Local Desktop Machine</option>
                <option value="distributed">Distributed Workers ({workers.length} saved)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Server Metrics URL (Prometheus/JSON)</span>
              <input
                type="text"
                value={config.serverMetricsUrl || ''}
                onChange={(e) => onChangeConfig({ ...config, serverMetricsUrl: e.target.value })}
                placeholder="http://localhost:5000/metrics"
                className="w-full rounded-lg border border-slate-700 bg-surface-950 px-2 py-1.5 text-slate-100"
              />
            </label>
          </div>

          {/* Browser Headless Mode Toggle */}
          <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-surface-950 px-3 py-2 text-xs">
            <div>
              <div className="font-medium text-slate-200">Browser Headless Mode</div>
              <div className="text-[11px] text-slate-400">
                {(config.headless ?? true)
                  ? 'Enabled — browser VUs run hidden in background (faster).'
                  : 'Disabled — browser VUs open visibly on screen for debugging.'}
              </div>
            </div>
            <button
              type="button"
              data-testid="headless-toggle"
              aria-pressed={config.headless ?? true}
              disabled={isRunning || config.mode === 'http'}
              onClick={() => onChangeConfig({ ...config, headless: !(config.headless ?? true) })}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-semibold transition disabled:opacity-40 ${
                (config.headless ?? true)
                  ? 'border-indigo-500/50 bg-indigo-600/20 text-indigo-200 hover:bg-indigo-600/30'
                  : 'border-amber-500/50 bg-amber-600/20 text-amber-200 hover:bg-amber-600/30'
              }`}
            >
              {(config.headless ?? true) ? (
                <>
                  <EyeOff className="h-3.5 w-3.5" /> Headless: ON
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" /> Headless: OFF
                </>
              )}
            </button>
          </div>

          {/* SLA & Safety Auto-Abort */}
          <div className="rounded-lg border border-slate-800 bg-surface-950 p-3 space-y-2">
            <div className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
              <ShieldAlert className="h-3.5 w-3.5 text-amber-400" /> SLA Gates & Safety Auto-Abort
            </div>
            <div className="grid grid-cols-3 gap-2 text-[11px]">
              <label className="space-y-1">
                <span className="text-slate-400">Max Err %</span>
                <input
                  type="number"
                  value={config.sla.maxErrorRatePct}
                  onChange={(e) => updateSla({ maxErrorRatePct: Number(e.target.value) })}
                  className="w-full rounded border border-slate-700 bg-surface-900 px-2 py-1 text-slate-200"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">Max Step P95 (ms)</span>
                <input
                  type="number"
                  value={config.sla.maxStepP95Ms}
                  onChange={(e) => updateSla({ maxStepP95Ms: Number(e.target.value) })}
                  className="w-full rounded border border-slate-700 bg-surface-900 px-2 py-1 text-slate-200"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">Abort Err %</span>
                <input
                  type="number"
                  value={config.sla.autoAbortErrorRatePct}
                  onChange={(e) => updateSla({ autoAbortErrorRatePct: Number(e.target.value) })}
                  className="w-full rounded border border-slate-700 bg-surface-900 px-2 py-1 text-slate-200"
                />
              </label>
            </div>
          </div>
        </div>

        {/* Live Telemetry */}
        <div className="xl:col-span-7 space-y-4">
          {latest?.hostWarning && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/40 px-4 py-2.5 text-xs text-amber-200 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
              {latest.hostWarning}
            </div>
          )}

          {/* KPI Strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-800 bg-surface-900 p-3">
              <div className="text-[11px] text-slate-400">Active VUs (UI / HTTP)</div>
              <div className="text-xl font-bold text-white mt-0.5">
                {latest ? `${latest.activeBrowserVUs} / ${latest.activeHttpVUs}` : '0 / 0'}
              </div>
              <div className="text-[11px] text-slate-500">Iters: {latest?.completedIterations || 0}</div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-surface-900 p-3">
              <div className="text-[11px] text-slate-400">Throughput / Step P95</div>
              <div className="text-xl font-bold text-indigo-400 mt-0.5">
                {latest ? `${latest.rps} rps` : '0 rps'}
              </div>
              <div className="text-[11px] text-slate-400">
                P95: {latest ? `${latest.stepLatencyP95} ms` : '0 ms'}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-surface-900 p-3">
              <div className="text-[11px] text-slate-400 flex items-center gap-1">
                <Wifi className="h-3 w-3 text-purple-400" /> Blazor SignalR
              </div>
              <div className="text-xl font-bold text-purple-300 mt-0.5">
                {latest ? `${latest.blazorDomPatchAvgMs} ms` : '0 ms'}
              </div>
              <div className="text-[11px] text-slate-400">
                WS: {latest?.signalRConnections || 0} | Drops: {latest?.signalRDisconnects || 0}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-surface-900 p-3">
              <div className="text-[11px] text-slate-400 flex items-center gap-1">
                <Cpu className="h-3 w-3 text-emerald-400" /> Errors / Host CPU
              </div>
              <div className={`text-xl font-bold mt-0.5 ${(latest?.errorRatePct || 0) > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                {latest ? `${latest.errorRatePct}%` : '0%'}
              </div>
              <div className="text-[11px] text-slate-400">
                CPU: {latest?.hostCpuPct || 0}% | RAM: {latest?.hostMemPct || 0}%
              </div>
            </div>
          </div>

          {/* Live Chart 1: Latency & RPS */}
          <div className="rounded-xl border border-slate-800 bg-surface-900 p-4">
            <h3 className="text-xs font-semibold text-slate-300 mb-3">
              Live Throughput (RPS) & Step Latency P95 (ms)
            </h3>
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={liveTicks}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1f2738" />
                  <XAxis dataKey="elapsedSec" stroke="#64748b" fontSize={11} unit="s" />
                  <YAxis stroke="#64748b" fontSize={11} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#0f131c', borderColor: '#334155', fontSize: 12 }}
                  />
                  <Area
                    type="monotone"
                    dataKey="stepLatencyP95"
                    name="Step P95 (ms)"
                    stroke="#818cf8"
                    fill="#818cf8"
                    fillOpacity={0.18}
                  />
                  <Area
                    type="monotone"
                    dataKey="rps"
                    name="RPS"
                    stroke="#34d399"
                    fill="#34d399"
                    fillOpacity={0.15}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Live Chart 2: Web Vitals & Blazor DOM Patch */}
          <div className="rounded-xl border border-slate-800 bg-surface-900 p-4">
            <h3 className="text-xs font-semibold text-slate-300 mb-3">
              UX & Blazor SignalR Timing (LCP, TTFB, DOM Patch ms)
            </h3>
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={liveTicks}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1f2738" />
                  <XAxis dataKey="elapsedSec" stroke="#64748b" fontSize={11} unit="s" />
                  <YAxis stroke="#64748b" fontSize={11} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#0f131c', borderColor: '#334155', fontSize: 12 }}
                  />
                  <Area type="monotone" dataKey="lcpAvgMs" name="LCP (ms)" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.12} />
                  <Area type="monotone" dataKey="ttfbAvgMs" name="TTFB (ms)" stroke="#38bdf8" fill="#38bdf8" fillOpacity={0.12} />
                  <Area
                    type="monotone"
                    dataKey="blazorDomPatchAvgMs"
                    name="Blazor DOM Patch (ms)"
                    stroke="#c084fc"
                    fill="#c084fc"
                    fillOpacity={0.15}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
