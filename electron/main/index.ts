import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import fs from 'fs';
import path from 'path';
import {
  EnvironmentProfile,
  LoadTestConfig,
  Project,
  RecordedFlow,
  WorkerNode,
} from '../../src/shared/types';
import { detectCorrelations } from '../services/correlationEngine';
import { parseCsvContent } from '../services/csvParser';
import { StorageService } from '../services/database';
import { DistributedCoordinator, pingWorkerNode } from '../services/distributedCoordinator';
import {
  exportAzureDevOpsYaml,
  exportGitHubActionsYaml,
  exportK6HybridScript,
  exportPlaywrightSpec,
  exportRunHtmlReport,
  exportWebVitalsCsv,
} from '../services/exporters';
import { HostMonitor } from '../services/hostMonitor';
import { LoadTestEngine } from '../services/loadEngine';
import { UniversalRecorder } from '../services/recorder';
import { startWorkerServer, WorkerServerHandle } from '../worker/server';

let mainWindow: BrowserWindow | null = null;
let storage: StorageService;
const recorder = new UniversalRecorder();
const loadEngine = new LoadTestEngine();
const coordinator = new DistributedCoordinator();
const hostMonitor = new HostMonitor();
let localWorkerHandle: WorkerServerHandle | null = null;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: '#090b10',
    title: 'LoadPulse Studio',
    icon: path.join(__dirname, '../../../dist/logo.jpg'),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../../../dist/index.html'));
  }
}

