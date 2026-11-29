/**
 * Submission documents generator for MediBuddy Management Trainee Assignment:
 * 1. Implementation Note (max 1 page)
 * 2. Case Study 1: Control Tower (complete answers + diagrams + <=200-word personal answer)
 * 3. Submission Checklist
 */

export function buildImplementationNoteMarkdown() {
  return `# MediBuddy AI Team — Voice AI Post-Call Routing: Implementation Note

## 1. Setup & Architecture
The workflow ingests Voice AI post-call outcomes via an authenticated HTTPS \`POST\` webhook (\`x-webhook-secret\` header stored exclusively in n8n **Header Auth** credentials; zero secrets in the exported JSON or Google Sheet).

**Execution Pipeline:**
1. **Authenticate & Validate:** Rejects unauthorized (\`401\`) or malformed requests (\`400\`)—missing fields, unknown \`issue\`/\`service\` values, or timestamps lacking an explicit timezone offset—before any Sheet write or email send.
2. **IST Normalization & Routing:** Converts the call \`timestamp\` into an \`Asia/Kolkata\` calendar date (\`YYYY-MM-DD\`). Routes \`APPOINTMENT_RESCHEDULE\` and \`APPOINTMENT_STATUS\` to \`FCR_Requests\` (logging every repeat with no email), and \`DIAGNOSTIC_CENTRE_CHANGE\`, \`FACILITIES_COMPLAINT\`, and \`HUMAN_AGENT_REQUEST\` to \`Non_FCR_Requests\`.
3. **Send-Before-SENT Guarantee:** Emails are dispatched to the test inbox (\`$vars.TEST_ALERT_EMAIL\`) with Subject \`<service> | <issue>\` and Body containing customer number, issue, timestamp, service, and IST date. \`Email Status\` is recorded as \`SENT\` (with \`Email Sent At\`) **only after** provider confirmation; otherwise it logs \`FAILED\` with an empty \`Email Sent At\`.

## 2. Design Choices & Duplicate Handling
- **Text Integrity for Customer Numbers:** Customer IDs (including numeric/leading-zero strings) are persisted strictly as text (\`'\` prefix in Sheets / \`@\` format in Excel) to prevent spreadsheet auto-formatting.
- **IST Midnight Boundary Handling:** Using \`Intl.DateTimeFormat\` pinned to \`Asia/Kolkata\` instead of substring slicing ensures \`2026-10-24T23:59:30+05:30\` (\`2026-10-24\`) and \`2026-10-25T00:00:00+05:30\` (\`2026-10-25\`) evaluate cleanly—even for UTC inputs like \`2026-10-24T18:30:00Z\`.
- **Composite Dedup Key:** Non-FCR deduplication keys strictly on \`[customer_number, issue, service, day_ist]\` so changing service (\`Response 8\` vs \`10\`), issue (\`Response 6\` vs \`8\`), or IST day (\`Response 4\` vs \`6\`) triggers a separate alert while same-day repeats log \`DUPLICATE_SUPPRESSED\`.

## 3. Concurrency, Rate Limits & Retries (100+ calls/min)
- **Eliminating Race Conditions:** Reading Google Sheets before writing is non-atomic under parallel bursts (\`Response 2\` & \`Response 4\` arriving simultaneously could both read zero matches and send two emails). Our local engine solves this via an **atomic SQLite \`BEGIN IMMEDIATE\` + \`PRIMARY KEY\` lock** (\`dedup_locks\`), and our n8n workflow enforces a pre-send in-flight claim (\`$getWorkflowStaticData\`, upgradeable to **Redis \`SET key NX EX 172800\`** or **PostgreSQL \`INSERT ... ON CONFLICT DO NOTHING\`** for multi-worker queue deployments).
- **Rate Limits & Safe Retries:** Google Sheets API enforces per-minute write quotas (~60–300 req/min depending on project). Both Sheets and Gmail nodes enable exponential retry-on-fail (\`429\`/\`5xx\`). Because the dedup claim is acquired **before** sending and marked \`SENT\` upon confirmation—while releasing \`IN_FLIGHT\` only on hard failure—automated retries never produce duplicate emails.

## 4. Known Limitations & Production Next Steps
- **Google Sheets Throughput Ceiling:** At sustained >300 calls/min, direct Sheets appends become a bottleneck; production deployments should buffer writes via a queue (SQS/BullMQ) or primary DB (Postgres) with scheduled Sheets sync.
- **Single-Node vs Distributed Static Data:** n8n's \`$getWorkflowStaticData\` is isolated per worker process; horizontal scaling in n8n Queue Mode requires externalizing the lock to Redis/Postgres.
- **Synthetic Workbook Link:** *(Insert your Anyone-with-link: Viewer Google Sheet URL here before final submission.)*
`;
}

