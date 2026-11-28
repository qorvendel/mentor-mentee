/**
 * Isolated, in-process storage benchmark.
 *
 * Seeds a throwaway JSON store under backend/.test-data/ and measures the hot
 * paths of the temporary local file store. It never imports or reads live
 * backend/data. Results are indicative, not a production load test.
 */
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

function p95(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;
}

async function timed<T>(fn: () => Promise<T> | T): Promise<{ ms: number; value: T }> {
  const start = performance.now();
  const value = await fn();
  return { ms: performance.now() - start, value };
}

async function main(): Promise<void> {
  const store = useTemporaryLocalStore('storage-bench');
  try {
    const { collection, drainWrites } = await import('../services/localStorage.service.js');
    const records = collection('bench_records');

    const seed = Array.from({ length: 500 }, (_, i) => ({
      registerNumber: `BENCH${String(i).padStart(4, '0')}`,
      fullName: `Bench Student ${i}`,
      marks: i % 100,
    }));
    await records.insertMany(seed);

    const reads: number[] = [];
    for (let i = 0; i < 50; i++) reads.push((await timed(() => records.all())).ms);

    const writes: number[] = [];
    for (let i = 0; i < 50; i++) {
      writes.push((await timed(() => records.insert({ registerNumber: `EXTRA${i}`, marks: i }))).ms);
    }

    const updates: number[] = [];
    for (let i = 0; i < 10; i++) {
      updates.push(
        (
          await timed(() =>
            records.updateMatching(
              (r: any) => String(r.registerNumber).startsWith('BENCH'),
              (r: any) => ({ marks: (Number(r.marks) + 1) % 100 })
            )
          )
        ).ms
      );
    }
    await drainWrites();

    const bytes = (await import('node:fs')).statSync(
      (await import('../services/localStorage.service.js')).collectionFile('bench_records')
    ).size;

    console.log(
      JSON.stringify(
        {
          records: 550,
          collectionBytes: bytes,
          readP95Ms: Number(p95(reads).toFixed(2)),
          singleInsertP95Ms: Number(p95(writes).toFixed(2)),
          updateMatchingP95Ms: Number(p95(updates).toFixed(2)),
          note: 'isolated JSON store; single inserts rewrite the whole collection',
        },
        null,
        2
      )
    );
  } finally {
    await store.teardown();
  }
}

main().catch((err: any) => {
  console.error(`[storage-bench] ${err?.message || err}`);
  process.exit(1);
});
