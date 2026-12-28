export type AppMode = 'browser' | 'hybrid' | 'http';
export type NetworkProfile = 'unlimited' | 'fast4g' | 'slow4g' | '3g';
export type ExecutionTarget = 'local' | 'distributed';

export interface LocatorCandidate {
  strategy: 'testid' | 'role' | 'label' | 'placeholder' | 'text' | 'id' | 'css' | 'xpath';
  value: string;
  score: number;
}

export type StepAction =
  | 'navigate'
  | 'click'
  | 'fill'
  | 'select'
  | 'press'
  | 'waitForSelector'
  | 'assertText'
  | 'thinkTime';

export interface FlowStep {
  id: string;
  action: StepAction;
  label: string;
  url?: string;
  value?: string;
  key?: string;
  selectors: LocatorCandidate[];
  healedSelector?: string;
  thinkTimeMinMs?: number;
  thinkTimeMaxMs?: number;
  timeoutMs?: number;
  optional?: boolean;
}

export interface RecordedHttpEntry {
  id: string;
  timestamp: number;
  method: string;
  url: string;
  resourceType: string;
  requestHeaders: Record<string, string>;
  requestBody?: string;
  status: number;
  responseHeaders: Record<string, string>;
  responseBodyPreview?: string;
  durationMs: number;
  isStaticOrNoise: boolean;
  includeInHybrid: boolean;
}

export interface CorrelationRule {
  id: string;
  name: string;
  enabled: boolean;
  sourceEntryId: string;
  sourceUrlPattern: string;
  extractFrom: 'json' | 'header' | 'regex';
  extractExpression: string;
  variableName: string;
  injectTargets: ('header' | 'body' | 'url')[];
  sampleValue?: string;
}

export interface CsvDataset {
  fileName: string;
  headers: string[];
  rows: Record<string, string>[];
  uniqueRowLocking: boolean;
}

export interface RecordedFlow {
  id: string;
  projectId: string;
  name: string;
  targetUrl: string;
  isBlazorDetected: boolean;
  appHint: 'auto' | 'http' | 'blazor-server' | 'spa';
  steps: FlowStep[];
  httpEntries: RecordedHttpEntry[];
  correlationRules: CorrelationRule[];
  csvDataset?: CsvDataset;
  createdAt: string;
  updatedAt: string;
}

export interface SecretEntry {
  key: string;
  encryptedValue: string;
  maskedPreview: string;
}

