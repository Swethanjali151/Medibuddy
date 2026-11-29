# MediBuddy AI Team — Voice AI Post-Call Routing: Implementation Note

## 1. Setup & Architecture
The workflow ingests Voice AI post-call outcomes via an authenticated HTTPS `POST` webhook (`x-webhook-secret` header stored exclusively in n8n **Header Auth** credentials; zero secrets in the exported JSON or Google Sheet).

**Execution Pipeline:**
1. **Authenticate & Validate:** Rejects unauthorized (`401`) or malformed requests (`400`)—missing fields, unknown `issue`/`service` values, or timestamps lacking an explicit timezone offset—before any Sheet write or email send.
2. **IST Normalization & Routing:** Converts the call `timestamp` into an `Asia/Kolkata` calendar date (`YYYY-MM-DD`). Routes `APPOINTMENT_RESCHEDULE` and `APPOINTMENT_STATUS` to `FCR_Requests` (logging every repeat with no email), and `DIAGNOSTIC_CENTRE_CHANGE`, `FACILITIES_COMPLAINT`, and `HUMAN_AGENT_REQUEST` to `Non_FCR_Requests`.
3. **Send-Before-SENT Guarantee:** Emails are dispatched to the test inbox (`$vars.TEST_ALERT_EMAIL`) with Subject `<service> | <issue>` and Body containing customer number, issue, timestamp, service, and IST date. `Email Status` is recorded as `SENT` (with `Email Sent At`) **only after** provider confirmation; otherwise it logs `FAILED` with an empty `Email Sent At`.

## 2. Design Choices & Duplicate Handling
- **Text Integrity for Customer Numbers:** Customer IDs (including numeric/leading-zero strings) are persisted strictly as text (`'` prefix in Sheets / `@` format in Excel) to prevent spreadsheet auto-formatting.
- **IST Midnight Boundary Handling:** Using `Intl.DateTimeFormat` pinned to `Asia/Kolkata` instead of substring slicing ensures `2026-10-24T23:59:30+05:30` (`2026-10-24`) and `2026-10-25T00:00:00+05:30` (`2026-10-25`) evaluate cleanly—even for UTC inputs like `2026-10-24T18:30:00Z`.
- **Composite Dedup Key:** Non-FCR deduplication keys strictly on `[customer_number, issue, service, day_ist]` so changing service (`Response 8` vs `10`), issue (`Response 6` vs `8`), or IST day (`Response 4` vs `6`) triggers a separate alert while same-day repeats log `DUPLICATE_SUPPRESSED`.

## 3. Concurrency, Rate Limits & Retries (100+ calls/min)
- **Eliminating Race Conditions:** Reading Google Sheets before writing is non-atomic under parallel bursts (`Response 2` & `Response 4` arriving simultaneously could both read zero matches and send two emails). Our local engine solves this via an **atomic SQLite `BEGIN IMMEDIATE` + `PRIMARY KEY` lock** (`dedup_locks`), and our n8n workflow enforces a pre-send in-flight claim (`$getWorkflowStaticData`, upgradeable to **Redis `SET key NX EX 172800`** or **PostgreSQL `INSERT ... ON CONFLICT DO NOTHING`** for multi-worker queue deployments).
- **Rate Limits & Safe Retries:** Google Sheets API enforces per-minute write quotas (~60–300 req/min depending on project). Both Sheets and Gmail nodes enable exponential retry-on-fail (`429`/`5xx`). Because the dedup claim is acquired **before** sending and marked `SENT` upon confirmation—while releasing `IN_FLIGHT` only on hard failure—automated retries never produce duplicate emails.

## 4. Known Limitations & Production Next Steps
- **Google Sheets Throughput Ceiling:** At sustained >300 calls/min, direct Sheets appends become a bottleneck; production deployments should buffer writes via a queue (SQS/BullMQ) or primary DB (Postgres) with scheduled Sheets sync.
- **Single-Node vs Distributed Static Data:** n8n's `$getWorkflowStaticData` is isolated per worker process; horizontal scaling in n8n Queue Mode requires externalizing the lock to Redis/Postgres.
- **Synthetic Workbook Link:** *(Insert your Anyone-with-link: Viewer Google Sheet URL here before final submission.)*
