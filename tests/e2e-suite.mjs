import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';
import { WebSocketServer } from 'ws';
import { _electron as electron } from 'playwright';

const require = createRequire(import.meta.url);
const { StorageService } = require('../dist-electron/electron/services/database.js');
const { UniversalRecorder } = require('../dist-electron/electron/services/recorder.js');
const { LoadTestEngine } = require('../dist-electron/electron/services/loadEngine.js');
const { DistributedCoordinator, pingWorkerNode } = require('../dist-electron/electron/services/distributedCoordinator.js');
const { startWorkerServer } = require('../dist-electron/electron/worker/server.js');
const {
  exportAzureDevOpsYaml,
  exportGitHubActionsYaml,
  exportK6HybridScript,
  exportPlaywrightSpec,
  exportRunHtmlReport,
  exportWebVitalsCsv,
} = require('../dist-electron/electron/services/exporters.js');
const { parseCsvContent } = require('../dist-electron/electron/services/csvParser.js');

// ------------------------------------------------------------------
// 1. Spin up Test HTTP App (with dynamic token auth + /metrics)
// ------------------------------------------------------------------
async function startHttpTestApp() {
  const validTokens = new Set();
  let orderCount = 0;

  const server = http.createServer(async (req, res) => {
    const url = req.url || '/';

    if (req.method === 'GET' && url === '/metrics') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end(
        `# HELP process_cpu_usage CPU usage\nprocess_cpu_usage 24.5\nhttp_active_connections 7\n`
      );
      return;
    }

    if (req.method === 'GET' && url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`<!doctype html>
<html>
<head><title>HTTP Test Shop</title></head>
<body>
  <h1>Shop Portal</h1>
  <input data-testid="username-input" id="user" placeholder="Username" />
  <button style="display:none">Sign In & Order</button>
  <button data-testid="login-submit" id="login-btn">Sign In & Order</button>
  <div id="order-status">Ready</div>
  <script>
    document.getElementById('login-btn').addEventListener('click', async () => {
      const user = document.getElementById('user').value || 'guest';
      const loginRes = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user })
      });
      const data = await loginRes.json();
      const orderRes = await fetch('/api/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + data.accessToken
        },
        body: JSON.stringify({ item: 'laptop', user })
      });
      const orderData = await orderRes.json();
      document.getElementById('order-status').textContent = 'Order #' + orderData.orderId;
    });
  </script>
</body>
</html>`);
      return;
    }

    if (req.method === 'POST' && url === '/api/login') {
      await readBody(req);
      const token = `tok_${crypto.randomUUID()}`;
      validTokens.add(token);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ accessToken: token }));
      return;
    }

    if (req.method === 'POST' && url === '/api/orders') {
      const auth = req.headers['authorization'] || '';
      const token = auth.replace(/^Bearer\s+/i, '');
      if (!validTokens.has(token)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid or missing accessToken' }));
        return;
      }
      orderCount++;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ orderId: orderCount, ok: true }));
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    getOrderCount: () => orderCount,
    close: () => new Promise((r) => server.close(r)),
  };
}

