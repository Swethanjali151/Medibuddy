import ExcelJS from 'exceljs';

/**
 * Build an Excel workbook (.xlsx) matching the exact Google Sheets schema:
 * - Sheet 1: FCR_Requests (Customer Number, Issue, Timestamp, Service, Day (IST))
 * - Sheet 2: Non_FCR_Requests (same + Email Status, Email Sent At)
 * Explicitly formats Customer Number as text (@) so leading zeros or numeric IDs are preserved.
 * @param {object} state
 * @returns {Promise<Buffer>}
 */
export async function buildWorkbookBuffer(state) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'MediBuddy Voice AI Post-Call Router';
  workbook.created = new Date();

  const fcrSheet = workbook.addWorksheet('FCR_Requests');
  fcrSheet.columns = [
    { header: 'Customer Number', key: 'customer_number', width: 22, style: { numFmt: '@' } },
    { header: 'Issue', key: 'issue', width: 28 },
    { header: 'Timestamp', key: 'timestamp', width: 28 },
    { header: 'Service', key: 'service', width: 26 },
    { header: 'Day (IST)', key: 'day_ist', width: 14, style: { numFmt: '@' } },
  ];

  styleHeaderRow(fcrSheet.getRow(1));
  for (const row of state.fcrRequests) {
    const added = fcrSheet.addRow({
      customer_number: String(row.customer_number),
      issue: row.issue,
      timestamp: row.timestamp,
      service: row.service,
      day_ist: String(row.day_ist),
    });
    added.getCell('customer_number').numFmt = '@';
    added.getCell('day_ist').numFmt = '@';
  }

  const nonFcrSheet = workbook.addWorksheet('Non_FCR_Requests');
  nonFcrSheet.columns = [
    { header: 'Customer Number', key: 'customer_number', width: 22, style: { numFmt: '@' } },
    { header: 'Issue', key: 'issue', width: 28 },
    { header: 'Timestamp', key: 'timestamp', width: 28 },
    { header: 'Service', key: 'service', width: 26 },
    { header: 'Day (IST)', key: 'day_ist', width: 14, style: { numFmt: '@' } },
    { header: 'Email Status', key: 'email_status', width: 24 },
    { header: 'Email Sent At', key: 'email_sent_at', width: 28 },
  ];

  styleHeaderRow(nonFcrSheet.getRow(1));
  for (const row of state.nonFcrRequests) {
    const added = nonFcrSheet.addRow({
      customer_number: String(row.customer_number),
      issue: row.issue,
      timestamp: row.timestamp,
      service: row.service,
      day_ist: String(row.day_ist),
      email_status: row.email_status,
      email_sent_at: row.email_sent_at || '',
    });
    added.getCell('customer_number').numFmt = '@';
    added.getCell('day_ist').numFmt = '@';
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

function styleHeaderRow(row) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F4C81' },
  };
  row.alignment = { vertical: 'middle', horizontal: 'left' };
  row.height = 24;
}

