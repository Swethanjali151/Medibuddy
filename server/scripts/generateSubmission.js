import fs from 'node:fs';
import path from 'node:path';
import { getRuntimeConfig } from '../config.js';
import { createDatabase } from '../db.js';
import { createEmailService } from '../emailService.js';
import { buildSanitizedN8nWorkflowJson, buildWorkbookBuffer } from '../exportService.js';
import { processWebhookRequest } from '../routerEngine.js';
import { SAMPLE_CALL_OUTCOMES } from '../sampleData.js';
import {
  buildCaseStudy1Markdown,
  buildImplementationNoteMarkdown,
  buildSubmissionChecklistMarkdown,
} from '../submissionDocs.js';

/**
 * Generates clean, ready-to-submit files inside ./submission/ using synthetic sample data
 * in an isolated in-memory database (never writes secrets or real credentials).
 */
async function main() {
  const outDir = path.resolve(process.cwd(), 'submission');
  fs.mkdirSync(outDir, { recursive: true });

  const db = createDatabase(':memory:');
  const syntheticConfig = {
    ...getRuntimeConfig(),
    webhookSecret: 'ephemeral-submission-generator-secret',
    emailMode: 'simulator',
    testRecipientEmail: 'synthetic-test@example.com',
  };
  const emailService = createEmailService(syntheticConfig);

  // Execute all 12 sample responses concurrently to populate synthetic workbook
  await Promise.all(
    SAMPLE_CALL_OUTCOMES.map((item) =>
      processWebhookRequest({
        headers: { 'x-webhook-secret': syntheticConfig.webhookSecret },
        body: item.payload,
        config: syntheticConfig,
        db,
        emailService,
      }),
    ),
  );

  const state = db.getState();
  const workbookBuffer = await buildWorkbookBuffer(state);
  const n8nJson = buildSanitizedN8nWorkflowJson();

  fs.writeFileSync(
    path.join(outDir, 'medibuddy-voice-ai-routing.n8n.json'),
    JSON.stringify(n8nJson, null, 2),
    'utf8',
  );
  fs.writeFileSync(path.join(outDir, 'implementation-note.md'), buildImplementationNoteMarkdown(), 'utf8');
  fs.writeFileSync(path.join(outDir, 'case-study-1-control-tower.md'), buildCaseStudy1Markdown(), 'utf8');
  fs.writeFileSync(path.join(outDir, 'SUBMISSION_CHECKLIST.md'), buildSubmissionChecklistMarkdown(), 'utf8');
  fs.writeFileSync(path.join(outDir, 'sample-google-sheet.xlsx'), workbookBuffer);

  db.close();
  console.log(
    `[Submission] Generated 5 artifacts in ${outDir} (FCR=${state.stats.fcrCount}, NonFCR=${state.stats.nonFcrCount}, Sent=${state.stats.emailsSent}, Suppressed=${state.stats.duplicatesSuppressed})`,
  );
}

main().catch((err) => {
  console.error('[Submission] Failed:', err);
  process.exit(1);
});
