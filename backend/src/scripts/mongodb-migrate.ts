/**
 * CLI entrypoint for the Phase 9 MongoDB migration tool.
 *
 * Defaults strictly to `--dry-run` (offline validation, ID mapping, duplicate &
 * orphan analysis, zero target database writes, zero source JSON changes).
 * Live database execution is deliberately blocked in Phase 9 until staging
 * authorization (Phase 10) and controlled migration approval (Phase 11).
 */
import fs from 'node:fs';
import path from 'node:path';
import { dataDir as resolveDefaultDataDir } from '../services/localStorage.service.js';
import {
  formatMigrationReportMarkdown,
  runOfflineMigration,
  type OrphanPolicy,
} from '../mongodb/migration.service.js';

function argValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const executeRequested = args.includes('--execute');
  if (executeRequested) {
    console.error(
      'ERROR: Live MongoDB execution (`--execute`) is disabled in Phase 9. Staging/controlled cutover requires explicit Phase 10/11 authorization.'
    );
    process.exit(2);
  }

  const sourceDir = path.resolve(argValue(args, '--data-dir') || resolveDefaultDataDir());
  const batchSize = Number(argValue(args, '--batch-size') || 250);
  const orphanPolicy = (argValue(args, '--orphan-policy') || 'skip') as OrphanPolicy;
  const checkpointPath = argValue(args, '--checkpoint');
  const resume = args.includes('--resume');
  const reportOut = argValue(args, '--report-out');

  const report = await runOfflineMigration({
    dataDir: sourceDir,
    dryRun: true,
    batchSize,
    orphanPolicy,
    checkpointPath,
    resume,
  });

  const markdown = formatMigrationReportMarkdown(report);
  if (reportOut) {
    fs.mkdirSync(path.dirname(reportOut), { recursive: true });
    fs.writeFileSync(reportOut, markdown, 'utf8');
  }

  console.log(markdown);
  process.exit(0);
}

main().catch((err) => {
  console.error('Migration tool failed:', err);
  process.exit(1);
});
