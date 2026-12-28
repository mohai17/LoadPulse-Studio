import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Code2,
  Copy,
  FileSpreadsheet,
  Globe,
  Link2,
  Plus,
  Radio,
  RefreshCw,
  Save,
  Square,
  Trash2,
  Zap,
} from 'lucide-react';
import { FlowStep, RecordedFlow, RecorderStatus } from '@shared/types';

interface Props {
  projectId: string;
  flows: RecordedFlow[];
  selectedFlow: RecordedFlow | null;
  recorderStatus: RecorderStatus;
  liveRecordedSteps: FlowStep[];
  onSelectFlow: (flow: RecordedFlow) => void;
  onSaveFlow: (flow: RecordedFlow) => Promise<void>;
  onDeleteFlow: (id: string) => Promise<void>;
  onStartRecord: (flowName: string, targetUrl: string) => Promise<void>;
  onStopRecord: () => Promise<void>;
  onRecalcCorrelations: (flowId: string) => Promise<void>;
  onGoRun: () => void;
}

export const FlowEditorPanel: React.FC<Props> = ({
  flows,
  selectedFlow,
  recorderStatus,
  liveRecordedSteps,
  onSelectFlow,
  onSaveFlow,
  onDeleteFlow,
  onStartRecord,
  onStopRecord,
  onRecalcCorrelations,
  onGoRun,
}) => {
  const [flowName, setFlowName] = useState('User Journey Flow');
  const [targetUrl, setTargetUrl] = useState('https://example.com');
  const [subTab, setSubTab] = useState<'steps' | 'http' | 'correlations' | 'csv'>('steps');
  const [editorMode, setEditorMode] = useState<'visual' | 'json'>('visual');
  const [jsonDraft, setJsonDraft] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [jsonSavedMsg, setJsonSavedMsg] = useState<string | null>(null);
  const [expandedFallbackIdx, setExpandedFallbackIdx] = useState<number | null>(null);
  const [csvRaw, setCsvRaw] = useState('username,password\nuser1@test.local,Pass123!\nuser2@test.local,Pass123!');
  const [uniqueRowLocking, setUniqueRowLocking] = useState(true);

  useEffect(() => {
    if (selectedFlow) {
      setJsonDraft(JSON.stringify(selectedFlow.steps, null, 2));
      setJsonError(null);
      setJsonSavedMsg(null);
      setExpandedFallbackIdx(null);
    }
  }, [selectedFlow?.id, selectedFlow?.updatedAt]);

  const handleAddStep = async (afterIdx?: number) => {
    if (!selectedFlow) return;
    const step: FlowStep = {
      id: `step-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      action: 'waitForSelector',
      label: 'Wait for main content',
      selectors: [{ strategy: 'css', value: 'body', score: 50 }],
      thinkTimeMinMs: 200,
      thinkTimeMaxMs: 500,
      timeoutMs: 10000,
    };
    const nextSteps = [...selectedFlow.steps];
    if (typeof afterIdx === 'number') {
      nextSteps.splice(afterIdx + 1, 0, step);
    } else {
      nextSteps.push(step);
    }
    await onSaveFlow({ ...selectedFlow, steps: nextSteps });
  };

  const moveStep = async (idx: number, dir: -1 | 1) => {
    if (!selectedFlow) return;
    const target = idx + dir;
    if (target < 0 || target >= selectedFlow.steps.length) return;
    const nextSteps = [...selectedFlow.steps];
    const [item] = nextSteps.splice(idx, 1);
    nextSteps.splice(target, 0, item);
    await onSaveFlow({ ...selectedFlow, steps: nextSteps });
  };

  const duplicateStep = async (idx: number) => {
    if (!selectedFlow) return;
    const src = selectedFlow.steps[idx];
    const copy: FlowStep = {
      ...src,
      id: `step-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      label: `${src.label} (Copy)`,
      selectors: src.selectors.map((s) => ({ ...s })),
    };
    const nextSteps = [...selectedFlow.steps];
    nextSteps.splice(idx + 1, 0, copy);
    await onSaveFlow({ ...selectedFlow, steps: nextSteps });
  };

  const saveJsonScript = async () => {
    if (!selectedFlow) return;
    setJsonError(null);
    setJsonSavedMsg(null);
    try {
      const parsed = JSON.parse(jsonDraft);
      if (!Array.isArray(parsed)) {
        throw new Error('Script JSON must be an array of flow step objects.');
      }
      const validActions = new Set([
        'navigate',
        'click',
        'fill',
        'select',
        'press',
        'waitForSelector',
        'assertText',
        'thinkTime',
      ]);
      const normalized: FlowStep[] = parsed.map((raw, i) => {
        if (!raw || typeof raw !== 'object') {
          throw new Error(`Step #${i + 1} must be an object.`);
        }
        if (!validActions.has(raw.action)) {
          throw new Error(`Step #${i + 1} has invalid action "${raw.action}".`);
        }
        return {
          ...raw,
          id: typeof raw.id === 'string' && raw.id.trim() ? raw.id : `step-${Date.now().toString(36)}-${i}`,
          label: typeof raw.label === 'string' && raw.label.trim() ? raw.label : `Step ${i + 1}`,
          selectors: Array.isArray(raw.selectors) ? raw.selectors : [],
        } as FlowStep;
      });
      await onSaveFlow({ ...selectedFlow, steps: normalized });
      setJsonSavedMsg(`Saved ${normalized.length} steps.`);
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : String(err));
    }
  };

  const updateStep = async (idx: number, patch: Partial<FlowStep>) => {
    if (!selectedFlow) return;
    const nextSteps = [...selectedFlow.steps];
    nextSteps[idx] = { ...nextSteps[idx], ...patch };
    await onSaveFlow({ ...selectedFlow, steps: nextSteps });
  };

  const removeStep = async (idx: number) => {
    if (!selectedFlow) return;
    const nextSteps = selectedFlow.steps.filter((_, i) => i !== idx);
    await onSaveFlow({ ...selectedFlow, steps: nextSteps });
  };

  const applyCsvText = async () => {
    if (!selectedFlow) return;
    const ds = await window.loadpulse.parseCsvText('inline-dataset.csv', csvRaw, uniqueRowLocking);
    await onSaveFlow({ ...selectedFlow, csvDataset: ds });
  };

  const importCsvFile = async () => {
    if (!selectedFlow) return;
    const ds = await window.loadpulse.importCsvDialog(uniqueRowLocking);
    if (ds) {
      await onSaveFlow({ ...selectedFlow, csvDataset: ds });
    }
  };

  return (
    <div className="space-y-5">
      {/* Recorder Bar */}
      <div className="rounded-xl border border-slate-800 bg-surface-900 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Radio className={`h-4 w-4 ${recorderStatus.active ? 'text-rose-400 animate-pulse' : 'text-indigo-400'}`} />
              Universal Web Flow Recorder (HTTP, SPA & Blazor Server)
            </h2>
            <p className="text-xs text-slate-400">
              Captures DOM interactions with fallback locators + HTTP traffic + SignalR/WebSocket frames simultaneously.
            </p>
          </div>
          {recorderStatus.active && (
            <div className="flex items-center gap-3 rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-1.5 text-xs">
              <span className="text-rose-300 font-medium">Recording Live</span>
              <span className="text-slate-300">Steps: {recorderStatus.stepsCount}</span>
              <span className="text-slate-300">HTTP: {recorderStatus.httpCount}</span>
              <span className="text-slate-300">WS: {recorderStatus.wsFramesCount}</span>
              {recorderStatus.isBlazorDetected && (
                <span className="rounded bg-purple-600/30 px-2 py-0.5 text-purple-200 font-semibold">
                  Blazor Server Detected
                </span>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <input
            type="text"
            value={flowName}
            onChange={(e) => setFlowName(e.target.value)}
            placeholder="Flow name (e.g. Blazor Order Checkout)"
            disabled={recorderStatus.active}
            className="md:col-span-3 rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
          />
          <input
            type="text"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            placeholder="https://localhost:5001 or https://your-app"
            disabled={recorderStatus.active}
            className="md:col-span-6 rounded-lg border border-slate-700 bg-surface-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
          />
          <div className="md:col-span-3 flex gap-2">
            {!recorderStatus.active ? (
              <button
                onClick={() => onStartRecord(flowName, targetUrl)}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-rose-600 hover:bg-rose-500 px-4 py-2 text-sm font-semibold text-white transition"
              >
                <Radio className="h-4 w-4" /> Start Recording
              </button>
            ) : (
              <button
                onClick={onStopRecord}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-sm font-semibold text-white transition"
              >
                <Square className="h-4 w-4" /> Stop & Save
              </button>
            )}
          </div>
        </div>

        {recorderStatus.active && liveRecordedSteps.length > 0 && (
          <div className="mt-3 rounded-lg border border-slate-800 bg-surface-950 p-2.5 max-h-28 overflow-y-auto text-xs space-y-1">
            {liveRecordedSteps.map((s, idx) => (
              <div key={s.id} className="flex items-center gap-2 text-slate-300">
                <span className="text-slate-500">#{idx + 1}</span>
                <span className="rounded bg-indigo-950 px-1.5 py-0.5 text-indigo-300 font-mono">{s.action}</span>
                <span>{s.label}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Main Split: Flows List + Editor */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Saved Flows */}
        <div className="lg:col-span-4 rounded-xl border border-slate-800 bg-surface-900 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-200">Recorded Flows ({flows.length})</h3>
          </div>
          {flows.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              No flows recorded yet. Enter a URL above and click Start Recording.
            </p>
          ) : (
            <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
              {flows.map((f) => {
                const active = selectedFlow?.id === f.id;
                return (
                  <div
                    key={f.id}
                    onClick={() => onSelectFlow(f)}
                    className={`cursor-pointer rounded-lg border p-3 transition ${
                      active
                        ? 'border-indigo-500 bg-indigo-950/30'
                        : 'border-slate-800 bg-surface-950 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-medium text-sm text-white flex items-center gap-2">
                          {f.name}
                          {f.isBlazorDetected && (
                            <span className="rounded bg-purple-900/50 border border-purple-500/40 px-1.5 py-0.5 text-[10px] text-purple-200">
                              Blazor
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-400 truncate max-w-[230px]">{f.targetUrl}</div>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteFlow(f.id);
                        }}
                        className="text-slate-500 hover:text-rose-400 p-1"
                        title="Delete flow"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="mt-2 flex items-center gap-3 text-[11px] text-slate-400">
                      <span>{f.steps.length} UI steps</span>
                      <span>{f.httpEntries.filter((h) => h.includeInHybrid).length} Hybrid APIs</span>
                      <span>{f.correlationRules.length} Correlations</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Selected Flow Details */}
        <div className="lg:col-span-8 rounded-xl border border-slate-800 bg-surface-900 p-4">
          {!selectedFlow ? (
            <div className="py-16 text-center text-sm text-slate-500">
              Select a recorded flow on the left to inspect steps, HTTP entries, correlations, or bind CSV data.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
                <div>
                  <h3 className="text-base font-semibold text-white">{selectedFlow.name}</h3>
                  <p className="text-xs text-slate-400">{selectedFlow.targetUrl}</p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={selectedFlow.appHint}
                    onChange={(e) =>
                      onSaveFlow({
                        ...selectedFlow,
                        appHint: e.target.value as RecordedFlow['appHint'],
                      })
                    }
                    className="rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-1.5 text-xs text-slate-200"
                  >
                    <option value="auto">App Type: Auto</option>
                    <option value="blazor-server">Blazor Server (SignalR)</option>
                    <option value="http">Standard HTTP / MVC</option>
                    <option value="spa">SPA (React / Angular / Vue)</option>
                  </select>
                  <button
                    onClick={onGoRun}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <Zap className="h-3.5 w-3.5" /> Configure Load Run
                  </button>
                </div>
              </div>

              {/* Sub-tabs */}
              <div className="flex gap-2 border-b border-slate-800 pb-2 text-xs">
                {[
                  { id: 'steps', label: `UI Steps (${selectedFlow.steps.length})`, icon: Activity },
                  { id: 'http', label: `Captured HTTP (${selectedFlow.httpEntries.length})`, icon: Globe },
                  { id: 'correlations', label: `Auto-Correlations (${selectedFlow.correlationRules.length})`, icon: Link2 },
                  { id: 'csv', label: `CSV Data (${selectedFlow.csvDataset?.rows.length || 0})`, icon: FileSpreadsheet },
                ].map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      onClick={() => setSubTab(t.id as typeof subTab)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
                        subTab === t.id
                          ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/40'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {t.label}
                    </button>
                  );
                })}
              </div>

              {subTab === 'steps' && (
                <div className="space-y-3">
                  {/* Visual / JSON Mode Toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="inline-flex rounded-lg border border-slate-800 bg-surface-950 p-0.5">
                      <button
                        type="button"
                        onClick={() => setEditorMode('visual')}
                        className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition ${
                          editorMode === 'visual'
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Activity className="h-3 w-3" /> Visual Steps
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setJsonDraft(JSON.stringify(selectedFlow.steps, null, 2));
                          setJsonError(null);
                          setJsonSavedMsg(null);
                          setEditorMode('json');
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition ${
                          editorMode === 'json'
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Code2 className="h-3 w-3" /> Script JSON Editor
                      </button>
                    </div>
                    {editorMode === 'json' && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            try {
                              setJsonDraft(JSON.stringify(JSON.parse(jsonDraft), null, 2));
                              setJsonError(null);
                            } catch (err) {
                              setJsonError(err instanceof Error ? err.message : String(err));
                            }
                          }}
                          className="rounded border border-slate-700 hover:border-indigo-500 px-2.5 py-1 text-slate-300"
                        >
                          Format
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setJsonDraft(JSON.stringify(selectedFlow.steps, null, 2));
                            setJsonError(null);
                            setJsonSavedMsg(null);
                          }}
                          className="rounded border border-slate-700 hover:border-slate-500 px-2.5 py-1 text-slate-300"
                        >
                          Revert
                        </button>
                        <button
                          type="button"
                          onClick={saveJsonScript}
                          className="inline-flex items-center gap-1 rounded bg-emerald-600 hover:bg-emerald-500 px-3 py-1 font-semibold text-white"
                        >
                          <Save className="h-3 w-3" /> Validate & Save
                        </button>
                      </div>
                    )}
                  </div>

                  {editorMode === 'json' ? (
                    <div className="space-y-2 text-xs">
                      {jsonError && (
                        <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-rose-200">
                          {jsonError}
                        </div>
                      )}
                      {jsonSavedMsg && (
                        <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-3 py-2 text-emerald-200">
                          {jsonSavedMsg}
                        </div>
                      )}
                      <textarea
                        rows={18}
                        value={jsonDraft}
                        onChange={(e) => {
                          setJsonDraft(e.target.value);
                          setJsonSavedMsg(null);
                        }}
                        spellCheck={false}
                        className="w-full rounded-lg border border-slate-700 bg-surface-950 p-3 font-mono text-[11px] leading-relaxed text-slate-200 focus:border-indigo-500 focus:outline-none"
                      />
                      <p className="text-[11px] text-slate-400">
                        Edit steps directly (supports bulk find/replace, reordering, adding <code className="text-indigo-300">timeoutMs</code>,{' '}
                        <code className="text-indigo-300">optional</code>, <code className="text-indigo-300">thinkTimeMinMs</code>, or{' '}
                        <code className="text-indigo-300">{'{{csvColumn}}'}</code> placeholders).
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5 max-h-[430px] overflow-y-auto pr-1">
                      {selectedFlow.steps.map((step, idx) => (
                        <div key={step.id} className="rounded-lg border border-slate-800 bg-surface-950 p-3 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-1 min-w-0">
                              <span className="text-xs font-mono text-slate-500">#{idx + 1}</span>
                              <select
                                value={step.action}
                                onChange={(e) => updateStep(idx, { action: e.target.value as FlowStep['action'] })}
                                className="rounded border border-slate-700 bg-surface-900 px-2 py-1 text-xs font-mono text-indigo-300"
                              >
                                <option value="navigate">navigate</option>
                                <option value="click">click</option>
                                <option value="fill">fill</option>
                                <option value="select">select</option>
                                <option value="press">press</option>
                                <option value="waitForSelector">waitForSelector</option>
                                <option value="assertText">assertText</option>
                                <option value="thinkTime">thinkTime</option>
                              </select>
                              <input
                                type="text"
                                value={step.label}
                                onChange={(e) => updateStep(idx, { label: e.target.value })}
                                className="flex-1 min-w-0 rounded border border-slate-800 bg-surface-900 px-2 py-1 text-xs text-slate-200"
                              />
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveStep(idx, -1)}
                                className="p-1 text-slate-500 hover:text-indigo-300 disabled:opacity-30"
                                title="Move step up"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === selectedFlow.steps.length - 1}
                                onClick={() => moveStep(idx, 1)}
                                className="p-1 text-slate-500 hover:text-indigo-300 disabled:opacity-30"
                                title="Move step down"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleAddStep(idx)}
                                className="p-1 text-slate-500 hover:text-emerald-300"
                                title="Insert step below"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => duplicateStep(idx)}
                                className="p-1 text-slate-500 hover:text-sky-300"
                                title="Duplicate step"
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeStep(idx)}
                                className="p-1 text-slate-500 hover:text-rose-400"
                                title="Delete step"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-12 gap-2 text-xs">
                            {step.action === 'navigate' ? (
                              <input
                                type="text"
                                value={step.url || ''}
                                onChange={(e) => updateStep(idx, { url: e.target.value })}
                                placeholder="Target URL"
                                className="md:col-span-8 rounded border border-slate-800 bg-surface-900 px-2 py-1 text-slate-300 font-mono"
                              />
                            ) : step.action === 'thinkTime' ? (
                              <>
                                <input
                                  type="number"
                                  min={0}
                                  value={step.thinkTimeMinMs ?? 500}
                                  onChange={(e) => updateStep(idx, { thinkTimeMinMs: Number(e.target.value) })}
                                  placeholder="Min ms"
                                  className="md:col-span-4 rounded border border-slate-800 bg-surface-900 px-2 py-1 text-slate-300 font-mono"
                                  title="Minimum wait (ms)"
                                />
                                <input
                                  type="number"
                                  min={0}
                                  value={step.thinkTimeMaxMs ?? step.thinkTimeMinMs ?? 1000}
                                  onChange={(e) => updateStep(idx, { thinkTimeMaxMs: Number(e.target.value) })}
                                  placeholder="Max ms"
                                  className="md:col-span-4 rounded border border-slate-800 bg-surface-900 px-2 py-1 text-slate-300 font-mono"
                                  title="Maximum wait (ms)"
                                />
                              </>
                            ) : (
                              <>
                                <input
                                  type="text"
                                  value={step.selectors[0]?.value || ''}
                                  onChange={(e) => {
                                    const next = [...step.selectors];
                                    next[0] = { strategy: next[0]?.strategy || 'css', value: e.target.value, score: 100 };
                                    updateStep(idx, { selectors: next });
                                  }}
                                  placeholder="Primary locator"
                                  className="md:col-span-5 rounded border border-slate-800 bg-surface-900 px-2 py-1 text-slate-300 font-mono"
                                />
                                {(step.action === 'fill' || step.action === 'select' || step.action === 'assertText') && (
                                  <input
                                    type="text"
                                    value={step.value || ''}
                                    onChange={(e) => updateStep(idx, { value: e.target.value })}
                                    placeholder="Value or {{csvColumn}}"
                                    className="md:col-span-3 rounded border border-slate-800 bg-surface-900 px-2 py-1 text-emerald-300 font-mono"
                                  />
                                )}
                                {step.action === 'press' && (
                                  <input
                                    type="text"
                                    value={step.key || 'Enter'}
                                    onChange={(e) => updateStep(idx, { key: e.target.value })}
                                    placeholder="Key (e.g. Enter)"
                                    className="md:col-span-3 rounded border border-slate-800 bg-surface-900 px-2 py-1 text-amber-300 font-mono"
                                  />
                                )}
                              </>
                            )}

                            <input
                              type="number"
                              min={500}
                              step={500}
                              value={step.timeoutMs ?? 10000}
                              onChange={(e) => updateStep(idx, { timeoutMs: Number(e.target.value) })}
                              className="md:col-span-2 rounded border border-slate-800 bg-surface-900 px-2 py-1 text-slate-300 font-mono"
                              title="Step timeout (ms)"
                              placeholder="Timeout ms"
                            />
                            <label className="md:col-span-2 flex items-center gap-1.5 text-[11px] text-slate-400">
                              <input
                                type="checkbox"
                                checked={Boolean(step.optional)}
                                onChange={(e) => updateStep(idx, { optional: e.target.checked })}
                              />
                              Optional
                            </label>
                          </div>

                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
                            <button
                              type="button"
                              onClick={() => setExpandedFallbackIdx(expandedFallbackIdx === idx ? null : idx)}
                              className="hover:text-indigo-300 underline decoration-dotted"
                            >
                              Fallbacks: {step.selectors.length} {expandedFallbackIdx === idx ? '▲' : '▼'}
                            </button>
                            {step.healedSelector && (
                              <span className="text-amber-300 flex items-center gap-1">
                                <CheckCircle2 className="h-3 w-3" /> Healed: <code className="font-mono">{step.healedSelector}</code>
                                <button
                                  type="button"
                                  onClick={() => updateStep(idx, { healedSelector: undefined })}
                                  className="ml-1 text-slate-400 hover:text-rose-300 underline"
                                >
                                  clear
                                </button>
                              </span>
                            )}
                          </div>

                          {expandedFallbackIdx === idx && (
                            <div className="space-y-1.5 border-t border-slate-800 pt-2 text-[11px]">
                              {step.selectors.map((sel, sIdx) => (
                                <div key={sIdx} className="flex items-center gap-2">
                                  <select
                                    value={sel.strategy}
                                    onChange={(e) => {
                                      const next = [...step.selectors];
                                      next[sIdx] = { ...sel, strategy: e.target.value as FlowStep['selectors'][number]['strategy'] };
                                      updateStep(idx, { selectors: next });
                                    }}
                                    className="rounded border border-slate-700 bg-surface-900 px-1.5 py-0.5 font-mono text-indigo-300"
                                  >
                                    <option value="css">css</option>
                                    <option value="text">text</option>
                                    <option value="placeholder">placeholder</option>
                                    <option value="id">id</option>
                                    <option value="testid">testid</option>
                                    <option value="role">role</option>
                                    <option value="label">label</option>
                                    <option value="xpath">xpath</option>
                                  </select>
                                  <input
                                    type="text"
                                    value={sel.value}
                                    onChange={(e) => {
                                      const next = [...step.selectors];
                                      next[sIdx] = { ...sel, value: e.target.value };
                                      updateStep(idx, { selectors: next });
                                    }}
                                    className="flex-1 rounded border border-slate-800 bg-surface-900 px-2 py-0.5 font-mono text-slate-200"
                                  />
                                  <input
                                    type="number"
                                    value={sel.score}
                                    onChange={(e) => {
                                      const next = [...step.selectors];
                                      next[sIdx] = { ...sel, score: Number(e.target.value) };
                                      updateStep(idx, { selectors: next });
                                    }}
                                    className="w-14 rounded border border-slate-800 bg-surface-900 px-1.5 py-0.5 font-mono text-slate-300"
                                    title="Priority score"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const next = step.selectors.filter((_, j) => j !== sIdx);
                                      updateStep(idx, { selectors: next });
                                    }}
                                    className="text-slate-500 hover:text-rose-400"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              ))}
                              <button
                                type="button"
                                onClick={() =>
                                  updateStep(idx, {
                                    selectors: [...step.selectors, { strategy: 'css', value: '', score: 50 }],
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded border border-dashed border-slate-700 hover:border-indigo-500 px-2 py-0.5 text-slate-300"
                              >
                                <Plus className="h-3 w-3" /> Add Fallback Locator
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                      <button
                        onClick={() => handleAddStep()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-700 hover:border-indigo-500 px-3 py-2 text-xs text-slate-300 w-full justify-center"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add Step
                      </button>
                    </div>
                  )}
                </div>
              )}

              {subTab === 'http' && (
                <div className="space-y-2 max-h-[430px] overflow-y-auto">
                  <p className="text-xs text-slate-400">
                    Toggle which HTTP requests are replayed by high-concurrency Protocol VUs in Hybrid / HTTP mode. Static assets & `_blazor` internal frames are auto-excluded.
                  </p>
                  {selectedFlow.httpEntries.map((entry, idx) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-surface-950 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={entry.includeInHybrid}
                          onChange={(e) => {
                            const next = [...selectedFlow.httpEntries];
                            next[idx] = { ...entry, includeInHybrid: e.target.checked };
                            onSaveFlow({ ...selectedFlow, httpEntries: next });
                          }}
                        />
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-indigo-300">{entry.method}</span>
                        <span className="truncate text-slate-200 font-mono">{entry.url}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 text-[11px] text-slate-400">
                        <span>{entry.status}</span>
                        <span>{entry.resourceType}</span>
                        <span>{entry.durationMs}ms</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {subTab === 'correlations' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-slate-400">
                      Dynamic tokens (JWT, CSRF, ASP.NET `__RequestVerificationToken`, session IDs) auto-detected from recorded responses.
                    </p>
                    <button
                      onClick={() => onRecalcCorrelations(selectedFlow.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 hover:border-indigo-500 px-2.5 py-1 text-xs text-slate-200"
                    >
                      <RefreshCw className="h-3 w-3" /> Re-Scan
                    </button>
                  </div>
                  {selectedFlow.correlationRules.length === 0 ? (
                    <div className="rounded-lg border border-slate-800 bg-surface-950 p-6 text-center text-xs text-slate-500">
                      No dynamic token reuse detected in this recording.
                    </div>
                  ) : (
                    selectedFlow.correlationRules.map((rule, idx) => (
                      <div key={rule.id} className="rounded-lg border border-slate-800 bg-surface-950 p-3 text-xs space-y-1.5">
                        <div className="flex items-center justify-between">
                          <label className="flex items-center gap-2 font-medium text-slate-200">
                            <input
                              type="checkbox"
                              checked={rule.enabled}
                              onChange={(e) => {
                                const next = [...selectedFlow.correlationRules];
                                next[idx] = { ...rule, enabled: e.target.checked };
                                onSaveFlow({ ...selectedFlow, correlationRules: next });
                              }}
                            />
                            {rule.name}
                          </label>
                          <span className="rounded bg-emerald-950 px-2 py-0.5 text-emerald-300 font-mono">
                            {`{{${rule.variableName}}}`}
                          </span>
                        </div>
                        <div className="text-slate-400 font-mono">
                          Extract ({rule.extractFrom}): {rule.extractExpression} → Inject: {rule.injectTargets.join(', ')}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {subTab === 'csv' && (
                <div className="space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2 text-slate-300">
                      <input
                        type="checkbox"
                        checked={uniqueRowLocking}
                        onChange={(e) => setUniqueRowLocking(e.target.checked)}
                      />
                      Unique Row Locking (each VU gets its own row)
                    </label>
                    <button
                      onClick={importCsvFile}
                      className="rounded-lg border border-slate-700 hover:border-indigo-500 px-3 py-1.5 text-slate-200"
                    >
                      Import CSV File...
                    </button>
                  </div>
                  <textarea
                    rows={5}
                    value={csvRaw}
                    onChange={(e) => setCsvRaw(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-surface-950 p-2.5 font-mono text-slate-200"
                  />
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">
                      Use columns in step values via <code className="text-indigo-300">{'{{columnName}}'}</code> or built-ins{' '}
                      <code className="text-indigo-300">{'{{uuid}} {{email}} {{randomInt}}'}</code>
                    </span>
                    <button
                      onClick={applyCsvText}
                      className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 font-semibold text-white"
                    >
                      Save Dataset
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
