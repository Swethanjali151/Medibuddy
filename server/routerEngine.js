import { validateCallOutcome, verifyWebhookSecret } from './validator.js';

/**
 * Process a single Voice AI post-call webhook request end-to-end:
 * 1. Authenticate secret header (constant-time)
 * 2. Validate JSON schema, allowed issue/service enums, and ISO-8601 + offset timestamp
 * 3. Route FCR vs Non-FCR
 * 4. For Non-FCR, atomically claim dedup lock before sending email; mark SENT only after provider ack
 * 5. Persist row in FCR_Requests or Non_FCR_Requests
 *
 * @param {object} params
 * @param {Record<string, string | string[] | undefined>} params.headers
 * @param {unknown} params.body
 * @param {object} params.config
 * @param {object} params.db
 * @param {object} params.emailService
 * @param {{ simulateFailure?: boolean, simulateDelayMs?: number }} [params.testOptions]
 */
export async function processWebhookRequest({ headers, body, config, db, emailService, testOptions = {} }) {
  const rawHeader = headers?.['x-webhook-secret'];
  const providedSecret = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;

  if (!verifyWebhookSecret(providedSecret, config.webhookSecret)) {
    const reason = 'Unauthorized: missing or invalid x-webhook-secret header';
    await db.recordRejection(401, reason, body);
    return {
      statusCode: 401,
      body: {
        ok: false,
        error: reason,
      },
    };
  }

  const validation = validateCallOutcome(body);
  if (!validation.ok) {
    const reason = validation.errors.join('; ');
    await db.recordRejection(400, reason, body);
    return {
      statusCode: 400,
      body: {
        ok: false,
        error: 'Validation failed',
        details: validation.errors,
      },
    };
  }

  const record = validation.data;

  if (record.route === 'FCR') {
    const rowId = await db.insertFcrRequest(record);
    return {
      statusCode: 200,
      body: {
        ok: true,
        route: 'FCR',
        sheet: 'FCR_Requests',
        rowId,
        data: {
          customer_number: record.customer_number,
          issue: record.issue,
          timestamp: record.timestamp,
          service: record.service,
          day_ist: record.day_ist,
        },
      },
    };
  }

  // Non-FCR path: acquire atomic lock per (customer_number, issue, service, day_ist) before sending email
  const claimed = await db.tryAcquireEmailLock(record.dedup_key);

  if (!claimed) {
    const rowId = await db.insertDuplicateSuppressed(record);
    return {
      statusCode: 200,
      body: {
        ok: true,
        route: 'Non-FCR',
        sheet: 'Non_FCR_Requests',
        rowId,
        emailStatus: 'DUPLICATE_SUPPRESSED',
        emailSentAt: '',
        data: {
          customer_number: record.customer_number,
          issue: record.issue,
          timestamp: record.timestamp,
          service: record.service,
          day_ist: record.day_ist,
        },
      },
    };
  }

  let emailResult;
  try {
    emailResult = await emailService.sendNonFcrAlert(record, testOptions);
  } catch (err) {
    emailResult = {
      ok: false,
      recipient: config.testRecipientEmail,
      subject: `${record.service} | ${record.issue}`,
      body: '',
      deliveryMode: emailService.getMode(),
      error: err instanceof Error ? err.message : String(err),
    };
  }

  if (emailResult.ok) {
    const { rowId, emailId } = await db.commitEmailSentAndLog(record, emailResult);
    return {
      statusCode: 200,
      body: {
        ok: true,
        route: 'Non-FCR',
        sheet: 'Non_FCR_Requests',
        rowId,
        emailId,
        emailStatus: 'SENT',
        emailSentAt: emailResult.sentAt,
        data: {
          customer_number: record.customer_number,
          issue: record.issue,
          timestamp: record.timestamp,
          service: record.service,
          day_ist: record.day_ist,
        },
      },
    };
  }

  const { rowId, emailId } = await db.recordEmailFailureAndLog(record, emailResult);
  return {
    statusCode: 200,
    body: {
      ok: true,
      route: 'Non-FCR',
      sheet: 'Non_FCR_Requests',
      rowId,
      emailId,
      emailStatus: 'FAILED',
      emailSentAt: '',
      error: emailResult.error,
      data: {
        customer_number: record.customer_number,
        issue: record.issue,
        timestamp: record.timestamp,
        service: record.service,
        day_ist: record.day_ist,
      },
    },
  };
}