// ------------------------------------------------------------------
// 2. Spin up Blazor-Server-Simulated App (_blazor SignalR WebSocket)
// ------------------------------------------------------------------
async function startBlazorSimulatedApp() {
  let circuitCount = 0;
  const server = http.createServer((req, res) => {
    if (req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`<!doctype html>
<html>
<head><title>Blazor Server Sim</title></head>
<body>
  <h1>Blazor Server Counter</h1>
  <button data-testid="blazor-btn">Increment Circuit</button>
  <div id="blazor-result">Circuit Idle</div>
  <script src="/_framework/blazor.server.js"></script>
  <script>
    window.Blazor = { start: () => {} };
    const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/_blazor');
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      document.getElementById('blazor-result').textContent = 'Circuit ' + msg.circuitId + ' Count ' + msg.count;
    });
    document.querySelector('[data-testid="blazor-btn"]').addEventListener('click', () => {
      setTimeout(() => {
        ws.send(JSON.stringify({ type: 'BeginInvokeDotNetFromJS', action: 'increment' }));
      }, 25);
    });
  </script>
</body>
</html>`);
      return;
    }
    if (req.url === '/_framework/blazor.server.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript' });
      res.end('// blazor.server.js simulator');
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const wss = new WebSocketServer({ server, path: '/_blazor' });
  wss.on('connection', (ws) => {
    circuitCount++;
    const circuitId = `circ-${circuitCount}`;
    let count = 0;
    ws.on('message', () => {
      count++;
      ws.send(JSON.stringify({ type: 'RenderBatch', circuitId, count }));
    });
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    getCircuitCount: () => circuitCount,
    close: () =>
      new Promise((r) => {
        wss.close();
        server.close(r);
      }),
  };
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

async function runTests() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'loadpulse-e2e-'));
  const httpApp = await startHttpTestApp();
  const blazorApp = await startBlazorSimulatedApp();
  let workerHandle = null;

  console.log(`HTTP Test App: ${httpApp.baseUrl}`);
  console.log(`Blazor Sim App: ${blazorApp.baseUrl}`);

  try {
    // Test 1: Storage + Crypto Vault + CSV
    console.log('\n[1/7] Testing SQLite Storage, AES-256-GCM Vault & CSV Parser...');
    const storage = new StorageService(tempDir);
    await storage.init();
    const env = storage.saveEnvironment({
      id: '',
      projectId: 'proj-default',
      name: 'Local QA',
      baseUrl: httpApp.baseUrl,
      variables: { region: 'us-east' },
      plainSecrets: { apiSecret: 'super-secret-value-123' },
      createdAt: new Date().toISOString(),
    });
    assert(env.secrets[0].encryptedValue !== 'super-secret-value-123', 'Secret must be encrypted');
    const resolved = storage.resolveEnvironmentVariables(env.id);
    assert.strictEqual(resolved.vars.apiSecret, 'super-secret-value-123');
    assert.strictEqual(resolved.vars.region, 'us-east');

    const csv = parseCsvContent('users.csv', 'username,password\nalice,pw1\nbob,pw2', true);
    assert.strictEqual(csv.rows.length, 2);
    assert.strictEqual(csv.rows[1].username, 'bob');
    console.log('  PASS: Storage, Vault & CSV');

    // Test 2: Universal Recorder + Auto-Correlation
    console.log('\n[2/7] Testing Universal Recorder & Auto-Correlation against HTTP App...');
    const recorder = new UniversalRecorder();
    await recorder.start({
      projectId: 'proj-default',
      flowName: 'Shop Login & Order',
      targetUrl: httpApp.baseUrl,
      headless: true,
    });
    // Drive the recorder's page programmatically to simulate human clicks/typing
    await recorder.page.locator('[data-testid="username-input"]').fill('alice');
    await recorder.page.locator('[data-testid="login-submit"]').click();
    await recorder.page.locator('#order-status:has-text("Order #")').waitFor({ timeout: 5000 });
    const recordedHttpFlow = await recorder.stop();

    assert(recordedHttpFlow.steps.length >= 3, 'Should capture navigate + fill + click');
    assert(
      recordedHttpFlow.httpEntries.some((e) => e.url.includes('/api/login')),
      'Should capture /api/login'
    );
    assert(
      recordedHttpFlow.httpEntries.some((e) => e.url.includes('/api/orders')),
      'Should capture /api/orders'
    );
    assert(
      recordedHttpFlow.correlationRules.some((r) => r.variableName === 'accessToken'),
      'Should auto-detect accessToken correlation rule!'
    );
    recordedHttpFlow.csvDataset = csv;
    storage.saveFlow(recordedHttpFlow);
    console.log(`  PASS: Recorded ${recordedHttpFlow.steps.length} steps and auto-correlated accessToken`);

    // Test 3: Hybrid Load Test (HTTP Protocol + Browser VUs + Prometheus /metrics)
    console.log('\n[3/7] Testing Hybrid Load Mode (Browser + Correlated HTTP VUs + /metrics)...');
    const engine = new LoadTestEngine();
    const hybridRun = await engine.execute({
      flow: recordedHttpFlow,
      config: {
        mode: 'hybrid',
        browserVUs: 2,
        httpVUs: 4,
        rampUpSec: 1,
        durationSec: 4,
        networkProfile: 'unlimited',
        coldCachePct: 50,
        preWarmAuth: false,
        idleCircuitHoldSec: 0,
        executionTarget: 'local',
        workerIds: [],
        serverMetricsUrl: `${httpApp.baseUrl}/metrics`,
        sla: {
          maxErrorRatePct: 1,
          maxStepP95Ms: 5000,
          maxLcpP95Ms: 5000,
          maxSignalRDisconnects: 0,
          autoAbortErrorRatePct: 50,
          autoAbortHostCpuPct: 98,
        },
      },
      envVars: resolved.vars,
      baseUrlOverride: resolved.baseUrl,
      headless: true,
    });
    storage.saveRun(hybridRun);
    assert.strictEqual(hybridRun.status, 'completed');
    assert.strictEqual(hybridRun.summary.errorCount, 0, `Expected 0 errors, got ${hybridRun.summary.errorCount}`);
    assert(hybridRun.summary.totalRequests >= 10, 'Expected multiple HTTP+Browser requests');
    assert(httpApp.getOrderCount() >= 6, 'Expected correlated /api/orders calls to succeed');
    assert(
      hybridRun.timeline.some((t) => t.serverMetrics && t.serverMetrics.cpuPct === 24.5),
      'Expected Prometheus /metrics CPU overlay'
    );
    console.log(
      `  PASS: Hybrid run completed (${hybridRun.summary.totalRequests} reqs, 0 errors, ${httpApp.getOrderCount()} orders)`
    );

    // Test 4: Blazor Server Simulator Recording + Pure Browser Load Test
    console.log('\n[4/7] Testing Blazor Server Detection, Isolated Circuits & Click-to-DOM Timing...');
    await recorder.start({
      projectId: 'proj-default',
      flowName: 'Blazor Counter Flow',
      targetUrl: blazorApp.baseUrl,
      headless: true,
    });
    await recorder.page.locator('[data-testid="blazor-btn"]').click();
    await recorder.page.locator('#blazor-result:has-text("Count 1")').waitFor({ timeout: 5000 });
    const blazorFlow = await recorder.stop();
    assert.strictEqual(blazorFlow.isBlazorDetected, true, 'Must detect Blazor Server');
    storage.saveFlow(blazorFlow);

    const blazorRun = await engine.execute({
      flow: blazorFlow,
      config: {
        mode: 'browser',
        browserVUs: 2,
        httpVUs: 0,
        rampUpSec: 0,
        durationSec: 4,
        networkProfile: 'fast4g',
        coldCachePct: 100,
        preWarmAuth: false,
        idleCircuitHoldSec: 0,
        executionTarget: 'local',
        workerIds: [],
        sla: {
          maxErrorRatePct: 1,
          maxStepP95Ms: 5000,
          maxLcpP95Ms: 5000,
          maxSignalRDisconnects: 0,
          autoAbortErrorRatePct: 50,
          autoAbortHostCpuPct: 98,
        },
      },
      envVars: {},
      headless: true,
    });
    storage.saveRun(blazorRun);
    assert.strictEqual(blazorRun.summary.signalRDisconnects, 0);
    assert(blazorRun.summary.blazorDomPatchAvgMs > 0, 'Expected Click-to-DOM-Patch timing > 0ms');
    assert(blazorApp.getCircuitCount() >= 3, 'Expected isolated SignalR circuit per browser context');
    console.log(
      `  PASS: Blazor run completed (${blazorApp.getCircuitCount()} circuits, DOM patch avg ${blazorRun.summary.blazorDomPatchAvgMs}ms)`
    );

    // Test 5: Self-Healing Locator + Failure Black Box + Baseline Compare + Exporters
    console.log('\n[5/7] Testing Self-Healing, Failure Screenshot, Baseline Diff & CI Exporters...');
    const brokenSelectorFlow = {
      ...blazorFlow,
      id: 'flow-self-heal',
      steps: blazorFlow.steps.map((s) =>
        s.action === 'click'
          ? {
              ...s,
              selectors: [
                { strategy: 'id', value: '#nonexistent-broken-id', score: 120 },
                ...s.selectors,
              ],
            }
          : s
      ),
    };
    const healedRun = await engine.execute({
      flow: brokenSelectorFlow,
      config: {
        mode: 'browser',
        browserVUs: 1,
        httpVUs: 0,
        rampUpSec: 0,
        durationSec: 2,
        iterations: 1,
        networkProfile: 'unlimited',
        coldCachePct: 100,
        preWarmAuth: false,
        idleCircuitHoldSec: 0,
        executionTarget: 'local',
        workerIds: [],
        sla: {
          maxErrorRatePct: 5,
          maxStepP95Ms: 8000,
          maxLcpP95Ms: 8000,
          maxSignalRDisconnects: 0,
          autoAbortErrorRatePct: 90,
          autoAbortHostCpuPct: 98,
        },
      },
      envVars: {},
      headless: true,
    });
    assert(healedRun.healedSelectors.length >= 1, 'Expected self-healing fallback event');

    // Verify hidden duplicate Sign In button does not block clicking the visible Sign In button
    const hiddenDupFlow = {
      ...recordedHttpFlow,
      id: 'flow-hidden-dup',
      steps: [
        recordedHttpFlow.steps[0],
        {
          id: 'step-visible-signin',
          action: 'click',
          label: 'Click Sign In & Order',
          selectors: [{ strategy: 'text', value: 'button:has-text("Sign In & Order")', score: 70 }],
          timeoutMs: 3000,
        },
      ],
    };
    const hiddenDupRun = await engine.execute({
      flow: hiddenDupFlow,
      config: {
        mode: 'browser',
        browserVUs: 1,
        httpVUs: 0,
        rampUpSec: 0,
        durationSec: 2,
        iterations: 1,
        networkProfile: 'unlimited',
        coldCachePct: 100,
        preWarmAuth: false,
        idleCircuitHoldSec: 0,
        executionTarget: 'local',
        workerIds: [],
        sla: {
          maxErrorRatePct: 0,
          maxStepP95Ms: 5000,
          maxLcpP95Ms: 5000,
          maxSignalRDisconnects: 0,
          autoAbortErrorRatePct: 50,
          autoAbortHostCpuPct: 98,
        },
      },
      envVars: {},
      headless: true,
    });
    assert.strictEqual(hiddenDupRun.summary.errorCount, 0, 'Hidden duplicate Sign In button must not block visible click');

    const failFlow = {
      ...blazorFlow,
      id: 'flow-fail-test',
      steps: [
        blazorFlow.steps[0],
        {
          id: 'step-fail',
          action: 'click',
          label: 'Click Missing Button',
          selectors: [{ strategy: 'css', value: '#definitely-does-not-exist', score: 100 }],
          timeoutMs: 1200,
        },
      ],
    };
    const failRun = await engine.execute({
      flow: failFlow,
      config: {
        mode: 'browser',
        browserVUs: 1,
        httpVUs: 0,
        rampUpSec: 0,
        durationSec: 2,
        iterations: 1,
        networkProfile: 'unlimited',
        coldCachePct: 100,
        preWarmAuth: false,
        idleCircuitHoldSec: 0,
        executionTarget: 'local',
        workerIds: [],
        sla: {
          maxErrorRatePct: 0,
          maxStepP95Ms: 5000,
          maxLcpP95Ms: 5000,
          maxSignalRDisconnects: 0,
          autoAbortErrorRatePct: 0,
          autoAbortHostCpuPct: 98,
        },
      },
      envVars: {},
      headless: true,
    });
    assert(failRun.failures.length >= 1, 'Expected failure black-box artifact');
    assert(failRun.failures[0].screenshotBase64?.length > 100, 'Expected PNG screenshot on failure');

    storage.setBaseline(hybridRun.id);
    const diff = storage.compareRuns(hybridRun.id, blazorRun.id);
    assert(diff && diff.metrics.length >= 5, 'Expected comparison diff metrics');

    assert(exportPlaywrightSpec(recordedHttpFlow).includes('@playwright/test'));
    assert(exportK6HybridScript(recordedHttpFlow, hybridRun.config).includes('k6/browser'));
    assert(exportGitHubActionsYaml(recordedHttpFlow).includes('grafana/k6-action'));
    assert(exportAzureDevOpsYaml(recordedHttpFlow).includes('azure') || exportAzureDevOpsYaml(recordedHttpFlow).includes('k6 run'));
    const htmlRep = exportRunHtmlReport(hybridRun);
    assert(htmlRep.includes('LoadPulse Studio Report'));
    assert(htmlRep.includes('Core Web Vitals Report'));
    const csvRep = exportWebVitalsCsv(hybridRun);
    assert(csvRep.includes('OVERALL,All Pages'));
    assert(Array.isArray(hybridRun.pageWebVitals) && hybridRun.pageWebVitals.length >= 1, 'Expected per-page Web Vitals');
    console.log('  PASS: Self-Healing, Failure Screenshot, Compare Diff & All Exporters');

    // Test 6: Distributed Worker Agent + Coordinator
    console.log('\n[6/7] Testing Distributed Worker Agent & Coordinator...');
    workerHandle = await startWorkerServer({ port: 0, token: 'test-token-77' });
    const workerUrl = `http://127.0.0.1:${workerHandle.port}`;

    const badPing = await pingWorkerNode({
      id: 'w1',
      name: 'W1',
      url: workerUrl,
      token: 'wrong',
      status: 'offline',
      cpuCount: 0,
      totalMemMb: 0,
      activeVUs: 0,
    });
    assert.strictEqual(badPing.status, 'offline', 'Wrong token should be rejected');

    const goodPing = await pingWorkerNode({
      id: 'w1',
      name: 'W1',
      url: workerUrl,
      token: 'test-token-77',
      status: 'offline',
      cpuCount: 0,
      totalMemMb: 0,
      activeVUs: 0,
    });
    assert.strictEqual(goodPing.status, 'online');

    const coordinator = new DistributedCoordinator();
    const distRun = await coordinator.executeDistributed({
      flow: recordedHttpFlow,
      config: {
        ...hybridRun.config,
        mode: 'http',
        browserVUs: 0,
        httpVUs: 2,
        rampUpSec: 0,
        durationSec: 3,
        executionTarget: 'distributed',
        workerIds: ['w1'],
      },
      workers: [goodPing],
      envVars: {},
    });
    assert.strictEqual(distRun.status, 'completed');
    assert(distRun.summary.totalRequests >= 4, 'Expected distributed worker to execute requests');
    console.log(`  PASS: Distributed worker executed ${distRun.summary.totalRequests} requests`);

    // Test 7: Real Electron Desktop App UI Launch & Interaction
    console.log('\n[7/7] Testing Real Electron Desktop Application Launch & UI...');
    const electronApp = await electron.launch({
      args: [path.resolve('.')],
      env: {
        ...process.env,
        LOADPULSE_DATA_DIR: path.join(tempDir, 'electron-data'),
        NODE_ENV: 'production',
      },
    });
    const win = await electronApp.firstWindow();
    await win.waitForLoadState('domcontentloaded');
    await win.getByText('LoadPulse Studio').waitFor({ timeout: 10000 });

    // Navigate through all main tabs and create an environment via UI
    await win.getByRole('button', { name: 'Environments & Vault' }).click();
    await win.getByText('New Environment Profile & Encrypted Secrets').waitFor();
    await win.getByRole('button', { name: 'Save Environment' }).click();
    await win.getByText('Saved Environments (1)').waitFor({ timeout: 5000 });

    await win.getByRole('button', { name: 'Workers & CI Export' }).click();
    await win.getByText('Distributed Worker Agents').waitFor();

    await win.getByRole('button', { name: 'Load Runner' }).click();
    await win.getByText('Load Profile Configuration').waitFor();

    const headlessBtn = win.getByTestId('headless-toggle');
    await headlessBtn.waitFor();
    assert.strictEqual(await headlessBtn.getAttribute('aria-pressed'), 'true');
    await headlessBtn.click();
    assert.strictEqual(await headlessBtn.getAttribute('aria-pressed'), 'false');
    await win.getByText('Headless: OFF').waitFor();
    await headlessBtn.click();
    assert.strictEqual(await headlessBtn.getAttribute('aria-pressed'), 'true');
    await win.getByText('Headless: ON').waitFor();

    await win.getByRole('button', { name: 'Runs & Diagnostics' }).click();
    await win.getByText('Test Run History').waitFor();

    await win.getByRole('button', { name: 'Compare Runs' }).click();
    await win.getByText('Baseline Regression Comparison').waitFor();

    await electronApp.close();
    console.log('  PASS: Real Electron Desktop App launched, rendered all 6 tabs & persisted encrypted env!');

    console.log('\nALL 7 E2E SUITES PASSED SUCCESSFULLY!');
  } finally {
    if (workerHandle) await workerHandle.close();
    await httpApp.close();
    await blazorApp.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('\nE2E TEST FAILED:', err);
  process.exit(1);
});
