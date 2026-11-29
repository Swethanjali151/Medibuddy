# MediBuddy MT Assignment — Final Submission Checklist

Follow MediBuddy's Submission Guidelines carefully before submitting:

1. **Google Drive Folder:** Create one Google Drive folder named `MT Assignment – <Your Full Name>`.
2. **Case Study Doc:** Upload/create a Google Doc from `submission/case-study-1-control-tower.md`:
   - Confirm **"Case Study 1: Control Tower"** is stated at the top.
   - Personalize the final 200-word Personal Question answer with your own voice/experiences.
   - Ensure total prose is concise (≤6 pages excluding diagrams).
3. **n8n Workflow JSON:** Upload `submission/medibuddy-voice-ai-routing.n8n.json` (verified: contains zero secrets or personal credentials).
4. **Google Sheet (Synthetic Data Only):**
   - Upload `submission/sample-google-sheet.xlsx` to Google Drive and open with Google Sheets (or import into a new Google Sheet).
   - Verify tabs `FCR_Requests` (5 rows) and `Non_FCR_Requests` (7 rows: 6 `SENT`, 1 `DUPLICATE_SUPPRESSED`).
   - Verify `Customer Number` column is formatted as **Plain Text**.
   - Share as **Anyone with the link: Viewer**.
5. **Implementation Note:** Upload `submission/implementation-note.md` as a ≤1-page Google Doc/PDF and paste your Google Sheet Viewer link inside Section 4.
6. **Test Email Screenshot (Mandatory):**
   - Run the n8n workflow (or configure `EMAIL_MODE=smtp` in `.env` to send a real test email to your own inbox), take a clear screenshot of the delivered email in your inbox showing Subject (`<service> | <issue>`) and Body, and add it to the Drive folder.
7. **Incognito Verification:** Open the Drive folder link in an **Incognito browser window** to confirm all files and the Google Sheet are accessible as Viewer.
