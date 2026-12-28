import crypto from 'crypto';
import { EventEmitter } from 'events';
import { Browser, BrowserContext, Page } from 'playwright';
import {
  FlowStep,
  LocatorCandidate,
  RecordedFlow,
  RecordedHttpEntry,
  RecorderStatus,
} from '../../src/shared/types';
import { launchChromiumBrowser } from './browserLauncher';
import { classifyHttpEntry, detectCorrelations } from './correlationEngine';

interface IncomingUiEvent {
  action: 'click' | 'fill' | 'select' | 'press';
  label: string;
  value?: string;
  key?: string;
  selectors: LocatorCandidate[];
  url: string;
  isBlazorDetected?: boolean;
}

export class UniversalRecorder extends EventEmitter {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private active = false;
  private flowId = '';
  private projectId = '';
  private flowName = '';
  private targetUrl = '';
  private steps: FlowStep[] = [];
  private httpEntries: RecordedHttpEntry[] = [];
  private wsFramesCount = 0;
  private isBlazorDetected = false;
  private pendingRequests = new Map<object, { start: number; method: string; url: string; resourceType: string; headers: Record<string, string>; body?: string }>();

  getStatus(): RecorderStatus {
    return {
      active: this.active,
      flowId: this.active ? this.flowId : undefined,
      targetUrl: this.active ? this.targetUrl : undefined,
      stepsCount: this.steps.length,
      httpCount: this.httpEntries.length,
      wsFramesCount: this.wsFramesCount,
      isBlazorDetected: this.isBlazorDetected,
    };
  }

  private emitStatus(): void {
    this.emit('status', this.getStatus());
  }

