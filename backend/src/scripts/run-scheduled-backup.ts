/** Run one scheduled-style off-host backup immediately (operator verification). */
import {
  readBackupConfig,
  runScheduledBackup,
} from '../services/backup-scheduler.service.js';

async function main(): Promise<void> {
  const config = readBackupConfig();
  if (!config) {
    throw new Error('BACKUP_INTERVAL_MINUTES is not set; scheduled backups are disabled.');
  }
  const report = await runScheduledBackup(config);
  console.log(
    `One-off off-host backup completed: ${report.collectionCount} collections, ` +
      `${report.uploadCount} uploads, ${report.verifiedFiles} locally verified files, ` +
      `${report.upload.objects} off-host objects, ${report.upload.verifiedWithHead} HEAD-verified.`
  );
}

main().catch((err: any) => {
  console.error(`One-off off-host backup failed: ${err?.message || String(err)}`);
  process.exit(1);
});
