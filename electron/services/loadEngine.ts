import crypto from 'crypto';
import { EventEmitter } from 'events';
import { Browser, BrowserContext, CDPSession, Locator, Page } from 'playwright';
import {
  CsvDataset,
  ErrorBreakdownEntry,
  FailureArtifact,
  FlowStep,
  LiveMetricsTick,
  LoadTestConfig,
  NetworkProfile,
  RecordedFlow,
  SelfHealingEvent,
  StepStat,
  TestRun,
  TestRunSummary,
} from '../../src/shared/types';
import { launchChromiumBrowser } from './browserLauncher';
import { applyCorrelationsToString, extractValueByRule } from './correlationEngine';
import { HostMonitor, scrapeServerMetrics } from './hostMonitor';

const NETWORK_CONDITIONS: Record<
  NetworkProfile,
  { offline: boolean; downloadThroughput: number; uploadThroughput: number; latency: number } | null
> = {
  unlimited: null,
  fast4g: {
    offline: false,
    downloadThroughput: (10 * 1024 * 1024) / 8,
    uploadThroughput: (3 * 1024 * 1024) / 8,
    latency: 40,
  },
  slow4g: {
    offline: false,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
    latency: 150,
  },
  '3g': {
    offline: false,
    downloadThroughput: (750 * 1024) / 8,
    uploadThroughput: (250 * 1024) / 8,
    latency: 300,
  },
};

interface StepMetricSample {
  stepId: string;
  label: string;
  action: FlowStep['action'];
  durationMs: number;
  failed: boolean;
  blazorDomPatchMs: number;
}

export class LoadTestEngine extends EventEmitter {
  private aborted = false;
  private running = false;
  private hostMonitor = new HostMonitor();

  isRunning(): boolean {
    return this.running;
  }

  abort(reason = 'Aborted by user'): void {
    this.aborted = true;
    this.abortReason = reason;
  }

  private abortReason: string | undefined;