  async start(opts: {
    projectId: string;
    flowName: string;
    targetUrl: string;
    headless?: boolean;
  }): Promise<RecorderStatus> {
    if (this.active) {
      throw new Error('Recorder is already active');
    }

    this.flowId = `flow-${crypto.randomUUID().slice(0, 8)}`;
    this.projectId = opts.projectId;
    this.flowName = opts.flowName || 'Recorded Flow';
    this.targetUrl = opts.targetUrl;
    this.steps = [];
    this.httpEntries = [];
    this.wsFramesCount = 0;
    this.isBlazorDetected = false;
    this.pendingRequests.clear();
    this.active = true;

    const isHeadless = opts.headless ?? false;
    this.browser = await launchChromiumBrowser(isHeadless);
    this.context = await this.browser.newContext({
      viewport: isHeadless ? { width: 1366, height: 820 } : null,
      permissions: ['geolocation'],
      geolocation: { latitude: 23.8103, longitude: 90.4125 },
    });

    await this.context.exposeFunction('__loadpulseRecordEvent', (ev: IncomingUiEvent) => {
      if (!this.active) return;
      if (ev.isBlazorDetected) this.isBlazorDetected = true;

      // Coalesce consecutive fills on the same primary selector
      const prev = this.steps[this.steps.length - 1];
      const primarySel = ev.selectors[0]?.value;
      if (
        prev &&
        prev.action === 'fill' &&
        ev.action === 'fill' &&
        prev.selectors[0]?.value === primarySel
      ) {
        prev.value = ev.value;
        prev.label = ev.label;
      } else {
        const step: FlowStep = {
          id: `step-${crypto.randomUUID().slice(0, 8)}`,
          action: ev.action,
          label: ev.label,
          value: ev.value,
          key: ev.key,
          selectors: ev.selectors,
          thinkTimeMinMs: 300,
          thinkTimeMaxMs: 900,
          timeoutMs: 10000,
        };
        this.steps.push(step);
        this.emit('step', step);
      }
      this.emitStatus();
    });

    await this.context.addInitScript(() => {
      if ((window as unknown as { __lpInstalled?: boolean }).__lpInstalled) return;
      (window as unknown as { __lpInstalled?: boolean }).__lpInstalled = true;

      const cssEscape = (v: string) =>
        typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(v) : v.replace(/[^a-zA-Z0-9_-]/g, '\\$&');

      const buildSelectors = (el: Element): LocatorCandidate[] => {
        const candidates: LocatorCandidate[] = [];
        const testId = el.getAttribute('data-testid') || el.getAttribute('data-test');
        if (testId) {
          candidates.push({ strategy: 'testid', value: `[data-testid="${testId}"]`, score: 100 });
        }
        const id = el.getAttribute('id');
        if (id && !/^\d+$/.test(id) && !/^blazor-/i.test(id)) {
          candidates.push({ strategy: 'id', value: `#${cssEscape(id)}`, score: 90 });
        }
        const aria = el.getAttribute('aria-label');
        if (aria) {
          candidates.push({ strategy: 'label', value: `[aria-label="${aria.replace(/"/g, '\\"')}"]`, score: 85 });
        }
        const name = el.getAttribute('name');
        if (name) {
          candidates.push({
            strategy: 'css',
            value: `${el.tagName.toLowerCase()}[name="${name.replace(/"/g, '\\"')}"]`,
            score: 80,
          });
        }
        const placeholder = el.getAttribute('placeholder');
        if (placeholder) {
          candidates.push({
            strategy: 'placeholder',
            value: `${el.tagName.toLowerCase()}[placeholder="${placeholder.replace(/"/g, '\\"')}"]`,
            score: 75,
          });
        }
        if (
          (el.tagName === 'BUTTON' || el.tagName === 'INPUT') &&
          el.getAttribute('type') === 'submit'
        ) {
          candidates.push({
            strategy: 'css',
            value: `${el.tagName.toLowerCase()}[type="submit"]`,
            score: 72,
          });
        }
        const txt = (el.textContent || '').trim().replace(/\s+/g, ' ');
        if (
          txt &&
          txt.length > 0 &&
          txt.length <= 50 &&
          (['BUTTON', 'A', 'LABEL', 'SPAN'].includes(el.tagName) ||
            (el.tagName === 'DIV' && el.children.length === 0))
        ) {
          candidates.push({
            strategy: 'text',
            value: `${el.tagName.toLowerCase()}:has-text("${txt.replace(/"/g, '\\"')}")`,
            score: el.tagName === 'DIV' ? 68 : 70,
          });
        }

        // Build stable CSS path (avoiding dynamic UUID/GUID IDs that change every page load)
        const uuidRegex = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
        const parts: string[] = [];
        let cur: Element | null = el;
        while (cur && cur.nodeType === 1 && parts.length < 5) {
          let seg = cur.tagName.toLowerCase();
          if (cur.id && !/^\d+$/.test(cur.id)) {
            const match = cur.id.match(uuidRegex);
            if (match && typeof match.index === 'number') {
              const prefix = cur.id.slice(0, match.index);
              const suffix = cur.id.slice(match.index + match[0].length);
              if (prefix && suffix) {
                seg = `[id^="${cssEscape(prefix)}"][id$="${cssEscape(suffix)}"]`;
              } else if (prefix) {
                seg = `[id^="${cssEscape(prefix)}"]`;
              } else if (suffix) {
                seg = `[id$="${cssEscape(suffix)}"]`;
              }
            } else {
              seg = `#${cssEscape(cur.id)}`;
            }
            parts.unshift(seg);
            break;
          }
          const parent: Element | null = cur.parentElement;
          if (parent) {
            const siblings = Array.from(parent.children).filter((c) => c.tagName === cur!.tagName);
            if (siblings.length > 1) {
              seg += `:nth-of-type(${siblings.indexOf(cur) + 1})`;
            }
          }
          parts.unshift(seg);
          cur = parent;
        }
        candidates.push({ strategy: 'css', value: parts.join(' > '), score: 50 });
        return candidates;
      };

      const checkBlazor = () =>
        Boolean((window as unknown as { Blazor?: unknown }).Blazor) ||
        Boolean(document.querySelector('script[src*="blazor.server.js"], script[src*="blazor.web.js"]'));

      const isOverlay = (el: Element | null) => Boolean(el?.closest('[data-loadpulse-ui="true"]'));

      const describeEl = (el: Element): string => {
        const txt = (el.textContent || '').trim().slice(0, 28);
        return (
          el.getAttribute('aria-label') ||
          el.getAttribute('placeholder') ||
          el.getAttribute('name') ||
          txt ||
          el.tagName.toLowerCase()
        );
      };

      document.addEventListener(
        'click',
        (e) => {
          // Ignore synthetic/programmatic clicks fired by app JS (e.g. Blazor scroll-to-top resets)
          if (!e.isTrusted) return;
          const target = (e.target as Element | null)?.closest('button, a, input, select, textarea, [role="button"]') || (e.target as Element | null);
          if (!target || isOverlay(target)) return;
          const tag = target.tagName;
          if (tag === 'INPUT' && !['submit', 'button', 'checkbox', 'radio'].includes((target as HTMLInputElement).type)) {
            return;
          }
          if (tag === 'SELECT' || tag === 'TEXTAREA') return;
          (window as unknown as { __loadpulseRecordEvent: (d: unknown) => void }).__loadpulseRecordEvent({
            action: 'click',
            label: `Click ${describeEl(target)}`,
            selectors: buildSelectors(target),
            url: location.href,
            isBlazorDetected: checkBlazor(),
          });
        },
        true
      );

      document.addEventListener(
        'change',
        (e) => {
          if (!e.isTrusted) return;
          const target = e.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null;
          if (!target || isOverlay(target)) return;
          if (target.tagName === 'SELECT') {
            (window as unknown as { __loadpulseRecordEvent: (d: unknown) => void }).__loadpulseRecordEvent({
              action: 'select',
              label: `Select ${describeEl(target)}`,
              value: target.value,
              selectors: buildSelectors(target),
              url: location.href,
              isBlazorDetected: checkBlazor(),
            });
          } else if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
            if ((target as HTMLInputElement).type === 'checkbox' || (target as HTMLInputElement).type === 'radio') return;
            (window as unknown as { __loadpulseRecordEvent: (d: unknown) => void }).__loadpulseRecordEvent({
              action: 'fill',
              label: `Fill ${describeEl(target)}`,
              value: target.value,
              selectors: buildSelectors(target),
              url: location.href,
              isBlazorDetected: checkBlazor(),
            });
          }
        },
        true
      );

      document.addEventListener(
        'keydown',
        (e) => {
          if (!e.isTrusted) return;
          if (e.key !== 'Enter') return;
          const target = e.target as HTMLElement | null;
          if (!target || isOverlay(target)) return;
          if (target.tagName === 'INPUT') {
            (window as unknown as { __loadpulseRecordEvent: (d: unknown) => void }).__loadpulseRecordEvent({
              action: 'fill',
              label: `Fill ${describeEl(target)}`,
              value: (target as HTMLInputElement).value,
              selectors: buildSelectors(target),
              url: location.href,
              isBlazorDetected: checkBlazor(),
            });
          }
          (window as unknown as { __loadpulseRecordEvent: (d: unknown) => void }).__loadpulseRecordEvent({
            action: 'press',
            label: `Press Enter on ${describeEl(target)}`,
            key: 'Enter',
            selectors: buildSelectors(target),
            url: location.href,
            isBlazorDetected: checkBlazor(),
          });
        },
        true
      );

      window.addEventListener('DOMContentLoaded', () => {
        if (document.getElementById('loadpulse-rec-pill')) return;
        const pill = document.createElement('div');
        pill.id = 'loadpulse-rec-pill';
        pill.setAttribute('data-loadpulse-ui', 'true');
        pill.textContent = '● LoadPulse Recording';
        Object.assign(pill.style, {
          position: 'fixed',
          bottom: '14px',
          right: '14px',
          zIndex: '2147483647',
          background: 'rgba(15, 23, 42, 0.92)',
          color: '#f87171',
          border: '1px solid rgba(248, 113, 113, 0.45)',
          padding: '6px 12px',
          borderRadius: '9999px',
          fontSize: '12px',
          fontFamily: 'system-ui, sans-serif',
          fontWeight: '600',
          pointerEvents: 'none',
          boxShadow: '0 4px 16px rgba(0,0,0,0.35)',
        });
        document.body?.appendChild(pill);
      });
    });

