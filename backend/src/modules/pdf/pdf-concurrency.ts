/**
 * Concurrency gate for PDF dossier renders.
 *
 * Each render spawns a headless browser and decodes embedded evidence, so an
 * unbounded number of simultaneous downloads can exhaust memory and stall the
 * JSON writer's event loop. The gate is deliberately isolated from the renderer
 * so its acquire/release behaviour can be tested without Chrome.
 */
export interface PdfSlot {
  acquired: boolean;
  active: number;
  limit: number;
  retryAfterSeconds: number;
}

export const PDF_RETRY_AFTER_SECONDS = 5;

export function readPdfConcurrencyLimit(env: NodeJS.ProcessEnv = process.env): number {
  const value = Number(env.PDF_MAX_CONCURRENT);
  return Number.isSafeInteger(value) && value > 0 ? value : 2;
}

export class PdfConcurrencyLimiter {
  private active = 0;
  readonly limit: number;

  constructor(limit: number) {
    if (!Number.isSafeInteger(limit) || limit <= 0) {
      throw new Error('PDF_MAX_CONCURRENT must be a positive integer.');
    }
    this.limit = limit;
  }

  tryAcquire(): PdfSlot {
    if (this.active >= this.limit) {
      return {
        acquired: false,
        active: this.active,
        limit: this.limit,
        retryAfterSeconds: PDF_RETRY_AFTER_SECONDS,
      };
    }
    this.active++;
    return {
      acquired: true,
      active: this.active,
      limit: this.limit,
      retryAfterSeconds: PDF_RETRY_AFTER_SECONDS,
    };
  }

  release(): void {
    if (this.active > 0) this.active--;
  }

  snapshot(): Pick<PdfSlot, 'active' | 'limit'> {
    return { active: this.active, limit: this.limit };
  }
}
