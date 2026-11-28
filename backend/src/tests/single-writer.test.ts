import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';
import {
  acquireWriterLock,
  getStorageHealth,
  getWriterLockInfo,
  releaseWriterLock,
} from '../services/localStorage.service.js';

/**
 * Single-writer lock regression coverage. Everything lives under
 * backend/.test-data/; no live data directory or upload is read or written.
 */
describe('JSON single-writer lock', () => {
  it('refuses a second writer while the first heartbeat is fresh', () => {
    const store = useTemporaryLocalStore('single-writer');
    try {
      releaseWriterLock(store.dataDir);
      const lockFile = path.join(store.dataDir, '.writer.lock');
      fs.writeFileSync(
        lockFile,
        JSON.stringify({
          version: 2,
          token: 'other-instance-token',
          pid: 999_999,
          host: 'another-host',
          instanceId: 'render-instance-2',
          startedAt: new Date().toISOString(),
          heartbeatAt: Date.now(),
        }),
        { mode: 0o600 }
      );

      assert.throws(
        () => acquireWriterLock(store.dataDir),
        /Another live writer.*render-instance-2/
      );
      // The existing lock must be left untouched for its real owner.
      assert.match(fs.readFileSync(lockFile, 'utf8'), /other-instance-token/);
    } finally {
      releaseWriterLock(store.dataDir);
    }
  });

  it('takes over only an expired lock and reports the holder in health', () => {
    const store = useTemporaryLocalStore('single-writer-expired');
    try {
      releaseWriterLock(store.dataDir);
      const lockFile = path.join(store.dataDir, '.writer.lock');
      fs.writeFileSync(
        lockFile,
        JSON.stringify({
          version: 2,
          token: 'dead-instance-token',
          pid: 999_999,
          host: 'another-host',
          instanceId: 'render-instance-2',
          startedAt: new Date(Date.now() - 60_000).toISOString(),
          heartbeatAt: Date.now() - 60_000,
        }),
        { mode: 0o600 }
      );

      acquireWriterLock(store.dataDir);
      const info = getWriterLockInfo(store.dataDir);
      assert.strictEqual(info.held, true);
      assert.ok(info.instanceId?.startsWith('local-'));
      assert.strictEqual(getStorageHealth().writer?.held, true);

      releaseWriterLock(store.dataDir);
      assert.strictEqual(fs.existsSync(lockFile), false);
    } finally {
      releaseWriterLock(store.dataDir);
    }
  });

  it('refuses an unrecognised lock rather than overwriting it', () => {
    const store = useTemporaryLocalStore('single-writer-unknown');
    try {
      releaseWriterLock(store.dataDir);
      fs.writeFileSync(path.join(store.dataDir, '.writer.lock'), 'not-a-json-lock', {
        mode: 0o600,
      });
      assert.throws(() => acquireWriterLock(store.dataDir), /unrecognised writer lock/);
    } finally {
      releaseWriterLock(store.dataDir);
    }
  });
});