export interface EnvironmentProfile {
  id: string;
  projectId: string;
  name: string;
  baseUrl: string;
  variables: Record<string, string>;
  secrets: SecretEntry[];
  createdAt: string;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface SlaThresholds {
  maxErrorRatePct: number;
  maxStepP95Ms: number;
  maxLcpP95Ms: number;
  maxSignalRDisconnects: number;
  autoAbortErrorRatePct: number;
  autoAbortHostCpuPct: number;
}

export interface LoadTestConfig {
  mode: AppMode;
  browserVUs: number;
  httpVUs: number;
  rampUpSec: number;
  durationSec: number;
  iterations?: number;
  networkProfile: NetworkProfile;
  coldCachePct: number;
  preWarmAuth: boolean;
  idleCircuitHoldSec: number;
  executionTarget: ExecutionTarget;
  workerIds: string[];
  headless?: boolean;
  serverMetricsUrl?: string;
  sla: SlaThresholds;
}

export interface WorkerNode {
  id: string;
  name: string;
  url: string;
  token: string;
  status: 'online' | 'offline' | 'busy';
  cpuCount: number;
  totalMemMb: number;
  activeVUs: number;
  lastHeartbeat?: string;
}

export interface ServerMetricsSample {
  cpuPct?: number;
  memMb?: number;
  activeConnections?: number;
  gcPauseMs?: number;
  raw?: Record<string, number>;
}

export interface LiveMetricsTick {
  timestamp: number;
  elapsedSec: number;
  activeBrowserVUs: number;
  activeHttpVUs: number;
  completedIterations: number;
  totalRequests: number;
  rps: number;
  stepLatencyP50: number;
  stepLatencyP95: number;
  stepLatencyP99: number;
  httpLatencyP95: number;
  ttfbAvgMs: number;
  fcpAvgMs?: number;
  lcpAvgMs: number;
  inpAvgMs: number;
  clsAvg: number;
  backendWaitPct: number;
  frontendRenderPct: number;
  errorCount: number;
  errorRatePct: number;
  signalRConnections: number;
  signalRFramesPerSec: number;
  signalRDisconnects: number;
  blazorDomPatchAvgMs: number;
  hostCpuPct: number;
  hostMemPct: number;
  hostWarning?: string;
  serverMetrics?: ServerMetricsSample;
}

export interface StepStat {
  stepId: string;
  label: string;
  action: StepAction;
  executions: number;
  failures: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  blazorDomPatchAvgMs: number;
}

export interface FailureArtifact {
  id: string;
  vuId: string;
  stepIndex: number;
  stepLabel: string;
  errorMessage: string;
  timestamp: number;
  screenshotBase64?: string;
  consoleErrors: string[];
  networkErrors: string[];
  wsEvents: string[];
}

export interface SelfHealingEvent {
  stepId: string;
  stepLabel: string;
  originalSelector: string;
  healedSelector: string;
  strategy: string;
  timestamp: number;
  approved?: boolean;
}

export interface PageWebVitalsStat {
  pageUrl: string;
  samples: number;
  ttfbAvgMs: number;
  ttfbP95Ms: number;
  fcpAvgMs: number;
  fcpP95Ms: number;
  lcpAvgMs: number;
  lcpP95Ms: number;
  inpAvgMs: number;
  inpP95Ms: number;
  clsAvg: number;
  clsP95: number;
  domContentLoadedAvgMs: number;
  pageLoadAvgMs: number;
}

export interface ErrorBreakdownEntry {
  category: 'server-5xx' | 'client-4xx' | 'network-failed' | 'aborted' | 'step-failed';
  key: string;
  count: number;
  sampleStatus?: number;
  sampleReason?: string;
}

export interface TestRunSummary {
  totalIterations: number;
  totalRequests: number;
  avgRps: number;
  stepLatencyAvgMs: number;
  stepLatencyP50Ms: number;
  stepLatencyP95Ms: number;
  stepLatencyP99Ms: number;
  httpLatencyP95Ms: number;
  ttfbAvgMs: number;
  ttfbP95Ms?: number;
  fcpAvgMs?: number;
  fcpP95Ms?: number;
  lcpAvgMs?: number;
  lcpP95Ms: number;
  inpAvgMs: number;
  inpP95Ms?: number;
  clsAvg?: number;
  clsP95?: number;
  domContentLoadedAvgMs?: number;
  pageLoadAvgMs?: number;
  backendWaitPct: number;
  frontendRenderPct: number;
  errorCount: number;
  errorRatePct: number;
  abortedRequestsCount?: number;
  signalRDisconnects: number;
  blazorDomPatchAvgMs: number;
  peakHostCpuPct: number;
  peakHostMemPct: number;
  hostConfidence?: 'valid' | 'caution' | 'skewed';
  hostConfidenceReason?: string;
}

export type RunStatus = 'running' | 'completed' | 'aborted' | 'failed';

export interface TestRun {
  id: string;
  projectId: string;
  flowId: string;
  flowName: string;
  environmentId?: string;
  environmentName?: string;
  config: LoadTestConfig;
  status: RunStatus;
  abortReason?: string;
  startedAt: string;
  endedAt?: string;
  isBaseline: boolean;
  slaPassed: boolean;
  slaFailures: string[];
  summary: TestRunSummary;
  timeline: LiveMetricsTick[];
  stepStats: StepStat[];
  pageWebVitals?: PageWebVitalsStat[];
  errorBreakdown?: ErrorBreakdownEntry[];
  failures: FailureArtifact[];
  healedSelectors: SelfHealingEvent[];
}

export interface RecorderStatus {
  active: boolean;
  flowId?: string;
  targetUrl?: string;
  stepsCount: number;
  httpCount: number;
  wsFramesCount: number;
  isBlazorDetected: boolean;
}

export interface RunComparisonDiff {
  baselineRunId: string;
  targetRunId: string;
  metrics: {
    label: string;
    baselineValue: number;
    targetValue: number;
    unit: string;
    deltaPct: number;
    status: 'improved' | 'regressed' | 'neutral';
  }[];
  stepDiffs: {
    label: string;
    baselineP95: number;
    targetP95: number;
    deltaPct: number;
  }[];
}
