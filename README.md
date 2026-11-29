# MediBuddy — Voice AI Post-Call Routing Engine & Control Tower

Full-stack implementation, automated verification suite, and submission package for the **MediBuddy Management Trainee Hiring Assignment** (n8n Voice AI Post-Call Routing + Case Study 1: Control Tower).

## Quick Start

1. **Install dependencies** (already installed if bootstrapped):
   ```bash
   npm install
   npm --prefix client install
   ```
2. **Optional `.env` configuration** (copy from `.env.example` — zero config needed for Inbox Simulator mode):
   ```bash
   cp .env.example .env
   ```
   - Keep `EMAIL_MODE=simulator` for instant offline/local inbox previews, **or** set `EMAIL_MODE=smtp` with Gmail App Password credentials to send real test emails to `TEST_RECIPIENT_EMAIL`.
3. **Build the UI and generate submission artifacts:**
   ```bash
   npm run build
   npm run generate:submission
   ```
4. **Start the application:**
   ```bash
   npm start
   ```
   Open `http://127.0.0.1:3001` in your browser.

   For development hot-reload (API + Vite):
   ```bash
   npm run dev
   ```

## Automated Verification Suite

Run all unit, concurrency/race-condition, export-integrity, and end-to-end tests:
```bash
npm run verify:all
```

## API Endpoints

- `POST /api/webhook/call-outcome` — Authenticated webhook (`x-webhook-secret` header required). Validates JSON schema, enum values, ISO-8601 + timezone offset, converts to `Asia/Kolkata` date, routes FCR vs Non-FCR, enforces atomic same-day deduplication, dispatches alert email, and persists rows.
- `GET /api/health` — Service & email mode metadata (never exposes secrets).
- `GET /api/state` — Live dashboard KPIs, `FCR_Requests`, `Non_FCR_Requests`, `Test Email Inbox`, and rejected audit logs.
- `GET /api/export/xlsx` — Downloads two-sheet workbook (`FCR_Requests` + `Non_FCR_Requests`) with text formatting preserved.
- `GET /api/export/n8n` — Downloads sanitized, secret-free n8n workflow JSON.

## Generated Submission Folder (`./submission/`)

- `submission/medibuddy-voice-ai-routing.n8n.json` — Import-ready n8n workflow JSON (0 hardcoded secrets).
- `submission/sample-google-sheet.xlsx` — Pre-verified synthetic dataset (`5` FCR rows, `7` Non-FCR rows: `6 SENT`, `1 DUPLICATE_SUPPRESSED`).
- `submission/implementation-note.md` — 1-page architecture, deduplication, concurrency, and limitations note.
- `submission/case-study-1-control-tower.md` — Complete Case Study 1 Control Tower responses + Personal Question draft.
- `submission/SUBMISSION_CHECKLIST.md` — Final Google Drive & Incognito sharing verification guide.