  async execute(params: {
    runId?: string;
    flow: RecordedFlow;
    config: LoadTestConfig;
    environmentId?: string;
    environmentName?: string;
    envVars: Record<string, string>;
    baseUrlOverride?: string;
    headless?: boolean;
  }): Promise<TestRun> {
    if (this.running) {
      throw new Error('A load test is already running');
    }
    this.running = true;
    this.aborted = false;
    this.abortReason = undefined;

    const { flow, config } = params;
    const runId = params.runId || `run-${crypto.randomUUID().slice(0, 8)}`;
    const startedAt = new Date().toISOString();
    const startMs = Date.now();
    const totalDurationMs = Math.max(1000, (config.rampUpSec + config.durationSec) * 1000);
    const endMs = startMs + totalDurationMs;

    // Shared run telemetry collectors
    let activeBrowserVUs = 0;
    let activeHttpVUs = 0;
    let completedIterations = 0;
    let totalRequests = 0;
    let errorCount = 0;
    let signalRConnections = 0;
    let signalRFramesDelta = 0;
    let signalRDisconnects = 0;
    let requestsInWindow = 0;

    const allStepSamples: StepMetricSample[] = [];
    const windowStepLatencies: number[] = [];
    const windowHttpLatencies: number[] = [];
    const allHttpLatencies: number[] = [];
    const ttfbSamples: number[] = [];
    const fcpSamples: number[] = [];
    const lcpSamples: number[] = [];
    const inpSamples: number[] = [];
    const clsSamples: number[] = [];
    const dclSamples: number[] = [];
    const pageLoadSamples: number[] = [];
    const pageVitalsMap = new Map<
      string,
      {
        ttfb: number[];
        fcp: number[];
        lcp: number[];
        inp: number[];
        cls: number[];
        dcl: number[];
        load: number[];
      }
    >();
    const blazorPatchSamples: number[] = [];
    const failures: FailureArtifact[] = [];
    const healedSelectors: SelfHealingEvent[] = [];
    const healedKeys = new Set<string>();
    const timeline: LiveMetricsTick[] = [];
    const errorBreakdownMap = new Map<string, ErrorBreakdownEntry>();
    let abortedRequestsCount = 0;

    const recordError = (
      category: ErrorBreakdownEntry['category'],
      rawUrlOrLabel: string,
      sampleStatus?: number,
      sampleReason?: string
    ) => {
      let key = rawUrlOrLabel;
      try {
        const u = new URL(rawUrlOrLabel);
        key = `${u.pathname}${u.search ? '?…' : ''}`;
      } catch {
        key = rawUrlOrLabel.slice(0, 120);
      }
      const mapKey = `${category}::${sampleStatus ?? ''}::${key}`;
      const existing = errorBreakdownMap.get(mapKey);
      if (existing) {
        existing.count++;
      } else {
        errorBreakdownMap.set(mapKey, { category, key, count: 1, sampleStatus, sampleReason });
      }
    };

    let csvCursor = 0;
    const nextCsvRow = (dataset?: CsvDataset): Record<string, string> => {
      if (!dataset || dataset.rows.length === 0) return {};
      const idx = csvCursor % dataset.rows.length;
      csvCursor++;
      return dataset.rows[idx];
    };

    const resolveTemplate = (str: string | undefined, row: Record<string, string>): string => {
      if (!str) return '';
      let out = str;
      // Apply base URL override if navigating to targetUrl origin
      if (params.baseUrlOverride && out.startsWith(flow.targetUrl)) {
        out = params.baseUrlOverride.replace(/\/$/, '') + out.slice(flow.targetUrl.length);
      }
      // Synthetic built-ins
      out = out
        .replace(/\{\{uuid\}\}/g, () => crypto.randomUUID())
        .replace(/\{\{timestamp\}\}/g, () => String(Date.now()))
        .replace(/\{\{randomInt\}\}/g, () => String(Math.floor(Math.random() * 100000)))
        .replace(/\{\{email\}\}/g, () => `user_${crypto.randomUUID().slice(0, 6)}@loadpulse.local`);

      for (const [k, v] of Object.entries({ ...params.envVars, ...row })) {
        out = out.replace(new RegExp(`\\{\\{${escapeRegExp(k)}\\}\\}`, 'g'), v);
      }
      return out;
    };

    // Launch browser only if needed
    let browser: Browser | null = null;
    const needBrowser = config.mode === 'browser' || config.mode === 'hybrid';
    if (needBrowser && config.browserVUs > 0) {
      browser = await launchChromiumBrowser(params.headless ?? true);
    }

    // Metrics ticker every 1 second
    let highCpuStreak = 0;
    const ticker = setInterval(async () => {
      const host = this.hostMonitor.sample();
      const serverMetrics = await scrapeServerMetrics(config.serverMetricsUrl);
      const elapsedSec = Math.round((Date.now() - startMs) / 1000);

      let hostWarning: string | undefined;
      if (host.cpuPct >= 85 || host.memPct >= 88) {
        hostWarning = `Host load high (CPU ${host.cpuPct}%, RAM ${host.memPct}%). Local timing may reflect machine saturation.`;
      }

      const errorRatePct = totalRequests > 0 ? (errorCount / totalRequests) * 100 : 0;

      // Safety auto-abort circuit breaker
      if (!this.aborted) {
        if (
          config.sla.autoAbortErrorRatePct > 0 &&
          totalRequests >= 10 &&
          errorRatePct >= config.sla.autoAbortErrorRatePct
        ) {
          this.abort(`Auto-aborted: error rate ${errorRatePct.toFixed(1)}% exceeded limit (${config.sla.autoAbortErrorRatePct}%)`);
        } else if (config.sla.autoAbortHostCpuPct > 0 && host.cpuPct >= config.sla.autoAbortHostCpuPct) {
          highCpuStreak++;
          if (highCpuStreak >= 4) {
            this.abort(`Auto-aborted: host CPU stayed above ${config.sla.autoAbortHostCpuPct}%`);
          }
        } else {
          highCpuStreak = 0;
        }
      }

      const ttfbAvg = avg(ttfbSamples);
      const lcpAvg = avg(lcpSamples);
      const totalUx = Math.max(1, lcpAvg || avg(windowStepLatencies));
      const backendPct = lcpAvg > 0 ? Math.min(100, Math.round((ttfbAvg / totalUx) * 100)) : 60;

      const tick: LiveMetricsTick = {
        timestamp: Date.now(),
        elapsedSec,
        activeBrowserVUs,
        activeHttpVUs,
        completedIterations,
        totalRequests,
        rps: requestsInWindow,
        stepLatencyP50: percentile(windowStepLatencies, 50),
        stepLatencyP95: percentile(windowStepLatencies, 95),
        stepLatencyP99: percentile(windowStepLatencies, 99),
        httpLatencyP95: percentile(windowHttpLatencies, 95),
        ttfbAvgMs: ttfbAvg,
        fcpAvgMs: avg(fcpSamples),
        lcpAvgMs: lcpAvg,
        inpAvgMs: avg(inpSamples),
        clsAvg: avgDecimals(clsSamples, 4),
        backendWaitPct: backendPct,
        frontendRenderPct: 100 - backendPct,
        errorCount,
        errorRatePct: Number(errorRatePct.toFixed(2)),
        signalRConnections,
        signalRFramesPerSec: signalRFramesDelta,
        signalRDisconnects,
        blazorDomPatchAvgMs: avg(blazorPatchSamples),
        hostCpuPct: host.cpuPct,
        hostMemPct: host.memPct,
        hostWarning,
        serverMetrics,
      };

      requestsInWindow = 0;
      signalRFramesDelta = 0;
      windowStepLatencies.length = 0;
      windowHttpLatencies.length = 0;

      timeline.push(tick);
      this.emit('tick', { runId, tick });
    }, 1000);

    // Browser VU worker
    const runBrowserVu = async (vuNum: number, startDelayMs: number) => {
      if (startDelayMs > 0) await sleep(startDelayMs);
      if (this.aborted || !browser) return;

      activeBrowserVUs++;
      const vuId = `browser-vu-${vuNum}`;
      let warmedContext: BrowserContext | null = null;
      let iter = 0;
      const maxIters = config.iterations && config.iterations > 0 ? config.iterations : Infinity;

      const createIsolatedContext = async (): Promise<BrowserContext> => {
        const isHeadless = params.headless ?? true;
        const ctx = await browser!.newContext({
          viewport: isHeadless ? { width: 1280, height: 760 } : null,
          permissions: ['geolocation'],
          geolocation: { latitude: 23.8103, longitude: 90.4125 },
        });
        await ctx.addInitScript(() => {
          (window as unknown as { __lpDomPatchMs?: number }).__lpDomPatchMs = 0;
          (window as unknown as { __lpLastActionStart?: number }).__lpLastActionStart = 0;
          const observer = new MutationObserver(() => {
            const start = (window as unknown as { __lpLastActionStart?: number }).__lpLastActionStart;
            if (start && start > 0) {
              (window as unknown as { __lpDomPatchMs?: number }).__lpDomPatchMs = performance.now() - start;
            }
          });
          window.addEventListener('DOMContentLoaded', () => {
            if (document.body) {
              observer.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
            }
          });

          // Web Vitals tracking (TTFB, FCP, LCP, CLS, INP)
          (window as unknown as { __lpVitals?: { fcp: number; lcp: number; cls: number; inp: number } }).__lpVitals = {
            fcp: 0,
            lcp: 0,
            cls: 0,
            inp: 0,
          };
          try {
            new PerformanceObserver((list) => {
              for (const entry of list.getEntries()) {
                if (entry.name === 'first-contentful-paint') {
                  (window as unknown as { __lpVitals: { fcp: number } }).__lpVitals.fcp = entry.startTime;
                }
              }
            }).observe({ type: 'paint', buffered: true });
          } catch {
            // ignore unsupported
          }
          try {
            new PerformanceObserver((list) => {
              const entries = list.getEntries();
              const last = entries[entries.length - 1];
              if (last) {
                (window as unknown as { __lpVitals: { lcp: number } }).__lpVitals.lcp = last.startTime;
              }
            }).observe({ type: 'largest-contentful-paint', buffered: true });
          } catch {
            // ignore unsupported
          }
          try {
            new PerformanceObserver((list) => {
              for (const e of list.getEntries()) {
                const le = e as PerformanceEntry & { hadRecentInput?: boolean; value?: number };
                if (!le.hadRecentInput && le.value) {
                  (window as unknown as { __lpVitals: { cls: number } }).__lpVitals.cls += le.value;
                }
              }
            }).observe({ type: 'layout-shift', buffered: true });
          } catch {
            // ignore
          }
          try {
            new PerformanceObserver((list) => {
              for (const e of list.getEntries()) {
                if (e.duration > 0) {
                  (window as unknown as { __lpVitals: { inp: number } }).__lpVitals.inp = Math.max(
                    (window as unknown as { __lpVitals: { inp: number } }).__lpVitals.inp,
                    e.duration
                  );
                }
              }
            }).observe({ type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
          } catch {
            // ignore
          }
          try {
            new PerformanceObserver((list) => {
              for (const e of list.getEntries()) {
                (window as unknown as { __lpVitals: { inp: number } }).__lpVitals.inp = Math.max(
                  (window as unknown as { __lpVitals: { inp: number } }).__lpVitals.inp,
                  e.duration
                );
              }
            }).observe({ type: 'longtask', buffered: true });
          } catch {
            // ignore
          }
        });
        return ctx;
      };

      try {
        while (!this.aborted && Date.now() < endMs && iter < maxIters) {
          iter++;
          const row = nextCsvRow(flow.csvDataset);
          const useCold = Math.random() * 100 < config.coldCachePct || !warmedContext;

          let ctx: BrowserContext;
          if (useCold) {
            ctx = await createIsolatedContext();
          } else {
            ctx = warmedContext!;
          }

          let page: Page | null = null;
          const consoleErrors: string[] = [];
          const networkErrors: string[] = [];
          const wsEvents: string[] = [];

          try {
            page = await ctx.newPage();

            // Network throttling via CDP
            const netCond = NETWORK_CONDITIONS[config.networkProfile];
            if (netCond) {
              try {
                const cdp: CDPSession = await ctx.newCDPSession(page);
                await cdp.send('Network.emulateNetworkConditions', netCond);
              } catch {
                // ignore if CDP unsupported
              }
            }

            page.on('console', (msg) => {
              if (msg.type() === 'error') {
                consoleErrors.push(msg.text().slice(0, 300));
              }
            });
            page.on('response', (res) => {
              totalRequests++;
              requestsInWindow++;
              const status = res.status();
              if (status >= 500) {
                errorCount++;
                networkErrors.push(`${status} ${res.url()}`);
                recordError('server-5xx', res.url(), status, res.statusText());
              } else if (status >= 400) {
                // Track 4xx separately in breakdown without aborting steps
                recordError('client-4xx', res.url(), status, res.statusText());
              }
            });
            page.on('requestfailed', (req) => {
              totalRequests++;
              requestsInWindow++;
              const reason = req.failure()?.errorText || 'error';
              if (/ERR_ABORTED/i.test(reason)) {
                abortedRequestsCount++;
                recordError('aborted', req.url(), undefined, reason);
              } else {
                errorCount++;
                networkErrors.push(`FAILED ${req.url()} (${reason})`);
                recordError('network-failed', req.url(), undefined, reason);
              }
            });
            page.on('websocket', (ws) => {
              signalRConnections++;
              wsEvents.push(`WS OPEN ${ws.url()}`);
              ws.on('framesent', () => {
                signalRFramesDelta++;
              });
              ws.on('framereceived', () => {
                signalRFramesDelta++;
              });
              ws.on('close', () => {
                signalRConnections = Math.max(0, signalRConnections - 1);
                wsEvents.push(`WS CLOSE ${ws.url()}`);
                // Unexpected close while page still open before test ends
                if (!this.aborted && Date.now() < endMs && !page?.isClosed()) {
                  signalRDisconnects++;
                }
              });
            });

            let lastRecordedUrl = '';
            const recordPageVitals = async (isDocNav: boolean, routeTransitionMs = 0) => {
              const currentUrl = page?.url() || '';
              if (!currentUrl || currentUrl === 'about:blank') return;
              if (isDocNav) {
                await page!.waitForLoadState('load', { timeout: 4000 }).catch(() => undefined);
                await page!
                  .waitForFunction(
                    () => {
                      const fcp = performance.getEntriesByName('first-contentful-paint')[0];
                      const fp = performance.getEntriesByName('first-paint')[0];
                      const vitals = (window as unknown as { __lpVitals?: { fcp: number; lcp: number } }).__lpVitals;
                      return Boolean((fcp || fp || vitals?.fcp) && vitals?.lcp);
                    },
                    undefined,
                    { timeout: 1500 }
                  )
                  .catch(() => undefined);
              }
              let pageKey = currentUrl;
              try {
                const u = new URL(currentUrl);
                pageKey = `${u.pathname}${u.search}`;
              } catch {
                // keep full string
              }
              if (!isDocNav && currentUrl === lastRecordedUrl) return;
              lastRecordedUrl = currentUrl;

              const navData = await page!
                .evaluate(() => {
                  const nav = performance.getEntriesByType('navigation')[0] as
                    | PerformanceNavigationTiming
                    | undefined;
                  const fcpEntry =
                    performance.getEntriesByName('first-contentful-paint')[0] ||
                    performance.getEntriesByName('first-paint')[0];
                  const vitals = (
                    window as unknown as {
                      __lpVitals?: { fcp: number; lcp: number; cls: number; inp: number };
                    }
                  ).__lpVitals || { fcp: 0, lcp: 0, cls: 0, inp: 0 };
                  return {
                    ttfb: nav ? Math.max(0, nav.responseStart - nav.requestStart) : 0,
                    fcp: vitals.fcp || (fcpEntry ? fcpEntry.startTime : 0),
                    lcp: vitals.lcp || (nav ? nav.domContentLoadedEventEnd : 0),
                    cls: vitals.cls,
                    inp: vitals.inp,
                    dcl: nav ? Math.max(0, nav.domContentLoadedEventEnd - nav.startTime) : 0,
                    load: nav && nav.loadEventEnd > 0 ? Math.max(0, nav.loadEventEnd - nav.startTime) : 0,
                  };
                })
                .catch(() => null);

              if (!navData) return;
              if (!pageVitalsMap.has(pageKey)) {
                pageVitalsMap.set(pageKey, { ttfb: [], fcp: [], lcp: [], inp: [], cls: [], dcl: [], load: [] });
              }
              const bucket = pageVitalsMap.get(pageKey)!;
              if (isDocNav) {
                if (navData.ttfb > 0) {
                  ttfbSamples.push(navData.ttfb);
                  bucket.ttfb.push(navData.ttfb);
                }
                if (navData.fcp > 0) {
                  fcpSamples.push(navData.fcp);
                  bucket.fcp.push(navData.fcp);
                }
                if (navData.lcp > 0) {
                  lcpSamples.push(navData.lcp);
                  bucket.lcp.push(navData.lcp);
                }
                if (navData.dcl > 0) {
                  dclSamples.push(navData.dcl);
                  bucket.dcl.push(navData.dcl);
                }
                if (navData.load > 0) {
                  pageLoadSamples.push(navData.load);
                  bucket.load.push(navData.load);
                }
              } else {
                const spaRenderMs = routeTransitionMs > 0 ? routeTransitionMs : navData.lcp;
                if (spaRenderMs > 0) {
                  lcpSamples.push(spaRenderMs);
                  bucket.lcp.push(spaRenderMs);
                }
              }
              if (navData.inp > 0) {
                inpSamples.push(navData.inp);
                bucket.inp.push(navData.inp);
              }
              clsSamples.push(navData.cls);
              bucket.cls.push(navData.cls);
            };

            for (let sIdx = 0; sIdx < flow.steps.length; sIdx++) {
              if (this.aborted) break;
              const step = flow.steps[sIdx];
              const urlBefore = page.url();
              const stepStart = Date.now();
              let stepFailed = false;
              let blazorPatchMs = 0;

              try {
                await page
                  .evaluate(() => {
                    (window as unknown as { __lpDomPatchMs?: number }).__lpDomPatchMs = 0;
                    (window as unknown as { __lpLastActionStart?: number }).__lpLastActionStart = performance.now();
                  })
                  .catch(async () => {
                    await page!.waitForLoadState('domcontentloaded', { timeout: 5000 }).catch(() => undefined);
                    await page!
                      .evaluate(() => {
                        (window as unknown as { __lpDomPatchMs?: number }).__lpDomPatchMs = 0;
                        (window as unknown as { __lpLastActionStart?: number }).__lpLastActionStart = performance.now();
                      })
                      .catch(() => undefined);
                  });

                await this.executeBrowserStep(
                  page,
                  step,
                  resolveTemplate,
                  row,
                  (orig, healed, strategy) => {
                    const key = `${step.id}:${healed}`;
                    if (!healedKeys.has(key)) {
                      healedKeys.add(key);
                      healedSelectors.push({
                        stepId: step.id,
                        stepLabel: step.label,
                        originalSelector: orig,
                        healedSelector: healed,
                        strategy,
                        timestamp: Date.now(),
                      });
                    }
                  }
                );

                // For Blazor Server / SignalR apps, wait briefly for the async render-batch DOM patch
                if (
                  (flow.isBlazorDetected || flow.appHint === 'blazor-server') &&
                  ['click', 'press', 'select', 'fill'].includes(step.action)
                ) {
                  await page
                    .waitForFunction(
                      () => ((window as unknown as { __lpDomPatchMs?: number }).__lpDomPatchMs || 0) > 0,
                      undefined,
                      { timeout: 600 }
                    )
                    .catch(() => undefined);
                }

                // Check for Blazor Server reconnect modal
                if (flow.isBlazorDetected || flow.appHint === 'blazor-server') {
                  const reconnectVisible = await page
                    .locator('#components-reconnect-modal.components-reconnect-show')
                    .isVisible()
                    .catch(() => false);
                  if (reconnectVisible) {
                    signalRDisconnects++;
                    wsEvents.push('Blazor reconnect modal appeared');
                  }
                }

                blazorPatchMs = await page
                  .evaluate(() => (window as unknown as { __lpDomPatchMs?: number }).__lpDomPatchMs || 0)
                  .catch(() => 0);
                if (blazorPatchMs > 0) blazorPatchSamples.push(blazorPatchMs);

                // Collect navigation & Web Vitals on navigate steps or whenever route URL changed
                if (step.action === 'navigate' || page.url() !== urlBefore || page.url() !== lastRecordedUrl) {
                  await recordPageVitals(step.action === 'navigate', blazorPatchMs || Date.now() - stepStart);
                }
              } catch (err) {
                stepFailed = true;
                errorCount++;
                const msg = err instanceof Error ? err.message : String(err);
                if (failures.length < 30) {
                  let screenshotBase64: string | undefined;
                  try {
                    const buf = await page.screenshot({ type: 'png' });
                    screenshotBase64 = buf.toString('base64');
                  } catch {
                    // ignore screenshot error
                  }
                  failures.push({
                    id: `fail-${crypto.randomUUID().slice(0, 8)}`,
                    vuId,
                    stepIndex: sIdx,
                    stepLabel: step.label,
                    errorMessage: msg,
                    timestamp: Date.now(),
                    screenshotBase64,
                    consoleErrors: consoleErrors.slice(-20),
                    networkErrors: networkErrors.slice(-20),
                    wsEvents: wsEvents.slice(-20),
                  });
                }
                if (!step.optional) {
                  const dur = Date.now() - stepStart;
                  allStepSamples.push({
                    stepId: step.id,
                    label: step.label,
                    action: step.action,
                    durationMs: dur,
                    failed: true,
                    blazorDomPatchMs: blazorPatchMs,
                  });
                  windowStepLatencies.push(dur);
                  break;
                }
              }

              const dur = Date.now() - stepStart;
              allStepSamples.push({
                stepId: step.id,
                label: step.label,
                action: step.action,
                durationMs: dur,
                failed: stepFailed,
                blazorDomPatchMs: blazorPatchMs,
              });
              windowStepLatencies.push(dur);

              // Human think-time jitter
              if (step.action !== 'thinkTime') {
                const minT = step.thinkTimeMinMs ?? 150;
                const maxT = step.thinkTimeMaxMs ?? 450;
                const jitter = minT + Math.random() * Math.max(0, maxT - minT);
                if (jitter > 10 && !this.aborted) await sleep(jitter);
              }
            }

            // Optional Blazor idle circuit hold
            if (config.idleCircuitHoldSec > 0 && !this.aborted && Date.now() < endMs) {
              await sleep(Math.min(config.idleCircuitHoldSec * 1000, Math.max(0, endMs - Date.now())));
            }

            completedIterations++;
          } finally {
            try {
              await page?.close();
            } catch {
              // ignore
            }
            if (useCold && config.coldCachePct >= 100) {
              try {
                await ctx.close();
              } catch {
                // ignore
              }
            } else if (!warmedContext) {
              warmedContext = ctx;
            } else if (ctx !== warmedContext) {
              try {
                await ctx.close();
              } catch {
                // ignore
              }
            }
          }
        }
      } finally {
        try {
          await warmedContext?.close();
        } catch {
          // ignore
        }
        activeBrowserVUs = Math.max(0, activeBrowserVUs - 1);
      }
    };

    // HTTP Protocol VU worker (for Hybrid & Pure HTTP mode)
    const runHttpVu = async (vuNum: number, startDelayMs: number) => {
      if (startDelayMs > 0) await sleep(startDelayMs);
      if (this.aborted) return;

      activeHttpVUs++;
      const hybridEntries = flow.httpEntries.filter((e) => e.includeInHybrid);
      const targets =
        hybridEntries.length > 0
          ? hybridEntries
          : [
              {
                id: 'fallback-get',
                timestamp: Date.now(),
                method: 'GET',
                url: flow.targetUrl,
                resourceType: 'document',
                requestHeaders: {},
                status: 200,
                responseHeaders: {},
                durationMs: 1,
                isStaticOrNoise: false,
                includeInHybrid: true,
              },
            ];

      let iter = 0;
      const maxIters = config.iterations && config.iterations > 0 ? config.iterations : Infinity;

      try {
        while (!this.aborted && Date.now() < endMs && iter < maxIters) {
          iter++;
          const row = nextCsvRow(flow.csvDataset);
          const extractedVars: Record<string, string> = {};
          let cookieJar = '';

          for (const entry of targets) {
            if (this.aborted || Date.now() >= endMs) break;

            let reqUrl = resolveTemplate(entry.url, row);
            reqUrl = applyCorrelationsToString(reqUrl, flow.correlationRules, extractedVars);

            const headers: Record<string, string> = {};
            for (const [hk, hv] of Object.entries(entry.requestHeaders || {})) {
              const lower = hk.toLowerCase();
              if (['host', 'content-length', 'connection', 'accept-encoding'].includes(lower)) continue;
              headers[hk] = applyCorrelationsToString(
                resolveTemplate(hv, row),
                flow.correlationRules,
                extractedVars
              );
            }
            if (cookieJar && !headers['cookie'] && !headers['Cookie']) {
              headers['Cookie'] = cookieJar;
            }

            let body: string | undefined;
            if (entry.requestBody && !['GET', 'HEAD'].includes(entry.method.toUpperCase())) {
              body = applyCorrelationsToString(
                resolveTemplate(entry.requestBody, row),
                flow.correlationRules,
                extractedVars
              );
            }

            const t0 = Date.now();
            try {
              const controller = new AbortController();
              const timer = setTimeout(() => controller.abort(), 15000);
              const res = await fetch(reqUrl, {
                method: entry.method,
                headers,
                body,
                signal: controller.signal,
              });
              clearTimeout(timer);

              const respText = await res.text();
              const dur = Math.max(1, Date.now() - t0);
              totalRequests++;
              requestsInWindow++;
              windowHttpLatencies.push(dur);
              allHttpLatencies.push(dur);

              const setCookie = res.headers.get('set-cookie');
              if (setCookie) {
                cookieJar = setCookie.split(';')[0];
              }

              const respHeadersObj: Record<string, string> = {};
              res.headers.forEach((v, k) => {
                respHeadersObj[k] = v;
              });

              // Extract correlation variables for downstream requests
              for (const rule of flow.correlationRules) {
                if (!rule.enabled) continue;
                const val = extractValueByRule(rule, res.status, respHeadersObj, respText);
                if (val) {
                  extractedVars[rule.variableName] = val;
                }
              }

              if (res.status >= 400) {
                errorCount++;
              }
            } catch (err) {
              totalRequests++;
              requestsInWindow++;
              errorCount++;
              if (failures.length < 30) {
                failures.push({
                  id: `fail-${crypto.randomUUID().slice(0, 8)}`,
                  vuId: `http-vu-${vuNum}`,
                  stepIndex: 0,
                  stepLabel: `HTTP ${entry.method} ${reqUrl}`,
                  errorMessage: err instanceof Error ? err.message : String(err),
                  timestamp: Date.now(),
                  consoleErrors: [],
                  networkErrors: [reqUrl],
                  wsEvents: [],
                });
              }
            }
          }
          completedIterations++;
          await sleep(100 + Math.random() * 250);
        }
      } finally {
        activeHttpVUs = Math.max(0, activeHttpVUs - 1);
      }
    };

    try {
      const workers: Promise<void>[] = [];

      if (needBrowser && config.browserVUs > 0) {
        const rampMs = config.rampUpSec * 1000;
        for (let i = 0; i < config.browserVUs; i++) {
          const delay = config.browserVUs > 1 ? Math.round((rampMs * i) / (config.browserVUs - 1)) : 0;
          workers.push(runBrowserVu(i + 1, delay));
        }
      }

      if ((config.mode === 'http' || config.mode === 'hybrid') && config.httpVUs > 0) {
        const rampMs = config.rampUpSec * 1000;
        for (let i = 0; i < config.httpVUs; i++) {
          const delay = config.httpVUs > 1 ? Math.round((rampMs * i) / (config.httpVUs - 1)) : 0;
          workers.push(runHttpVu(i + 1, delay));
        }
      }

      await Promise.all(workers);
    } finally {
      clearInterval(ticker);
      try {
        await browser?.close();
      } catch {
        // ignore
      }
      this.running = false;
    }

    // Aggregate final step stats & summary
    const stepStatsMap = new Map<string, StepMetricSample[]>();
    for (const s of allStepSamples) {
      const list = stepStatsMap.get(s.stepId) || [];
      list.push(s);
      stepStatsMap.set(s.stepId, list);
    }

    const stepStats: StepStat[] = flow.steps.map((step) => {
      const list = stepStatsMap.get(step.id) || [];
      const durs = list.map((x) => x.durationMs);
      const patches = list.map((x) => x.blazorDomPatchMs).filter((x) => x > 0);
      return {
        stepId: step.id,
        label: step.label,
        action: step.action,
        executions: list.length,
        failures: list.filter((x) => x.failed).length,
        avgMs: avg(durs),
        p50Ms: percentile(durs, 50),
        p95Ms: percentile(durs, 95),
        p99Ms: percentile(durs, 99),
        blazorDomPatchAvgMs: avg(patches),
      };
    });

    const allStepDurs = allStepSamples.map((s) => s.durationMs);
    const elapsedTotalSec = Math.max(1, (Date.now() - startMs) / 1000);
    const errorRatePct = totalRequests > 0 ? (errorCount / totalRequests) * 100 : 0;
    const ttfbAvg = avg(ttfbSamples);
    const lcpP95 = percentile(lcpSamples, 95);
    const backendPct = lcpP95 > 0 ? Math.min(100, Math.round((ttfbAvg / lcpP95) * 100)) : 60;

    const peakHostCpuPct = Math.max(0, ...timeline.map((t) => t.hostCpuPct));
    const peakHostMemPct = Math.max(0, ...timeline.map((t) => t.hostMemPct));
    let hostConfidence: 'valid' | 'caution' | 'skewed' = 'valid';
    let hostConfidenceReason = 'Host CPU and memory stayed within healthy limits; Web Vitals reflect app performance.';
    if (peakHostCpuPct >= 85) {
      hostConfidence = 'skewed';
      hostConfidenceReason = `Peak host CPU reached ${peakHostCpuPct}%. Client-side Web Vitals may be inflated; split VUs across distributed workers.`;
    } else if (peakHostCpuPct >= 70 || peakHostMemPct >= 85) {
      hostConfidence = 'caution';
      hostConfidenceReason = `Peak host CPU ${peakHostCpuPct}% / RAM ${peakHostMemPct}%. Consider fewer VUs per machine for cleaner Web Vitals.`;
    }

    const summary: TestRunSummary = {
      totalIterations: completedIterations,
      totalRequests,
      avgRps: Number((totalRequests / elapsedTotalSec).toFixed(2)),
      stepLatencyAvgMs: avg(allStepDurs),
      stepLatencyP50Ms: percentile(allStepDurs, 50),
      stepLatencyP95Ms: percentile(allStepDurs, 95),
      stepLatencyP99Ms: percentile(allStepDurs, 99),
      httpLatencyP95Ms: percentile(allHttpLatencies, 95),
      ttfbAvgMs: ttfbAvg,
      ttfbP95Ms: percentile(ttfbSamples, 95),
      fcpAvgMs: avg(fcpSamples),
      fcpP95Ms: percentile(fcpSamples, 95),
      lcpAvgMs: avg(lcpSamples),
      lcpP95Ms: lcpP95,
      inpAvgMs: avg(inpSamples),
      inpP95Ms: percentile(inpSamples, 95),
      clsAvg: avgDecimals(clsSamples, 4),
      clsP95: percentileDecimals(clsSamples, 95, 4),
      domContentLoadedAvgMs: avg(dclSamples),
      pageLoadAvgMs: avg(pageLoadSamples),
      backendWaitPct: backendPct,
      frontendRenderPct: 100 - backendPct,
      errorCount,
      errorRatePct: Number(errorRatePct.toFixed(2)),
      abortedRequestsCount,
      signalRDisconnects,
      blazorDomPatchAvgMs: avg(blazorPatchSamples),
      peakHostCpuPct,
      peakHostMemPct,
      hostConfidence,
      hostConfidenceReason,
    };

    // SLA evaluation
    const slaFailures: string[] = [];
    if (summary.errorRatePct > config.sla.maxErrorRatePct) {
      slaFailures.push(`Error rate ${summary.errorRatePct}% > max ${config.sla.maxErrorRatePct}%`);
    }
    if (config.sla.maxStepP95Ms > 0 && summary.stepLatencyP95Ms > config.sla.maxStepP95Ms) {
      slaFailures.push(`Step P95 ${summary.stepLatencyP95Ms.toFixed(0)}ms > max ${config.sla.maxStepP95Ms}ms`);
    }
    if (config.sla.maxLcpP95Ms > 0 && summary.lcpP95Ms > config.sla.maxLcpP95Ms) {
      slaFailures.push(`LCP P95 ${summary.lcpP95Ms.toFixed(0)}ms > max ${config.sla.maxLcpP95Ms}ms`);
    }
    if (summary.signalRDisconnects > config.sla.maxSignalRDisconnects) {
      slaFailures.push(
        `SignalR disconnects ${summary.signalRDisconnects} > max ${config.sla.maxSignalRDisconnects}`
      );
    }

    const pageWebVitals = Array.from(pageVitalsMap.entries()).map(([pageUrl, v]) => ({
      pageUrl,
      samples: Math.max(v.lcp.length, v.ttfb.length, v.cls.length),
      ttfbAvgMs: avg(v.ttfb),
      ttfbP95Ms: percentile(v.ttfb, 95),
      fcpAvgMs: avg(v.fcp),
      fcpP95Ms: percentile(v.fcp, 95),
      lcpAvgMs: avg(v.lcp),
      lcpP95Ms: percentile(v.lcp, 95),
      inpAvgMs: avg(v.inp),
      inpP95Ms: percentile(v.inp, 95),
      clsAvg: avgDecimals(v.cls, 4),
      clsP95: percentileDecimals(v.cls, 95, 4),
      domContentLoadedAvgMs: avg(v.dcl),
      pageLoadAvgMs: avg(v.load),
    }));

    const errorBreakdown = Array.from(errorBreakdownMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 50);

    const run: TestRun = {
      id: runId,
      projectId: flow.projectId,
      flowId: flow.id,
      flowName: flow.name,
      environmentId: params.environmentId,
      environmentName: params.environmentName,
      config,
      status: this.aborted ? 'aborted' : 'completed',
      abortReason: this.abortReason,
      startedAt,
      endedAt: new Date().toISOString(),
      isBaseline: false,
      slaPassed: slaFailures.length === 0 && !this.aborted,
      slaFailures,
      summary,
      timeline,
      stepStats,
      pageWebVitals,
      errorBreakdown,
      failures,
      healedSelectors,
    };

    this.emit('completed', run);
    return run;
  }

  private async executeBrowserStep(
    page: Page,
    step: FlowStep,
    resolveTemplate: (str: string | undefined, row: Record<string, string>) => string,
    row: Record<string, string>,
    onHealed: (orig: string, healed: string, strategy: string) => void
  ): Promise<void> {
    const timeout = step.timeoutMs || 10000;
    if (step.action === 'navigate') {
      const target = resolveTemplate(step.url, row);
      await page.goto(target, { waitUntil: 'domcontentloaded', timeout });
      return;
    }
    if (step.action === 'thinkTime') {
      const min = step.thinkTimeMinMs ?? 500;
      const max = step.thinkTimeMaxMs ?? min;
      await sleep(min + Math.random() * Math.max(0, max - min));
      return;
    }

    const checkBlazorIssue = async (): Promise<string | null> => {
      try {
        return await page.evaluate(() => {
          const errUi = document.querySelector('#blazor-error-ui') as HTMLElement | null;
          if (errUi && window.getComputedStyle(errUi).display !== 'none') {
            return 'Blazor unhandled exception banner (#blazor-error-ui) is visible — circuit may be terminated.';
          }
          const reconnect = document.querySelector('#components-reconnect-modal.components-reconnect-show');
          if (reconnect) {
            return 'Blazor SignalR reconnect modal (#components-reconnect-modal) is visible — circuit disconnected.';
          }
          return null;
        });
      } catch {
        return null;
      }
    };

    const locator = await this.resolveWithSelfHealing(page, step, timeout, onHealed);

    switch (step.action) {
      case 'click': {
        const maxAttempts = 3;
        let lastErr: unknown;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          const blazorIssue = await checkBlazorIssue();
          if (blazorIssue) {
            throw new Error(blazorIssue);
          }
          try {
            const targetLoc =
              attempt === 1
                ? locator
                : await this.resolveWithSelfHealing(page, step, Math.min(timeout, 3500), onHealed);
            await targetLoc.scrollIntoViewIfNeeded({ timeout: Math.min(timeout, 2500) }).catch(() => undefined);
            await targetLoc.click({ timeout: attempt === 1 ? Math.min(timeout, 5000) : Math.min(timeout, 4000) });
            lastErr = undefined;
            break;
          } catch (err) {
            lastErr = err;
            const postIssue = await checkBlazorIssue();
            if (postIssue) {
              throw new Error(postIssue);
            }
            if (attempt < maxAttempts) {
              await sleep(attempt * 250);
            }
          }
        }
        if (lastErr) {
          throw lastErr;
        }
        break;
      }
      case 'fill':
        await locator.scrollIntoViewIfNeeded({ timeout: Math.min(timeout, 2500) }).catch(() => undefined);
        await locator.fill(resolveTemplate(step.value, row), { timeout });
        break;
      case 'select':
        await locator.scrollIntoViewIfNeeded({ timeout: Math.min(timeout, 2500) }).catch(() => undefined);
        await locator.selectOption(resolveTemplate(step.value, row), { timeout });
        break;
      case 'press':
        await locator.scrollIntoViewIfNeeded({ timeout: Math.min(timeout, 2500) }).catch(() => undefined);
        await locator.press(step.key || 'Enter', { timeout });
        break;
      case 'waitForSelector':
        await locator.waitFor({ state: 'visible', timeout });
        break;
      case 'assertText': {
        await locator.waitFor({ state: 'visible', timeout });
        const expected = resolveTemplate(step.value, row);
        const actual = (await locator.textContent({ timeout })) || '';
        if (!actual.includes(expected)) {
          throw new Error(`Expected text "${expected}" not found in "${actual.slice(0, 120)}"`);
        }
        break;
      }
    }
  }

  private async resolveWithSelfHealing(
    page: Page,
    step: FlowStep,
    timeoutMs: number,
    onHealed: (orig: string, healed: string, strategy: string) => void
  ): Promise<Locator> {
    const candidates = step.healedSelector
      ? [{ strategy: 'css' as const, value: step.healedSelector, score: 110 }, ...step.selectors]
      : [...step.selectors].sort((a, b) => b.score - a.score);

    const primary = candidates[0]?.value || 'body';
    const deadline = Date.now() + timeoutMs;

    // Poll all candidate locators in priority order until one becomes visible or timeoutMs elapses.
    // This gives Blazor/SPA pages full hydration time (never prematurely failing at 4s on a blank screen)
    // AND heals immediately as soon as a fallback locator matches without waiting for a separate timeout.
    while (true) {
      for (let i = 0; i < candidates.length; i++) {
        const cand = candidates[i];
        try {
          const base = page.locator(cand.value);
          const count = await base.count();
          for (let k = 0; k < count; k++) {
            const candidate = base.nth(k);
            if (await candidate.isVisible().catch(() => false)) {
              if (i > 0 && cand.value !== primary) {
                onHealed(primary, cand.value, cand.strategy);
              }
              return candidate;
            }
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.includes('Execution context was destroyed')) {
            await page.waitForLoadState('domcontentloaded', { timeout: 5000 }).catch(() => undefined);
          }
        }
      }
      if (Date.now() >= deadline) {
        break;
      }
      await sleep(150);
    }

    throw new Error(`Element not found for step "${step.label}" (tried ${candidates.length} locators, primary: ${primary})`);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function avg(arr: number[]): number {
  if (arr.length === 0) return 0;
  return Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1));
}

function avgDecimals(arr: number[], decimals: number): number {
  if (arr.length === 0) return 0;
  return Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(decimals));
}

function percentile(arr: number[], p: number): number {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(1));
}

function percentileDecimals(arr: number[], p: number, decimals: number): number {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(decimals));
}
