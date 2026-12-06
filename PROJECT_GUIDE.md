# MediBuddy Project — Simple, Plain-English Guide

This guide explains the **entire project in simple, everyday words** — no heavy technical jargon — so you can understand every piece clearly and explain it confidently to a manager or interviewer.

---

## 1. What Does This App Do? (The Big Picture)

Imagine a busy **MediBuddy customer support desk** right after 100 automated phone calls finish at the same time:

1. **Some calls are already solved automatically ("FCR" = First Call Resolution):**
   - Example: *"What is my appointment status?"* (`APPOINTMENT_STATUS`) or *"Reschedule my appointment"* (`APPOINTMENT_RESCHEDULE`).
   - **What our app does:** It writes the call down in Notebook 1 (**`FCR_Requests`**). No email is needed because the AI call already handled it. Even if the customer calls 3 times, we log all 3 calls.

2. **Other calls still need a human team to act ("Non-FCR"):**
   - Example: *"Change my diagnostic centre"* (`DIAGNOSTIC_CENTRE_CHANGE`), *"I have a facility complaint"* (`FACILITIES_COMPLAINT`), or *"Connect me to a human agent"* (`HUMAN_AGENT_REQUEST`).
   - **What our app does:** It writes the call down in Notebook 2 (**`Non_FCR_Requests`**) **AND** sends an email alert to the support inbox.

3. **The Anti-Spam Rule (No Duplicate Emails on the Same Day):**
   - Suppose customer `TEST-CUST-2001` calls at `11:58 PM` about changing a Lab Test diagnostic centre, and calls **again 90 seconds later** at `11:59:30 PM` about the **exact same thing**.
   - **What our app does:** It sends **only ONE email** (for the first call). For the second call, it still writes a row in **`Non_FCR_Requests`**, marks it **`DUPLICATE_SUPPRESSED`**, and sends **no email**.
   - If the customer calls **again after midnight India time (`12:00 AM IST`)**, that is a **new day**, so a fresh email **is** sent.
   - If the customer changes the **issue** or **service** (for example, `LAB_TESTS` vs `IN_CLINIC_CONSULTATION`), a separate email **is** sent.

4. **The Control Tower Bonus Screen:**
   - Alongside the call router, the app also includes a clean visual screen for **Case Study 1: Control Tower**, where a manager can explore why doctor call times dropped (`92% -> 78%`), how to catch poor consultations fairly, and a live calculator that scores and picks the best pharmacy partner for medicine orders.

---

## 2. How Does It Work Step-by-Step? (Like a Reception Desk)

Whenever a call finishes, the phone/Voice AI system sends a small message (called a **webhook**) to our app. Here is what happens in 5 simple steps:

1. **Step 1 — Check the Password (Security Gate)**
   - Every incoming message must include the secret password (`x-webhook-secret`) in its header.
   - If the password is missing or wrong, the app blocks it right away (`401 error`) and touches nothing.

