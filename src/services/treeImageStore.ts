import { randomUUID } from "crypto";

type TreeImageEntry = {
  png: Buffer;
  expiresAt: number;
};

type TreeImageStoreOptions = {
  ttlMs?: number;
  now?: () => number;
  maxEntries?: number;
  maxBytes?: number;
};

const DEFAULT_TTL_MS = 15 * 60 * 1000;

export class TreeImageStore {
  private readonly entries = new Map<string, TreeImageEntry>();
  private readonly ttlMs: number;
  private readonly now: () => number;
  private readonly maxEntries: number;
  private readonly maxBytes: number;

  constructor(options: TreeImageStoreOptions = {}) {
    this.ttlMs = options.ttlMs || DEFAULT_TTL_MS;
    this.now = options.now || Date.now;
    this.maxEntries = options.maxEntries ?? Number.POSITIVE_INFINITY;
    this.maxBytes = options.maxBytes ?? Number.POSITIVE_INFINITY;
  }

  save(png: Buffer): string {
    if (png.length > this.maxBytes) throw new Error("Tree image exceeds size limit");
    this.removeExpired();
    while (this.entries.size >= this.maxEntries && this.entries.size > 0) {
      const oldest = this.entries.keys().next().value;
      if (!oldest) break;
      this.entries.delete(oldest);
    }
    const id = randomUUID();
    this.entries.set(id, { png: Buffer.from(png), expiresAt: this.now() + this.ttlMs });
    return id;
  }

  get(id: string): Buffer | null {
    const entry = this.entries.get(id);
    if (!entry) {
      return null;
    }

    if (entry.expiresAt <= this.now()) {
      this.entries.delete(id);
      return null;
    }

    return Buffer.from(entry.png);
  }

  private removeExpired(): void {
    const now = this.now();
    for (const [id, entry] of this.entries) {
      if (entry.expiresAt <= now) {
        this.entries.delete(id);
      }
    }
  }
}

export const treeImageStore = new TreeImageStore({ maxEntries: 100, maxBytes: 1_000_000 });
export const conditionTreeSvgStore = new TreeImageStore({ maxEntries: 100, maxBytes: 300_000 });
