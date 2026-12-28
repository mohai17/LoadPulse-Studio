import React, { useState } from 'react';
import { Code2, Download, Play, RefreshCw, Server, Square, Trash2 } from 'lucide-react';
import { LoadTestConfig, RecordedFlow, WorkerNode } from '@shared/types';

interface Props {
  workers: WorkerNode[];
  selectedFlow: RecordedFlow | null;
  config: LoadTestConfig;
  onRefreshWorkers: () => Promise<void>;
}

export const WorkersAndExportPanel: React.FC<Props> = ({
  workers,
  selectedFlow,
  config,
  onRefreshWorkers,
}) => {
  const [workerName, setWorkerName] = useState('Docker Worker 1');
  const [workerUrl, setWorkerUrl] = useState('http://127.0.0.1:4700');
  const [workerToken, setWorkerToken] = useState('');
  const [localPort, setLocalPort] = useState(4700);
  const [localRunning, setLocalRunning] = useState(false);

  const [exportPreview, setExportPreview] = useState<{ fileName: string; content: string } | null>(null);

  const addWorker = async (e: React.FormEvent) => {
    e.preventDefault();
    const w: WorkerNode = {
      id: '',
      name: workerName,
      url: workerUrl,
      token: workerToken,
      status: 'offline',
      cpuCount: 0,
      totalMemMb: 0,
      activeVUs: 0,
    };
    const pinged = await window.loadpulse.pingWorker(w);
    await window.loadpulse.saveWorker(pinged);
    await onRefreshWorkers();
  };

  const handleGenerate = async (kind: 'playwright' | 'k6' | 'github-actions' | 'azure-devops') => {
    if (!selectedFlow) return;
    const res = await window.loadpulse.generateExport({
      kind,
      flowId: selectedFlow.id,
      config,
    });
    setExportPreview(res);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Distributed Workers */}
      <div className="lg:col-span-6 space-y-4">
        <div className="rounded-xl border border-slate-800 bg-surface-900 p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Server className="h-4 w-4 text-indigo-400" />
              Distributed Worker Agents
            </h2>
            <button
              onClick={async () => {
                for (const w of workers) {
                  const updated = await window.loadpulse.pingWorker(w);
                  await window.loadpulse.saveWorker(updated);
                }
                await onRefreshWorkers();
              }}
              className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-slate-200 hover:border-indigo-500"
            >
              <RefreshCw className="h-3 w-3" /> Ping All
            </button>
          </div>

          <div className="rounded-lg border border-slate-800 bg-surface-950 p-3 flex items-center justify-between gap-2">
            <div>
              <div className="font-medium text-slate-200">Built-in Worker Node</div>
              <div className="text-slate-400">Run a local worker endpoint on port {localPort}</div>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                value={localPort}
                onChange={(e) => setLocalPort(Number(e.target.value))}
                disabled={localRunning}
                className="w-20 rounded border border-slate-700 bg-surface-900 px-2 py-1 text-slate-100"
              />
              {!localRunning ? (
                <button
                  onClick={async () => {
                    await window.loadpulse.startLocalWorker(localPort, workerToken);
                    setLocalRunning(true);
                  }}
                  className="inline-flex items-center gap-1 rounded bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1.5 font-semibold text-white"
                >
                  <Play className="h-3 w-3" /> Start
                </button>
              ) : (
                <button
                  onClick={async () => {
                    await window.loadpulse.stopLocalWorker();
                    setLocalRunning(false);
                  }}
                  className="inline-flex items-center gap-1 rounded bg-rose-600 hover:bg-rose-500 px-2.5 py-1.5 font-semibold text-white"
                >
                  <Square className="h-3 w-3" /> Stop
                </button>
              )}
            </div>
          </div>

          <form onSubmit={addWorker} className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <input
              value={workerName}
              onChange={(e) => setWorkerName(e.target.value)}
              placeholder="Worker Name"
              className="rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-1.5 text-slate-100"
            />
            <input
              value={workerUrl}
              onChange={(e) => setWorkerUrl(e.target.value)}
              placeholder="http://worker-host:4700"
              className="rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-1.5 text-slate-100"
            />
            <button
              type="submit"
              className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 font-semibold text-white"
            >
              Register Worker
            </button>
          </form>

          <div className="space-y-2">
            {workers.map((w) => (
              <div key={w.id} className="flex items-center justify-between rounded-lg border border-slate-800 bg-surface-950 p-2.5">
                <div>
                  <div className="font-semibold text-white flex items-center gap-2">
                    {w.name}
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] ${
                        w.status === 'online'
                          ? 'bg-emerald-950 text-emerald-300'
                          : 'bg-rose-950 text-rose-300'
                      }`}
                    >
                      {w.status}
                    </span>
                  </div>
                  <div className="text-slate-400 font-mono">
                    {w.url} • {w.cpuCount} CPUs • {Math.round(w.totalMemMb / 1024)} GB RAM
                  </div>
                </div>
                <button
                  onClick={async () => {
                    await window.loadpulse.deleteWorker(w.id);
                    await onRefreshWorkers();
                  }}
                  className="text-slate-500 hover:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* CI/CD & CLI Export Center */}
      <div className="lg:col-span-6 rounded-xl border border-slate-800 bg-surface-900 p-4 space-y-3 text-xs">
        <h2 className="text-sm font-semibold text-white flex items-center gap-2">
          <Code2 className="h-4 w-4 text-indigo-400" />
          One-Click CLI & CI/CD Pipeline Export
        </h2>
        <p className="text-slate-400">
          {selectedFlow
            ? `Exporting flow: ${selectedFlow.name}`
            : 'Select a recorded flow in the Recorder tab to generate exports.'}
        </p>

        <div className="grid grid-cols-2 gap-2">
          <button
            disabled={!selectedFlow}
            onClick={() => handleGenerate('k6')}
            className="rounded-lg border border-slate-700 hover:border-indigo-500 disabled:opacity-40 bg-surface-950 py-2 px-3 font-medium text-slate-200"
          >
            Grafana k6 Hybrid (.js)
          </button>
          <button
            disabled={!selectedFlow}
            onClick={() => handleGenerate('playwright')}
            className="rounded-lg border border-slate-700 hover:border-indigo-500 disabled:opacity-40 bg-surface-950 py-2 px-3 font-medium text-slate-200"
          >
            Playwright Spec (.spec.ts)
          </button>
          <button
            disabled={!selectedFlow}
            onClick={() => handleGenerate('github-actions')}
            className="rounded-lg border border-slate-700 hover:border-indigo-500 disabled:opacity-40 bg-surface-950 py-2 px-3 font-medium text-slate-200"
          >
            GitHub Actions (.yml)
          </button>
          <button
            disabled={!selectedFlow}
            onClick={() => handleGenerate('azure-devops')}
            className="rounded-lg border border-slate-700 hover:border-indigo-500 disabled:opacity-40 bg-surface-950 py-2 px-3 font-medium text-slate-200"
          >
            Azure DevOps (.yml)
          </button>
        </div>

        {exportPreview && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-mono text-indigo-300">{exportPreview.fileName}</span>
              <button
                onClick={() => window.loadpulse.saveExportFile(exportPreview.fileName, exportPreview.content)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1 font-semibold text-white"
              >
                <Download className="h-3.5 w-3.5" /> Save to Disk
              </button>
            </div>
            <pre className="rounded-lg border border-slate-800 bg-surface-950 p-3 text-[11px] font-mono text-slate-200 max-h-80 overflow-auto">
              {exportPreview.content}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
