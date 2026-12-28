# LoadPulse Studio — User Manual

**LoadPulse Studio** is an all-in-one desktop application for universal **Web UI**, **Hybrid (Browser + HTTP)**, and **HTTP Protocol** load testing across **traditional HTTP apps**, **SPAs (React, Angular, Vue)**, and **Blazor Server / SignalR** applications.

---

## Table of Contents

1. [Key Capabilities](#1-key-capabilities)
2. [Installation & Quick Start](#2-installation--quick-start)
3. [Workspace Navigation](#3-workspace-navigation)
4. [Projects, Environments & Secrets Vault](#4-projects-environments--secrets-vault)
5. [Recording & Editing Flows](#5-recording--editing-flows)
6. [Correlations & CSV Data-Driven Testing](#6-correlations--csv-data-driven-testing)
7. [Configuring & Running Load Tests](#7-configuring--running-load-tests)
8. [Running 10–20 Concurrent Browser VUs (Best Practices)](#8-running-1020-concurrent-browser-vus-best-practices)
9. [Distributed Workers & Docker Setup](#9-distributed-workers--docker-setup)
10. [Understanding Runs, Diagnostics & Web Vitals](#10-understanding-runs-diagnostics--web-vitals)
11. [Comparing Runs Against a Baseline](#11-comparing-runs-against-a-baseline)
12. [Exports & CI/CD Integration](#12-exports--cicd-integration)
13. [Troubleshooting & FAQ](#13-troubleshooting--faq)

---

## 1. Key Capabilities

- **Three Load Modes**
  - **Browser (Universal UI):** Real Playwright Chromium virtual users executing clicks, fills, navigations, and assertions while collecting real Core Web Vitals and Blazor/SignalR metrics.
  - **Hybrid:** Combines a small pool of real Browser VUs (for UX & Web Vitals) with high-concurrency HTTP VUs (for API/backend stress).
  - **HTTP Protocol:** Lightweight HTTP virtual users replaying recorded API requests with dynamic correlation and cookies.
- **Blazor Server & SignalR Awareness:** Auto-detects Blazor Server apps, tracks active SignalR WebSocket connections, frames/sec, unexpected disconnects, reconnect modal appearances, and DOM patch latency.
- **Core Web Vitals (P95 & Avg):** Captures **TTFB**, **FCP**, **LCP**, **INP**, **CLS**, **DOMContentLoaded**, and **Page Load** both overall and per page, rated against Google's thresholds.
- **Self-Healing Locators:** Ranks multiple selector strategies (`testid`, `role`, `label`, `placeholder`, `text`, `id`, `css`, `xpath`) and falls back automatically when a primary selector fails, recording healed selectors for one-click approval.
- **Error & Aborted Request Breakdown:** Separates `server-5xx`, `client-4xx`, `network-failed`, `step-failed`, and harmless `aborted` navigation sub-requests (`net::ERR_ABORTED`) so your error rate reflects real problems.
- **Host Health & Vitals Validity Badge:** Flags runs as `Valid`, `Caution`, or `Skewed` based on peak test-machine CPU/RAM so you know whether latency spikes came from the app or the load generator.
- **Local Encrypted Vault & SQLite Storage:** All projects, flows, runs, and worker configs persist locally in `loadpulse.sqlite`, with environment secrets encrypted on disk.

---

## 2. Installation & Quick Start

### Prerequisites
- **Node.js** 18+ (22.x recommended)
- **Chromium / Microsoft Edge / Google Chrome** (LoadPulse automatically falls back from Playwright Chromium to Edge or Chrome if installed)

### Setup
```powershell
npm install
npx playwright install chromium
```

### Common Scripts
| Command | Purpose |
|---|---|
| `npm run dev` | Start Vite dev server + Electron in development mode |
| `npm run build` | Compile React renderer (`dist/`) and Electron/worker code (`dist-electron/`) |
| `npm start` | Build and launch LoadPulse Studio |
| `npm run worker` | Build and start a standalone distributed worker CLI |
| `npm run test:e2e` | Build and run the end-to-end test suite |
| `npm run package:win` | Package the Windows desktop app (`release/`) |

---

## 3. Workspace Navigation

The left sidebar contains:
- **Project Switcher:** Create or switch between projects (each project isolates its own flows, environments, and run history).
- **Recorder & Flows:** Record user journeys, edit steps, configure selectors, correlations, and CSV datasets.
- **Load Runner:** Configure mode, virtual users, ramp-up, duration, network profile, SLA limits, and watch live telemetry.
- **Runs & Diagnostics:** Inspect past runs, Core Web Vitals, step breakdowns, error categories, failure black-box captures, and self-healed selectors.
- **Compare Runs:** Side-by-side metric and step P95 diff against a pinned baseline run.
- **Environments & Vault:** Manage base URLs, template variables, and encrypted secrets.
- **Workers & CI Export:** Manage distributed worker nodes and export scripts, pipelines, HTML reports, and CSVs.
- **Local Host Health Footer:** Live CPU and RAM usage of your local machine.

---

## 4. Projects, Environments & Secrets Vault

Use **Environments & Vault** to run the same flow against Dev, Test, Staging, or Production without editing your steps:
1. Create an **Environment Profile** (e.g., `Staging`).
2. Set a **Base URL** override (if present, navigations matching the flow's original `targetUrl` origin are rewritten automatically).
3. Add **Variables** (e.g., `username`, `tenantId`) and **Secrets** (e.g., `password`, `apiToken`). Secrets are encrypted locally and masked in the UI.
4. Reference them anywhere in step URLs, fill values, headers, or bodies with double curly braces:
   - `{{username}}`, `{{password}}`
   - Built-in dynamic generators: `{{uuid}}`, `{{timestamp}}`, `{{randomInt}}`, `{{email}}`

---

## 5. Recording & Editing Flows

1. Open **Recorder & Flows**.
2. Enter a **Flow Name** and **Target URL**.
3. Click **Start Recording**. Perform your real user journey in the opened browser window (login, navigate pages, fill forms, click buttons).
4. Click **Stop Recording**. LoadPulse saves:
   - UI steps (`navigate`, `click`, `fill`, `select`, `press`, `waitForSelector`, `assertText`, `thinkTime`) with scored multi-strategy locators.
   - Captured HTTP entries (static/noise assets are automatically flagged).
   - Automatic Blazor Server detection (`isBlazorDetected`).

### Tips for Reliable Flows
- **Self-Healing Selectors:** When a flow runs, if the primary locator fails, LoadPulse caps the primary wait (up to `4s` when fallback candidates exist) and tries the next candidate. Afterward, open **Runs & Diagnostics** and **approve** any healed selector so future runs skip the fallback wait entirely.
- **Think Time:** Add `thinkTime` steps (min/max ms) between pages or after form submissions to simulate realistic users and give Blazor/SPA redirects time to settle.
- **Blazor Server Apps:** LoadPulse automatically selects **Browser** mode for detected Blazor Server apps because SignalR circuits require a real browser context.

---

## 6. Correlations & CSV Data-Driven Testing

### Automatic Correlation Rules (Hybrid / HTTP Mode)
- Click **Recalculate Correlations** on a flow to scan recorded HTTP traffic for dynamic values (CSRF/anti-forgery tokens, bearer tokens, session IDs).
- Rules extract values via **JSON path**, **response header**, or **regex** and inject them into downstream **headers**, **request bodies**, or **URLs**.

### CSV Datasets
- Import a `.csv` file in the Flow Editor to parameterize virtual users (e.g., distinct test accounts).
- Use column names as templates: `{{email}}`, `{{password}}`.
- Enable **Unique Row Locking** to avoid multiple concurrent VUs colliding on the same account row.

---

## 7. Configuring & Running Load Tests

In **Load Runner**:
- **Mode:** Choose `browser`, `hybrid`, or `http`.
- **Browser VUs / HTTP VUs:** Number of concurrent virtual users.
- **Ramp-Up (s):** Time over which VUs are staggered into the test.
- **Duration (s):** Total active load window after ramp-up.
- **Iterations (optional):** Set to `1` (or higher) when you want each VU to complete a fixed number of full flow traversals and exit cleanly.
- **Network Profile:** `unlimited`, `fast4g`, `slow4g`, or `3g` (via Chrome DevTools Protocol throttling).
- **Cold Cache (%):** Percentage of iterations that start from a fresh browser context (no warm cache/cookies).
- **Idle Circuit Hold (s):** For Blazor Server testing, keeps the SignalR circuit open after completing steps to measure server memory/connection load.
- **Execution Target:** `local` or `distributed` (across selected worker nodes).
- **SLA Thresholds:**
  - `Max Error Rate (%)`
  - `Max Step P95 (ms)`
  - `Max LCP P95 (ms)`
  - `Max SignalR Disconnects`
  - `Auto-Abort Error Rate (%)` & `Auto-Abort Host CPU (%)` — safety stops to prevent overwhelming either your target server or your test machine.

---

## 8. Running 10–20 Concurrent Browser VUs (Best Practices)

Real Chromium browsers consume significant CPU and RAM. To measure **accurate Core Web Vitals** with **10–20 concurrent users**:

1. **For 10 Browser VUs on one machine:** Usually comfortable on an 8+ core CPU / 16 GB+ RAM workstation. Watch the **Host Confidence** badge in the report.
2. **For 20 Browser VUs:** Do **not** blindly run all 20 headless Chromium instances on a single laptop — CPU saturation inflates LCP, FCP, and TTFB. Instead, split them across **2–4 distributed workers** (e.g., `5–10 VUs` per worker).
3. **Keep Host CPU below `70%`:**
   - `Valid`: Peak CPU `< 70%` and RAM `< 85%` — Web Vitals are trustworthy.
   - `Caution`: Peak CPU `70–84%` or RAM `≥ 85%` — reduce VUs per machine if possible.
   - `Skewed`: Peak CPU `≥ 85%` — client-side Web Vitals may be inflated by the load generator.
4. **Always run headless** during load benchmarks to avoid GPU/window-compositor overhead.
5. **Pre-approve healed selectors** before benchmarking so fallback timeouts don't pollute Step P95.

---

## 9. Distributed Workers & Docker Setup

### Option A: Start a Local Worker (via UI or CLI)
- In **Workers & CI Export**, you can start a local worker on a port and token, then register its URL and token in the worker list.
- Or run via CLI:
  ```powershell
  npm run worker
  ```

### Option B: Run Workers in Docker
The repository includes [Dockerfile.worker](file:///c:/Users/mohai/Downloads/LoadPulse/Dockerfile.worker) and [docker-compose.worker.yml](file:///c:/Users/mohai/Downloads/LoadPulse/docker-compose.worker.yml):
```powershell
docker compose -f docker-compose.worker.yml up --build
```
In LoadPulse Studio:
1. Go to **Workers & CI Export** and add each worker's URL and token.
2. Click **Ping** to verify status (`online`), CPU count, and memory.
3. In **Load Runner**, switch **Execution Target** to `distributed` and select the online workers.

---

## 10. Understanding Runs, Diagnostics & Web Vitals

Open **Runs & Diagnostics** to inspect any completed or aborted run:

### SLA Status vs. Host Confidence
- **SLA Passed / Failed:** Checks your configured pass/fail thresholds (error rate, Step P95, LCP P95, SignalR disconnects).
- **Host: Valid / Caution / Skewed:** Indicates whether your test machine had enough headroom for accurate Web Vitals.

### Core Web Vitals (Google Thresholds)
| Metric | Good | Needs Improvement | Poor |
|---|---|---|---|
| **LCP** (Largest Contentful Paint) | `≤ 2,500 ms` | `2,501–4,000 ms` | `> 4,000 ms` |
| **FCP** (First Contentful Paint) | `≤ 1,800 ms` | `1,801–3,000 ms` | `> 3,000 ms` |
| **INP** (Interaction to Next Paint) | `≤ 200 ms` | `201–500 ms` | `> 500 ms` |
| **CLS** (Cumulative Layout Shift) | `≤ 0.10` | `0.11–0.25` | `> 0.25` |
| **TTFB** (Time to First Byte) | `≤ 800 ms` | `801–1,800 ms` | `> 1,800 ms` |

> **Tip:** LoadPulse reports both **Avg** and **P95** for each metric, overall and **per page**. Always focus on **P95** when evaluating user experience under load.

### Backend vs. Frontend Split
The split bar estimates how much latency is **Backend / Network Wait (TTFB)** vs. **Browser JS & Rendering**.

### Error & Aborted Request Breakdown
Open the **Failures** sub-tab (or exported HTML report) to see grouped counts for:
- `server-5xx`: Backend HTTP 500+ responses (counted in error rate)
- `network-failed`: Non-aborted failed requests such as DNS/TLS/connection reset (counted in error rate)
- `client-4xx`: HTTP 4xx responses (tracked separately for visibility)
- `aborted`: Normal cancelled requests (`net::ERR_ABORTED`, typically from rapid page navigation — excluded from error rate)
- `step-failed`: Playwright step errors with black-box screenshots, console errors, and WebSocket events

---

## 11. Comparing Runs Against a Baseline

1. In **Runs & Diagnostics**, select a known-good run and click **Pin as Baseline**.
2. Open **Compare Runs**.
3. Pick the **Baseline Run** and a **Target Run** to see delta percentages across summary metrics and per-step P95 latencies (marked `improved`, `regressed`, or `neutral`).

---

## 12. Exports & CI/CD Integration

From **Runs & Diagnostics** or **Workers & CI Export**, you can export:
- **HTML Report:** Standalone visual report with SLA badge, Host Confidence badge, Core Web Vitals (overall + per page), Step Breakdown, Error & Aborted Request Breakdown, and Self-Healed Selectors.
- **Web Vitals CSV:** Spreadsheet-ready overall + per-page Web Vitals export.
- **Playwright Spec (`.spec.ts`):** Functional regression test generated from your recorded flow.
- **k6 Hybrid Script (`-k6.js`):** Ready-to-run k6 browser + HTTP load script matching your flow and thresholds.
- **GitHub Actions YAML / Azure DevOps YAML:** CI pipeline definitions to enforce performance gates automatically.

---

## 13. Troubleshooting & FAQ

- **No Chromium browser could be launched:** Run `npx playwright install chromium` or ensure Microsoft Edge / Google Chrome is installed.
- **SLA failed only because of login latency:** Check **Self-Healed Selectors** in **Runs & Diagnostics** or the HTML report. Approve the healed selector so future runs skip the fallback lookup.
- **High error rate even though all pages loaded:** Inspect the **Error & Aborted Request Breakdown** table in the **Failures** sub-tab or HTML report to see which URLs returned `4xx`/`5xx` or failed.
- **FCP or INP shows `0` on some pages:** Very fast SPA route swaps or pages without user interactions (`click`/`fill`/`press`) may not generate new paint/event entries. Ensure the flow includes real page navigations (`isDocNav`) and interactive steps.
- **Where is my data stored?** By default, in Electron's `userData/loadpulse-data/` directory (`loadpulse.sqlite`). You can override this path using the `LOADPULSE_DATA_DIR` environment variable.
- **Web Vitals look artificially slow at 15–20 VUs:** Check the **Host Confidence** badge. If `Caution` or `Skewed`, distribute VUs across 2+ worker nodes so each machine runs `5–10` Browser VUs.
