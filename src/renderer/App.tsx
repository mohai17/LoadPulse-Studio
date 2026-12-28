import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Cpu,
  FolderPlus,
  GitCompare,
  KeyRound,
  Play,
  Radio,
  Server,
  Trash2,
} from 'lucide-react';
import logoUrl from './assets/logo.jpg';
import {
  EnvironmentProfile,
  FlowStep,
  LiveMetricsTick,
  LoadTestConfig,
  Project,
  RecordedFlow,
  RecorderStatus,
  SelfHealingEvent,
  TestRun,
  WorkerNode,
} from '@shared/types';
import { ComparePanel } from './components/ComparePanel';
import { EnvironmentsPanel } from './components/EnvironmentsPanel';
import { FlowEditorPanel } from './components/FlowEditorPanel';
import { LoadRunnerPanel } from './components/LoadRunnerPanel';
import { RunDiagnosticsPanel } from './components/RunDiagnosticsPanel';
import { WorkersAndExportPanel } from './components/WorkersAndExportPanel';

type NavTab = 'recorder' | 'runner' | 'runs' | 'compare' | 'environments' | 'workers';

const DEFAULT_CONFIG: LoadTestConfig = {
  mode: 'browser',
  browserVUs: 3,
  httpVUs: 25,
  rampUpSec: 5,
  durationSec: 20,
  networkProfile: 'unlimited',
  coldCachePct: 30,
  preWarmAuth: false,
  idleCircuitHoldSec: 0,
  executionTarget: 'local',
  workerIds: [],
  headless: true,
  serverMetricsUrl: '',
  sla: {
    maxErrorRatePct: 2,
    maxStepP95Ms: 4000,
    maxLcpP95Ms: 4000,
    maxSignalRDisconnects: 0,
    autoAbortErrorRatePct: 50,
    autoAbortHostCpuPct: 95,
  },
};