function sendToUi(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function registerIpc(): void {
  recorder.on('status', (s) => sendToUi('recorder:statusEvent', s));
  recorder.on('step', (s) => sendToUi('recorder:stepEvent', s));

  loadEngine.on('tick', (p) => sendToUi('runs:tickEvent', p));
  loadEngine.on('completed', (r) => sendToUi('runs:completedEvent', r));
  coordinator.on('tick', (p) => sendToUi('runs:tickEvent', p));

  ipcMain.handle('host:info', () => hostMonitor.sample());

  // Projects
  ipcMain.handle('projects:list', () => storage.listProjects());
  ipcMain.handle('projects:save', (_, p: Project) => storage.saveProject(p));
  ipcMain.handle('projects:delete', (_, id: string) => storage.deleteProject(id));

  // Environments
  ipcMain.handle('envs:list', (_, projectId?: string) => storage.listEnvironments(projectId));
  ipcMain.handle(
    'envs:save',
    (
      _,
      env: Omit<EnvironmentProfile, 'secrets'> & {
        plainSecrets?: Record<string, string>;
        secrets?: EnvironmentProfile['secrets'];
      }
    ) => storage.saveEnvironment(env)
  );
  ipcMain.handle('envs:delete', (_, id: string) => storage.deleteEnvironment(id));

  // Flows
  ipcMain.handle('flows:list', (_, projectId?: string) => storage.listFlows(projectId));
  ipcMain.handle('flows:get', (_, id: string) => storage.getFlow(id));
  ipcMain.handle('flows:save', (_, flow: RecordedFlow) => storage.saveFlow(flow));
  ipcMain.handle('flows:delete', (_, id: string) => storage.deleteFlow(id));
  ipcMain.handle('flows:recalcCorrelations', (_, flowId: string) => {
    const flow = storage.getFlow(flowId);
    if (!flow) return null;
    const updated: RecordedFlow = {
      ...flow,
      correlationRules: detectCorrelations(flow.httpEntries),
    };
    return storage.saveFlow(updated);
  });

  ipcMain.handle('csv:parseText', (_, fileName: string, content: string, uniqueRowLocking: boolean) =>
    parseCsvContent(fileName, content, uniqueRowLocking)
  );
  ipcMain.handle('csv:importDialog', async (_, uniqueRowLocking: boolean) => {
    const res = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'CSV Files', extensions: ['csv', 'txt'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const filePath = res.filePaths[0];
    const content = fs.readFileSync(filePath, 'utf8');
    return parseCsvContent(path.basename(filePath), content, uniqueRowLocking);
  });

  // Recorder
  ipcMain.handle(
    'recorder:start',
    (_, opts: { projectId: string; flowName: string; targetUrl: string }) => recorder.start(opts)
  );
  ipcMain.handle('recorder:stop', async () => {
    const flow = await recorder.stop();
    return storage.saveFlow(flow);
  });
  ipcMain.handle('recorder:status', () => recorder.getStatus());

  // Load Runs
  ipcMain.handle(
    'runs:start',
    async (_, opts: { flowId: string; config: LoadTestConfig; environmentId?: string }) => {
      const flow = storage.getFlow(opts.flowId);
      if (!flow) throw new Error('Flow not found');
      const envResolved = storage.resolveEnvironmentVariables(opts.environmentId);
      const envObj = opts.environmentId
        ? storage.listEnvironments(flow.projectId).find((e) => e.id === opts.environmentId)
        : undefined;

      let run;
      if (opts.config.executionTarget === 'distributed') {
        const allWorkers = storage.listWorkers();
        const selected = allWorkers.filter((w) => opts.config.workerIds.includes(w.id));
        const pinged = await Promise.all(selected.map((w) => pingWorkerNode(w)));
        const online = pinged.filter((w) => w.status === 'online');
        run = await coordinator.executeDistributed({
          flow,
          config: opts.config,
          workers: online,
          environmentId: opts.environmentId,
          environmentName: envObj?.name,
          envVars: envResolved.vars,
          baseUrlOverride: envResolved.baseUrl,
        });
        sendToUi('runs:completedEvent', run);
      } else {
        run = await loadEngine.execute({
          flow,
          config: opts.config,
          environmentId: opts.environmentId,
          environmentName: envObj?.name,
          envVars: envResolved.vars,
          baseUrlOverride: envResolved.baseUrl,
          headless: opts.config.headless ?? true,
        });
      }

      return storage.saveRun(run);
    }
  );
  ipcMain.handle('runs:abort', async () => {
    loadEngine.abort('Aborted by user');
    await coordinator.abortAll();
  });

  ipcMain.handle('runs:list', (_, projectId?: string) => storage.listRuns(projectId));
  ipcMain.handle('runs:get', (_, id: string) => storage.getRun(id));
  ipcMain.handle('runs:setBaseline', (_, runId: string) => storage.setBaseline(runId));
  ipcMain.handle('runs:delete', (_, id: string) => storage.deleteRun(id));
  ipcMain.handle('runs:compare', (_, b: string, t: string) => storage.compareRuns(b, t));

  // Workers
  ipcMain.handle('workers:list', () => storage.listWorkers());
  ipcMain.handle('workers:save', (_, w: WorkerNode) => storage.saveWorker(w));
  ipcMain.handle('workers:delete', (_, id: string) => storage.deleteWorker(id));
  ipcMain.handle('workers:ping', (_, w: WorkerNode) => pingWorkerNode(w));
  ipcMain.handle('workers:startLocal', async (_, port: number, token: string) => {
    if (localWorkerHandle) await localWorkerHandle.close();
    localWorkerHandle = await startWorkerServer({ port, token });
    return { port: localWorkerHandle.port };
  });
  ipcMain.handle('workers:stopLocal', async () => {
    if (localWorkerHandle) {
      await localWorkerHandle.close();
      localWorkerHandle = null;
    }
  });

  // Exports
  ipcMain.handle(
    'export:generate',
    (
      _,
      opts: {
        kind: 'playwright' | 'k6' | 'github-actions' | 'azure-devops' | 'html-report' | 'web-vitals-csv';
        flowId?: string;
        runId?: string;
        config?: LoadTestConfig;
      }
    ) => {
      if (opts.kind === 'html-report') {
        const run = opts.runId ? storage.getRun(opts.runId) : null;
        if (!run) throw new Error('Run not found');
        return {
          fileName: `loadpulse-report-${run.id}.html`,
          content: exportRunHtmlReport(run),
        };
      }
      if (opts.kind === 'web-vitals-csv') {
        const run = opts.runId ? storage.getRun(opts.runId) : null;
        if (!run) throw new Error('Run not found');
        return {
          fileName: `web-vitals-${run.id}.csv`,
          content: exportWebVitalsCsv(run),
        };
      }
      const flow = opts.flowId ? storage.getFlow(opts.flowId) : null;
      if (!flow) throw new Error('Flow not found');
      switch (opts.kind) {
        case 'playwright':
          return { fileName: `${slug(flow.name)}.spec.ts`, content: exportPlaywrightSpec(flow) };
        case 'k6':
          return {
            fileName: `${slug(flow.name)}-k6.js`,
            content: exportK6HybridScript(
              flow,
              opts.config || {
                mode: 'hybrid',
                browserVUs: 3,
                httpVUs: 50,
                rampUpSec: 15,
                durationSec: 60,
                networkProfile: 'unlimited',
                coldCachePct: 30,
                preWarmAuth: false,
                idleCircuitHoldSec: 0,
                executionTarget: 'local',
                workerIds: [],
                sla: {
                  maxErrorRatePct: 2,
                  maxStepP95Ms: 3000,
                  maxLcpP95Ms: 2500,
                  maxSignalRDisconnects: 0,
                  autoAbortErrorRatePct: 25,
                  autoAbortHostCpuPct: 92,
                },
              }
            ),
          };
        case 'github-actions':
          return { fileName: 'loadpulse-ci.yml', content: exportGitHubActionsYaml(flow) };
        case 'azure-devops':
          return { fileName: 'azure-pipelines.yml', content: exportAzureDevOpsYaml(flow) };
      }
    }
  );

  ipcMain.handle('export:saveFile', async (_, defaultFileName: string, content: string) => {
    const res = await dialog.showSaveDialog({ defaultPath: defaultFileName });
    if (res.canceled || !res.filePath) return null;
    fs.writeFileSync(res.filePath, content, 'utf8');
    return res.filePath;
  });
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'flow';
}

app.whenReady().then(async () => {
  const dataDir = process.env.LOADPULSE_DATA_DIR || path.join(app.getPath('userData'), 'loadpulse-data');
  storage = new StorageService(dataDir);
  await storage.init();
  registerIpc();
  createWindow();
});

app.on('window-all-closed', async () => {
  if (localWorkerHandle) await localWorkerHandle.close();
  if (process.platform !== 'darwin') app.quit();
});
