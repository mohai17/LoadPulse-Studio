# LoadPulse Studio — Complete Documentation Book

> **Version:** 1.0.0  
> **Project Directory:** `c:\Users\mohai\Downloads\LoadPulse`  
> **Supported Targets:** Traditional HTTP/MVC apps, SPAs (React, Angular, Vue), and **Blazor Server / SignalR** apps  
> **Default App Data (SQLite DB):** `%APPDATA%\loadpulse-studio\loadpulse-data\loadpulse.sqlite`

---

## Welcome

**LoadPulse Studio** is an all-in-one desktop application for **Web UI**, **Hybrid (Browser + HTTP)**, and **HTTP Protocol** load testing. Unlike traditional HTTP-only tools (which cannot execute JavaScript or maintain SignalR circuits), LoadPulse Studio drives real Chromium/Edge/Chrome browsers via **Playwright**, measures **Core Web Vitals** under concurrent load, detects **Blazor Server** automatically, and gives you a complete visual workspace—from recording a flow to exporting CI/CD pipelines.

This documentation book is written for **new users**. It explains every screen, button, setting, backend component, metric, and common workflow in plain language.

---

## Table of Contents

1. [Getting Started in 5 Minutes](#1-getting-started-in-5-minutes)
2. [Architecture Overview](#2-architecture-overview)
3. [Sidebar & Project Management](#3-sidebar--project-management)
4. [Tab 1: Recorder & Flows (`FlowEditorPanel`)](#4-tab-1-recorder--flows-floweditorpanel)
5. [Tab 2: Load Runner (`LoadRunnerPanel`)](#5-tab-2-load-runner-loadrunnerpanel)
6. [Tab 3: Runs & Diagnostics (`RunDiagnosticsPanel`)](#6-tab-3-runs--diagnostics-rundiagnosticspanel)
7. [Tab 4: Compare Runs (`ComparePanel`)](#7-tab-4-compare-runs-comparepanel)
8. [Tab 5: Environments & Vault (`EnvironmentsPanel`)](#8-tab-5-environments--vault-environmentspanel)
9. [Tab 6: Workers & CI Export (`WorkersAndExportPanel`)](#9-tab-6-workers--ci-export-workersandexportpanel)
10. [Core Engine & Backend Services Reference](#10-core-engine--backend-services-reference)
11. [Core Web Vitals & Host Confidence Guide](#11-core-web-vitals--host-confidence-guide)
12. [Best Practices for Blazor Server & SPAs](#12-best-practices-for-blazor-server--spas)
13. [Running 10–20 Concurrent Web UI Users](#13-running-1020-concurrent-web-ui-users)
14. [Distributed Workers & Docker Setup](#14-distributed-workers--docker-setup)
15. [Data Templates, Correlations & CSV Datasets](#15-data-templates-correlations--csv-datasets)
16. [Troubleshooting & FAQ](#16-troubleshooting--faq)
17. [Project File & Script Reference](#17-project-file--script-reference)

---

## 1. Getting Started in 5 Minutes

### Prerequisites
- **Node.js** 18+ (22.x recommended)
- **Chromium, Microsoft Edge, or Google Chrome** installed (LoadPulse auto-detects Playwright Chromium first, then falls back to `msedge` or `chrome`)

### Installation
```powershell
cd c:\Users\mohai\Downloads\LoadPulse
npm install
npx playwright install chromium
```

### Launching the App
| Command | What It Does |
|---|---|
| `npm start` | Builds renderer + Electron code and launches **LoadPulse Studio** |
| `npm run dev` | Starts Vite dev server with hot reload + Electron |
| `npm run build` | Builds `dist/` (UI) and `dist-electron/` (backend/worker) |
| `npm run worker` | Starts a standalone distributed worker agent on port `4700` |
| `npm run test:e2e` | Builds and runs all 7 automated end-to-end verification suites |
| `npm run package:win` | Packages the Windows desktop build into `release/` |

### Your First Load Test (Step-by-Step)
1. Open **Recorder & Flows** → enter a **Flow Name** and **Target URL** → click **Start Recording**.
2. Complete your journey in the maximized browser window that opens.
3. Return to LoadPulse Studio and click **Stop & Save**.
4. Clean up any accidental clicks or add `thinkTime` / `waitForSelector` steps if needed.
5. Click **Configure Load Run** → pick a mode (`Universal UI`, `Hybrid`, or `Protocol HTTP`), VUs, ramp-up, and duration.
6. Click **Start Load Test** and watch live KPIs and charts stream every second.
7. Open **Runs & Diagnostics** to inspect **Step Stats**, **Core Web Vitals**, **Error Breakdown**, and **Failure Screenshots**.

---

## 2. Architecture Overview

LoadPulse Studio is built with **Electron + React + TypeScript + Vite + Tailwind CSS + Recharts + Playwright + SQLite (`sql.js`)**.

```text
┌────────────────────────────────────────────────────────────────┐
│                  Renderer UI (src/renderer/)                   │
│  App.tsx  │  FlowEditorPanel  │  LoadRunnerPanel  │  ...       │
└───────────────────────────┬────────────────────────────────────┘
                            │ window.loadpulse (IPC Bridge)
┌───────────────────────────▼────────────────────────────────────┐
│                Preload Bridge (electron/preload/)              │
│   Secure contextIsolation API exposing projects, envs, flows,  │
│   recorder, runs, workers, CSV parsing, and exports            │
└───────────────────────────┬────────────────────────────────────┘
                            │ ipcMain.handle / webContents.send
┌───────────────────────────▼────────────────────────────────────┐
│               Electron Main Process (electron/main/)           │
│  • UniversalRecorder (recorder.ts)                             │
│  • LoadTestEngine (loadEngine.ts)                              │
│  • DistributedCoordinator (distributedCoordinator.ts)          │
│  • StorageService + CryptoVault (database.ts, cryptoVault.ts)  │
│  • CorrelationEngine (correlationEngine.ts)                    │
│  • HostMonitor (hostMonitor.ts)                                │
│  • Exporters (exporters.ts)                                    │
│  • Local Worker Server (electron/worker/server.ts)             │
└────────────────────────────────────────────────────────────────┘
```

### Data Flow
- All UI calls go through the typed **`window.loadpulse`** API defined in `electron/preload/index.ts`.
- All shared data models live in **`src/shared/types.ts`**.
- Data is persisted locally in **`loadpulse.sqlite`** inside `%APPDATA%\loadpulse-studio\loadpulse-data` (or the directory specified by `LOADPULSE_DATA_DIR`).

---

## 3. Sidebar & Project Management

The left sidebar (`src/renderer/App.tsx`) is always visible:

| Element | Purpose |
|---|---|
| **LoadPulse Studio Logo & Subtitle** | Displays app branding (`HTTP • SPA • Blazor Server`). |
| **Project Dropdown** | Switches the active project. Each project isolates its own flows, environments, and test runs. |
| **New Project Input + `+` Button** | Creates a new workspace/project and switches to it automatically. |
| **Delete Project (Trash Icon)** | Permanently deletes the selected custom project and its flows, environments, and runs after confirmation. **Disabled on `Default Workspace` (`proj-default`)** and when only one project exists—Default Workspace can never be deleted. |
| **Navigation Menu** | Switches between the 6 main workspace tabs. |
| **Local Host Health Footer** | Refreshes every 3 seconds to show live **CPU %** and **RAM %** on your machine. |

---

## 4. Tab 1: Recorder & Flows (`FlowEditorPanel`)

**File:** `src/renderer/components/FlowEditorPanel.tsx`

### Top Recorder Bar
| Control | Description |
|---|---|
| **Flow Name** | Name given to the newly recorded flow. |
| **Target URL** | Starting URL loaded when recording begins. |
| **Start Recording** | Launches a maximized headed browser (`viewport: null` so the entire UI fits without clipping) with a red `● LoadPulse Recording` indicator pill. |
| **Stop & Save** | Closes the browser, auto-detects correlations on captured HTTP traffic, and saves the flow to SQLite. |
| **Live Counters (while recording)** | Shows **Steps**, **HTTP entries**, **WS frames**, and a **Blazor Server Detected** badge when SignalR/`_blazor` is detected. |
| **Live Step Feed** | Streams each captured step in real time as you interact with the app. |

### How the Recorder Protects You From Bad Selectors
- **Ignores synthetic JS events (`!e.isTrusted`):** Programmatic clicks fired by app scripts (like hidden `#scroll-to-top` resets) are automatically skipped.
- **Sanitizes dynamic GUID/UUID IDs:** Blazor/Radzen IDs like `#selectRF-<uuid>-RideInfo-TypeOfTravel` are automatically converted to stable prefix/suffix selectors: `[id^="selectRF-"][id$="-RideInfo-TypeOfTravel"]`.
- **Coalesces repeated typing:** Consecutive `fill` events on the same input are merged into one step with the final value.
- **Multi-strategy locator ranking:** Records scored candidates across `testid`, `role`, `label`, `placeholder`, `text`, `id`, `css`, and `xpath` (including leaf `<div>` text selectors for custom dropdown items).

### Saved Flows List (Left Column)
Shows each flow's name, **Blazor** badge (if detected), target URL, UI step count, Hybrid API count, Correlation count, and a **Delete** icon.

### Flow Detail Sub-Tabs (Right Column)
1. **App Type Selector (`auto` / `blazor-server` / `http` / `spa`):** Overrides automatic app-type detection.
2. **Configure Load Run Button:** Jumps directly to the **Load Runner** tab with this flow selected.
3. **UI Steps Sub-Tab:**
   - Edit each step's **action** (`navigate`, `click`, `fill`, `select`, `press`, `waitForSelector`, `assertText`, `thinkTime`), **label**, **primary locator**, **URL**, or **value**.
   - **Add Step** appends a new `waitForSelector` step.
   - **Delete Step** removes unwanted/accidental steps.
4. **Captured HTTP Sub-Tab:** Inspect recorded requests, methods, statuses, resource types, and toggle whether each request is included in **Hybrid** mode.
5. **Auto-Correlations Sub-Tab:** Inspect and recalculate dynamic token extraction/injection rules (JSON path, header, or regex).
6. **CSV Data Sub-Tab:**
   - Paste inline CSV text or click **Import CSV** to open a file dialog.
   - Toggle **Unique Row Locking** so concurrent VUs do not reuse the same row.

---

## 5. Tab 2: Load Runner (`LoadRunnerPanel`)

**File:** `src/renderer/components/LoadRunnerPanel.tsx`

### Load Profile Configuration (Left Column)
| Setting | What It Controls |
|---|---|
| **Target Flow** | Selects which recorded flow to execute. |
| **Environment** | Optional override supplying base URL, variables, and decrypted secrets. |
| **Execution Mode** | • **Universal UI (`browser`):** Real Playwright browser VUs (required for Blazor Server; best for Web Vitals).<br>• **Hybrid (`hybrid`):** Mix of Browser VUs + lightweight HTTP VUs.<br>• **Protocol HTTP (`http`):** Pure HTTP/API load for maximum RPS. |
| **Browser VUs** | Concurrent real browser virtual users (`1–200`). |
| **HTTP VUs** | Concurrent HTTP protocol virtual users (`1–5000`). |
| **Ramp-up (s)** | Seconds over which VUs are staggered into the test to avoid a simultaneous launch spike. |
| **Duration (s)** | Active load window after ramp-up completes. |
| **Network Throttling** | Chrome DevTools Protocol profiles: `unlimited`, `fast4g` (10 Mbps/40ms), `slow4g` (1.6 Mbps/150ms), `3g` (750 Kbps/300ms). |
| **Cold Cache %** | Percentage of iterations starting with a fresh browser context (no cached assets/cookies). |
| **Circuit Hold (s)** | Holds Blazor SignalR circuits open after a journey finishes to simulate idle connected users. |
| **Execution Target** | `local` (this computer) or `distributed` (spread across online registered workers). |
| **Server Metrics URL** | Optional Prometheus or JSON endpoint (e.g., `http://localhost:5000/metrics`) scraped live during the run. |
| **Browser Headless Mode** | **ON (default):** Hidden browsers (faster, lower overhead). **OFF:** Visible browsers for live debugging. |
| **SLA Gates & Safety Auto-Abort** | Pass/fail limits for **Max Err %**, **Max Step P95 (ms)**, and **Abort Err %** (auto-stops the test if error rate spikes). |

### Live Telemetry (Right Column)
Updates every 1 second during a run:
- **Host Warning Banner:** Alerts you if local CPU/RAM approaches saturation.
- **KPI Strip:** Live **Active VUs (UI / HTTP)**, **RPS**, **Step P95**, **Error Rate**, **SignalR Connections/Disconnects**, and **CPU / RAM**.
- **Live Charts:** Real-time area charts tracking latency, throughput, Web Vitals, and host health.
- **Start Load Test / Abort Run Buttons:** Starts execution or cleanly cancels all active VUs (and aborts remote workers in distributed mode).

---

## 6. Tab 3: Runs & Diagnostics (`RunDiagnosticsPanel`)

**File:** `src/renderer/components/RunDiagnosticsPanel.tsx`

### Run History List (Left Column)
Displays every past run with its name, timestamp, mode, **Baseline** tag (if pinned), **SLA Passed / Failed** status, **P95**, **Error %**, and a **Delete** button.

### Summary Header (Right Column)
- **SLA Passed / Failed Badge:** Evaluated against your configured thresholds (Max Error %, Max Step P95, Max LCP P95, Max SignalR Disconnects).
- **Host Confidence Badge (`Valid` / `Caution` / `Skewed`):**
  - `Valid`: Peak CPU `< 70%` and RAM `< 85%`.
  - `Caution`: Peak CPU `70–84%` or RAM `≥ 85%`.
  - `Skewed`: Peak CPU `≥ 85%` (results may reflect load-generator contention).
- **Pin as Baseline:** Pins the selected run as the default reference for **Compare Runs**.
- **Export HTML:** Saves a standalone HTML report (including Web Vitals, Step Breakdown, Error Breakdown, SLA Failures, and Self-Healed Selectors).
- **Backend vs. Frontend Split Bar:** Visualizes estimated **Backend / Network Wait (TTFB)** vs. **Browser JS & Rendering**.
- **Metrics Grid:** Avg RPS, Step P95, LCP P95, Blazor DOM Patch Avg, and WS Disconnects.

### Sub-Tabs Inside a Selected Run
1. **Overview & Steps:**
   - Shows per-step **Executions**, **Failures**, **Avg ms**, **P50/P95/P99 ms**, and **Blazor DOM Patch ms**.
   - Displays run timeline charts.
2. **Web Vitals Report:**
   - **Core Web Vitals Scorecard:** **LCP**, **FCP**, **INP**, **CLS**, and **TTFB** (both P95 and Avg), color-coded against Google thresholds (`Good`, `Needs Improvement`, `Poor`), plus **DCL Avg** and **Page Load Avg**.
   - **Web Vitals Over Load Timeline Chart:** Area chart of LCP, FCP, TTFB, and INP across elapsed seconds.
   - **Per-Page Web Vitals Table:** Breakdown by exact page URL/route.
   - **Export Web Vitals CSV Button:** Exports overall + per-page metrics to CSV.
3. **Failures & Healing:**
   - **Error & Aborted Request Breakdown Table:** Groups issues into `server-5xx`, `client-4xx`, `network-failed`, `aborted` (normal cancelled navigation sub-requests excluded from error rate), and `step-failed`.
   - **Failure Black-Box Captures:** Click any failed step to view its **PNG screenshot**, error message, **console errors**, **network errors**, and **WebSocket events**.
   - **Self-Healed Selectors:** Lists fallback locators that rescued a step during execution, with one-click **Approve** to save them back to the flow permanently.

---

## 7. Tab 4: Compare Runs (`ComparePanel`)

**File:** `src/renderer/components/ComparePanel.tsx`

Compares any two runs side-by-side to spot performance regressions:
1. Choose a **Baseline Run** (automatically defaults to your pinned baseline if one exists).
2. Choose a **Target Run** to compare against it.
3. Inspect:
   - **Metric Delta Cards:** Shows Target value, Baseline value, delta percentage, and status (`improved` green, `regressed` rose, `neutral` slate).
   - **Step P95 Latency Comparison Bar Chart:** Side-by-side bars for every step in both runs.

---

## 8. Tab 5: Environments & Vault (`EnvironmentsPanel`)

**File:** `src/renderer/components/EnvironmentsPanel.tsx`

Manages reusable environment profiles (Dev, Test, Staging, Prod):
- **Environment Name:** e.g., `Staging`.
- **Base URL Override:** Automatically rewrites navigation steps matching the flow's original origin.
- **Variables:** Plain key/value pairs (e.g., `tenantId=acme-01`).
- **Encrypted Secrets:** Encrypted locally with **AES-256-GCM** using a per-installation key file (`.vault.key`) before writing to SQLite. Only a masked preview is ever shown in the UI.
- Use `{{key}}` in any step URL, fill value, header, or body to inject variables/secrets at runtime.

---

## 9. Tab 6: Workers & CI Export (`WorkersAndExportPanel`)

**File:** `src/renderer/components/WorkersAndExportPanel.tsx`

### Distributed Worker Agents (Left Column)
- **Built-in Worker Node:** Start/stop a local worker endpoint inside LoadPulse Studio on a configurable port (default `4700`).
- **Register Worker:** Add remote or Docker worker URLs (e.g., `http://127.0.0.1:4701`) and ping them to retrieve status (`online` / `offline` / `busy`), CPU count, and total RAM.
- **Ping All:** Refreshes health heartbeats across every saved worker.
- **Delete Worker:** Removes a worker from the saved list.

### One-Click CLI & CI/CD Pipeline Export (Right Column)
Generates and previews ready-to-save files for the currently selected flow:
- **Grafana k6 Hybrid (`.js`):** Browser + HTTP k6 script matching your configured VUs and SLA thresholds.
- **Playwright Spec (`.spec.ts`):** Standalone functional regression test.
- **GitHub Actions (`.yml`):** Ready-to-commit CI performance gate workflow.
- **Azure DevOps (`.yml`):** Ready-to-commit Azure Pipelines performance gate.
- Click **Save to Disk** to write the generated file anywhere.

---

## 10. Core Engine & Backend Services Reference

| File | Responsibility |
|---|---|
| `electron/main/index.ts` | Electron window lifecycle, icon setup, IPC handler registration, local worker lifecycle. |
| `electron/preload/index.ts` | Secure `contextBridge` exposing `window.loadpulse` to the renderer. |
| `electron/services/browserLauncher.ts` | Launches Playwright Chromium (with fallback to `msedge` / `chrome`), passes `--start-maximized` in headed mode. |
| `electron/services/recorder.ts` | Captures trusted UI events, HTTP traffic, WS frames, Blazor detection, and GUID-safe locator candidates. |
| `electron/services/loadEngine.ts` | Executes `browser`, `hybrid`, and `http` load runs; injects Web Vitals observers (`TTFB`, `FCP`, `LCP`, `INP`, `CLS`); polls locator candidates in parallel across full step timeout; performs 3-attempt click retries with auto-scroll; detects `#blazor-error-ui` and `#components-reconnect-modal`; builds error breakdown and host confidence score. |
| `electron/services/correlationEngine.ts` | Classifies static/noise/tracker HTTP entries; auto-detects JSON tokens, headers, and regex correlations reused across requests. |
| `electron/services/database.ts` | `sql.js` SQLite persistence for projects (protects `proj-default`), environments, flows, runs, baselines, run comparison diffs, and workers. |
| `electron/services/cryptoVault.ts` | AES-256-GCM encryption/decryption and masking for environment secrets using `.vault.key`. |
| `electron/services/csvParser.ts` | Parses quoted CSV files and inline CSV text with header mapping and `uniqueRowLocking`. |
| `electron/services/hostMonitor.ts` | Samples local CPU % / RAM % and scrapes optional Prometheus or JSON server metrics endpoints. |
| `electron/services/distributedCoordinator.ts` | Pings workers, streams WebSocket ticks, splits VUs across online workers, aggregates runs, and broadcasts aborts. |
| `electron/services/exporters.ts` | Exports Playwright specs, k6 hybrid scripts, GitHub Actions YAML, Azure DevOps YAML, HTML reports, and Web Vitals CSVs. |
| `electron/worker/server.ts` & `cli.ts` | HTTP + WebSocket remote worker agent (`--port`, `--token`). |

---

## 11. Core Web Vitals & Host Confidence Guide

| Metric | Meaning | Good | Needs Improvement | Poor |
|---|---|---|---|---|
| **LCP** (Largest Contentful Paint) | Time until main content finishes painting | `≤ 2,500 ms` | `2,501–4,000 ms` | `> 4,000 ms` |
| **FCP** (First Contentful Paint) | Time until first text/image renders | `≤ 1,800 ms` | `1,801–3,000 ms` | `> 3,000 ms` |
| **INP** (Interaction to Next Paint) | Responsiveness to clicks/typing (`durationThreshold: 16ms`) | `≤ 200 ms` | `201–500 ms` | `> 500 ms` |
| **CLS** (Cumulative Layout Shift) | Visual stability while loading | `≤ 0.10` | `0.11–0.25` | `> 0.25` |
| **TTFB** (Time to First Byte) | Server/network response latency | `≤ 800 ms` | `801–1,800 ms` | `> 1,800 ms` |

Always evaluate **P95** (not just Avg) under load—it reflects what your slowest 5% of users experience.

---

## 12. Best Practices for Blazor Server & SPAs

1. **Always use `Universal UI (browser)` mode** for Blazor Server apps because SignalR circuits require a real browser context.
2. **Allow Blazor time to hydrate:** On slow post-login redirects or dynamic dropdowns, set generous step timeouts (`15,000–25,000 ms`) or add a short `thinkTime` (`800–1,500 ms`) after autocomplete inputs.
3. **Avoid fragile positional CSS:** Prefer placeholder, text, `aria-label`, or GUID-safe prefix/suffix selectors (`[id^="selectRF-"][id$="-RideInfo-..."]`).
4. **Watch for `#blazor-error-ui` crashes:** Unhandled C# exceptions kill the SignalR circuit. LoadPulse now detects `#blazor-error-ui` and `#components-reconnect-modal` immediately.
5. **Skip stale History items:** When recording autocomplete flows (like maps/locations), type into the input box and click a matching search result rather than a user-specific History entry.
6. **Clean up popup-closing clicks:** Remove recorded clicks on `html` or empty container divs before running load tests.

---

## 13. Running 10–20 Concurrent Web UI Users

- **10 Browser VUs (Single Machine):** Realistic on an 8+ core / 16 GB+ RAM machine using **Headless: ON** and a **15–30s ramp-up**.
- **20 Browser VUs:** Split across **2–4 workers** (`5–10 VUs` each) so local CPU contention does not inflate Web Vitals.
- **Verify the Host Confidence badge:** Only treat Web Vitals as clean benchmarks when the report shows **`Host: Valid`** (peak CPU `< 70%`).

---

## 14. Distributed Workers & Docker Setup

### Start Workers via Docker Compose
```powershell
cd c:\Users\mohai\Downloads\LoadPulse
docker compose -f docker-compose.worker.yml up --build
```
This launches two Playwright-ready worker containers on ports `4701` and `4702` (with `LOADPULSE_WORKER_TOKEN=change-me` — change this before sharing on a network).

### Start a Standalone Worker via CLI
```powershell
npm run worker -- --port 4700 --token my-secret
```

Then register each worker URL in **Workers & CI Export**, click **Ping All**, switch **Load Runner → Execution Target** to `distributed`, and start your test.

---

## 15. Data Templates, Correlations & CSV Datasets

### Built-In Dynamic Placeholders
Use these inside any `url`, `value`, header, or request body:
- `{{uuid}}` — Random UUID
- `{{timestamp}}` — Current epoch milliseconds
- `{{randomInt}}` — Random integer (`0–99999`)
- `{{email}}` — Unique email (`user_<id>@loadpulse.local`)

### Environment & CSV Placeholders
- Any variable/secret key defined in **Environments & Vault**: `{{username}}`, `{{password}}`, `{{baseApi}}`
- Any CSV column header in your attached dataset: `{{startDateTime}}`, `{{destination}}`, etc.

### Handling Unique Form Constraints (e.g., Duplicate Datetimes)
When a form rejects duplicate datetimes across concurrent users:
1. Create a CSV with at least **`VUs × iterations`** unique rows (e.g., 10 rows for 10 VUs × 1 iteration).
2. Import it in **Recorder & Flows → CSV Data** and enable **Unique Row Locking**.
3. Reference the columns with `{{columnName}}`.

---

## 16. Troubleshooting & FAQ

| Symptom | Cause & Fix |
|---|---|
| **App shows old UI/logo after updates** | Close all running LoadPulse Studio windows and restart with `npm start`. |
| **Recorder window clips the right side** | Restart with the latest build (`npm start`). Headed recording uses `--start-maximized` and `viewport: null`. |
| **Recorded flow fails on `#scroll-to-top`** | Old recordings captured synthetic JS clicks. Newer builds ignore `!e.isTrusted` events; delete any old `#scroll-to-top` steps from older flows. |
| **Dynamic Blazor dropdown selector stops matching** | Use GUID-safe attribute selectors like `[id^="selectRF-"][id$="-RideInfo-TypeOfTravel"]` or exact text selectors. |
| **`Default Workspace` delete button is disabled** | By design—`proj-default` is protected in both UI and SQLite backend. Custom projects can be deleted normally. |
| **Error rate is non-zero even when all pages loaded** | Check **Runs & Diagnostics → Failures → Error & Aborted Request Breakdown** to distinguish `client-4xx` / CDN CORS failures from real `server-5xx` or step failures. |
| **Step fails with `Blazor unhandled exception banner`** | An unhandled exception occurred on the target Blazor Server app. Enable `DetailedErrors: true` in the target app's development settings and inspect server logs. |
| **No Chromium/Edge/Chrome browser found** | Run `npx playwright install chromium`. |
| **Where are my saved flows and runs?** | `%APPDATA%\loadpulse-studio\loadpulse-data\loadpulse.sqlite` (override with `LOADPULSE_DATA_DIR`). |

---

## 17. Project File & Script Reference

```text
LoadPulse/
├── index.html                        # App shell & favicon (logo.jpg)
├── package.json                      # Dependencies, npm scripts & electron-builder config
├── vite.config.ts                    # Vite build & @shared alias
├── tsconfig.json                     # Renderer TypeScript config
├── tsconfig.electron.json            # Electron & worker TypeScript config
├── tailwind.config.js                # Tailwind theme & surface colors
├── Dockerfile.worker                 # Containerized Playwright worker image
├── docker-compose.worker.yml         # Multi-worker local Docker stack
├── USER_MANUAL.md                    # Concise quick-reference manual
├── DOCUMENTATION_BOOK.md             # This complete user & component book
├── public/logo.jpg                   # App favicon & static logo
├── src/
│   ├── shared/types.ts               # Shared TypeScript interfaces
│   └── renderer/
│       ├── App.tsx                   # Sidebar, project switcher, navigation & host footer
│       ├── assets/logo.jpg           # Bundled sidebar logo
│       └── components/
│           ├── FlowEditorPanel.tsx   # Recorder, steps, HTTP, correlations & CSV
│           ├── LoadRunnerPanel.tsx   # Load config, modes, SLAs & live telemetry
│           ├── RunDiagnosticsPanel.tsx # Run history, Web Vitals, errors & healing
│           ├── ComparePanel.tsx      # Baseline vs target regression diff
│           ├── EnvironmentsPanel.tsx # Environment overrides & AES-256-GCM vault
│           └── WorkersAndExportPanel.tsx # Distributed workers & CI/CD exports
├── electron/
│   ├── main/index.ts                 # Electron main process & IPC handlers
│   ├── preload/index.ts              # Secure contextBridge API
│   ├── services/                     # Recorder, LoadEngine, DB, Vault, CSV, Exporters, etc.
│   └── worker/                       # Standalone remote worker server & CLI
├── tests/e2e-suite.mjs               # 7-part end-to-end automated test suite
└── reports/                          # Generated HTML & Web Vitals CSV reports
```
