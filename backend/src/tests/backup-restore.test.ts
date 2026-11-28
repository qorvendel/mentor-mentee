import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';
import {
  createBackup,
  restoreBackup,
  verifyBackup,
} from '../scripts/backup-restore.js';
import {
  acquireWriterLock,
  collection,
  getStorageHealth,
  reloadAll,
  releaseWriterLock,
} from '../services/localStorage.service.js';

/**
 * Backup/restore and storage-health regression coverage.
 * Every byte here lives under backend/.test-data/; live data/uploads are never
 * read, copied or modified.
 */
describe('JSON backup, restore and storage health', () => {
  it('backs up, verifies, dry-runs and restores an isolated store', async () => {
    const store = useTemporaryLocalStore('backup-restore');
    try {
      const backupsRoot = path.join(path.dirname(store.dataDir), 'backups');
      fs.writeFileSync(
        path.join(store.dataDir, 'users.json'),
        JSON.stringify([{ _id: 'a'.repeat(24), username: 'ada', role: 'STUDENT' }], null, 2)
      );
      fs.writeFileSync(
        path.join(store.dataDir, 'settings.json'),
        JSON.stringify([{ _id: 'b'.repeat(24), key: 'flag', value: 'DISABLED' }], null, 2)
      );
      const uploadDir = path.join(store.uploadsDir, 'documents');
      fs.mkdirSync(uploadDir, { recursive: true });
      const uploadFile = path.join(uploadDir, 'certificate.pdf');
      fs.writeFileSync(uploadFile, '%PDF-1.4\n%%EOF\n');

      const backup = createBackup({
        dataDir: store.dataDir,
        uploadsDir: store.uploadsDir,
        outputRoot: backupsRoot,
        label: 'test',
      });
      assert.strictEqual(backup.collectionCount, 2);
      assert.strictEqual(backup.uploadCount, 1);

      const verified = verifyBackup(backup.directory);
      assert.strictEqual(verified.checkedFiles, 3);
      assert.strictEqual(verified.uploadCount, 1);

      // Corrupt the live JSON copy, then prove a dry run changes nothing.
      fs.writeFileSync(
        path.join(store.dataDir, 'users.json'),
        JSON.stringify([{ _id: 'c'.repeat(24), username: 'changed' }], null, 2)
      );
      const dryRun = restoreBackup({
        backupDir: backup.directory,
        dataDir: store.dataDir,
        uploadsDir: store.uploadsDir,
        dryRun: true,
      });
      assert.strictEqual(dryRun.applied, false);
      assert.strictEqual(dryRun.restoredCollections, 0);
      assert.match(
        fs.readFileSync(path.join(store.dataDir, 'users.json'), 'utf8'),
        /changed/
      );

      // Real restore requires confirmation and takes a pre-restore backup.
      assert.throws(
        () => restoreBackup({ backupDir: backup.directory, dataDir: store.dataDir, uploadsDir: store.uploadsDir }),
        /--confirm/
      );
      const restored = restoreBackup({
        backupDir: backup.directory,
        dataDir: store.dataDir,
        uploadsDir: store.uploadsDir,
        confirm: true,
      });
      assert.strictEqual(restored.applied, true);
      assert.strictEqual(restored.restoredCollections, 2);
      assert.ok(restored.preBackup);
      assert.match(
        fs.readFileSync(path.join(store.dataDir, 'users.json'), 'utf8'),
        /ada/
      );
      // Existing uploads are preserved unless overwrite is explicitly requested.
      assert.strictEqual(restored.copiedUploads, 0);
      assert.strictEqual(fs.readFileSync(uploadFile, 'utf8'), '%PDF-1.4\n%%EOF\n');

      // Restore into an empty store copies the uploaded bytes too.
      const empty = useTemporaryLocalStore('backup-restore-empty');
      const freshRestore = restoreBackup({
        backupDir: backup.directory,
        dataDir: empty.dataDir,
        uploadsDir: empty.uploadsDir,
        confirm: true,
      });
      assert.strictEqual(freshRestore.copiedUploads, 1);
      assert.ok(
        fs.existsSync(path.join(empty.uploadsDir, 'documents', 'certificate.pdf')),
        'restored upload bytes must exist in the target store'
      );
      await empty.teardown();
    } finally {
      await store.teardown();
    }
  });

  it('refuses an unrecognised writer lock and reports corrupt JSON as unhealthy', async () => {
    const store = useTemporaryLocalStore('storage-health');
    try {
      const lockFile = path.join(store.dataDir, '.writer.lock');
      fs.writeFileSync(lockFile, 'not-a-pid');
      assert.throws(() => acquireWriterLock(store.dataDir), /unrecognised writer lock/i);
      fs.unlinkSync(lockFile);

      await reloadAll();
      const good = await collection('health_probe').all();
      assert.deepStrictEqual(good, []);
      assert.strictEqual(getStorageHealth().healthy, true);

      fs.writeFileSync(path.join(store.dataDir, 'health_probe.json'), '{not-json');
      await reloadAll();
      await assert.rejects(async () => collection('health_probe').all());
      const health = getStorageHealth();
      assert.strictEqual(health.healthy, false);
      assert.ok(health.issues.some((issue) => issue.includes('health_probe')));
    } finally {
      releaseWriterLock(store.dataDir);
      await reloadAll();
      await store.teardown();
    }
  });
});
