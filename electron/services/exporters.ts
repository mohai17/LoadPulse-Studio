import { FlowStep, LoadTestConfig, RecordedFlow, TestRun } from '../../src/shared/types';

function bestSelector(step: FlowStep): string {
  if (step.healedSelector) return step.healedSelector;
  const sorted = [...step.selectors].sort((a, b) => b.score - a.score);
  return sorted[0]?.value || 'body';
}

export function exportPlaywrightSpec(flow: RecordedFlow): string {
  const lines: string[] = [
    `import { test, expect } from '@playwright/test';`,
    ``,
    `test('${flow.name.replace(/'/g, "\\'")}', async ({ page }) => {`,
  ];

  for (const step of flow.steps) {
    const sel = bestSelector(step).replace(/'/g, "\\'");
    switch (step.action) {
      case 'navigate':
        lines.push(`  await page.goto('${(step.url || flow.targetUrl).replace(/'/g, "\\'")}');`);
        break;
      case 'click':
        lines.push(`  await page.locator('${sel}').click();`);
        break;
      case 'fill':
        lines.push(`  await page.locator('${sel}').fill('${(step.value || '').replace(/'/g, "\\'")}');`);
        break;
      case 'select':
        lines.push(`  await page.locator('${sel}').selectOption('${(step.value || '').replace(/'/g, "\\'")}');`);
        break;
      case 'press':
        lines.push(`  await page.locator('${sel}').press('${(step.key || 'Enter').replace(/'/g, "\\'")}');`);
        break;
      case 'waitForSelector':
        lines.push(`  await page.locator('${sel}').waitFor({ state: 'visible' });`);
        break;
      case 'assertText':
        lines.push(`  await expect(page.locator('${sel}')).toContainText('${(step.value || '').replace(/'/g, "\\'")}');`);
        break;
      case 'thinkTime':
        lines.push(`  await page.waitForTimeout(${step.thinkTimeMinMs || 1000});`);
        break;
    }
  }

  lines.push(`});`);
  return lines.join('\n');
}

export function exportK6HybridScript(flow: RecordedFlow, config: LoadTestConfig): string {
  const hybridEntries = flow.httpEntries.filter((e) => e.includeInHybrid);
  const browserSteps = flow.steps
    .map((step) => {
      const sel = bestSelector(step).replace(/'/g, "\\'");
      switch (step.action) {
        case 'navigate':
          return `    await page.goto('${(step.url || flow.targetUrl).replace(/'/g, "\\'")}');`;
        case 'click':
          return `    await page.locator('${sel}').click();`;
        case 'fill':
          return `    await page.locator('${sel}').fill('${(step.value || '').replace(/'/g, "\\'")}');`;
        case 'select':
          return `    await page.locator('${sel}').selectOption('${(step.value || '').replace(/'/g, "\\'")}');`;
        case 'press':
          return `    await page.locator('${sel}').press('${(step.key || 'Enter').replace(/'/g, "\\'")}');`;
        case 'waitForSelector':
          return `    await page.locator('${sel}').waitFor();`;
        case 'assertText':
          return `    await page.locator('${sel}').waitFor();`;
        case 'thinkTime':
          return `    sleep(${((step.thinkTimeMinMs || 1000) / 1000).toFixed(1)});`;
      }
    })
    .join('\n');

  const httpCalls = hybridEntries.length
    ? hybridEntries
        .slice(0, 25)
        .map((e) => {
          const method = e.method.toUpperCase();
          const url = e.url.replace(/'/g, "\\'");
          if (method === 'GET' || method === 'DELETE') {
            return `  check(http.${method.toLowerCase()}('${url}'), { 'status < 400': (r) => r.status < 400 });`;
          }
          const body = e.requestBody ? JSON.stringify(e.requestBody) : 'null';
          return `  check(http.${method.toLowerCase()}('${url}', ${body}, { headers: { 'Content-Type': 'application/json' } }), { 'status < 400': (r) => r.status < 400 });`;
        })
        .join('\n')
    : `  check(http.get('${flow.targetUrl.replace(/'/g, "\\'")}'), { 'status < 400': (r) => r.status < 400 });`;

  const scenarios: string[] = [];
  if (config.mode === 'hybrid' || config.mode === 'http') {
    scenarios.push(`    http_protocol_load: {
      executor: 'ramping-vus',
      exec: 'httpTraffic',
      stages: [
        { duration: '${Math.max(1, config.rampUpSec)}s', target: ${Math.max(1, config.httpVUs)} },
        { duration: '${Math.max(1, config.durationSec)}s', target: ${Math.max(1, config.httpVUs)} },
        { duration: '5s', target: 0 },
      ],
    }`);
  }
  if (config.mode === 'hybrid' || config.mode === 'browser') {
    scenarios.push(`    browser_ui_load: {
      executor: 'constant-vus',
      exec: 'uiJourney',
      vus: ${Math.max(1, config.browserVUs)},
      duration: '${Math.max(5, config.rampUpSec + config.durationSec)}s',
      options: { browser: { type: 'chromium' } },
    }`);
  }

  return `import http from 'k6/http';
import { check, sleep } from 'k6';
import { browser } from 'k6/browser';

export const options = {
  scenarios: {
${scenarios.join(',\n')}
  },
  thresholds: {
    http_req_failed: ['rate<${(config.sla.maxErrorRatePct / 100).toFixed(3)}'],
    browser_web_vital_lcp: ['p(95)<${config.sla.maxLcpP95Ms}'],
  },
};

export function httpTraffic() {
${httpCalls}
  sleep(1);
}

export async function uiJourney() {
  const page = await browser.newPage();
  try {
${browserSteps}
  } finally {
    await page.close();
  }
}
`;
}

export function exportGitHubActionsYaml(flow: RecordedFlow): string {
  return `name: LoadPulse Performance Gate (${flow.name})
on:
  push:
    branches: [ main ]
  workflow_dispatch:

jobs:
  load-test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
      - name: Install Playwright & k6
        run: |
          npm ci
          npx playwright install chromium
      - name: Run LoadPulse k6 Hybrid Suite
        uses: grafana/k6-action@v0.3.1
        with:
          filename: loadpulse-k6.js
`;
}

export function exportAzureDevOpsYaml(flow: RecordedFlow): string {
  return `# Azure DevOps Performance Gate for ${flow.name}
trigger:
  - main

pool:
  vmImage: 'ubuntu-latest'

steps:
  - task: NodeTool@0
    inputs:
      versionSpec: '22.x'
  - script: |
      npm ci
      npx playwright install chromium
    displayName: 'Install dependencies'
  - script: k6 run loadpulse-k6.js
    displayName: 'Execute Hybrid Load Test'
`;
}

function vitalsRating(metric: 'lcp' | 'fcp' | 'inp' | 'cls' | 'ttfb', value: number): { label: string; cls: string } {
  const thresholds: Record<string, [number, number]> = {
    lcp: [2500, 4000],
    fcp: [1800, 3000],
    inp: [200, 500],
    cls: [0.1, 0.25],
    ttfb: [800, 1800],
  };
  const [good, poor] = thresholds[metric];
  if (value <= good) return { label: 'Good', cls: 'pass' };
  if (value <= poor) return { label: 'Needs Improvement', cls: 'warn' };
  return { label: 'Poor', cls: 'fail' };
}

export function exportWebVitalsCsv(run: TestRun): string {
  const lines: string[] = [
    'Scope,Page URL,Samples,TTFB Avg (ms),TTFB P95 (ms),FCP Avg (ms),FCP P95 (ms),LCP Avg (ms),LCP P95 (ms),INP Avg (ms),INP P95 (ms),CLS Avg,CLS P95,DCL Avg (ms),Page Load Avg (ms)',
    [
      'OVERALL',
      'All Pages',
      run.summary.totalIterations,
      run.summary.ttfbAvgMs,
      run.summary.ttfbP95Ms ?? run.summary.ttfbAvgMs,
      run.summary.fcpAvgMs ?? 0,
      run.summary.fcpP95Ms ?? 0,
      run.summary.lcpAvgMs ?? run.summary.lcpP95Ms,
      run.summary.lcpP95Ms,
      run.summary.inpAvgMs,
      run.summary.inpP95Ms ?? run.summary.inpAvgMs,
      run.summary.clsAvg ?? 0,
      run.summary.clsP95 ?? 0,
      run.summary.domContentLoadedAvgMs ?? 0,
      run.summary.pageLoadAvgMs ?? 0,
    ].join(','),
  ];

  for (const p of run.pageWebVitals || []) {
    lines.push(
      [
        'PAGE',
        `"${p.pageUrl.replace(/"/g, '""')}"`,
        p.samples,
        p.ttfbAvgMs,
        p.ttfbP95Ms,
        p.fcpAvgMs,
        p.fcpP95Ms,
        p.lcpAvgMs,
        p.lcpP95Ms,
        p.inpAvgMs,
        p.inpP95Ms,
        p.clsAvg,
        p.clsP95,
        p.domContentLoadedAvgMs,
        p.pageLoadAvgMs,
      ].join(',')
    );
  }
  return lines.join('\n');
}

export function exportRunHtmlReport(run: TestRun): string {
  const stepRows = run.stepStats
    .map(
      (s) => `
      <tr>
        <td>${escapeHtml(s.label)}</td>
        <td>${s.action}</td>
        <td>${s.executions}</td>
        <td>${s.failures}</td>
        <td>${s.avgMs.toFixed(1)} ms</td>
        <td>${s.p95Ms.toFixed(1)} ms</td>
        <td>${s.blazorDomPatchAvgMs.toFixed(1)} ms</td>
      </tr>`
    )
    .join('');

  const pageVitalsRows = (run.pageWebVitals || [])
    .map((p) => {
      const lcpRate = vitalsRating('lcp', p.lcpP95Ms);
      return `
      <tr>
        <td><code>${escapeHtml(p.pageUrl)}</code></td>
        <td>${p.samples}</td>
        <td>${p.ttfbAvgMs.toFixed(1)} / ${p.ttfbP95Ms.toFixed(1)} ms</td>
        <td>${p.fcpAvgMs.toFixed(1)} / ${p.fcpP95Ms.toFixed(1)} ms</td>
        <td>${p.lcpAvgMs.toFixed(1)} / ${p.lcpP95Ms.toFixed(1)} ms <span class="badge ${lcpRate.cls}">${lcpRate.label}</span></td>
        <td>${p.inpAvgMs.toFixed(1)} / ${p.inpP95Ms.toFixed(1)} ms</td>
        <td>${p.clsAvg.toFixed(4)} / ${p.clsP95.toFixed(4)}</td>
        <td>${p.domContentLoadedAvgMs.toFixed(1)} ms</td>
      </tr>`;
    })
    .join('');

  const lcpRating = vitalsRating('lcp', run.summary.lcpP95Ms);
  const fcpVal = run.summary.fcpP95Ms ?? run.summary.fcpAvgMs ?? 0;
  const fcpRating = vitalsRating('fcp', fcpVal);
  const inpVal = run.summary.inpP95Ms ?? run.summary.inpAvgMs;
  const inpRating = vitalsRating('inp', inpVal);
  const clsVal = run.summary.clsP95 ?? run.summary.clsAvg ?? 0;
  const clsRating = vitalsRating('cls', clsVal);
  const ttfbRating = vitalsRating('ttfb', run.summary.ttfbP95Ms ?? run.summary.ttfbAvgMs);

  const hostBadge =
    run.summary.hostConfidence === 'skewed'
      ? { label: 'HOST SKEWED', cls: 'fail' }
      : run.summary.hostConfidence === 'caution'
      ? { label: 'HOST CAUTION', cls: 'warn' }
      : { label: 'HOST VALID', cls: 'pass' };

  const slaFailHtml = run.slaFailures.length
    ? `<div class="card"><h2>SLA Failures</h2><ul>${run.slaFailures.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}</ul></div>`
    : '';

  const errorBreakdownRows = (run.errorBreakdown || [])
    .slice(0, 25)
    .map(
      (e) => `
      <tr>
        <td><span class="badge ${e.category === 'aborted' ? 'warn' : e.category === 'client-4xx' ? 'warn' : 'fail'}">${escapeHtml(e.category)}</span></td>
        <td><code>${escapeHtml(e.key)}</code></td>
        <td>${e.sampleStatus ?? '-'}</td>
        <td>${e.count}</td>
        <td>${escapeHtml(e.sampleReason || '')}</td>
      </tr>`
    )
    .join('');

  const healedRows = (run.healedSelectors || [])
    .map(
      (h) => `
      <tr>
        <td>${escapeHtml(h.stepLabel)}</td>
        <td><code>${escapeHtml(h.originalSelector)}</code></td>
        <td><code>${escapeHtml(h.healedSelector)}</code></td>
        <td>${escapeHtml(h.strategy)}</td>
      </tr>`
    )
    .join('');

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>LoadPulse Report — ${escapeHtml(run.flowName)}</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #0f131c; color: #e2e8f0; margin: 32px; }
    .card { background: #161c29; border: 1px solid #2a3347; border-radius: 10px; padding: 18px; margin-bottom: 18px; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
    .grid-5 { display: grid; grid-template-columns: repeat(5, 1fr); gap: 12px; }
    .metric-val { font-size: 22px; font-weight: 700; color: #818cf8; margin-top: 4px; }
    .sub { font-size: 12px; color: #94a3b8; margin-top: 4px; }
    .badge { padding: 3px 9px; border-radius: 999px; font-weight: 600; font-size: 11px; display: inline-block; }
    .pass { background: #064e3b; color: #6ee7b7; }
    .warn { background: #78350f; color: #fcd34d; }
    .fail { background: #7f1d1d; color: #fca5a5; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #2a3347; font-size: 13px; }
  </style>
</head>
<body>
  <h1>LoadPulse Studio Report: ${escapeHtml(run.flowName)}</h1>
  <p>Run ID: ${escapeHtml(run.id)} | Mode: ${run.config.mode.toUpperCase()} | Status: ${run.status} |
     <span class="badge ${run.slaPassed ? 'pass' : 'fail'}">${run.slaPassed ? 'SLA PASSED' : 'SLA FAILED'}</span>
     <span class="badge ${hostBadge.cls}">${hostBadge.label}</span>
  </p>
  <p class="sub">${escapeHtml(run.summary.hostConfidenceReason || `Peak Host CPU: ${run.summary.peakHostCpuPct}% | Peak RAM: ${run.summary.peakHostMemPct}%`)}${run.summary.abortedRequestsCount ? ` | Aborted nav sub-requests (excluded from error rate): ${run.summary.abortedRequestsCount}` : ''}</p>
  ${slaFailHtml}
  <div class="grid">
    <div class="card"><div>Avg RPS</div><div class="metric-val">${run.summary.avgRps.toFixed(1)}</div></div>
    <div class="card"><div>Step P95</div><div class="metric-val">${run.summary.stepLatencyP95Ms.toFixed(1)} ms</div></div>
    <div class="card"><div>Error Rate</div><div class="metric-val">${run.summary.errorRatePct.toFixed(2)}%</div></div>
    <div class="card"><div>SignalR Disconnects</div><div class="metric-val">${run.summary.signalRDisconnects}</div></div>
  </div>
  <div class="card">
    <h2>Core Web Vitals Report (Google P95 Thresholds)</h2>
    <div class="grid-5">
      <div class="card"><div>LCP (P95) <span class="badge ${lcpRating.cls}">${lcpRating.label}</span></div><div class="metric-val">${run.summary.lcpP95Ms.toFixed(1)} ms</div><div class="sub">Avg: ${(run.summary.lcpAvgMs ?? run.summary.lcpP95Ms).toFixed(1)} ms</div></div>
      <div class="card"><div>FCP (P95) <span class="badge ${fcpRating.cls}">${fcpRating.label}</span></div><div class="metric-val">${fcpVal.toFixed(1)} ms</div><div class="sub">Avg: ${(run.summary.fcpAvgMs ?? 0).toFixed(1)} ms</div></div>
      <div class="card"><div>INP (P95) <span class="badge ${inpRating.cls}">${inpRating.label}</span></div><div class="metric-val">${inpVal.toFixed(1)} ms</div><div class="sub">Avg: ${run.summary.inpAvgMs.toFixed(1)} ms</div></div>
      <div class="card"><div>CLS (P95) <span class="badge ${clsRating.cls}">${clsRating.label}</span></div><div class="metric-val">${clsVal.toFixed(4)}</div><div class="sub">Avg: ${(run.summary.clsAvg ?? 0).toFixed(4)}</div></div>
      <div class="card"><div>TTFB (P95) <span class="badge ${ttfbRating.cls}">${ttfbRating.label}</span></div><div class="metric-val">${(run.summary.ttfbP95Ms ?? run.summary.ttfbAvgMs).toFixed(1)} ms</div><div class="sub">Avg: ${run.summary.ttfbAvgMs.toFixed(1)} ms</div></div>
    </div>
    ${pageVitalsRows ? `<h3>Per-Page Web Vitals (Avg / P95)</h3><table><thead><tr><th>Page URL</th><th>Samples</th><th>TTFB</th><th>FCP</th><th>LCP</th><th>INP</th><th>CLS</th><th>DOM Loaded</th></tr></thead><tbody>${pageVitalsRows}</tbody></table>` : ''}
  </div>
  <div class="card">
    <h2>Step Breakdown</h2>
    <table>
      <thead><tr><th>Step</th><th>Action</th><th>Runs</th><th>Failures</th><th>Avg</th><th>P95</th><th>Blazor DOM Patch</th></tr></thead>
      <tbody>${stepRows}</tbody>
    </table>
  </div>
  ${errorBreakdownRows ? `<div class="card"><h2>Error &amp; Aborted Request Breakdown</h2><table><thead><tr><th>Category</th><th>URL / Target</th><th>Status</th><th>Count</th><th>Reason</th></tr></thead><tbody>${errorBreakdownRows}</tbody></table></div>` : ''}
  ${healedRows ? `<div class="card"><h2>Self-Healed Selectors</h2><p class="sub">Approve these selectors in LoadPulse Studio to avoid fallback waits on future runs.</p><table><thead><tr><th>Step</th><th>Original</th><th>Healed</th><th>Strategy</th></tr></thead><tbody>${healedRows}</tbody></table></div>` : ''}
</body>
</html>`;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
