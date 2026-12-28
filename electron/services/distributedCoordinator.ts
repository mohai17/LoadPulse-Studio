import crypto from 'crypto';
import { EventEmitter } from 'events';
import WebSocket from 'ws';
import {
  LiveMetricsTick,
  LoadTestConfig,
  RecordedFlow,
  TestRun,
  WorkerNode,
} from '../../src/shared/types';

export async function pingWorkerNode(worker: WorkerNode): Promise<WorkerNode> {
  const baseUrl = worker.url.replace(/\/$/, '');
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(`${baseUrl}/health`, {
      headers: worker.token ? { 'x-worker-token': worker.token } : {},
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) {
      return { ...worker, status: 'offline' };
    }
    const data = (await res.json()) as {
      status: 'online' | 'busy';
      cpuCount: number;
      totalMemMb: number;
      activeVUs: number;
    };
    return {
      ...worker,
      status: data.status || 'online',
      cpuCount: data.cpuCount || worker.cpuCount,
      totalMemMb: data.totalMemMb || worker.totalMemMb,
      activeVUs: data.activeVUs || 0,
      lastHeartbeat: new Date().toISOString(),
    };
  } catch {
    return { ...worker, status: 'offline' };
  }
}

export class DistributedCoordinator extends EventEmitter {
  private activeWorkers: WorkerNode[] = [];

  async abortAll(): Promise<void> {
    await Promise.all(
      this.activeWorkers.map((w) =>
        fetch(`${w.url.replace(/\/$/, '')}/abort`, {
          method: 'POST',
          headers: w.token ? { 'x-worker-token': w.token } : {},
        }).catch(() => undefined)
      )
    );
  }

