<p align="center">
  <img src="public/logo.jpg" alt="LoadPulse Studio Logo" width="110" />
</p>

<h1 align="center">LoadPulse Studio</h1>

<p align="center">
  All-in-one Universal Web UI &amp; Hybrid Load Testing Desktop Application for <strong>HTTP</strong>, <strong>SPA</strong>, and <strong>Blazor Server / SignalR</strong> apps.
</p>

---

## Features

- **Universal Flow Recorder:** Captures real user journeys in a maximized Playwright browser (Chromium, Edge, or Chrome) alongside HTTP traffic and WebSocket/SignalR frames. Automatically ignores synthetic JS events (`!e.isTrusted`), auto-grants geolocation, sanitizes rotating UUID/GUID IDs, and builds multi-strategy fallback locators.
- **Visual & Script JSON Flow Editor:** Edit recorded steps visually (reorder, duplicate, insert between steps, edit `timeoutMs`, `Optional`, `thinkTime`, `key`, and fallback locators) or toggle into a validated **Script JSON Editor** for bulk find/replace.
- **Three Execution Modes:**
  - **Universal UI (`browser`):** Real Playwright virtual users with Core Web Vitals & Blazor Server SignalR diagnostics.
  - **Hybrid (`hybrid`):** Mix real browser VUs with high-concurrency HTTP protocol VUs.
  - **Protocol HTTP (`http`):** Lightweight API load testing with dynamic correlation and cookies.
- **Core Web Vitals & Host Confidence:** Measures **TTFB, FCP, LCP, INP, CLS, DCL, and Page Load** (overall + per page) against Google P95 thresholds, plus a **Host Confidence** badge (`Valid` / `Caution` / `Skewed`) so you know whether client CPU/RAM affected results.
- **Diagnostics & Self-Healing:** Error & Aborted Request Breakdown (`server-5xx`, `client-4xx`, `network-failed`, `aborted`, `step-failed`), black-box failure screenshots with console/WS logs, and one-click approval for self-healed selectors.
- **Environments & AES-256-GCM Vault:** Manage base URL overrides, template variables, and locally encrypted secrets (`{{variable}}`, plus `{{uuid}}`, `{{timestamp}}`, `{{randomInt}}`, `{{email}}`, and CSV datasets with unique row locking).
- **Distributed Workers & CI/CD Export:** Run local or Docker-based Playwright worker nodes, compare runs against pinned baselines, and export **HTML reports**, **Web Vitals CSV**, **Playwright specs**, **k6 Hybrid scripts**, **GitHub Actions YAML**, and **Azure DevOps YAML**.

## Quick Start

### Prerequisites
- **Node.js** 18+ (22.x recommended)
- **Chromium, Microsoft Edge, or Google Chrome**

### Install & Run
```bash
npm install
npx playwright install chromium
npm start
```

### Common Scripts
| Command | Description |
|---|---|
| `npm start` | Build renderer + Electron and launch LoadPulse Studio |
| `npm run dev` | Run Vite dev server + Electron in development mode |
| `npm run build` | Build production assets (`dist/` and `dist-electron/`) |
| `npm run worker` | Start a standalone distributed worker agent |
| `npm run test:e2e` | Run the 7-part end-to-end test suite |
| `npm run package:win` | Package Windows desktop build (`release/`) |

## Distributed Workers (Docker)

```bash
docker compose -f docker-compose.worker.yml up --build
```
Change `LOADPULSE_WORKER_TOKEN` in `docker-compose.worker.yml` before exposing workers on a network.

## Documentation

- **[DOCUMENTATION_BOOK.md](DOCUMENTATION_BOOK.md)** — Complete component-by-component guide for new users
- **[USER_MANUAL.md](USER_MANUAL.md)** — Quick-reference operational manual

## Tech Stack

Electron • React • TypeScript • Vite • Tailwind CSS • Recharts • Playwright • SQLite (`sql.js`) • WebSocket (`ws`)
