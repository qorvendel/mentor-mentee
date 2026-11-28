import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';
import { verifyBackup } from '../scripts/backup-restore.js';

/**
 * Scheduled backup coverage. All snapshots and fake object storage live under
 * backend/.test-data/. No real endpoint, credential or live directory is used.
 */
describe('Scheduled off-host backups', () => {
  it('parses the schedule from variable names and fails closed when incomplete', async () => {
    const store = useTemporaryLocalStore('backup-config');
    try {
      const { readBackupConfig } = await import('../services/backup-scheduler.service.js');
      const base = {
        BACKUP_INTERVAL_MINUTES: '360',
        BACKUP_S3_ENDPOINT: 'https://s3.example.invalid',
        BACKUP_S3_BUCKET: 'test-bucket',
        BACKUP_S3_REGION: 'auto',
        BACKUP_S3_ACCESS_KEY_ID: 'name-only',
        BACKUP_S3_SECRET_ACCESS_KEY: 'name-only',
      } as NodeJS.ProcessEnv;

      assert.strictEqual(readBackupConfig({} as NodeJS.ProcessEnv), null);
      assert.throws(() => readBackupConfig({ ...base, BACKUP_S3_BUCKET: '' } as NodeJS.ProcessEnv), /BACKUP_S3_BUCKET/);
      assert.throws(
        () => readBackupConfig({ ...base, BACKUP_INTERVAL_MINUTES: '0' } as NodeJS.ProcessEnv),
        /BACKUP_INTERVAL_MINUTES/
      );
      const config = readBackupConfig(base);
      assert.ok(config);
      assert.strictEqual(config.intervalMinutes, 360);
      assert.strictEqual(config.localRetentionCount, 7);
      assert.strictEqual(config.prefix, 'mentor-mentee');
    } finally {
      await store.teardown();
    }
  });

  it('signs requests deterministically without embedding the secret in headers', async () => {
    const store = useTemporaryLocalStore('backup-signing');
    try {
      const { signS3Request } = await import('../services/backup-scheduler.service.js');
      const config = {
        intervalMinutes: 60,
        endpoint: 'https://s3.example.invalid',
        bucket: 'test-bucket',
        region: 'auto',
        accessKeyId: 'AKIDEXAMPLE',
        secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
        prefix: 'prod',
        localDir: store.dataDir,
        localRetentionCount: 7,
        maxObjectBytes: 1024,
      };
      const now = new Date('2026-11-27T10:11:12.000Z');
      const first = signS3Request({ method: 'PUT', url: 'https://s3.example.invalid/test-bucket/prod/a/b.json', config, now });
      const second = signS3Request({ method: 'PUT', url: 'https://s3.example.invalid/test-bucket/prod/a/b.json', config, now });
      assert.deepStrictEqual(first, second);
      assert.match(first.headers.authorization, /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/20261127\/auto\/s3\/aws4_request,/);
      assert.match(first.headers.authorization, /SignedHeaders=host;x-amz-content-sha256;x-amz-date/);
      assert.strictEqual(
        JSON.stringify(first.headers).includes(config.secretAccessKey),
        false,
        'secret value must never appear in a signed request'
      );
    } finally {
      await store.teardown();
    }
  });

  it('creates, verifies, uploads and HEAD-verifies an isolated snapshot', async () => {
    const store = useTemporaryLocalStore('backup-upload');
    try {
      fs.writeFileSync(
        path.join(store.dataDir, 'users.json'),
        JSON.stringify([{ _id: 'a'.repeat(24), username: 'ada' }], null, 2)
      );
      fs.writeFileSync(path.join(store.uploadsDir, 'certificate.txt'), 'certificate bytes');

      const module = await import('../services/backup-scheduler.service.js');
      const localDir = path.join(path.dirname(store.dataDir), 'scheduled-backups');
      const config = module.readBackupConfig({
        BACKUP_INTERVAL_MINUTES: '60',
        BACKUP_S3_ENDPOINT: 'https://s3.example.invalid',
        BACKUP_S3_BUCKET: 'test-bucket',
        BACKUP_S3_REGION: 'auto',
        BACKUP_S3_ACCESS_KEY_ID: 'AKIDEXAMPLE',
        BACKUP_S3_SECRET_ACCESS_KEY: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
        BACKUP_S3_PREFIX: 'prod',
        BACKUP_LOCAL_DIR: localDir,
      } as NodeJS.ProcessEnv);
      assert.ok(config);

      const requests: Array<{ method: string; url: string; headers: Record<string, string>; bodyLength: number }> = [];
      const lengths = new Map<string, number>();
      const fetchImpl = async (url: string, init: Record<string, any>) => {
        const method = String(init.method);
        const headers = (init.headers || {}) as Record<string, string>;
        const bodyLength = Buffer.isBuffer(init.body) ? init.body.length : 0;
        requests.push({ method, url, headers, bodyLength });
        if (method === 'PUT') lengths.set(url, bodyLength);
        return {
          ok: true,
          status: 200,
          headers: { get: (name: string) => (name.toLowerCase() === 'content-length' ? String(lengths.get(url) ?? 0) : null) },
          text: async () => '',
        };
      };

      const report = await module.runScheduledBackup(config, { fetchImpl });
      assert.strictEqual(report.collectionCount, 1);
      assert.strictEqual(report.uploadCount, 1);
      assert.ok(report.verifiedFiles >= 2);
      assert.strictEqual(requests.length, report.upload.objects * 2, 'each object is PUT then HEAD-verified');
      assert.strictEqual(report.upload.verifiedWithHead, report.upload.objects);
      assert.strictEqual(requests.filter((r) => r.method === 'PUT').length, report.upload.objects);
      assert.strictEqual(requests.filter((r) => r.method === 'HEAD').length, report.upload.objects);
      assert.ok(
        requests.filter((r) => r.method === 'PUT').at(-1)?.url.includes('manifest.json'),
        'manifest must be uploaded last so the snapshot is complete before discovery'
      );
      assert.ok(requests.every((r) => r.headers.authorization?.startsWith('AWS4-HMAC-SHA256')));
      assert.ok(requests.filter((r) => r.method === 'PUT').every((r) => r.headers['x-amz-checksum-sha256']));
      assert.strictEqual(verifyBackup(report.backupDir).checkedFiles, report.verifiedFiles);
    } finally {
      await store.teardown();
    }
  });

  it('prunes only old local snapshots while leaving the data directory intact', async () => {
    const store = useTemporaryLocalStore('backup-retention');
    try {
      const { pruneLocalBackups } = await import('../services/backup-scheduler.service.js');
      const backupRoot = path.join(path.dirname(store.dataDir), 'retention-backups');
      fs.mkdirSync(backupRoot, { recursive: true });
      const now = Date.now();
      const names = ['old', 'middle', 'new'];
      for (const [index, name] of names.entries()) {
        const dir = path.join(backupRoot, name);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'manifest.json'), '{}');
        const at = now - (3 - index) * 60_000;
        fs.utimesSync(dir, new Date(at), new Date(at));
      }
      fs.writeFileSync(path.join(store.dataDir, 'users.json'), '[]');

      const removed = pruneLocalBackups(backupRoot, 2, now);
      assert.deepStrictEqual(removed, ['old']);
      assert.strictEqual(fs.existsSync(path.join(backupRoot, 'middle', 'manifest.json')), true);
      assert.strictEqual(fs.existsSync(path.join(backupRoot, 'new', 'manifest.json')), true);
      assert.strictEqual(fs.readFileSync(path.join(store.dataDir, 'users.json'), 'utf8'), '[]');
    } finally {
      await store.teardown();
    }
  });

  it('pauses new writes while a snapshot is being taken', async () => {
    const store = useTemporaryLocalStore('backup-barrier');
    try {
      const { collection, withPausedWrites } = await import('../services/localStorage.service.js');
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let snapshotDone = false;
      const snapshot = withPausedWrites(async () => {
        await gate;
        snapshotDone = true;
        return 'snapshot';
      });

      let writeDone = false;
      const write = collection('users')
        .insert({ _id: 'b'.repeat(24), username: 'grace' })
        .then(() => {
          writeDone = true;
        });

      await new Promise((resolve) => setImmediate(resolve));
      assert.strictEqual(snapshotDone, false);
      assert.strictEqual(writeDone, false, 'a write scheduled during a backup must wait');

      release();
      assert.strictEqual(await snapshot, 'snapshot');
      await write;
      assert.strictEqual(writeDone, true);
    } finally {
      await store.teardown();
    }
  });
});
