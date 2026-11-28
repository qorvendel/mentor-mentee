import fs from 'fs';
import os from 'os';
import path from 'path';

/**
 * Isolated scratch directory for one headless-browser render. Each concurrent
 * render gets its own directory; cleanup is unconditional and force-only on
 * that directory, so one request can never delete another's files.
 */
export function createPdfTempDir(root: string = os.tmpdir(), prefix = 'ksrce-pdf-'): string {
  return fs.mkdtempSync(path.join(root, prefix));
}

export async function withPdfTempDir<T>(
  work: (dir: string) => Promise<T>,
  opts: { root?: string; prefix?: string } = {}
): Promise<T> {
  const dir = createPdfTempDir(opts.root, opts.prefix);
  try {
    return await work(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
