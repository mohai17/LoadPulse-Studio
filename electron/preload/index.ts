import { contextBridge, ipcRenderer } from 'electron';
import {
  CsvDataset,
  EnvironmentProfile,
  FlowStep,
  LoadTestConfig,
  LiveMetricsTick,
  Project,
  RecordedFlow,
  RecorderStatus,
  RunComparisonDiff,
  TestRun,
  WorkerNode,
} from '../../src/shared/types';

export interface LoadPulseApi {
  getHostInfo: () => Promise<{ cpuCount: number; totalMemMb: number; cpuPct: number; memPct: number }>;
  listProjects: () => Promise<Project[]>;
  saveProject: (p: Project) => Promise<Project>;
  deleteProject: (id: string) => Promise<void>;

  listEnvironments: (projectId?: string) => Promise<EnvironmentProfile[]>;
  saveEnvironment: (
    env: Omit<EnvironmentProfile, 'secrets'> & {
      plainSecrets?: Record<string, string>;
      secrets?: EnvironmentProfile['secrets'];
    }
  ) => Promise<EnvironmentProfile>;
  deleteEnvironment: (id: string) => Promise<void>;

  listFlows: (projectId?: string) => Promise<RecordedFlow[]>;
  getFlow: (id: string) => Promise<RecordedFlow | null>;
  saveFlow: (flow: RecordedFlow) => Promise<RecordedFlow>;
  deleteFlow: (id: string) => Promise<void>;
  recalculateCorrelations: (flowId: string) => Promise<RecordedFlow | null>;
  parseCsvText: (fileName: string, content: string, uniqueRowLocking: boolean) => Promise<CsvDataset>;
  importCsvDialog: (uniqueRowLocking: boolean) => Promise<CsvDataset | null>;

  startRecording: (opts: { projectId: string; flowName: string; targetUrl: string }) => Promise<RecorderStatus>;
  stopRecording: () => Promise<RecordedFlow>;
  getRecorderStatus: () => Promise<RecorderStatus>;
  onRecorderStatus: (cb: (status: RecorderStatus) => void) => () => void;
  onRecorderStep: (cb: (step: FlowStep) => void) => () => void;

  startRun: (opts: {
    flowId: string;
    config: LoadTestConfig;
    environmentId?: string;
  }) => Promise<TestRun>;
  abortRun: () => Promise<void>;
  onRunTick: (cb: (payload: { runId: string; tick: LiveMetricsTick }) => void) => () => void;
  onRunCompleted: (cb: (run: TestRun) => void) => () => void;

  listRuns: (projectId?: string) => Promise<TestRun[]>;
  getRun: (id: string) => Promise<TestRun | null>;
  setBaseline: (runId: string) => Promise<TestRun | null>;
  deleteRun: (id: string) => Promise<void>;
  compareRuns: (baselineRunId: string, targetRunId: string) => Promise<RunComparisonDiff | null>;

  listWorkers: () => Promise<WorkerNode[]>;
  saveWorker: (worker: WorkerNode) => Promise<WorkerNode>;
  deleteWorker: (id: string) => Promise<void>;
  pingWorker: (worker: WorkerNode) => Promise<WorkerNode>;
  startLocalWorker: (port: number, token: string) => Promise<{ port: number }>;
  stopLocalWorker: () => Promise<void>;

  generateExport: (opts: {
    kind: 'playwright' | 'k6' | 'github-actions' | 'azure-devops' | 'html-report' | 'web-vitals-csv';
    flowId?: string;
    runId?: string;
    config?: LoadTestConfig;
  }) => Promise<{ fileName: string; content: string }>;
  saveExportFile: (defaultFileName: string, content: string) => Promise<string | null>;
}

const api: LoadPulseApi = {
  getHostInfo: () => ipcRenderer.invoke('host:info'),
  listProjects: () => ipcRenderer.invoke('projects:list'),
  saveProject: (p) => ipcRenderer.invoke('projects:save', p),
  deleteProject: (id) => ipcRenderer.invoke('projects:delete', id),

  listEnvironments: (projectId) => ipcRenderer.invoke('envs:list', projectId),
  saveEnvironment: (env) => ipcRenderer.invoke('envs:save', env),
  deleteEnvironment: (id) => ipcRenderer.invoke('envs:delete', id),

  listFlows: (projectId) => ipcRenderer.invoke('flows:list', projectId),
  getFlow: (id) => ipcRenderer.invoke('flows:get', id),
  saveFlow: (flow) => ipcRenderer.invoke('flows:save', flow),
  deleteFlow: (id) => ipcRenderer.invoke('flows:delete', id),
  recalculateCorrelations: (flowId) => ipcRenderer.invoke('flows:recalcCorrelations', flowId),
  parseCsvText: (fileName, content, uniqueRowLocking) =>
    ipcRenderer.invoke('csv:parseText', fileName, content, uniqueRowLocking),
  importCsvDialog: (uniqueRowLocking) => ipcRenderer.invoke('csv:importDialog', uniqueRowLocking),

  startRecording: (opts) => ipcRenderer.invoke('recorder:start', opts),
  stopRecording: () => ipcRenderer.invoke('recorder:stop'),
  getRecorderStatus: () => ipcRenderer.invoke('recorder:status'),
  onRecorderStatus: (cb) => {
    const fn = (_: unknown, s: RecorderStatus) => cb(s);
    ipcRenderer.on('recorder:statusEvent', fn);
    return () => ipcRenderer.removeListener('recorder:statusEvent', fn);
  },
  onRecorderStep: (cb) => {
    const fn = (_: unknown, s: FlowStep) => cb(s);
    ipcRenderer.on('recorder:stepEvent', fn);
    return () => ipcRenderer.removeListener('recorder:stepEvent', fn);
  },

  startRun: (opts) => ipcRenderer.invoke('runs:start', opts),
  abortRun: () => ipcRenderer.invoke('runs:abort'),
  onRunTick: (cb) => {
    const fn = (_: unknown, payload: { runId: string; tick: LiveMetricsTick }) => cb(payload);
    ipcRenderer.on('runs:tickEvent', fn);
    return () => ipcRenderer.removeListener('runs:tickEvent', fn);
  },
  onRunCompleted: (cb) => {
    const fn = (_: unknown, run: TestRun) => cb(run);
    ipcRenderer.on('runs:completedEvent', fn);
    return () => ipcRenderer.removeListener('runs:completedEvent', fn);
  },

  listRuns: (projectId) => ipcRenderer.invoke('runs:list', projectId),
  getRun: (id) => ipcRenderer.invoke('runs:get', id),
  setBaseline: (runId) => ipcRenderer.invoke('runs:setBaseline', runId),
  deleteRun: (id) => ipcRenderer.invoke('runs:delete', id),
  compareRuns: (b, t) => ipcRenderer.invoke('runs:compare', b, t),

  listWorkers: () => ipcRenderer.invoke('workers:list'),
  saveWorker: (w) => ipcRenderer.invoke('workers:save', w),
  deleteWorker: (id) => ipcRenderer.invoke('workers:delete', id),
  pingWorker: (w) => ipcRenderer.invoke('workers:ping', w),
  startLocalWorker: (port, token) => ipcRenderer.invoke('workers:startLocal', port, token),
  stopLocalWorker: () => ipcRenderer.invoke('workers:stopLocal'),

  generateExport: (opts) => ipcRenderer.invoke('export:generate', opts),
  saveExportFile: (defaultFileName, content) => ipcRenderer.invoke('export:saveFile', defaultFileName, content),
};

contextBridge.exposeInMainWorld('loadpulse', api);
