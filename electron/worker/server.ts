import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { LoadTestEngine } from '../services/loadEngine';
import { HostMonitor } from '../services/hostMonitor';
import { LoadTestConfig, RecordedFlow, TestRun } from '../../src/shared/types';

export interface WorkerServerHandle {
  port: number;
  close: () => Promise<void>;
}

export async function startWorkerServer(opts: {
  port?: number;
  token?: string;
}): Promise<WorkerServerHandle> {
  const hostMonitor = new HostMonitor();
  const engine = new LoadTestEngine();
  const clients = new Set<WebSocket>();
  let latestRun: TestRun | null = null;
  const requiredToken = opts.token || '';

  const broadcast = (payload: unknown) => {
    const raw = JSON.stringify(payload);
    for (const ws of clients) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(raw);
      }
    }
  };

  engine.on('tick', (data) => {
    broadcast({ type: 'tick', ...data });
  });

  const server = http.createServer(async (req, res) => {
    if (requiredToken && req.headers['x-worker-token'] !== requiredToken) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized worker token' }));
      return;
    }

    const url = req.url || '/';

    if (req.method === 'GET' && url === '/health') {
      const sample = hostMonitor.sample();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: engine.isRunning() ? 'busy' : 'online',
          cpuCount: sample.cpuCount,
          totalMemMb: sample.totalMemMb,
          cpuPct: sample.cpuPct,
          memPct: sample.memPct,
          activeVUs: 0,
        })
      );
      return;
    }

    if (req.method === 'POST' && url === '/abort') {
      engine.abort('Aborted by coordinator');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (req.method === 'POST' && url === '/execute') {
      const body = await readBody(req);
      try {
        const parsed = JSON.parse(body) as {
          runId: string;
          flow: RecordedFlow;
          config: LoadTestConfig;
          envVars: Record<string, string>;
          baseUrlOverride?: string;
        };
        latestRun = await engine.execute({
          runId: parsed.runId,
          flow: parsed.flow,
          config: parsed.config,
          envVars: parsed.envVars || {},
          baseUrlOverride: parsed.baseUrlOverride,
          headless: parsed.config.headless ?? true,
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(latestRun));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
      }
      return;
    }

    if (req.method === 'GET' && url === '/last-run') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(latestRun));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  const wss = new WebSocketServer({ server });
  wss.on('connection', (ws) => {
    clients.add(ws);
    ws.on('close', () => clients.delete(ws));
  });

  const listenPort = opts.port ?? 4700;
  await new Promise<void>((resolve) => {
    server.listen(listenPort, '0.0.0.0', () => resolve());
  });
  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : listenPort;

  return {
    port: actualPort,
    close: async () => {
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
