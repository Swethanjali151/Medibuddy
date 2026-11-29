import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { formatIstIsoTimestamp } from './validator.js';

/**
 * Build the email subject and body strictly matching assignment requirements:
 * - Subject: service + issue
 * - Body: customer number, issue, timestamp, service, IST date
 */
export function buildNonFcrEmailContent(record) {
  const subject = `${record.service} | ${record.issue}`;
  const body = [
    'MediBuddy Voice AI — Non-FCR Escalation Alert',
    '--------------------------------------------------',
    `Customer Number : ${record.customer_number}`,
    `Issue           : ${record.issue}`,
    `Service         : ${record.service}`,
    `Call Timestamp  : ${record.timestamp}`,
    `Day (IST)       : ${record.day_ist}`,
    '--------------------------------------------------',
    'Action Required : Please review and follow up with the customer.',
  ].join('\n');

  return { subject, body };
}

/**
 * Create an email dispatcher supporting built-in simulator mode or real SMTP via Nodemailer.
 * Only confirms SENT after provider acknowledgement returns successfully.
 */
export function createEmailService(config, customTransport = null) {
  let smtpTransport = customTransport;

  if (!smtpTransport && config.emailMode === 'smtp') {
    if (!config.smtp.host || !config.smtp.user || !config.smtp.pass) {
      throw new Error('SMTP mode enabled, but SMTP_HOST / SMTP_USER / SMTP_PASS are incomplete');
    }
    smtpTransport = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      auth: {
        user: config.smtp.user,
        pass: config.smtp.pass,
      },
    });
  }

  return {
    getMode() {
      return smtpTransport ? 'smtp' : 'simulator';
    },

    /**
     * Send a Non-FCR notification email and await explicit provider confirmation.
     * @param {object} record
     * @param {{ simulateFailure?: boolean, simulateDelayMs?: number }} [options]
     */
    async sendNonFcrAlert(record, options = {}) {
      const recipient = config.testRecipientEmail;
      const { subject, body } = buildNonFcrEmailContent(record);

      if (options.simulateDelayMs && options.simulateDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, options.simulateDelayMs));
      }

      if (options.simulateFailure) {
        return {
          ok: false,
          recipient,
          subject,
          body,
          deliveryMode: this.getMode(),
          error: 'Simulated email provider delivery failure (550 / timeout)',
        };
      }

      if (smtpTransport) {
        try {
          const info = await smtpTransport.sendMail({
            from: config.smtp.from,
            to: recipient,
            subject,
            text: body,
          });
          const accepted = Array.isArray(info.accepted) ? info.accepted.length > 0 : Boolean(info.messageId);
          if (!accepted) {
            return {
              ok: false,
              recipient,
              subject,
              body,
              deliveryMode: 'smtp',
              error: 'SMTP server did not confirm recipient acceptance',
            };
          }
          return {
            ok: true,
            recipient,
            subject,
            body,
            deliveryMode: 'smtp',
            messageId: info.messageId || `smtp-${crypto.randomUUID()}`,
            sentAt: formatIstIsoTimestamp(new Date()),
          };
        } catch (err) {
          return {
            ok: false,
            recipient,
            subject,
            body,
            deliveryMode: 'smtp',
            error: err instanceof Error ? err.message : String(err),
          };
        }
      }

      // Built-in simulator mode: awaits microtask boundary to model async provider roundtrip
      await Promise.resolve();
      return {
        ok: true,
        recipient,
        subject,
        body,
        deliveryMode: 'simulator',
        messageId: `sim-${crypto.randomUUID()}`,
        sentAt: formatIstIsoTimestamp(new Date()),
      };
    },
  };
}