    this.page = await this.context.newPage();

    this.page.on('request', (req) => {
      if (req.url().includes('/_blazor')) {
        this.isBlazorDetected = true;
      }
      this.pendingRequests.set(req, {
        start: Date.now(),
        method: req.method(),
        url: req.url(),
        resourceType: req.resourceType(),
        headers: req.headers(),
        body: req.postData() || undefined,
      });
    });

    this.page.on('response', async (res) => {
      const req = res.request();
      const meta = this.pendingRequests.get(req);
      this.pendingRequests.delete(req);
      if (!meta) return;

      let responseBodyPreview: string | undefined;
      try {
        const ct = res.headers()['content-type'] || '';
        if (ct.includes('json') || ct.includes('text/html') || ct.includes('text/plain')) {
          const txt = await res.text();
          responseBodyPreview = txt.slice(0, 8192);
          if (txt.includes('blazor.server.js') || txt.includes('blazor.web.js')) {
            this.isBlazorDetected = true;
          }
        }
      } catch {
        // Ignore stream read failures
      }

      const entry = classifyHttpEntry({
        id: `http-${crypto.randomUUID().slice(0, 8)}`,
        timestamp: meta.start,
        method: meta.method,
        url: meta.url,
        resourceType: meta.resourceType,
        requestHeaders: meta.headers,
        requestBody: meta.body,
        status: res.status(),
        responseHeaders: res.headers(),
        responseBodyPreview,
        durationMs: Math.max(1, Date.now() - meta.start),
      });
      this.httpEntries.push(entry);
      this.emitStatus();
    });

