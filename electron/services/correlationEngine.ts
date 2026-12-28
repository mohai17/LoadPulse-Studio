import crypto from 'crypto';
import { CorrelationRule, RecordedHttpEntry } from '../../src/shared/types';

const STATIC_RESOURCE_TYPES = new Set(['image', 'stylesheet', 'font', 'media', 'manifest', 'other']);
const STATIC_EXTENSIONS = /\.(png|jpe?g|gif|webp|svg|ico|woff2?|ttf|eot|css|map)(\?.*)?$/i;
const TRACKER_DOMAINS = /(google-analytics|googletagmanager|doubleclick|segment\.io|hotjar|sentry\.io|clarity\.ms)/i;

export function classifyHttpEntry(
  entry: Omit<RecordedHttpEntry, 'isStaticOrNoise' | 'includeInHybrid'>
): RecordedHttpEntry {
  const isStatic =
    STATIC_RESOURCE_TYPES.has(entry.resourceType) ||
    STATIC_EXTENSIONS.test(entry.url) ||
    TRACKER_DOMAINS.test(entry.url) ||
    entry.url.includes('/_blazor');

  return {
    ...entry,
    isStaticOrNoise: isStatic,
    includeInHybrid: !isStatic && (entry.resourceType === 'xhr' || entry.resourceType === 'fetch' || entry.resourceType === 'document'),
  };
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findJsonTokenPaths(
  obj: unknown,
  prefix = ''
): { path: string; key: string; value: string }[] {
  const results: { path: string; key: string; value: string }[] = [];
  if (!obj || typeof obj !== 'object') return results;

  if (Array.isArray(obj)) {
    obj.slice(0, 5).forEach((item, idx) => {
      results.push(...findJsonTokenPaths(item, `${prefix}[${idx}]`));
    });
    return results;
  }

  for (const [key, val] of Object.entries(obj as Record<string, unknown>)) {
    const curPath = prefix ? `${prefix}.${key}` : key;
    if (
      typeof val === 'string' &&
      val.length >= 8 &&
      /(token|jwt|session|csrf|xsrf|nonce|auth|key|ticket|secret)/i.test(key)
    ) {
      results.push({ path: curPath, key, value: val });
    } else if (val && typeof val === 'object') {
      results.push(...findJsonTokenPaths(val, curPath));
    }
  }
  return results;
}

export function detectCorrelations(entries: RecordedHttpEntry[]): CorrelationRule[] {
  const rules: CorrelationRule[] = [];
  const seenValues = new Set<string>();
  const activeEntries = entries.filter((e) => !e.isStaticOrNoise);

  for (let i = 0; i < activeEntries.length; i++) {
    const src = activeEntries[i];
    const laterEntries = activeEntries.slice(i + 1);
    if (laterEntries.length === 0) continue;

    // 1. Check JSON responses for token-like fields reused later
    if (src.responseBodyPreview) {
      try {
        const parsed = JSON.parse(src.responseBodyPreview);
        const candidates = findJsonTokenPaths(parsed);
        for (const cand of candidates) {
          if (seenValues.has(cand.value)) continue;
          const usedLater = laterEntries.some(
            (e) =>
              JSON.stringify(e.requestHeaders).includes(cand.value) ||
              (e.requestBody && e.requestBody.includes(cand.value)) ||
              e.url.includes(cand.value)
          );
          if (usedLater) {
            seenValues.add(cand.value);
            const varName = cand.key.replace(/[^a-zA-Z0-9_]/g, '_');
            const injectTargets: ('header' | 'body' | 'url')[] = [];
            if (laterEntries.some((e) => JSON.stringify(e.requestHeaders).includes(cand.value))) {
              injectTargets.push('header');
            }
            if (laterEntries.some((e) => e.requestBody?.includes(cand.value))) {
              injectTargets.push('body');
            }
            if (laterEntries.some((e) => e.url.includes(cand.value))) {
              injectTargets.push('url');
            }
            rules.push({
              id: `corr-${crypto.randomUUID().slice(0, 8)}`,
              name: `Extract ${cand.key} from ${safePath(src.url)}`,
              enabled: true,
              sourceEntryId: src.id,
              sourceUrlPattern: safePath(src.url),
              extractFrom: 'json',
              extractExpression: cand.path,
              variableName: varName,
              injectTargets: injectTargets.length ? injectTargets : ['header'],
              sampleValue: cand.value,
            });
          }
        }
      } catch {
        // Not JSON; check ASP.NET / Blazor __RequestVerificationToken in HTML
        const antiForgeryMatch = src.responseBodyPreview.match(
          /name="__RequestVerificationToken"[^>]*value="([^"]+)"/i
        );
        if (antiForgeryMatch && antiForgeryMatch[1] && !seenValues.has(antiForgeryMatch[1])) {
          const val = antiForgeryMatch[1];
          const usedLater = laterEntries.some(
            (e) =>
              JSON.stringify(e.requestHeaders).includes(val) ||
              (e.requestBody && e.requestBody.includes(val))
          );
          if (usedLater) {
            seenValues.add(val);
            rules.push({
              id: `corr-${crypto.randomUUID().slice(0, 8)}`,
              name: `ASP.NET Anti-Forgery Token from ${safePath(src.url)}`,
              enabled: true,
              sourceEntryId: src.id,
              sourceUrlPattern: safePath(src.url),
              extractFrom: 'regex',
              extractExpression: 'name="__RequestVerificationToken"[^>]*value="([^"]+)"',
              variableName: 'requestVerificationToken',
              injectTargets: ['header', 'body'],
              sampleValue: val,
            });
          }
        }
      }
    }

    // 2. Check response headers like x-csrf-token
    for (const [hKey, hVal] of Object.entries(src.responseHeaders || {})) {
      if (/(csrf|xsrf|token|auth)/i.test(hKey) && hVal && hVal.length >= 8 && !seenValues.has(hVal)) {
        const usedLater = laterEntries.some(
          (e) =>
            JSON.stringify(e.requestHeaders).includes(hVal) ||
            (e.requestBody && e.requestBody.includes(hVal))
        );
        if (usedLater) {
          seenValues.add(hVal);
          rules.push({
            id: `corr-${crypto.randomUUID().slice(0, 8)}`,
            name: `Header ${hKey} from ${safePath(src.url)}`,
            enabled: true,
            sourceEntryId: src.id,
            sourceUrlPattern: safePath(src.url),
            extractFrom: 'header',
            extractExpression: hKey,
            variableName: hKey.replace(/[^a-zA-Z0-9_]/g, '_'),
            injectTargets: ['header'],
            sampleValue: hVal,
          });
        }
      }
    }
  }

  return rules;
}

