import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import {
  PdfConcurrencyLimiter,
  PDF_RETRY_AFTER_SECONDS,
  readPdfConcurrencyLimit,
} from '../modules/pdf/pdf-concurrency.js';
import { withPdfTempDir } from '../modules/pdf/pdf-temp.js';

/** PDF concurrency and scratch-directory cleanup coverage (no Chrome needed). */
describe('PDF reliability', () => {
  it('caps simultaneous renders and releases every slot exactly once', () => {
    const limiter = new PdfConcurrencyLimiter(2);
    assert.strictEqual(limiter.tryAcquire().acquired, true);
    assert.strictEqual(limiter.tryAcquire().acquired, true);
    const rejected = limiter.tryAcquire();
    assert.strictEqual(rejected.acquired, false);
    assert.strictEqual(rejected.retryAfterSeconds, PDF_RETRY_AFTER_SECONDS);
    assert.deepStrictEqual(limiter.snapshot(), { active: 2, limit: 2 });

    limiter.release();
    assert.strictEqual(limiter.tryAcquire().acquired, true);
    limiter.release();
    limiter.release();
    limiter.release(); // extra release must not create negative capacity
    assert.strictEqual(limiter.tryAcquire().acquired, true);
  });

  it('admits exactly the configured number from a simultaneous burst', () => {
    const limiter = new PdfConcurrencyLimiter(3);
    const results = Array.from({ length: 12 }, () => limiter.tryAcquire());
    assert.strictEqual(results.filter((r) => r.acquired).length, 3);
    assert.strictEqual(results.filter((r) => !r.acquired).length, 9);
    assert.ok(results.every((r) => r.retryAfterSeconds === PDF_RETRY_AFTER_SECONDS));
  });

  it('reads a positive limit from the environment and falls back safely', () => {
    assert.strictEqual(readPdfConcurrencyLimit({ PDF_MAX_CONCURRENT: '4' } as NodeJS.ProcessEnv), 4);
    assert.strictEqual(readPdfConcurrencyLimit({ PDF_MAX_CONCURRENT: '0' } as NodeJS.ProcessEnv), 2);
    assert.strictEqual(readPdfConcurrencyLimit({ PDF_MAX_CONCURRENT: 'abc' } as NodeJS.ProcessEnv), 2);
  });

  it('creates isolated temp directories and removes them on success and failure', async () => {
    const root = path.resolve(process.cwd(), '.test-data', 'pdf-temp-reliability');
    fs.mkdirSync(root, { recursive: true });
    for (const entry of fs.readdirSync(root)) fs.rmSync(path.join(root, entry), { recursive: true, force: true });

    const paths: string[] = [];
    await Promise.all(
      Array.from({ length: 5 }, async (_, index) =>
        withPdfTempDir(
          async (dir) => {
            paths.push(dir);
            fs.writeFileSync(path.join(dir, 'record-book.html'), `<h1>${index}</h1>`);
            if (index === 4) throw new Error('simulated render failure');
            return dir;
          },
          { root }
        ).catch(() => undefined)
      )
    );

    assert.strictEqual(new Set(paths).size, 5, 'each render must get its own scratch directory');
    assert.strictEqual(fs.readdirSync(root).length, 0, 'no scratch directory may survive a render');
  });
});
