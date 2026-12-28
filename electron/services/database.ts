import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import initSqlJs, { Database as SqlJsDatabase } from 'sql.js';
import {
  EnvironmentProfile,
  Project,
  RecordedFlow,
  RunComparisonDiff,
  TestRun,
  WorkerNode,
} from '../../src/shared/types';
import { CryptoVault } from './cryptoVault';

export class StorageService {
  private db!: SqlJsDatabase;
  private dbPath: string;
  public vault: CryptoVault;
  private initialized = false;

  constructor(private storageDir: string) {
    fs.mkdirSync(storageDir, { recursive: true });
    this.dbPath = path.join(storageDir, 'loadpulse.sqlite');
    this.vault = new CryptoVault(storageDir);
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    const wasmDir = path.dirname(require.resolve('sql.js'));
    const SQL = await initSqlJs({
      locateFile: (file: string) => path.join(wasmDir, file),
    });

    if (fs.existsSync(this.dbPath)) {
      const buf = fs.readFileSync(this.dbPath);
      this.db = new SQL.Database(buf);
    } else {
      this.db = new SQL.Database();
    }

    this.db.run(`
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS environments (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        name TEXT NOT NULL,
        base_url TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS flows (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        name TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        flow_id TEXT NOT NULL,
        started_at TEXT NOT NULL,
        is_baseline INTEGER NOT NULL DEFAULT 0,
        payload_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS workers (
        id TEXT PRIMARY KEY,
        payload_json TEXT NOT NULL
      );
    `);

    this.ensureDefaultProject();
    this.persist();
    this.initialized = true;
  }