function safePath(rawUrl: string): string {
  try {
    return new URL(rawUrl).pathname;
  } catch {
    return rawUrl;
  }
}

export function extractValueByRule(
  rule: CorrelationRule,
  responseStatus: number,
  responseHeaders: Record<string, string>,
  responseBody: string
): string | undefined {
  if (responseStatus >= 400) return undefined;
  if (rule.extractFrom === 'header') {
    const key = Object.keys(responseHeaders).find(
      (k) => k.toLowerCase() === rule.extractExpression.toLowerCase()
    );
    return key ? responseHeaders[key] : undefined;
  }
  if (rule.extractFrom === 'regex') {
    const re = new RegExp(rule.extractExpression);
    const m = responseBody.match(re);
    return m ? m[1] || m[0] : undefined;
  }
  if (rule.extractFrom === 'json') {
    try {
      const obj = JSON.parse(responseBody);
      const segments = rule.extractExpression.replace(/\[(\d+)\]/g, '.$1').split('.');
      let cur: unknown = obj;
      for (const seg of segments) {
        if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
        cur = (cur as Record<string, unknown>)[seg];
      }
      return cur !== undefined && cur !== null ? String(cur) : undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function applyCorrelationsToString(
  input: string,
  rules: CorrelationRule[],
  extractedVars: Record<string, string>
): string {
  let out = input;
  for (const rule of rules) {
    if (!rule.enabled) continue;
    const replacement = extractedVars[rule.variableName];
    if (!replacement) continue;
    if (rule.sampleValue && out.includes(rule.sampleValue)) {
      out = out.replace(new RegExp(escapeRegex(rule.sampleValue), 'g'), replacement);
    }
    out = out.replace(new RegExp(`\\{\\{${escapeRegex(rule.variableName)}\\}\\}`, 'g'), replacement);
  }
  return out;
}
