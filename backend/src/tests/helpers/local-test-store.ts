/**
 * TEMPORARY LOCAL FILE STORAGE -- TEST HARNESS
 * ============================================================================
 * The local JSON store needs no server, only an empty directory to write into:
 * pick a scratch directory, export `DATA_DIR` and `UPLOADS_DIR`, wipe them, and
 * the app under test boots against real files.
 *
 * Each suite calls this helper as its first statement so its writes stay in
 * `.test-data/` and never touch the live `backend/data/` or uploads directory.
 */
import path from 'node:path';
import fs from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const SCRATCH_ROOT = process.env.TEST_SCRATCH_DIR || path.resolve(process.cwd(), '.test-data');

export interface LocalTestStore {
  dataDir: string;
  uploadsDir: string;
  /** Close the store and delete the scratch directories. */
  teardown(): Promise<void>;
}

/**
 * Point the local store and the upload writer at empty scratch directories.
 *
 * `UPLOADS_DIR` matters as much as `DATA_DIR`: the full-stack suites really do
 * upload PDFs and generated Student Details Forms, and without this they landed
 * in the live `backend/storage/uploads/`, growing it on every run.
 *
 * @param name  sub-directory name, e.g. `'runtime-verify'`
 */
export function useTemporaryLocalStore(name: string): LocalTestStore {
  const dataDir = path.join(SCRATCH_ROOT, name, 'data');
  const uploadsDir = path.join(SCRATCH_ROOT, name, 'uploads');

  for (const dir of [dataDir, uploadsDir]) {
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    fs.mkdirSync(dir, { recursive: true });
  }

  process.env.DATA_DIR = dataDir;
  process.env.UPLOADS_DIR = uploadsDir;

  return {
    dataDir,
    uploadsDir,
    async teardown() {
      const { disconnectDB } = await import('../../config/database.js');
      await disconnectDB();

      const target = path.join(SCRATCH_ROOT, name);
      const retries = process.platform === 'win32' ? 10 : 2;
      for (let attempt = 0; attempt < retries; attempt++) {
        try {
          fs.rmSync(target, { recursive: true, force: true, maxRetries: 0 });
          return;
        } catch (err: any) {
          const code = err?.code;
          const retryable = code === 'EPERM' || code === 'EBUSY' || code === 'ENOTEMPTY';
          if (!retryable || attempt === retries - 1) {
            console.warn(`[test-store] teardown could not remove ${target}: ${err?.message || err}`);
            return;
          }
          await delay(150 * (attempt + 1));
        }
      }
    },
  };
}