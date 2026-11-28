import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

/**
 * Render Free has no persistent disk. These tests prove that JSON data and
 * uploads resolve to writable TMPDIR subdirectories when a stale disk path is
 * supplied, and that no /mnt/data path remains in the upload root list.
 */
describe('Writable temporary storage paths', () => {
  it('uses a TMPDIR subdirectory when DATA_DIR cannot be created', async () => {
    const store = useTemporaryLocalStore('storage-paths-data');
    const originalDataDir = process.env.DATA_DIR;
    const originalTmpDir = process.env.TMPDIR;
    try {
      const blocker = path.join(store.dataDir, 'not-a-directory');
      fs.writeFileSync(blocker, 'x');
      process.env.TMPDIR = store.dataDir;
      process.env.DATA_DIR = path.join(blocker, 'data');

      const { dataDir } = await import('../services/localStorage.service.js');
      const resolved = dataDir();

      assert.ok(
        resolved.startsWith(path.resolve(store.dataDir) + path.sep),
        `expected "${resolved}" inside "${store.dataDir}"`
      );
      assert.strictEqual(path.basename(resolved), 'ksrce-mentor-data');
      assert.ok(fs.statSync(resolved).isDirectory());

      const probe = path.join(resolved, '.probe');
      fs.writeFileSync(probe, 'ok');
      fs.unlinkSync(probe);
    } finally {
      restoreEnv('DATA_DIR', originalDataDir);
      restoreEnv('TMPDIR', originalTmpDir);
      await store.teardown();
    }
  });

  it('upload roots contain a TMPDIR subdirectory and no disk mount', async () => {
    const store = useTemporaryLocalStore('storage-paths-uploads');
    const originalTmpDir = process.env.TMPDIR;
    try {
      process.env.TMPDIR = store.uploadsDir;

      const { UPLOAD_ROOTS, UPLOADS_BASE } = await import('../config/storage.js');
      const expectedTmpRoot = path.resolve(
        path.join(store.uploadsDir, 'ksrce-mentor-uploads')
      );

      assert.ok(
        UPLOAD_ROOTS.some((root) => root === expectedTmpRoot),
        `missing TMPDIR upload root "${expectedTmpRoot}": ${UPLOAD_ROOTS.join(', ')}`
      );
      assert.ok(
        !UPLOAD_ROOTS.some((root) => root.replace(/\\/g, '/').includes('/mnt/data')),
        `unexpected /mnt/data upload root: ${UPLOAD_ROOTS.join(', ')}`
      );
      assert.ok(fs.statSync(UPLOADS_BASE).isDirectory());
    } finally {
      restoreEnv('TMPDIR', originalTmpDir);
      await store.teardown();
    }
  });
});