export function buildCaseStudy1Markdown() {
  return `# Case Study 1: Control Tower (MediBuddy)

**Selected Case Study:** Case Study 1 — Control Tower  
**Role Context:** Management Trainee working with the Head of Control Tower across Online Consultations and Medicine Delivery.

---

## Task 1: Consultation Metrics (Top 5 Customer Experience Metrics)

| # | Metric | Exact Definition | Why It Matters | Target Setting Approach |
|---|---|---|---|---|
| 1 | **10-Minute Connect SLA (%)** | \`(Consultations where doctor's first outbound call attempt connects or rings within ≤10 min of booking) / (Total confirmed online consultation bookings) × 100\` | Core brand promise; waiting past 10 minutes spikes anxiety, drop-offs, and support escalations. | Anchor at **≥92% overall**, segmented with **P95 wait time ≤12 min** by specialty/tier based on historical peak-hour capacity. |
| 2 | **Valid Prescription Completion Rate (%)** | \`(Completed calls with a digitally signed, structured Rx uploaded within 15 min post-call) / (Total connected consultations) × 100\` | An online consultation without a clear, usable prescription leaves the patient unable to act or order medicines. | Set at **≥97%** after excluding non-Rx counseling/triage scenarios via specialty tags. |
| 3 | **Effective Consultation Rate (%)** | \`(Connected calls lasting ≥ threshold duration [e.g., 120s] with zero quality/abrupt-drop flags and no 24h repeat re-booking) / (Total connected consultations) × 100\` | Captures clinical thoroughness without relying on sparse 1–5 star ratings (~low response volume). | Benchmark top-quartile doctors by specialty; set floor at **≥90%** with rolling 14-day baselines. |
| 4 | **First-Attempt Connection & Audio Stability Rate (%)** | \`(Consultations completed without telephony failure, >2 failed dial attempts, or mid-call forced disconnect) / (Total scheduled consultations) × 100\` | Poor VoIP/telephony masking ruins trust before the doctor even speaks. | Target **≥96%** via telecom carrier SLA benchmarks and P99 call-drop rate <1.5%. |
| 5 | **24-Hour Patient Re-Consultation / Escalation Rate (%)** | \`(Unique patients who re-book the same specialty OR raise a quality/refund ticket within 24h of a completed call) / (Total completed consultations) × 100\` | Strongest behavioral signal of unresolved clinical concern or rushed consultation. | Target **≤4%** (lower is better), calibrated separately for GP vs specialist cohorts. |

### Why Other Metrics Were Left Out
- **Average Star Rating (1–5):** High non-response bias—only dissatisfied or delighted outliers rate, making averages noisy and gameable.
- **Gross Consultation Volume / GMV:** Measures growth, not customer experience; high volume can mask deteriorating wait times.
- **Mean Wait Time Alone:** Averages hide long-tail frustration (e.g., 4-minute mean with 20% waiting 25+ minutes).
- **Doctor Online Hours:** Supply availability input, not patient-experienced outcome.

---

## Task 2: Root Cause Analysis — 10-Min SLA Dropped from 92% to 78%

### Structured Diagnostic Issue Tree

\`\`\`mermaid
flowchart TD
    A["SLA Drop: 92% -> 78% (-14 pp)"] --> B["1. Instrumentation & Definition Check"]
    A --> C["2. Supply vs Demand Imbalance"]
    A --> D["3. Dispatch & Telephony Pipeline"]
    A --> E["4. Doctor Behavior & Acceptance"]
    B --> B1["Timestamp timezone/logging bug or webhook delay?"]
    B --> B2["Denominator shift (e.g., abandoned bookings included)?"]
    C --> C1["Demand spike: campaign, seasonal outbreak, city/specialty surge"]
    C --> C2["Supply dip: doctor logins, shift adherence, concurrent-call caps"]
    D --> D1["Push/ring notification latency or token expiry"]
    D --> D2["Cloud telephony carrier failure / DND masking / timeout"]
    E --> E1["Doctor rejection/ignore rate by specialty or fee tier"]
    E --> E2["App version crash or stale 'Available' status"]
\`\`\`

### Diagnostic Execution Order
1. **First (0–30 mins) — Data Sanity & Segmentation:** Compare **this week vs last 4-week baseline** sliced by **day/hour**, **specialty** (GP vs Dermatology/Pediatrics), **geography/language**, **app version**, and **telephony provider**. Verify if booking-to-assign vs assign-to-dial time expanded.
2. **Data Needed:**
   - \`consultation_events\`: \`booking_ts\`, \`doctor_assigned_ts\`, \`first_dial_ts\`, \`connect_ts\`, \`status\`, \`specialty\`, \`language\`, \`city\`
   - \`doctor_roster_logs\`: \`doctor_id\`, \`online_duration\`, \`active_concurrent_calls\`, \`accept_reject_events\`, \`app_version\`
   - \`telephony_cdr\`: \`carrier\`, \`sip_code\`, \`ring_duration\`, \`failure_reason\`
   - \`marketing_campaigns\`: promotional pushes / B2B corporate onboarding spikes
3. **Likely Root Causes & Control Tower Action:**
   - *Supply-demand mismatch in specific peak windows (7–10 PM) or specialties* -> Activate surge roster incentives & auto-rebalance queue caps.
   - *Stale doctor "Online" status / silent push failures* -> Auto-toggle inactive doctors offline after 2 missed rings & add SMS fallback alert.
   - *Carrier/telephony latency on one SIP trunk* -> Shift traffic to secondary carrier immediately.

---

## Task 3: Detecting Poor Consultations Without Fair-Doctor Bias

### Multi-Signal Quality Flagging Index (Composite Score)
Instead of relying solely on sparse 1–5 star ratings, flag consultations into a **Clinical Audit Queue** using weighted behavioral + clinical signals:
1. **Abrupt / Ultra-Short Call Duration:** Connected duration \`< 90 sec\` (excluding patient-initiated disconnects or valid Rx-renewal cohorts).
2. **Low Prescription Quality Score:** Empty Rx, missing dosage/duration, or identical copy-paste template across >80% of calls.
3. **Rapid Patient Re-Booking (24–48h):** Patient books another doctor in the **same specialty** within 48h.
4. **Post-Call Support Friction:** Refund request, "doctor didn't listen" ticket, or immediate 1–2 star rating.
5. **Callback / Delay Friction:** Multiple missed rings before connect or doctor ends call before patient completes symptoms.

### Guardrails Against Unfairly Flagging Good Doctors
- **Specialty & Case-Type Normalization:** Compare a GP against GP peers, not Psychiatry; exclude follow-up/lab-review slots where 90–120s is clinically normal.
- **Minimum Sample & Bayesian Shrinkage:** Require \`N ≥ 30\` consultations over a rolling 14-day window before computing doctor-level anomaly percentiles.
- **Multi-Signal Rule (AND-logic):** Require **at least 2 independent signals** (e.g., short duration *AND* missing Rx/re-book) before flagging.
- **Telephony Fault Exclusion:** Subtract carrier-side SIP drops or patient network disconnects from doctor scorecards.
- **Human-in-the-Loop Clinical QA:** Flags route to Senior Medical Auditors for call-recording spot review—never automated penalties or de-listing.

---

## Task 4: Medicine Delivery Metrics (Top 5 Customer Experience Metrics)

| # | Metric | Exact Definition | Why It Matters |
|---|---|---|---|
| 1 | **On-Time Delivery Rate (OTD %)** | \`(Valid orders delivered within promised 1–3 day SLA window) / (Total valid confirmed orders) × 100\` | Patients buying medicines often have acute symptoms; late delivery directly breaks treatment adherence. |
| 2 | **Order Fill & Zero-Cancellation Rate (%)** | \`(Valid orders fulfilled completely without post-confirmation partner cancellation) / (Total validated orders) × 100\` | Inventory stockouts after payment cause severe frustration and drive customers to competitors. |
| 3 | **Rx Validation Turnaround & False-Rejection Rate** | \`Median & P90 time from Rx upload to validation decision\` + \`% of rejected Rx overturned on audit\` | Slow Rx checks delay partner dispatch; overly strict rejections lose valid revenue unnecessarily. |
| 4 | **Order Accuracy & Damage-Free Rate (%)** | \`(Delivered orders with zero wrong-item, missing-item, short-expiry, or damaged-pack complaints) / (Total delivered orders) × 100\` | Wrong/short-expiry medicine is a patient safety hazard and triggers costly reverse logistics. |
| 5 | **End-to-End Order-to-Door Cycle Time (P50 / P90)** | \`Delivered Timestamp − Order Placed Timestamp\` (hours) | Captures full customer waiting time across MediBuddy Rx validation + partner dispatch + last-mile delivery. |

---

## Task 5: Pharmacy Partner Allocation Logic & Split-Order Handling

### Step 1: Hard Eligibility Gates (Pass/Fail)
Filter to partners who: (a) service customer pincode, (b) are under daily active capacity cap, (c) support required cold-chain/schedule-H compliance, and (d) meet minimum quality floor (Accuracy ≥98.5%, Cancellation <3%).

### Step 2: Weighted Partner Scoring Formula (0–100 Scale)
For each eligible partner *p*:

$$\\text{Score}(p) = 0.35 \\cdot \\text{FillProb}(p) + 0.25 \\cdot \\text{OTD\\_SLA}(p) + 0.20 \\cdot \\text{ETA\\_Score}(p) + 0.12 \\cdot \\text{MarginScore}(p) + 0.08 \\cdot \\text{AccuracyScore}(p)$$

- **FillProb (35%):** Live inventory match across requested SKUs (weighted highest because cancellations hurt CX most).
- **OTD_SLA (25%):** Trailing 14-day pincode-level On-Time Delivery %.
- **ETA_Score (20%):** Normalized promised delivery speed (24h = 100, 48h = 65, 72h = 30).
- **MarginScore (12%):** Partner procurement discount / unit economics net of delivery cost.
- **AccuracyScore (8%):** Trailing 30-day zero-defect rate.

### Step 3: When No Single Partner Has Every Medicine
1. **Compute Maximum Single-Partner Coverage:** Check if top partner holds ≥80% of order value or all **critical/acute** SKUs.
2. **Clinical & Cost-Aware Split Decision:**
   - **Rule A — Smart Split (2 partners max):** If Order Value ≥ ₹500 (or acute prescription + chronic refill) AND combined incremental delivery cost stays within unit-margin guardrail, **auto-split** into 2 shipments (Partner 1 delivers available SKUs fastest; Partner 2 fulfills remaining SKUs) with **single unified tracking UI** and zero extra delivery fee to customer.
   - **Rule B — Hub Transfer / Short Consolidation (<12h):** If a single partner can procure the missing SKU from its regional hub and still meet the 1–3 day SLA, keep it as 1 shipment.
   - **Rule C — Transparent Customer Choice (Low-value single-missing SKU):** If splitting destroys margin and cannot meet SLA, surface **approved generic/brand-equivalent substitution** or partial fulfillment confirmation in-app before dispatch rather than silent cancellation.

---

## Personal Question (Max 200 Words)

> **Question:** Out of all the startups in the ecosystem, why do you want to join MediBuddy, and what would you like to achieve here?

*(Draft below is ~155 words — personalize any specific project/background detail before final submission.)*

Healthcare in India is uniquely fragmented—patients bounce between unverified advice, disconnected diagnostic labs, and stockout-prone pharmacies. MediBuddy stands out because it unifies consultations, lab tests, medicine delivery, and insurance under one trusted ecosystem at true national scale. Unlike pure consumer apps optimizing clicks, every operational delay or workflow gap here directly affects someone's health and peace of mind.

I want to join MediBuddy's Management Trainee program—especially intersecting Control Tower operations and AI automation—because I enjoy turning messy operational bottlenecks into measurable systems. During this assignment, designing both the Voice AI post-call routing workflow and Control Tower diagnostic framework reinforced how tightly AI reliability and operational analytics depend on each other.

In my first year, I aim to help build automated anomaly detection and escalation workflows that reduce manual follow-ups, protect consultation SLAs, and turn post-call signals into real-time operational fixes—growing into a product-minded operator who bridges AI engineering and patient experience.
`;
}

