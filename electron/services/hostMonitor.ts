import os from 'os';
import { ServerMetricsSample } from '../../src/shared/types';

export class HostMonitor {
  private prevIdle = 0;
  private prevTotal = 0;

  constructor() {
    const snap = this.readCpuTotals();
    this.prevIdle = snap.idle;
    this.prevTotal = snap.total;
  }

  private readCpuTotals(): { idle: number; total: number } {
    const cpus = os.cpus();
    let idle = 0;
    let total = 0;
    for (const cpu of cpus) {
      idle += cpu.times.idle;
      total +=
        cpu.times.user +
        cpu.times.nice +
        cpu.times.sys +
        cpu.times.idle +
        cpu.times.irq;
    }
    return { idle, total };
  }

  sample(): { cpuPct: number; memPct: number; cpuCount: number; totalMemMb: number } {
    const cur = this.readCpuTotals();
    const idleDiff = cur.idle - this.prevIdle;
    const totalDiff = cur.total - this.prevTotal;
    this.prevIdle = cur.idle;
    this.prevTotal = cur.total;

    const cpuPct = totalDiff > 0 ? Math.max(0, Math.min(100, ((totalDiff - idleDiff) / totalDiff) * 100)) : 0;
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const memPct = totalMem > 0 ? ((totalMem - freeMem) / totalMem) * 100 : 0;

    return {
      cpuPct: Number(cpuPct.toFixed(1)),
      memPct: Number(memPct.toFixed(1)),
      cpuCount: os.cpus().length,
      totalMemMb: Math.round(totalMem / (1024 * 1024)),
    };
  }
}

export async function scrapeServerMetrics(url?: string): Promise<ServerMetricsSample | undefined> {
  if (!url || !url.trim()) return undefined;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return undefined;
    const text = await res.text();

    // Try JSON first
    if (text.trim().startsWith('{')) {
      const json = JSON.parse(text) as Record<string, unknown>;
      return {
        cpuPct: numOrUndef(json.cpuPct ?? json.cpu_percent ?? json.cpu),
        memMb: numOrUndef(json.memMb ?? json.memory_mb ?? json.workingSetMb),
        activeConnections: numOrUndef(
          json.activeConnections ?? json.signalrConnections ?? json.connections
        ),
        gcPauseMs: numOrUndef(json.gcPauseMs ?? json.gc_pause_ms),
      };
    }

    // Parse Prometheus exposition format
    const raw: Record<string, number> = {};
    for (const line of text.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const match = trimmed.match(/^([a-zA-Z_:][a-zA-Z0-9_:]*(?:\{[^}]*\})?)\s+([0-9.eE+-]+)/);
      if (match) {
        const metricName = match[1].split('{')[0];
        raw[metricName] = Number(match[2]);
      }
    }

    return {
      cpuPct: raw.process_cpu_usage ?? raw.system_cpu_usage,
      memMb: raw.process_resident_memory_bytes
        ? Math.round(raw.process_resident_memory_bytes / (1024 * 1024))
        : raw.dotnet_gc_heap_size_bytes
          ? Math.round(raw.dotnet_gc_heap_size_bytes / (1024 * 1024))
          : undefined,
      activeConnections:
        raw.signalr_connections_active ?? raw.kestrel_active_connections ?? raw.http_active_connections,
      gcPauseMs: raw.dotnet_gc_pause_seconds_total ? raw.dotnet_gc_pause_seconds_total * 1000 : undefined,
      raw,
    };
  } catch {
    return undefined;
  }
}

function numOrUndef(v: unknown): number | undefined {
  if (typeof v === 'number' && !Number.isNaN(v)) return v;
  return undefined;
}