function escapeCsvField(val) {
  const str = String(val ?? '');
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Build RFC-4180 CSV content for either FCR_Requests or Non_FCR_Requests.
 * @param {object} state
 * @param {'fcr' | 'non-fcr'} sheetType
 */
export function buildCsvString(state, sheetType) {
  if (sheetType === 'fcr') {
    const headers = ['Customer Number', 'Issue', 'Timestamp', 'Service', 'Day (IST)'];
    const lines = [headers.map(escapeCsvField).join(',')];
    for (const r of state.fcrRequests) {
      lines.push(
        [r.customer_number, r.issue, r.timestamp, r.service, r.day_ist]
          .map(escapeCsvField)
          .join(','),
      );
    }
    return lines.join('\r\n');
  }

  const headers = [
    'Customer Number',
    'Issue',
    'Timestamp',
    'Service',
    'Day (IST)',
    'Email Status',
    'Email Sent At',
  ];
  const lines = [headers.map(escapeCsvField).join(',')];
  for (const r of state.nonFcrRequests) {
    lines.push(
      [
        r.customer_number,
        r.issue,
        r.timestamp,
        r.service,
        r.day_ist,
        r.email_status,
        r.email_sent_at || '',
      ]
        .map(escapeCsvField)
        .join(','),
    );
  }
  return lines.join('\r\n');
}

/**
 * Generate a clean, import-ready, 100% secret-free n8n workflow JSON matching every assignment requirement.
 * All secrets, spreadsheet IDs, and personal email addresses are kept strictly in n8n Credentials / Variables.
 */
export function buildSanitizedN8nWorkflowJson() {
  const validateCode = `// Validate payload schema, allowed enums, ISO-8601 + offset timestamp, and compute IST day
const body = ($input.first().json.body && typeof $input.first().json.body === 'object')
  ? $input.first().json.body
  : $input.first().json;

const FCR_ISSUES = new Set(['APPOINTMENT_RESCHEDULE', 'APPOINTMENT_STATUS']);
const NON_FCR_ISSUES = new Set(['DIAGNOSTIC_CENTRE_CHANGE', 'FACILITIES_COMPLAINT', 'HUMAN_AGENT_REQUEST']);
const ALLOWED_SERVICES = new Set(['LAB_TESTS', 'IN_CLINIC_CONSULTATION', 'SURGERY', 'ONLINE_CONSULTATION']);
const ISO_OFFSET_RE = /^(\\d{4})-(\\d{2})-(\\d{2})T(\\d{2}):(\\d{2}):(\\d{2})(?:\\.\\d{1,9})?(Z|[+-](?:[01]\\d|2[0-3]):?[0-5]\\d)$/;

const errors = [];
const customerNumber = typeof body?.customer_number === 'string' ? body.customer_number.trim() : '';
const issue = typeof body?.issue === 'string' ? body.issue.trim() : '';
const service = typeof body?.service === 'string' ? body.service.trim() : '';
const timestamp = typeof body?.timestamp === 'string' ? body.timestamp.trim() : '';

if (!customerNumber) errors.push('customer_number must be a non-empty string');
if (!FCR_ISSUES.has(issue) && !NON_FCR_ISSUES.has(issue)) errors.push('Invalid issue value');
if (!ALLOWED_SERVICES.has(service)) errors.push('Invalid service value');

let dayIst = '';
const m = ISO_OFFSET_RE.exec(timestamp);
if (!m) {
  errors.push('timestamp must be ISO 8601 with explicit timezone offset');
} else {
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const h = Number(m[4]), mi = Number(m[5]), s = Number(m[6]);
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d || h > 23 || mi > 59 || s > 59) {
    errors.push('timestamp contains invalid calendar/time values');
  } else {
    const parsed = new Date(timestamp.replace(/([+-]\\d{2})(\\d{2})$/, '$1:$2'));
    if (Number.isNaN(parsed.getTime())) {
      errors.push('timestamp is unparseable');
    } else {
      dayIst = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(parsed);
    }
  }
}

if (errors.length > 0) {
  return [{ json: { isValid: false, errors } }];
}

const route = FCR_ISSUES.has(issue) ? 'FCR' : 'Non-FCR';
const dedupKey = JSON.stringify([customerNumber, issue, service, dayIst]);

return [{
  json: {
    isValid: true,
    route,
    customer_number: customerNumber,
    issue,
    service,
    timestamp,
    day_ist: dayIst,
    dedup_key: dedupKey,
  }
}];`;

  const dedupCode = `// Atomic single-instance lock + Google Sheets lookup for same-day Non-FCR deduplication
// Note: For multi-worker Queue Mode / 100+ req/min bursts, replace staticData with Redis SET NX EX 172800
const req = $('Route: FCR vs Non-FCR').first().json;
const existingRows = $input.all().map((item) => item.json || {});

const staticData = $getWorkflowStaticData('global');
if (!staticData.claimedKeys) staticData.claimedKeys = {};

// Prune keys older than 48 hours to keep staticData bounded
const nowMs = Date.now();
for (const [k, ts] of Object.entries(staticData.claimedKeys)) {
  if (nowMs - ts > 48 * 60 * 60 * 1000) delete staticData.claimedKeys[k];
}

const alreadySentInSheet = existingRows.some((r) =>
  String(r['Customer Number'] ?? '').trim() === req.customer_number &&
  String(r['Issue'] ?? '').trim() === req.issue &&
  String(r['Service'] ?? '').trim() === req.service &&
  String(r['Day (IST)'] ?? '').trim() === req.day_ist &&
  String(r['Email Status'] ?? '').trim() === 'SENT'
);

const alreadyClaimedInFlight = Boolean(staticData.claimedKeys[req.dedup_key]);

if (alreadySentInSheet || alreadyClaimedInFlight) {
  return [{
    json: {
      ...req,
      shouldSendEmail: false,
      email_status: 'DUPLICATE_SUPPRESSED',
      email_sent_at: '',
    }
  }];
}

staticData.claimedKeys[req.dedup_key] = nowMs;
return [{
  json: {
    ...req,
    shouldSendEmail: true,
  }
}];`;

  const verifyEmailCode = `// Mark SENT only after provider confirms delivery; otherwise release lock and log FAILED
const req = $('Should Send Email?').first().json;
const mailRes = $input.first().json || {};
const providerConfirmed = Boolean(mailRes.id || mailRes.threadId || mailRes.messageId) && !mailRes.error;

if (providerConfirmed) {
  const sentAtIst = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date()).replace(' ', 'T') + '+05:30';

  return [{
    json: {
      ...req,
      email_status: 'SENT',
      email_sent_at: sentAtIst,
    }
  }];
}

// Release in-flight claim on failure so retries can re-attempt delivery
const staticData = $getWorkflowStaticData('global');
if (staticData.claimedKeys) {
  delete staticData.claimedKeys[req.dedup_key];
}

return [{
  json: {
    ...req,
    email_status: 'FAILED',
    email_sent_at: '',
  }
}];`;

  return {
    name: 'MediBuddy — Voice AI Post-Call Routing',
    nodes: [
      {
        parameters: {
          content:
            '## MediBuddy Voice AI Post-Call Router\n1. Create an n8n **Header Auth** credential (`x-webhook-secret`).\n2. Connect **Google Sheets** & **Gmail** OAuth2 credentials.\n3. Set n8n Variables: `GOOGLE_SHEET_ID` and `TEST_ALERT_EMAIL`.\n4. Prefix Customer Number with apostrophe or format column A as Plain Text in Sheets.',
          height: 210,
          width: 420,
        },
        id: 'note-setup',
        name: 'Setup Instructions',
        type: 'n8n-nodes-base.stickyNote',
        typeVersion: 1,
        position: [180, -60],
      },
      {
        parameters: {
          content:
            '## Concurrency & Rate Limits (100+ req/min)\n- Single-instance bursts: `$getWorkflowStaticData` locks `(customer_number, issue, service, day_ist)` immediately before emailing.\n- Multi-worker production: swap staticData check with **Redis `SET key NX EX 172800`** or **Postgres `INSERT ... ON CONFLICT DO NOTHING`**.\n- Google Sheets & Gmail nodes use `retryOnFail` with backoff for 429 limits.',
          height: 210,
          width: 460,
        },
        id: 'note-concurrency',
        name: 'Concurrency & Reliability Notes',
        type: 'n8n-nodes-base.stickyNote',
        typeVersion: 1,
        position: [660, -60],
      },
      {
        parameters: {
          httpMethod: 'POST',
          path: 'medibuddy-voice-ai-outcome',
          authentication: 'headerAuth',
          responseMode: 'responseNode',
          options: {},
        },
        id: 'webhook-trigger',
        name: 'Webhook (Post-Call)',
        type: 'n8n-nodes-base.webhook',
        typeVersion: 2,
        position: [200, 260],
        webhookId: 'medibuddy-voice-ai-outcome',
        credentials: {
          httpHeaderAuth: {
            id: 'REPLACE_WITH_HEADER_AUTH_CREDENTIAL_ID',
            name: 'Voice AI Webhook Secret Header',
          },
        },
      },
      {
        parameters: {
          jsCode: validateCode,
        },
        id: 'validate-and-ist',
        name: 'Validate & Convert IST',
        type: 'n8n-nodes-base.code',
        typeVersion: 2,
        position: [440, 260],
      },
      {
        parameters: {
          conditions: {
            options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' },
            conditions: [
              {
                id: 'cond-valid',
                leftValue: '={{ $json.isValid }}',
                rightValue: true,
                operator: { type: 'boolean', operation: 'true' },
              },
            ],
            combinator: 'and',
          },
        },
        id: 'if-valid',
        name: 'Valid Request?',
        type: 'n8n-nodes-base.if',
        typeVersion: 2,
        position: [680, 260],
      },
      {
        parameters: {
          respondWith: 'json',
          responseBody: '={{ JSON.stringify({ ok: false, error: "Validation failed", details: $json.errors }) }}',
          options: { responseCode: 400 },
        },
        id: 'respond-400',
        name: 'Respond 400 Bad Request',
        type: 'n8n-nodes-base.respondToWebhook',
        typeVersion: 1.1,
        position: [920, 440],
      },
      {
        parameters: {
          conditions: {
            options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' },
            conditions: [
              {
                id: 'cond-fcr',
                leftValue: '={{ $json.route }}',
                rightValue: 'FCR',
                operator: { type: 'string', operation: 'equals' },
              },
            ],
            combinator: 'and',
          },
        },
        id: 'if-fcr',
        name: 'Route: FCR vs Non-FCR',
        type: 'n8n-nodes-base.if',
        typeVersion: 2,
        position: [920, 200],
      },
      {
        parameters: {
          operation: 'append',
          documentId: { __rl: true, value: '={{ $vars.GOOGLE_SHEET_ID || "REPLACE_WITH_GOOGLE_SHEET_ID" }}', mode: 'id' },
          sheetName: { __rl: true, value: 'FCR_Requests', mode: 'name' },
          columns: {
            mappingMode: 'defineBelow',
            value: {
              'Customer Number': "={{ \"'\" + $json.customer_number }}",
              'Issue': '={{ $json.issue }}',
              'Timestamp': '={{ $json.timestamp }}',
              'Service': '={{ $json.service }}',
              'Day (IST)': '={{ $json.day_ist }}',
            },
          },
          options: {},
        },
        id: 'sheets-append-fcr',
        name: 'Append FCR_Requests (Sheets)',
        type: 'n8n-nodes-base.googleSheets',
        typeVersion: 4.5,
        position: [1180, 100],
        retryOnFail: true,
        maxTries: 4,
        waitBetweenTries: 1000,
        credentials: {
          googleSheetsOAuth2Api: {
            id: 'REPLACE_WITH_GOOGLE_SHEETS_CREDENTIAL_ID',
            name: 'Google Sheets Account',
          },
        },
      },
      {
        parameters: {
          respondWith: 'json',
          responseBody: '={{ JSON.stringify({ ok: true, route: "FCR", sheet: "FCR_Requests" }) }}',
          options: { responseCode: 200 },
        },
        id: 'respond-200-fcr',
        name: 'Respond 200 FCR',
        type: 'n8n-nodes-base.respondToWebhook',
        typeVersion: 1.1,
        position: [1440, 100],
      },
      {
        parameters: {
          operation: 'read',
          documentId: { __rl: true, value: '={{ $vars.GOOGLE_SHEET_ID || "REPLACE_WITH_GOOGLE_SHEET_ID" }}', mode: 'id' },
          sheetName: { __rl: true, value: 'Non_FCR_Requests', mode: 'name' },
          options: {},
        },
        id: 'sheets-read-non-fcr',
        name: 'Lookup Non_FCR_Requests (Sheets)',
        type: 'n8n-nodes-base.googleSheets',
        typeVersion: 4.5,
        position: [1180, 300],
        alwaysOutputData: true,
        retryOnFail: true,
        maxTries: 4,
        waitBetweenTries: 1000,
        credentials: {
          googleSheetsOAuth2Api: {
            id: 'REPLACE_WITH_GOOGLE_SHEETS_CREDENTIAL_ID',
            name: 'Google Sheets Account',
          },
        },
      },
      {
        parameters: {
          jsCode: dedupCode,
        },
        id: 'dedup-guard',
        name: 'Check Duplicate & Acquire Lock',
        type: 'n8n-nodes-base.code',
        typeVersion: 2,
        position: [1440, 300],
      },
      {
        parameters: {
          conditions: {
            options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' },
            conditions: [
              {
                id: 'cond-send',
                leftValue: '={{ $json.shouldSendEmail }}',
                rightValue: true,
                operator: { type: 'boolean', operation: 'true' },
              },
            ],
            combinator: 'and',
          },
        },
        id: 'if-send-email',
        name: 'Should Send Email?',
        type: 'n8n-nodes-base.if',
        typeVersion: 2,
        position: [1680, 300],
      },
      {
        parameters: {
          sendTo: '={{ $vars.TEST_ALERT_EMAIL || "REPLACE_WITH_YOUR_TEST_EMAIL" }}',
          subject: '={{ $json.service + " | " + $json.issue }}',
          emailType: 'text',
          message:
            '={{ "MediBuddy Voice AI - Non-FCR Escalation Alert\\n\\nCustomer Number: " + $json.customer_number + "\\nIssue: " + $json.issue + "\\nTimestamp: " + $json.timestamp + "\\nService: " + $json.service + "\\nIST Date: " + $json.day_ist }}',
          options: {},
        },
        id: 'gmail-send',
        name: 'Send Non-FCR Email (Gmail)',
        type: 'n8n-nodes-base.gmail',
        typeVersion: 2.1,
        position: [1940, 200],
        continueOnFail: true,
        retryOnFail: true,
        maxTries: 3,
        waitBetweenTries: 1500,
        credentials: {
          gmailOAuth2: {
            id: 'REPLACE_WITH_GMAIL_CREDENTIAL_ID',
            name: 'Gmail Account',
          },
        },
      },
      {
        parameters: {
          jsCode: verifyEmailCode,
        },
        id: 'verify-email-ack',
        name: 'Verify Provider Confirmation',
        type: 'n8n-nodes-base.code',
        typeVersion: 2,
        position: [2180, 200],
      },
      {
        parameters: {
          operation: 'append',
          documentId: { __rl: true, value: '={{ $vars.GOOGLE_SHEET_ID || "REPLACE_WITH_GOOGLE_SHEET_ID" }}', mode: 'id' },
          sheetName: { __rl: true, value: 'Non_FCR_Requests', mode: 'name' },
          columns: {
            mappingMode: 'defineBelow',
            value: {
              'Customer Number': "={{ \"'\" + $json.customer_number }}",
              'Issue': '={{ $json.issue }}',
              'Timestamp': '={{ $json.timestamp }}',
              'Service': '={{ $json.service }}',
              'Day (IST)': '={{ $json.day_ist }}',
              'Email Status': '={{ $json.email_status }}',
              'Email Sent At': '={{ $json.email_sent_at }}',
            },
          },
          options: {},
        },
        id: 'sheets-append-non-fcr',
        name: 'Append Non_FCR_Requests (Sheets)',
        type: 'n8n-nodes-base.googleSheets',
        typeVersion: 4.5,
        position: [2420, 300],
        retryOnFail: true,
        maxTries: 4,
        waitBetweenTries: 1000,
        credentials: {
          googleSheetsOAuth2Api: {
            id: 'REPLACE_WITH_GOOGLE_SHEETS_CREDENTIAL_ID',
            name: 'Google Sheets Account',
          },
        },
      },
      {
        parameters: {
          respondWith: 'json',
          responseBody:
            '={{ JSON.stringify({ ok: true, route: "Non-FCR", sheet: "Non_FCR_Requests", emailStatus: $("Append Non_FCR_Requests (Sheets)").first().json["Email Status"] || "" }) }}',
          options: { responseCode: 200 },
        },
        id: 'respond-200-non-fcr',
        name: 'Respond 200 Non-FCR',
        type: 'n8n-nodes-base.respondToWebhook',
        typeVersion: 1.1,
        position: [2660, 300],
      },
    ],
    connections: {
      'Webhook (Post-Call)': {
        main: [[{ node: 'Validate & Convert IST', type: 'main', index: 0 }]],
      },
      'Validate & Convert IST': {
        main: [[{ node: 'Valid Request?', type: 'main', index: 0 }]],
      },
      'Valid Request?': {
        main: [
          [{ node: 'Route: FCR vs Non-FCR', type: 'main', index: 0 }],
          [{ node: 'Respond 400 Bad Request', type: 'main', index: 0 }],
        ],
      },
      'Route: FCR vs Non-FCR': {
        main: [
          [{ node: 'Append FCR_Requests (Sheets)', type: 'main', index: 0 }],
          [{ node: 'Lookup Non_FCR_Requests (Sheets)', type: 'main', index: 0 }],
        ],
      },
      'Append FCR_Requests (Sheets)': {
        main: [[{ node: 'Respond 200 FCR', type: 'main', index: 0 }]],
      },
      'Lookup Non_FCR_Requests (Sheets)': {
        main: [[{ node: 'Check Duplicate & Acquire Lock', type: 'main', index: 0 }]],
      },
      'Check Duplicate & Acquire Lock': {
        main: [[{ node: 'Should Send Email?', type: 'main', index: 0 }]],
      },
      'Should Send Email?': {
        main: [
          [{ node: 'Send Non-FCR Email (Gmail)', type: 'main', index: 0 }],
          [{ node: 'Append Non_FCR_Requests (Sheets)', type: 'main', index: 0 }],
        ],
      },
      'Send Non-FCR Email (Gmail)': {
        main: [[{ node: 'Verify Provider Confirmation', type: 'main', index: 0 }]],
      },
      'Verify Provider Confirmation': {
        main: [[{ node: 'Append Non_FCR_Requests (Sheets)', type: 'main', index: 0 }]],
      },
      'Append Non_FCR_Requests (Sheets)': {
        main: [[{ node: 'Respond 200 Non-FCR', type: 'main', index: 0 }]],
      },
    },
    settings: {
      executionOrder: 'v1',
      timezone: 'Asia/Kolkata',
    },
    pinData: {},
    meta: {
      templateCredsSetupCompleted: false,
    },
  };
}