export const App: React.FC = () => {
  const [tab, setTab] = useState<NavTab>('recorder');
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [newProjName, setNewProjName] = useState('');

  const [flows, setFlows] = useState<RecordedFlow[]>([]);
  const [selectedFlow, setSelectedFlow] = useState<RecordedFlow | null>(null);
  const [environments, setEnvironments] = useState<EnvironmentProfile[]>([]);
  const [selectedEnvId, setSelectedEnvId] = useState('');
  const [runs, setRuns] = useState<TestRun[]>([]);
  const [selectedRun, setSelectedRun] = useState<TestRun | null>(null);
  const [workers, setWorkers] = useState<WorkerNode[]>([]);

  const [recorderStatus, setRecorderStatus] = useState<RecorderStatus>({
    active: false,
    stepsCount: 0,
    httpCount: 0,
    wsFramesCount: 0,
    isBlazorDetected: false,
  });
  const [liveRecordedSteps, setLiveRecordedSteps] = useState<FlowStep[]>([]);

  const [config, setConfig] = useState<LoadTestConfig>(DEFAULT_CONFIG);
  const [isRunning, setIsRunning] = useState(false);
  const [liveTicks, setLiveTicks] = useState<LiveMetricsTick[]>([]);
  const [hostHealth, setHostHealth] = useState({ cpuPct: 0, memPct: 0 });
  const [bannerError, setBannerError] = useState<string | null>(null);

  const loadProjectData = useCallback(async (pid: string) => {
    if (!pid) return;
    const [fl, envs, rns, wrks] = await Promise.all([
      window.loadpulse.listFlows(pid),
      window.loadpulse.listEnvironments(pid),
      window.loadpulse.listRuns(pid),
      window.loadpulse.listWorkers(),
    ]);
    setFlows(fl);
    setEnvironments(envs);
    setRuns(rns);
    setWorkers(wrks);
    setSelectedFlow((prev) => (prev ? fl.find((f) => f.id === prev.id) || fl[0] || null : fl[0] || null));
    setSelectedRun((prev) => (prev ? rns.find((r) => r.id === prev.id) || rns[0] || null : rns[0] || null));
  }, []);

  useEffect(() => {
    window.loadpulse.listProjects().then((projs) => {
      setProjects(projs);
      if (projs[0]) {
        setProjectId(projs[0].id);
        loadProjectData(projs[0].id);
      }
    });

    const offStatus = window.loadpulse.onRecorderStatus((s) => setRecorderStatus(s));
    const offStep = window.loadpulse.onRecorderStep((s) => setLiveRecordedSteps((prev) => [...prev, s]));
    const offTick = window.loadpulse.onRunTick(({ tick }) => setLiveTicks((prev) => [...prev, tick]));
    const offDone = window.loadpulse.onRunCompleted((run) => {
      setIsRunning(false);
      setSelectedRun(run);
    });

    const hostTimer = setInterval(() => {
      window.loadpulse.getHostInfo().then((h) => setHostHealth({ cpuPct: h.cpuPct, memPct: h.memPct }));
    }, 3000);

    return () => {
      offStatus();
      offStep();
      offTick();
      offDone();
      clearInterval(hostTimer);
    };
  }, [loadProjectData]);

  const handleSelectFlow = (flow: RecordedFlow) => {
    setSelectedFlow(flow);
    // Suggest Universal Browser mode automatically for Blazor Server apps
    if (flow.isBlazorDetected || flow.appHint === 'blazor-server') {
      setConfig((c) => ({ ...c, mode: 'browser' }));
    }
  };

  const handleCreateProject = async () => {
    if (!newProjName.trim()) return;
    const saved = await window.loadpulse.saveProject({
      id: '',
      name: newProjName.trim(),
      description: 'Universal UI & Hybrid Load Project',
      createdAt: '',
      updatedAt: '',
    });
    setNewProjName('');
    const list = await window.loadpulse.listProjects();
    setProjects(list);
    setProjectId(saved.id);
    await loadProjectData(saved.id);
  };

  const handleDeleteProject = async () => {
    if (!projectId || projectId === 'proj-default' || projects.length <= 1) return;
    const current = projects.find((p) => p.id === projectId);
    if (!current) return;
    const confirmed = window.confirm(
      `Delete project "${current.name}" and all of its flows, environments, and test runs?`
    );
    if (!confirmed) return;

    try {
      await window.loadpulse.deleteProject(projectId);
      const list = await window.loadpulse.listProjects();
      setProjects(list);
      const nextId = list.find((p) => p.id === 'proj-default')?.id || list[0]?.id || '';
      setProjectId(nextId);
      if (nextId) {
        await loadProjectData(nextId);
      } else {
        setFlows([]);
        setEnvironments([]);
        setRuns([]);
        setSelectedFlow(null);
        setSelectedRun(null);
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="min-h-screen flex bg-surface-950 text-slate-100">
      {/* Sidebar */}
      <aside className="w-64 shrink-0 border-r border-slate-800 bg-surface-900 flex flex-col justify-between p-4">
        <div className="space-y-5">
          <div className="flex items-center gap-2.5 px-1">
            <img
              src={logoUrl}
              alt="LoadPulse Studio"
              className="h-9 w-9 rounded-lg object-cover shadow-lg shadow-cyan-500/20"
            />
            <div>
              <div className="text-sm font-bold text-white leading-tight">LoadPulse Studio</div>
              <div className="text-[11px] text-slate-400">HTTP • SPA • Blazor Server</div>
            </div>
          </div>

          {/* Project Switcher */}
          <div className="space-y-2 border-y border-slate-800 py-3">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Project</label>
              <button
                onClick={handleDeleteProject}
                disabled={projectId === 'proj-default' || projects.length <= 1}
                className="rounded p-1 text-slate-400 hover:bg-rose-950/60 hover:text-rose-300 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-slate-400"
                title={
                  projectId === 'proj-default'
                    ? 'Default Workspace cannot be deleted'
                    : projects.length <= 1
                    ? 'At least one project is required'
                    : 'Delete selected project'
                }
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
            <select
              value={projectId}
              onChange={(e) => {
                setProjectId(e.target.value);
                loadProjectData(e.target.value);
              }}
              className="w-full rounded-lg border border-slate-700 bg-surface-950 px-2.5 py-1.5 text-xs text-slate-100"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <div className="flex gap-1.5">
              <input
                value={newProjName}
                onChange={(e) => setNewProjName(e.target.value)}
                placeholder="New project..."
                className="flex-1 min-w-0 rounded-lg border border-slate-800 bg-surface-950 px-2 py-1 text-xs text-slate-200"
              />
              <button
                onClick={handleCreateProject}
                className="rounded-lg bg-slate-800 hover:bg-slate-700 p-1.5 text-slate-200"
                title="Create project"
              >
                <FolderPlus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Nav Links */}
          <nav className="space-y-1 text-xs">
            {[
              { id: 'recorder', label: 'Recorder & Flows', icon: Radio },
              { id: 'runner', label: 'Load Runner', icon: Play },
              { id: 'runs', label: 'Runs & Diagnostics', icon: BarChart3 },
              { id: 'compare', label: 'Compare Runs', icon: GitCompare },
              { id: 'environments', label: 'Environments & Vault', icon: KeyRound },
              { id: 'workers', label: 'Workers & CI Export', icon: Server },
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id as NavTab)}
                  className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2 font-medium transition ${
                    active
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-300 hover:bg-surface-800'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Local Host Health Footer */}
        <div className="rounded-lg border border-slate-800 bg-surface-950 p-3 text-[11px] space-y-1">
          <div className="flex items-center gap-1.5 text-slate-300 font-semibold">
            <Cpu className="h-3.5 w-3.5 text-emerald-400" /> Local Host Health
          </div>
          <div className="flex justify-between text-slate-400">
            <span>CPU: {hostHealth.cpuPct}%</span>
            <span>RAM: {hostHealth.memPct}%</span>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-6 overflow-y-auto">
        {bannerError && (
          <div className="mb-4 flex items-center justify-between rounded-lg border border-rose-500/40 bg-rose-950/40 px-4 py-2 text-xs text-rose-200">
            <span>{bannerError}</span>
            <button onClick={() => setBannerError(null)} className="underline">
              Dismiss
            </button>
          </div>
        )}

        {tab === 'recorder' && (
          <FlowEditorPanel
            projectId={projectId}
            flows={flows}
            selectedFlow={selectedFlow}
            recorderStatus={recorderStatus}
            liveRecordedSteps={liveRecordedSteps}
            onSelectFlow={handleSelectFlow}
            onSaveFlow={async (flow) => {
              const saved = await window.loadpulse.saveFlow(flow);
              await loadProjectData(projectId);
              setSelectedFlow(saved);
            }}
            onDeleteFlow={async (id) => {
              await window.loadpulse.deleteFlow(id);
              await loadProjectData(projectId);
            }}
            onStartRecord={async (name, url) => {
              try {
                setBannerError(null);
                setLiveRecordedSteps([]);
                await window.loadpulse.startRecording({ projectId, flowName: name, targetUrl: url });
              } catch (err) {
                setBannerError(err instanceof Error ? err.message : String(err));
              }
            }}
            onStopRecord={async () => {
              try {
                const flow = await window.loadpulse.stopRecording();
                await loadProjectData(projectId);
                handleSelectFlow(flow);
              } catch (err) {
                setBannerError(err instanceof Error ? err.message : String(err));
              }
            }}
            onRecalcCorrelations={async (flowId) => {
              const updated = await window.loadpulse.recalculateCorrelations(flowId);
              await loadProjectData(projectId);
              if (updated) setSelectedFlow(updated);
            }}
            onGoRun={() => setTab('runner')}
          />
        )}

        {tab === 'runner' && (
          <LoadRunnerPanel
            flows={flows}
            selectedFlowId={selectedFlow?.id || ''}
            onSelectFlowId={(id) => {
              const f = flows.find((x) => x.id === id) || null;
              if (f) handleSelectFlow(f);
            }}
            environments={environments}
            selectedEnvId={selectedEnvId}
            onSelectEnvId={setSelectedEnvId}
            workers={workers}
            config={config}
            onChangeConfig={setConfig}
            isRunning={isRunning}
            liveTicks={liveTicks}
            onStartRun={async () => {
              if (!selectedFlow) return;
              try {
                setBannerError(null);
                setLiveTicks([]);
                setIsRunning(true);
                const run = await window.loadpulse.startRun({
                  flowId: selectedFlow.id,
                  config,
                  environmentId: selectedEnvId || undefined,
                });
                await loadProjectData(projectId);
                setSelectedRun(run);
              } catch (err) {
                setIsRunning(false);
                setBannerError(err instanceof Error ? err.message : String(err));
              }
            }}
            onAbortRun={async () => {
              await window.loadpulse.abortRun();
            }}
          />
        )}

        {tab === 'runs' && (
          <RunDiagnosticsPanel
            runs={runs}
            selectedRun={selectedRun}
            onSelectRun={setSelectedRun}
            onSetBaseline={async (id) => {
              await window.loadpulse.setBaseline(id);
              await loadProjectData(projectId);
            }}
            onDeleteRun={async (id) => {
              await window.loadpulse.deleteRun(id);
              await loadProjectData(projectId);
            }}
            onApproveHealed={async (flowId: string, ev: SelfHealingEvent) => {
              const flow = await window.loadpulse.getFlow(flowId);
              if (!flow) return;
              const nextSteps = flow.steps.map((s) =>
                s.id === ev.stepId ? { ...s, healedSelector: ev.healedSelector } : s
              );
              await window.loadpulse.saveFlow({ ...flow, steps: nextSteps });
              await loadProjectData(projectId);
            }}
            onExportHtml={async (runId) => {
              const res = await window.loadpulse.generateExport({ kind: 'html-report', runId });
              await window.loadpulse.saveExportFile(res.fileName, res.content);
            }}
            onExportWebVitalsCsv={async (runId) => {
              const res = await window.loadpulse.generateExport({ kind: 'web-vitals-csv', runId });
              await window.loadpulse.saveExportFile(res.fileName, res.content);
            }}
          />
        )}

        {tab === 'compare' && <ComparePanel runs={runs} />}

        {tab === 'environments' && (
          <EnvironmentsPanel
            projectId={projectId}
            environments={environments}
            onRefresh={() => loadProjectData(projectId)}
          />
        )}

        {tab === 'workers' && (
          <WorkersAndExportPanel
            workers={workers}
            selectedFlow={selectedFlow}
            config={config}
            onRefreshWorkers={async () => setWorkers(await window.loadpulse.listWorkers())}
          />
        )}

        {isRunning && (
          <div className="fixed bottom-4 right-4 flex items-center gap-2 rounded-full border border-emerald-500/40 bg-surface-900 px-4 py-2 text-xs text-emerald-300 shadow-lg">
            <Activity className="h-3.5 w-3.5 animate-pulse" />
            Load Test Running ({liveTicks[liveTicks.length - 1]?.elapsedSec || 0}s)
          </div>
        )}
      </main>
    </div>
  );
};