2. **Step 2 — Check the Details & Convert Time to India Time (IST)**
   - The app checks that all 4 required pieces exist:
     1. `customer_number` (must be text, like `"TEST-CUST-1001"` or `"00123456"`, never converted into a plain number so leading zeros aren't lost)
     2. `issue` (must be one of the 5 known issues)
     3. `service` (must be one of the 4 known services: `LAB_TESTS`, `IN_CLINIC_CONSULTATION`, `SURGERY`, or `ONLINE_CONSULTATION`)
     4. `timestamp` (must be a real date & time that includes a timezone, like `+05:30` or `Z`)
   - If anything is missing or fake (like Feb 30 or an unknown issue), the app rejects it (`400 error`), saves it in the **Rejected Audit** list, and does **not** write to the sheets or send any email.
   - Then it converts the timestamp to **India date (`Asia/Kolkata`)** — for example, `2026-10-24T18:30:00Z` (London/UTC evening) becomes `2026-10-25` in India.

3. **Step 3 — Sort Into FCR or Non-FCR**
   - If it's `APPOINTMENT_STATUS` or `APPOINTMENT_RESCHEDULE` → **FCR** → Save to `FCR_Requests` and finish!
   - Otherwise → **Non-FCR** → Move to Step 4.

4. **Step 4 — Put a "Busy / Taken" Sticky Note (Stops Race Conditions!)**
   - What if two identical calls arrive at the **exact same millisecond**? Without protection, both calls would check the sheet, see "no email sent yet," and accidentally send **two emails**.
   - **How we stop that:** Before sending the email, our database puts an instant **"Taken" sticky note** (a unique lock) for that exact combination of `(Customer + Issue + Service + India Date)`.
   - Only **one** call can stick that note down first. Any second call arriving at the same instant sees the sticky note is already there, skips sending an email, and immediately writes **`DUPLICATE_SUPPRESSED`**.

5. **Step 5 — Send Email First, Confirm Second**
   - The winning call sends the email with:
     - **Subject:** `<service> | <issue>` (example: `LAB_TESTS | DIAGNOSTIC_CENTRE_CHANGE`)
     - **Body:** Customer Number, Issue, Service, Call Timestamp, and IST Date.
   - **Important safety rule:** We **only** write **`SENT`** after the email provider confirms *"Yes, I accepted/sent it!"*.
   - If the email provider fails or is offline, we write **`FAILED`** (leaving `Email Sent At` blank) and remove the "Taken" sticky note so a retry can try sending again later.

---

## 3. Simple Guide to the Files & Code

You don't need to memorize every line — just know what each folder and file does:

### Backend Folder (`server/` — The Brain)
- `server/config.js` — Holds the list of the 5 allowed issues, 4 allowed services, and reads settings from `.env`.
- `server/validator.js` — Checks the secret password (`x-webhook-secret`), validates all 4 fields, and converts the timestamp into India date (`YYYY-MM-DD`).
- `server/db.js` — Creates and manages our 5 local database tables (`fcr_requests`, `non_fcr_requests`, `dedup_locks` for sticky-note locks, `sent_emails`, and `audit_rejections`).
- `server/emailService.js` — Formats the email subject & body and sends it either to the built-in screen inbox (**Simulator mode**, works offline) or a real Gmail/SMTP inbox (**SMTP mode**).
- `server/routerEngine.js` — Connects Steps 1 through 5 together in the right order.
- `server/exportService.js` — Creates the downloadable Excel file (`.xlsx` with 2 tabs), CSV files, and the clean **n8n workflow file** (`.n8n.json`) with **no passwords inside**.
- `server/app.js` & `server/index.js` — Starts the web server on port `3001` and creates the web addresses (`/api/...`) that the screen talks to.
- `server/sampleData.js` — Stores the 12 test calls from the MediBuddy assignment.
- `server/scripts/generateSubmission.js` & `server/submissionDocs.js` — Automatically generates all ready-to-submit files inside the `submission/` folder.

### Frontend Folder (`client/src/` — The 4 Screens You See)
- `client/src/components/Navbar.tsx` — The top bar with 4 simple tabs (no clutter!).
- `client/src/components/VoiceRouterTab.tsx` — **Tab 1:** Shows live counts, lets you run all **12 test calls at once** with one click, and lets you test bad passwords or bad inputs.
- `client/src/components/SheetsInboxTab.tsx` — **Tab 2:** Shows the `FCR_Requests` table, `Non_FCR_Requests` table, the **Test Email Inbox**, rejected calls, and Excel/CSV download buttons.
- `client/src/components/N8nExportTab.tsx` — **Tab 3:** Shows how the n8n workflow connects together and lets you download the `.n8n.json` file and 1-page note.
- `client/src/components/ControlTowerTab.tsx` — **Tab 4:** Shows all 5 Case Study 1 answers, an interactive click-through root-cause tree, a live pharmacy scoring slider simulator, and a `<=200`-word Personal Question editor.

### Test & Submission Folders (`tests/` and `submission/`)
- `tests/` — Automated checks that test math/dates (`unit.test.js`), 50-at-once race conditions and 120-call bursts (`concurrency.test.js`), Excel text safety & zero leaked passwords (`export.test.js`), and the full website (`e2e.verify.js`).
- `submission/` — Ready-to-upload assignment files (`medibuddy-voice-ai-routing.n8n.json`, `sample-google-sheet.xlsx`, `implementation-note.md`, `case-study-1-control-tower.md`, `SUBMISSION_CHECKLIST.md`).

---

## 4. What "Models" and Tech Stack Did We Use? (And Why?)

### First: Did We Use an AI / ML Model Inside the App?
**No — and that is on purpose!**
- The MediBuddy assignment specifically says: *"You don't need an LLM."*
- Why? Because the phone AI has **already** figured out which of the 5 issues the customer had before calling our app.
- When you only need to sort 5 known labels into 2 buckets, using a big AI model (like ChatGPT/Gemini) at runtime would be slower, cost money on every call, and risk random mistakes. Simple, strict rules are **100% accurate, instant (~1 ms), and free**.
- *(Note: An AI coding assistant — Google Gemini — helped build and test the code during development, but no AI API runs when the app is processing calls.)*

### What "Models" & Tools ARE Used? (Simple Table)

| Part | What We Used | Why We Chose It Instead of Other Options |
|---|---|---|
| **Routing Logic** | Simple Rulebook (`Set` lookup + strict field checks) | 100% predictable, super fast, never "guesses" wrong like an LLM could. |
| **Memory & Duplicate Lock** | Built-in **SQLite** database with a unique lock table | If we used plain text/JSON files or checked Google Sheets directly, 2 calls arriving at the exact same moment would crash or double-send emails. SQLite handles parallel calls safely with zero extra setup. |
| **Pharmacy Allocator (Case Study)** | Simple **Point-Scoring Formula** (`35%` stock + `25%` on-time + `20%` speed + `12%` margin + `8%` accuracy) | Managers can understand and adjust the sliders immediately without needing months of training data for a complex ML model. |
| **Backend Server** | **Node.js + Express** | One lightweight server handles both the webpage and the webhook API on a single address (`http://localhost:3001`). |
| **Screen / UI** | **React + TypeScript + Tailwind CSS** | Clean, modern, easy-to-read cards and tables with zero distracting clutter. |
| **Email & Spreadsheets** | **Nodemailer** (emails) + **ExcelJS** (spreadsheets) | Works offline immediately in Simulator mode, can send real emails via Gmail if needed, and keeps phone numbers/IDs as text so Excel/Sheets doesn't delete leading zeros (`001234`). |

### Where Would Machine Learning Fit Later (Phase 2)?
If a manager asks *"Where could we add ML in the future?"*, you can mention 3 practical places:
1. **Before the webhook:** An AI speech/text classifier that reads raw customer call transcripts and predicts the `issue` label automatically.
2. **In Pharmacy Delivery:** Predicting which pharmacy might run out of stock or deliver late based on time of day, weather, and pin code.
3. **In Doctor Quality Checks:** Scanning consultation transcripts to check if key clinical questions were asked, rather than relying only on call duration.

---

## 5. How Can We Make This App Even Better Next?

If you want to upgrade this later for a real company rollout, here are simple improvements to suggest:

### Visual / Design Upgrades (So It Looks Even Better)
1. **Add Charts & Graphs:** Add a simple chart showing FCR vs. Non-FCR split and a trend line for the `92% -> 78%` SLA drop in Control Tower.
2. **Search & Filter Boxes:** Add a search bar in `Sheets & Inbox` to find a specific customer number or filter only `DUPLICATE_SUPPRESSED` / `FAILED` rows.
3. **Clickable n8n Diagram:** Let users click any step in the n8n diagram to see a pop-out box explaining what happens in that step.
4. **Copy-Ready Test Command:** Show a ready-to-copy `curl` command next to the tester form with pop-up "Copied!" alerts.

### Technical Upgrades (For Huge Scale)
1. **Shared Cloud Lock (Redis/Postgres):** If MediBuddy runs 5 servers at the same time in the cloud, move the sticky-note lock from local SQLite/n8n memory into a shared **Redis** or **Postgres** lock so all 5 servers share the same lock.
2. **Retry Button for Failed Emails:** Add a queue and a "Retry Failed Emails" button if Gmail/SMTP temporarily goes down.

---

## 6. Questions Your Manager Will Probably Ask (With Simple Answers)

### 1. *"What is the main goal of this project?"*
**Simple Answer:**  
It automates what happens right after a MediBuddy Voice AI phone call ends. It sorts resolved calls from calls needing human help, logs them cleanly into two separate sheets, sends an email alert for escalations, and blocks duplicate emails if the same customer calls again on the same day.

### 2. *"What happens if the same customer calls twice in 2 minutes?"*
**Simple Answer:**  
If it's an **FCR** issue (like checking appointment status), we log **both** calls and send no email.  
If it's a **Non-FCR** issue (like changing a lab centre) with the same customer, issue, service, and India date, we send **1 email** for the first call and log the second call as **`DUPLICATE_SUPPRESSED`** with no second email.

### 3. *"What if two calls arrive at the exact same millisecond? Won't both send an email?"*
**Simple Answer:**  
No. Before sending any email, our database puts an instant "Taken" lock on that `(customer + issue + service + day)` combination. Only one call gets the lock and sends the email; the second call sees the lock immediately and marks itself `DUPLICATE_SUPPRESSED`. We even tested **50 identical calls firing at once**, and only **1 email** was sent.

### 4. *"What happens if a call happens at 11:59 PM vs 12:00 AM?"*
**Simple Answer:**  
Every timestamp is converted to **India time (`Asia/Kolkata`)** first. So `11:59 PM IST` on Oct 24 and `12:00 AM IST` on Oct 25 belong to two different dates—meaning the midnight call gets a fresh email alert. Even if a server sends London/UTC time (`Z`), our code converts it to India time properly.

### 5. *"What if the email service crashes while trying to send an alert?"*
**Simple Answer:**  
We never mark `SENT` unless the email provider confirms delivery. If sending fails, we log `FAILED` (with no `Email Sent At` time) and release the lock so a retry can try sending the alert again.

### 6. *"How do you block fake or broken requests?"*
**Simple Answer:**  
Every request must pass two gates before writing to any sheet or sending any email: (1) it must carry the right secret header (`x-webhook-secret`), or it gets a `401` rejection; and (2) all 4 fields must match valid values and date formats, or it gets a `400` rejection. Rejected calls are saved separately in `audit_rejections`.

### 7. *"Why didn't you put passwords or your personal email inside the exported n8n JSON file?"*
**Simple Answer:**  
Because exported JSON files get shared and uploaded to GitHub or Google Drive. Keeping secrets strictly in `.env` locally and inside **n8n Credentials / Variables** keeps the workflow safe to share without leaking passwords.

### 8. *"Why didn't you use ChatGPT / an LLM inside the router?"*
**Simple Answer:**  
The phone AI already gives us the exact issue category. Using simple rules to sort 5 fixed labels is instant, free, and 100% reliable—whereas calling an LLM for simple sorting adds cost, delay, and unnecessary risk.

### 9. *"In Case Study 1, why check data bugs FIRST when doctor call SLA drops from 92% to 78%?"*
**Simple Answer:**  
Before blaming doctors or changing incentives, you want to make sure a software update didn't just change how timestamps or cancelled bookings are counted. Checking data sanity + slicing by time-of-day, specialty, and phone carrier takes 15 minutes and finds the real culprit fast.

### 10. *"How do we avoid punishing good doctors when very few patients leave star ratings?"*
**Simple Answer:**  
Never punish based on just one clue like a short call. Look at multiple clues together (short call + empty prescription + patient re-booking within 48 hours), compare doctors only within the same specialty, require at least 30 calls before judging, ignore telecom drops, and let a senior medical reviewer verify before taking action.

### 11. *"In Medicine Delivery, what if no single pharmacy has all the medicines in an order?"*
**Simple Answer:**  
First we score each pharmacy on stock, on-time history, delivery speed, margin, and accuracy. If no single partner has everything, we check order value and urgency: for larger (`>= ₹500`) or urgent orders, we split cleanly across at most 2 pharmacies under one tracking view; for small low-value orders where splitting loses money, we ask the customer to confirm a substitute or partial order before shipping.

### 12. *"How did you test that everything actually works without errors?"*
**Simple Answer:**  
We built an automated test command (`npm run verify:all`) that builds the website, generates all submission files, and runs **14 automated tests** plus an end-to-end server check—proving the exact 12 sample calls produce `5 FCR rows, 7 Non-FCR rows, 6 emails, and 1 suppressed duplicate`, plus passing a 50-call simultaneous race test and a 120-call burst test with zero errors.
