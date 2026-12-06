# MediBuddy — AI Doctor Voice Bot, Voice AI Router & Control Tower

Full-stack healthcare triage & operations suite combining an interactive **Ollama AI Doctor Voice Bot**, **Voice AI Post-Call Routing Engine** (FCR vs Non-FCR with atomic deduplication), **MySQL / SQLite Dual-Engine Persistence**, **Live Animated Control Tower**, and exportable **n8n Submission Artifacts**.

## Quick Start (Local Development)

Requires **Node.js `>=22.12.0`** (uses built-in `node:sqlite`).

1. **Install dependencies (root + client):**
   ```bash
   npm install
   npm --prefix client install --include=dev
   ```
2. **Optional `.env` configuration** (copy from `.env.example` — zero config needed for Inbox Simulator + SQLite `auto` mode):
   ```bash
   cp .env.example .env
   ```
   - `DB_DRIVER=auto` connects automatically to MySQL if running/configured, or falls back smoothly to `data/medibuddy.db` (SQLite).
   - `EMAIL_MODE=simulator` previews dispatch emails in the app UI; set `EMAIL_MODE=smtp` for live SMTP delivery.
   - `OLLAMA_BASE_URL=http://127.0.0.1:11434` and `OLLAMA_MODEL=gemma3:1b` power the Voice Doctor Bot when Ollama is running.
3. **Build the UI, initialize DB, and generate submission files:**
   ```bash
   npm run build
   npm run db:init
   npm run generate:submission
   ```
4. **Start the application:**
   ```bash
   npm start
   ```
   Open `http://127.0.0.1:3001` in your browser.

   For hot-reload development (API + Vite):
   ```bash
   npm run dev
   ```

## Automated Verification Suite

Run build + DB initialization + submission generation + all unit, concurrency, DB, AI doctor, export, and E2E tests:
```bash
npm run verify:all
```

## Server & Cloud Deployment Guide

The repository is production-ready for **Render**, **Railway**, **Heroku / Buildpacks**, **Docker**, or **Linux VPS**:

- **Dynamic Host/Port Binding:** Automatically binds `0.0.0.0:$PORT` in production / Linux containers (`HOST` overridable).
- **Single-Command Cloud Build:** `npm run build` automatically installs `client/` build dependencies if `client/node_modules` is absent on fresh servers, then compiles `client/dist`.
- **Health Checks:** `GET /api/health` and `GET /healthz` return HTTP `200`.
- **Graceful Shutdown:** Handles `SIGINT` / `SIGTERM` to close HTTP connections and DB pools/WAL files cleanly.

### Option 1: Deploy on Render (Blueprint Included)
1. Push this repo to GitHub and create a new **Web Service** or **Blueprint** (`render.yaml`).
2. **Build Command:** `npm install && npm run build`
3. **Start Command:** `npm start`
4. **Health Check Path:** `/api/health`
5. Optional environment variables: `WEBHOOK_SECRET`, `MYSQL_URL` (or `DB_DRIVER=auto` for SQLite), `OLLAMA_BASE_URL`.

### Option 2: Deploy on Railway / Heroku
- Uses `.node-version` (`22.13.0`), `Procfile` (`web: npm start`), and `heroku-postbuild`.
- Automatically supports Railway MySQL env variables (`MYSQL_URL`, `DATABASE_URL`, or `MYSQLHOST`/`MYSQLUSER`/`MYSQLPASSWORD`/`MYSQLDATABASE` + `MYSQL_SSL=true`).

### Option 3: Deploy with Docker
```bash
docker build -t medibuddy-voice-ai .
docker run -d -p 3001:3001 -e WEBHOOK_SECRET=change-me --name medibuddy medibuddy-voice-ai
```

> **Production Voice & AI Notes:**
> - **Browser Microphone / Web Speech API** requires HTTPS in production browsers (automatic on Render/Railway/Cloudflare or Nginx + Let's Encrypt).
> - **Remote Ollama:** Set `OLLAMA_BASE_URL` to a reachable Ollama instance if using the AI Doctor LLM features in cloud hosting; all Voice Router, Sheets & Inbox, n8n Export, and Control Tower workflows operate independently even when Ollama is offline.

## API Endpoints

- `POST /api/webhook/call-outcome` — Authenticated webhook (`x-webhook-secret` header required). Validates schema, converts timestamp to `Asia/Kolkata`, enforces atomic same-day deduplication, dispatches alert email, and logs rows.
- `GET /api/health` / `GET /healthz` — Service, database driver, and email mode status (never exposes secrets).
- `GET /api/doctor-bot/status` | `POST /api/doctor-bot/chat` | `POST /api/doctor-bot/complete-call` — Ollama AI Doctor Voice Bot endpoints & post-call routing handoff.
- `GET /api/state` — Live dashboard KPIs, `FCR_Requests`, `Non_FCR_Requests`, `Test Email Inbox`, and rejected audit logs.
- `GET /api/export/xlsx` | `GET /api/export/csv/:sheet` | `GET /api/export/n8n` — Workbook, CSV, and secret-free n8n workflow exports.