    this.page.on('websocket', (ws) => {
      if (ws.url().includes('_blazor') || ws.url().includes('hub')) {
        this.isBlazorDetected = true;
      }
      ws.on('framesent', () => {
        this.wsFramesCount++;
      });
      ws.on('framereceived', () => {
        this.wsFramesCount++;
      });
    });

    this.page.on('close', () => {
      if (this.active) {
        this.emit('browserClosed');
      }
    });

    this.steps.push({
      id: `step-${crypto.randomUUID().slice(0, 8)}`,
      action: 'navigate',
      label: `Navigate to ${opts.targetUrl}`,
      url: opts.targetUrl,
      selectors: [],
      thinkTimeMinMs: 200,
      thinkTimeMaxMs: 500,
      timeoutMs: 15000,
    });

    await this.page.goto(opts.targetUrl, { waitUntil: 'domcontentloaded' });
    this.emitStatus();
    return this.getStatus();
  }

  async stop(): Promise<RecordedFlow> {
    if (!this.active) {
      throw new Error('No active recording session');
    }
    this.active = false;

    try {
      await this.context?.close();
    } catch {
      // ignore
    }
    try {
      await this.browser?.close();
    } catch {
      // ignore
    }
    this.page = null;
    this.context = null;
    this.browser = null;

    const correlationRules = detectCorrelations(this.httpEntries);
    const now = new Date().toISOString();

    const flow: RecordedFlow = {
      id: this.flowId,
      projectId: this.projectId,
      name: this.flowName,
      targetUrl: this.targetUrl,
      isBlazorDetected: this.isBlazorDetected,
      appHint: this.isBlazorDetected ? 'blazor-server' : 'auto',
      steps: this.steps,
      httpEntries: this.httpEntries,
      correlationRules,
      createdAt: now,
      updatedAt: now,
    };

    this.emitStatus();
    return flow;
  }
}