export function buildSubmissionChecklistMarkdown() {
  return `# MediBuddy MT Assignment — Final Submission Checklist

Follow MediBuddy's Submission Guidelines carefully before submitting:

1. **Google Drive Folder:** Create one Google Drive folder named \`MT Assignment – <Your Full Name>\`.
2. **Case Study Doc:** Upload/create a Google Doc from \`submission/case-study-1-control-tower.md\`:
   - Confirm **"Case Study 1: Control Tower"** is stated at the top.
   - Personalize the final 200-word Personal Question answer with your own voice/experiences.
   - Ensure total prose is concise (≤6 pages excluding diagrams).
3. **n8n Workflow JSON:** Upload \`submission/medibuddy-voice-ai-routing.n8n.json\` (verified: contains zero secrets or personal credentials).
4. **Google Sheet (Synthetic Data Only):**
   - Upload \`submission/sample-google-sheet.xlsx\` to Google Drive and open with Google Sheets (or import into a new Google Sheet).
   - Verify tabs \`FCR_Requests\` (5 rows) and \`Non_FCR_Requests\` (7 rows: 6 \`SENT\`, 1 \`DUPLICATE_SUPPRESSED\`).
   - Verify \`Customer Number\` column is formatted as **Plain Text**.
   - Share as **Anyone with the link: Viewer**.
5. **Implementation Note:** Upload \`submission/implementation-note.md\` as a ≤1-page Google Doc/PDF and paste your Google Sheet Viewer link inside Section 4.
6. **Test Email Screenshot (Mandatory):**
   - Run the n8n workflow (or configure \`EMAIL_MODE=smtp\` in \`.env\` to send a real test email to your own inbox), take a clear screenshot of the delivered email in your inbox showing Subject (\`<service> | <issue>\`) and Body, and add it to the Drive folder.
7. **Incognito Verification:** Open the Drive folder link in an **Incognito browser window** to confirm all files and the Google Sheet are accessible as Viewer.
`;
}
