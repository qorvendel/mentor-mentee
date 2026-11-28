import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';
import {
  collection,
  getStorageHealth,
  probeStorageWritable,
  reloadAll,
} from '../services/localStorage.service.js';

/**
 * Simulated ENOSPC / EROFS coverage against an isolated JSON store. No live
 * directory is used and no real disk is filled or remounted.
 */
describe('Storage reliability under write failures', () => {
  it('does not corrupt the canonical JSON when a full-disk write fails', async () => {
    const store = useTemporaryLocalStore('storage-full-disk');
    try {
      await collection('users').insert({ _id: 'a'.repeat(24), username: 'before' });
      const canonical = path.join(store.dataDir, 'users.json');
      const before = fs.readFileSync(canonical, 'utf8');

      const originalWriteSync = fs.writeSync;
      let failNextWrite = false;
      (fs as any).writeSync = function (fd: number, ...args: any[]) {
        if (failNextWrite) {
          failNextWrite = false;
          const err: any = new Error('No space left on device (simulated ENOSPC)');
          err.code = 'ENOSPC';
          throw err;
        }
        return (originalWriteSync as any).call(this, fd, ...args);
      };
      try {
        failNextWrite = true;
        await assert.rejects(
          () => collection('users').insert({ _id: 'b'.repeat(24), username: 'after' }),
          /failed to persist/
        );
      } finally {
        (fs as any).writeSync = originalWriteSync;
      }

      assert.strictEqual(fs.readFileSync(canonical, 'utf8'), before, 'canonical file must be byte-identical');
      assert.strictEqual(
        fs.readdirSync(store.dataDir).filter((name) => name.endsWith('.tmp')).length,
        0,
        'failed temp files must be removed'
      );
      assert.strictEqual(getStorageHealth().healthy, false, 'health must report the failed write');

      await reloadAll();
      const records = await collection('users').all();
      assert.strictEqual(records.length, 1);
      assert.strictEqual(records[0].username, 'before');
    } finally {
      await store.teardown();
    }
  });

  it('reports a read-only volume through the active writability probe', async () => {
    const store = useTemporaryLocalStore('storage-read-only');
    try {
      const originalOpenSync = fs.openSync;
      (fs as any).openSync = function (target: fs.PathLike | number, ...args: any[]) {
        if (String(target).includes('.health-probe-')) {
          const err: any = new Error('Read-only file system (simulated EROFS)');
          err.code = 'EROFS';
          throw err;
        }
        return (originalOpenSync as any).call(this, target, ...args);
      };
      let issue: string | null;
      try {
        issue = probeStorageWritable(store.dataDir);
      } finally {
        (fs as any).openSync = originalOpenSync;
      }
      assert.match(String(issue), /EROFS/);
      assert.strictEqual(probeStorageWritable(store.dataDir), null, 'probe recovers when writes succeed again');
    } finally {
      await store.teardown();
    }
  });
});