  async executeDistributed(params: {
    flow: RecordedFlow;
    config: LoadTestConfig;
    workers: WorkerNode[];
    environmentId?: string;
    environmentName?: string;
    envVars: Record<string, string>;
    baseUrlOverride?: string;
  }): Promise<TestRun> {
    const { flow, config, workers } = params;
    if (workers.length === 0) {
      throw new Error('No online workers selected for distributed run');
    }
    this.activeWorkers = workers;

    const runId = `run-${crypto.randomUUID().slice(0, 8)}`;
    const startedAt = new Date().toISOString();
    const latestTickByWorker = new Map<string, LiveMetricsTick>();
    const sockets: WebSocket[] = [];
    const timeline: LiveMetricsTick[] = [];

    // Open WebSocket telemetry listeners
    for (const w of workers) {
      try {
        const wsUrl = w.url.replace(/\/$/, '').replace(/^http/, 'ws');
        const ws = new WebSocket(wsUrl);
        ws.on('message', (raw) => {
          try {
            const msg = JSON.parse(raw.toString()) as { type: string; tick?: LiveMetricsTick };
            if (msg.type === 'tick' && msg.tick) {
              latestTickByWorker.set(w.id, msg.tick);
            }
          } catch {
            // ignore
          }
        });
        sockets.push(ws);
      } catch {
        // ignore ws errors
      }
    }

    const startMs = Date.now();
    const mergeTimer = setInterval(() => {
      if (latestTickByWorker.size === 0) return;
      const ticks = Array.from(latestTickByWorker.values());
      const merged: LiveMetricsTick = {
        timestamp: Date.now(),
        elapsedSec: Math.round((Date.now() - startMs) / 1000),
        activeBrowserVUs: ticks.reduce((s, t) => s + t.activeBrowserVUs, 0),
        activeHttpVUs: ticks.reduce((s, t) => s + t.activeHttpVUs, 0),
        completedIterations: ticks.reduce((s, t) => s + t.completedIterations, 0),
        totalRequests: ticks.reduce((s, t) => s + t.totalRequests, 0),
        rps: ticks.reduce((s, t) => s + t.rps, 0),
        stepLatencyP50: avgNum(ticks.map((t) => t.stepLatencyP50)),
        stepLatencyP95: Math.max(...ticks.map((t) => t.stepLatencyP95)),
        stepLatencyP99: Math.max(...ticks.map((t) => t.stepLatencyP99)),
        httpLatencyP95: Math.max(...ticks.map((t) => t.httpLatencyP95)),
        ttfbAvgMs: avgNum(ticks.map((t) => t.ttfbAvgMs)),
        lcpAvgMs: avgNum(ticks.map((t) => t.lcpAvgMs)),
        inpAvgMs: avgNum(ticks.map((t) => t.inpAvgMs)),
        clsAvg: avgNum(ticks.map((t) => t.clsAvg)),
        backendWaitPct: Math.round(avgNum(ticks.map((t) => t.backendWaitPct))),
        frontendRenderPct: Math.round(avgNum(ticks.map((t) => t.frontendRenderPct))),
        errorCount: ticks.reduce((s, t) => s + t.errorCount, 0),
        errorRatePct: avgNum(ticks.map((t) => t.errorRatePct)),
        signalRConnections: ticks.reduce((s, t) => s + t.signalRConnections, 0),
        signalRFramesPerSec: ticks.reduce((s, t) => s + t.signalRFramesPerSec, 0),
        signalRDisconnects: ticks.reduce((s, t) => s + t.signalRDisconnects, 0),
        blazorDomPatchAvgMs: avgNum(ticks.map((t) => t.blazorDomPatchAvgMs)),
        hostCpuPct: Math.max(...ticks.map((t) => t.hostCpuPct)),
        hostMemPct: Math.max(...ticks.map((t) => t.hostMemPct)),
      };
      timeline.push(merged);
      this.emit('tick', { runId, tick: merged });
    }, 1000);

    try {
      // Split VUs across workers
      const workerResults = await Promise.all(
        workers.map(async (w, idx) => {
          const bShare = allocateShare(config.browserVUs, workers.length, idx);
          const hShare = allocateShare(config.httpVUs, workers.length, idx);
          const workerConfig: LoadTestConfig = {
            ...config,
            browserVUs: bShare,
            httpVUs: hShare,
            executionTarget: 'local',
          };
          const res = await fetch(`${w.url.replace(/\/$/, '')}/execute`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(w.token ? { 'x-worker-token': w.token } : {}),
            },
            body: JSON.stringify({
              runId: `${runId}-${w.id}`,
              flow,
              config: workerConfig,
              envVars: params.envVars,
              baseUrlOverride: params.baseUrlOverride,
            }),
          });
          if (!res.ok) {
            throw new Error(`Worker ${w.name} failed with HTTP ${res.status}`);
          }
          return (await res.json()) as TestRun;
        })
      );

      return aggregateWorkerRuns({
        runId,
        startedAt,
        flow,
        config,
        environmentId: params.environmentId,
        environmentName: params.environmentName,
        timeline,
        workerResults,
      });
    } finally {
      clearInterval(mergeTimer);
      for (const ws of sockets) {
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
      this.activeWorkers = [];
    }
  }
}

function allocateShare(total: number, count: number, index: number): number {
  if (total <= 0) return 0;
  const base = Math.floor(total / count);
  const rem = total % count;
  return base + (index < rem ? 1 : 0);
}

function avgNum(nums: number[]): number {
  if (!nums.length) return 0;
  return Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(1));
}

