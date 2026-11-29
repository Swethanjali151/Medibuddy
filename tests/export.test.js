import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { getRuntimeConfig } from '../server/config.js';
import { createDatabase } from '../server/db.js';
import { createEmailService } from '../server/emailService.js';
import {
  buildCsvString,
  buildSanitizedN8nWorkflowJson,
  buildWorkbookBuffer,
} from '../server/exportService.js';
import { processWebhookRequest } from '../server/routerEngine.js';

test('XLSX export builds FCR_Requests & Non_FCR_Requests with exact headers and preserves leading-zero customer_number as text', async () => {
  const config = getRuntimeConfig({ NODE_ENV: 'test' });
  const db = createDatabase(':memory:');
  const emailService = createEmailService(config);

  try {
    await processWebhookRequest({
      headers: { 'x-webhook-secret': config.webhookSecret },
      body: {
        customer_number: '00123456',
        issue: 'APPOINTMENT_STATUS',
        timestamp: '2026-10-24T09:00:00+05:30',
        service: 'IN_CLINIC_CONSULTATION',
      },
      config,
      db,
      emailService,
    });

    await processWebhookRequest({
      headers: { 'x-webhook-secret': config.webhookSecret },
      body: {
        customer_number: '00998877',
        issue: 'HUMAN_AGENT_REQUEST',
        timestamp: '2026-10-25T10:00:00+05:30',
        service: 'ONLINE_CONSULTATION',
      },
      config,
      db,
      emailService,
    });

    const state = db.getState();
    const buffer = await buildWorkbookBuffer(state);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);

    const fcrSheet = wb.getWorksheet('FCR_Requests');
    const nonFcrSheet = wb.getWorksheet('Non_FCR_Requests');
    assert.ok(fcrSheet, 'FCR_Requests worksheet must exist');
    assert.ok(nonFcrSheet, 'Non_FCR_Requests worksheet must exist');

    assert.deepEqual(fcrSheet.getRow(1).values.slice(1), [
      'Customer Number',
      'Issue',
      'Timestamp',
      'Service',
      'Day (IST)',
    ]);
    assert.equal(fcrSheet.getRow(2).getCell(1).value, '00123456');
    assert.equal(fcrSheet.getRow(2).getCell(1).numFmt, '@');

    assert.deepEqual(nonFcrSheet.getRow(1).values.slice(1), [
      'Customer Number',
      'Issue',
      'Timestamp',
      'Service',
      'Day (IST)',
      'Email Status',
      'Email Sent At',
    ]);
    assert.equal(nonFcrSheet.getRow(2).getCell(1).value, '00998877');
    assert.equal(nonFcrSheet.getRow(2).getCell(6).value, 'SENT');

    const csvFcr = buildCsvString(state, 'fcr');
    assert.ok(csvFcr.includes('"Customer Number","Issue","Timestamp","Service","Day (IST)"'));
    assert.ok(csvFcr.includes('"00123456"'));

    const csvNonFcr = buildCsvString(state, 'non-fcr');
    assert.ok(csvNonFcr.includes('"Email Status","Email Sent At"'));
    assert.ok(csvNonFcr.includes('"00998877"'));
  } finally {
    db.close();
  }
});

test('Sanitized n8n workflow JSON has valid wiring, Asia/Kolkata timezone, and zero leaked secrets', () => {
  const wf = buildSanitizedN8nWorkflowJson();
  const serialized = JSON.stringify(wf);

  assert.equal(wf.settings.timezone, 'Asia/Kolkata');
  assert.ok(Array.isArray(wf.nodes) && wf.nodes.length >= 10);

  // Confirm no leaked credentials/secrets/real emails
  assert.equal(serialized.includes('medibuddy-local-dev-secret'), false);
  assert.equal(serialized.includes('swethagisfy@gmail.com'), false);
  assert.equal(serialized.includes('SMTP_PASS'), false);

  // Confirm all connection targets reference valid node names
  const nodeNames = new Set(wf.nodes.map((n) => n.name));
  for (const [source, outputs] of Object.entries(wf.connections)) {
    assert.ok(nodeNames.has(source), `Source node ${source} missing`);
    for (const branch of outputs.main) {
      for (const edge of branch) {
        assert.ok(nodeNames.has(edge.node), `Target node ${edge.node} missing`);
      }
    }
  }

  // Confirm Gmail runs before Verify Provider Confirmation -> Append Non_FCR_Requests
  const gmailIdx = wf.connections['Should Send Email?'].main[0][0].node;
  assert.equal(gmailIdx, 'Send Non-FCR Email (Gmail)');
  const afterGmail = wf.connections['Send Non-FCR Email (Gmail)'].main[0][0].node;
  assert.equal(afterGmail, 'Verify Provider Confirmation');
  const afterVerify = wf.connections['Verify Provider Confirmation'].main[0][0].node;
  assert.equal(afterVerify, 'Append Non_FCR_Requests (Sheets)');
});