  private ensureDefaultProject(): void {
    const projects = this.listProjects();
    if (projects.length === 0) {
      const now = new Date().toISOString();
      this.saveProject({
        id: 'proj-default',
        name: 'Default Workspace',
        description: 'Universal HTTP, SPA & Blazor Server load tests',
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  private persist(): void {
    const data = this.db.export();
    fs.writeFileSync(this.dbPath, Buffer.from(data));
  }

  private queryAll<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T[] {
    const stmt = this.db.prepare(sql);
    stmt.bind(params as (string | number | Uint8Array | null)[]);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    stmt.free();
    return rows;
  }

  // Projects
  listProjects(): Project[] {
    const rows = this.queryAll<{
      id: string;
      name: string;
      description: string;
      created_at: string;
      updated_at: string;
    }>('SELECT id, name, description, created_at, updated_at FROM projects ORDER BY updated_at DESC');
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  saveProject(project: Project): Project {
    const now = new Date().toISOString();
    const saved: Project = {
      ...project,
      id: project.id || `proj-${crypto.randomUUID().slice(0, 8)}`,
      createdAt: project.createdAt || now,
      updatedAt: now,
    };
    this.db.run(
      `INSERT OR REPLACE INTO projects (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
      [saved.id, saved.name, saved.description, saved.createdAt, saved.updatedAt]
    );
    this.persist();
    return saved;
  }

  deleteProject(id: string): void {
    if (id === 'proj-default') {
      throw new Error('Default Workspace cannot be deleted.');
    }
    this.db.run('DELETE FROM projects WHERE id = ?', [id]);
    this.db.run('DELETE FROM environments WHERE project_id = ?', [id]);
    this.db.run('DELETE FROM flows WHERE project_id = ?', [id]);
    this.db.run('DELETE FROM runs WHERE project_id = ?', [id]);
    this.persist();
  }

  // Environments
  listEnvironments(projectId?: string): EnvironmentProfile[] {
    const rows = projectId
      ? this.queryAll<{ payload_json: string }>(
          'SELECT payload_json FROM environments WHERE project_id = ? ORDER BY created_at ASC',
          [projectId]
        )
      : this.queryAll<{ payload_json: string }>(
          'SELECT payload_json FROM environments ORDER BY created_at ASC'
        );
    return rows.map((r) => JSON.parse(r.payload_json) as EnvironmentProfile);
  }

  saveEnvironment(
    input: Omit<EnvironmentProfile, 'secrets'> & {
      plainSecrets?: Record<string, string>;
      secrets?: EnvironmentProfile['secrets'];
    }
  ): EnvironmentProfile {
    const secrets = [...(input.secrets || [])];
    if (input.plainSecrets) {
      for (const [key, val] of Object.entries(input.plainSecrets)) {
        if (!val) continue;
        const idx = secrets.findIndex((s) => s.key === key);
        const entry = {
          key,
          encryptedValue: this.vault.encrypt(val),
          maskedPreview: this.vault.mask(val),
        };
        if (idx >= 0) secrets[idx] = entry;
        else secrets.push(entry);
      }
    }

    const env: EnvironmentProfile = {
      id: input.id || `env-${crypto.randomUUID().slice(0, 8)}`,
      projectId: input.projectId,
      name: input.name,
      baseUrl: input.baseUrl,
      variables: input.variables || {},
      secrets,
      createdAt: input.createdAt || new Date().toISOString(),
    };

    this.db.run(
      `INSERT OR REPLACE INTO environments (id, project_id, name, base_url, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      [env.id, env.projectId, env.name, env.baseUrl, JSON.stringify(env), env.createdAt]
    );
    this.persist();
    return env;
  }

  resolveEnvironmentVariables(envId?: string): { baseUrl?: string; vars: Record<string, string> } {
    if (!envId) return { vars: {} };
    const rows = this.queryAll<{ payload_json: string }>(
      'SELECT payload_json FROM environments WHERE id = ?',
      [envId]
    );
    if (rows.length === 0) return { vars: {} };
    const env = JSON.parse(rows[0].payload_json) as EnvironmentProfile;
    const vars: Record<string, string> = { ...env.variables };
    for (const secret of env.secrets) {
      try {
        vars[secret.key] = this.vault.decrypt(secret.encryptedValue);
      } catch {
        // Ignore corrupt secret
      }
    }
    return { baseUrl: env.baseUrl, vars };
  }

  deleteEnvironment(id: string): void {
    this.db.run('DELETE FROM environments WHERE id = ?', [id]);
    this.persist();
  }

  // Flows
  listFlows(projectId?: string): RecordedFlow[] {
    const rows = projectId
      ? this.queryAll<{ payload_json: string }>(
          'SELECT payload_json FROM flows WHERE project_id = ? ORDER BY updated_at DESC',
          [projectId]
        )
      : this.queryAll<{ payload_json: string }>(
          'SELECT payload_json FROM flows ORDER BY updated_at DESC'
        );
    return rows.map((r) => JSON.parse(r.payload_json) as RecordedFlow);
  }

  getFlow(id: string): RecordedFlow | null {
    const rows = this.queryAll<{ payload_json: string }>(
      'SELECT payload_json FROM flows WHERE id = ?',
      [id]
    );
    return rows.length ? (JSON.parse(rows[0].payload_json) as RecordedFlow) : null;
  }

  saveFlow(flow: RecordedFlow): RecordedFlow {
    const now = new Date().toISOString();
    const saved: RecordedFlow = {
      ...flow,
      id: flow.id || `flow-${crypto.randomUUID().slice(0, 8)}`,
      createdAt: flow.createdAt || now,
      updatedAt: now,
    };
    this.db.run(
      `INSERT OR REPLACE INTO flows (id, project_id, name, payload_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
      [saved.id, saved.projectId, saved.name, JSON.stringify(saved), saved.createdAt, saved.updatedAt]
    );
    this.persist();
    return saved;
  }

  deleteFlow(id: string): void {
    this.db.run('DELETE FROM flows WHERE id = ?', [id]);
    this.persist();
  }

  // Runs
  listRuns(projectId?: string): TestRun[] {
    const rows = projectId
      ? this.queryAll<{ payload_json: string }>(
          'SELECT payload_json FROM runs WHERE project_id = ? ORDER BY started_at DESC',
          [projectId]
        )
      : this.queryAll<{ payload_json: string }>(
          'SELECT payload_json FROM runs ORDER BY started_at DESC'
        );
    return rows.map((r) => JSON.parse(r.payload_json) as TestRun);
  }

  getRun(id: string): TestRun | null {
    const rows = this.queryAll<{ payload_json: string }>(
      'SELECT payload_json FROM runs WHERE id = ?',
      [id]
    );
    return rows.length ? (JSON.parse(rows[0].payload_json) as TestRun) : null;
  }

  saveRun(run: TestRun): TestRun {
    this.db.run(
      `INSERT OR REPLACE INTO runs (id, project_id, flow_id, started_at, is_baseline, payload_json) VALUES (?, ?, ?, ?, ?, ?)`,
      [
        run.id,
        run.projectId,
        run.flowId,
        run.startedAt,
        run.isBaseline ? 1 : 0,
        JSON.stringify(run),
      ]
    );
    this.persist();
    return run;
  }

  setBaseline(runId: string): TestRun | null {
    const run = this.getRun(runId);
    if (!run) return null;
    const allForFlow = this.listRuns(run.projectId).filter((r) => r.flowId === run.flowId);
    for (const r of allForFlow) {
      const updated = { ...r, isBaseline: r.id === runId };
      this.db.run(
        `INSERT OR REPLACE INTO runs (id, project_id, flow_id, started_at, is_baseline, payload_json) VALUES (?, ?, ?, ?, ?, ?)`,
        [
          updated.id,
          updated.projectId,
          updated.flowId,
          updated.startedAt,
          updated.isBaseline ? 1 : 0,
          JSON.stringify(updated),
        ]
      );
    }
    this.persist();
    return this.getRun(runId);
  }

  deleteRun(id: string): void {
    this.db.run('DELETE FROM runs WHERE id = ?', [id]);
    this.persist();
  }

  compareRuns(baselineRunId: string, targetRunId: string): RunComparisonDiff | null {
    const base = this.getRun(baselineRunId);
    const target = this.getRun(targetRunId);
    if (!base || !target) return null;

    const calcDelta = (
      label: string,
      bVal: number,
      tVal: number,
      unit: string,
      lowerIsBetter: boolean
    ) => {
      const deltaPct = bVal === 0 ? (tVal === 0 ? 0 : 100) : ((tVal - bVal) / bVal) * 100;
      let status: 'improved' | 'regressed' | 'neutral' = 'neutral';
      if (Math.abs(deltaPct) >= 3) {
        const isBetter = lowerIsBetter ? tVal < bVal : tVal > bVal;
        status = isBetter ? 'improved' : 'regressed';
      }
      return {
        label,
        baselineValue: Number(bVal.toFixed(2)),
        targetValue: Number(tVal.toFixed(2)),
        unit,
        deltaPct: Number(deltaPct.toFixed(1)),
        status,
      };
    };

    const metrics = [
      calcDelta('Avg RPS', base.summary.avgRps, target.summary.avgRps, 'req/s', false),
      calcDelta('Step Latency P95', base.summary.stepLatencyP95Ms, target.summary.stepLatencyP95Ms, 'ms', true),
      calcDelta('HTTP Latency P95', base.summary.httpLatencyP95Ms, target.summary.httpLatencyP95Ms, 'ms', true),
      calcDelta('LCP P95', base.summary.lcpP95Ms, target.summary.lcpP95Ms, 'ms', true),
      calcDelta('Blazor DOM Patch Avg', base.summary.blazorDomPatchAvgMs, target.summary.blazorDomPatchAvgMs, 'ms', true),
      calcDelta('Error Rate', base.summary.errorRatePct, target.summary.errorRatePct, '%', true),
      calcDelta('SignalR Disconnects', base.summary.signalRDisconnects, target.summary.signalRDisconnects, 'count', true),
    ];

    const stepDiffs = target.stepStats.map((ts) => {
      const bs = base.stepStats.find((s) => s.label === ts.label);
      const bP95 = bs ? bs.p95Ms : 0;
      const deltaPct = bP95 === 0 ? 0 : ((ts.p95Ms - bP95) / bP95) * 100;
      return {
        label: ts.label,
        baselineP95: Number(bP95.toFixed(1)),
        targetP95: Number(ts.p95Ms.toFixed(1)),
        deltaPct: Number(deltaPct.toFixed(1)),
      };
    });

    return {
      baselineRunId,
      targetRunId,
      metrics,
      stepDiffs,
    };
  }

  // Workers
  listWorkers(): WorkerNode[] {
    const rows = this.queryAll<{ payload_json: string }>('SELECT payload_json FROM workers');
    return rows.map((r) => JSON.parse(r.payload_json) as WorkerNode);
  }

  saveWorker(worker: WorkerNode): WorkerNode {
    const saved: WorkerNode = {
      ...worker,
      id: worker.id || `worker-${crypto.randomUUID().slice(0, 8)}`,
    };
    this.db.run(`INSERT OR REPLACE INTO workers (id, payload_json) VALUES (?, ?)`, [
      saved.id,
      JSON.stringify(saved),
    ]);
    this.persist();
    return saved;
  }

  deleteWorker(id: string): void {
    this.db.run('DELETE FROM workers WHERE id = ?', [id]);
    this.persist();
  }
}