function aggregateWorkerRuns(args: {
  runId: string;
  startedAt: string;
  flow: RecordedFlow;
  config: LoadTestConfig;
  environmentId?: string;
  environmentName?: string;
  timeline: LiveMetricsTick[];
  workerResults: TestRun[];
}): TestRun {
  const { workerResults, config } = args;
  const totalRequests = workerResults.reduce((s, r) => s + r.summary.totalRequests, 0);
  const errorCount = workerResults.reduce((s, r) => s + r.summary.errorCount, 0);
  const errorRatePct = totalRequests > 0 ? Number(((errorCount / totalRequests) * 100).toFixed(2)) : 0;

  const summary = {
    totalIterations: workerResults.reduce((s, r) => s + r.summary.totalIterations, 0),
    totalRequests,
    avgRps: Number(workerResults.reduce((s, r) => s + r.summary.avgRps, 0).toFixed(2)),
    stepLatencyAvgMs: avgNum(workerResults.map((r) => r.summary.stepLatencyAvgMs)),
    stepLatencyP50Ms: avgNum(workerResults.map((r) => r.summary.stepLatencyP50Ms)),
    stepLatencyP95Ms: Math.max(...workerResults.map((r) => r.summary.stepLatencyP95Ms)),
    stepLatencyP99Ms: Math.max(...workerResults.map((r) => r.summary.stepLatencyP99Ms)),
    httpLatencyP95Ms: Math.max(...workerResults.map((r) => r.summary.httpLatencyP95Ms)),
    ttfbAvgMs: avgNum(workerResults.map((r) => r.summary.ttfbAvgMs)),
    lcpP95Ms: Math.max(...workerResults.map((r) => r.summary.lcpP95Ms)),
    inpAvgMs: avgNum(workerResults.map((r) => r.summary.inpAvgMs)),
    backendWaitPct: Math.round(avgNum(workerResults.map((r) => r.summary.backendWaitPct))),
    frontendRenderPct: Math.round(avgNum(workerResults.map((r) => r.summary.frontendRenderPct))),
    errorCount,
    errorRatePct,
    signalRDisconnects: workerResults.reduce((s, r) => s + r.summary.signalRDisconnects, 0),
    blazorDomPatchAvgMs: avgNum(workerResults.map((r) => r.summary.blazorDomPatchAvgMs)),
    peakHostCpuPct: Math.max(...workerResults.map((r) => r.summary.peakHostCpuPct)),
    peakHostMemPct: Math.max(...workerResults.map((r) => r.summary.peakHostMemPct)),
  };

  const stepStats = args.flow.steps.map((step) => {
    const matches = workerResults
      .map((r) => r.stepStats.find((ss) => ss.stepId === step.id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    return {
      stepId: step.id,
      label: step.label,
      action: step.action,
      executions: matches.reduce((s, m) => s + m.executions, 0),
      failures: matches.reduce((s, m) => s + m.failures, 0),
      avgMs: avgNum(matches.map((m) => m.avgMs)),
      p50Ms: avgNum(matches.map((m) => m.p50Ms)),
      p95Ms: matches.length ? Math.max(...matches.map((m) => m.p95Ms)) : 0,
      p99Ms: matches.length ? Math.max(...matches.map((m) => m.p99Ms)) : 0,
      blazorDomPatchAvgMs: avgNum(matches.map((m) => m.blazorDomPatchAvgMs)),
    };
  });

  const slaFailures: string[] = [];
  if (summary.errorRatePct > config.sla.maxErrorRatePct) {
    slaFailures.push(`Error rate ${summary.errorRatePct}% > max ${config.sla.maxErrorRatePct}%`);
  }
  if (config.sla.maxStepP95Ms > 0 && summary.stepLatencyP95Ms > config.sla.maxStepP95Ms) {
    slaFailures.push(`Step P95 ${summary.stepLatencyP95Ms}ms > max ${config.sla.maxStepP95Ms}ms`);
  }
  if (summary.signalRDisconnects > config.sla.maxSignalRDisconnects) {
    slaFailures.push(`SignalR disconnects ${summary.signalRDisconnects} > max ${config.sla.maxSignalRDisconnects}`);
  }

  const aborted = workerResults.some((r) => r.status === 'aborted');

  return {
    id: args.runId,
    projectId: args.flow.projectId,
    flowId: args.flow.id,
    flowName: args.flow.name,
    environmentId: args.environmentId,
    environmentName: args.environmentName,
    config,
    status: aborted ? 'aborted' : 'completed',
    startedAt: args.startedAt,
    endedAt: new Date().toISOString(),
    isBaseline: false,
    slaPassed: slaFailures.length === 0 && !aborted,
    slaFailures,
    summary,
    timeline: args.timeline.length ? args.timeline : workerResults[0]?.timeline || [],
    stepStats,
    failures: workerResults.flatMap((r) => r.failures).slice(0, 30),
    healedSelectors: workerResults.flatMap((r) => r.healedSelectors),
  };
}
