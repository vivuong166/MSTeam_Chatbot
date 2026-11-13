import { randomUUID } from "crypto";

type SvgTreeEntry = {
  svg: string;
  expiresAt: number;
};

type SvgTreeStoreOptions = {
  ttlMs?: number;
  now?: () => number;
};

const DEFAULT_TTL_MS = 15 * 60 * 1000;

export class SvgTreeStore {
  private readonly entries = new Map<string, SvgTreeEntry>();
  private readonly ttlMs: number;
  private readonly now: () => number;

  constructor(options: SvgTreeStoreOptions = {}) {
    this.ttlMs = options.ttlMs || DEFAULT_TTL_MS;
    this.now = options.now || Date.now;
  }

  save(svg: string): string {
    this.removeExpired();
    const id = randomUUID();
    this.entries.set(id, { svg, expiresAt: this.now() + this.ttlMs });
    return id;
  }

  get(id: string): string | null {
    const entry = this.entries.get(id);
    if (!entry) {
      return null;
    }

    if (entry.expiresAt <= this.now()) {
      this.entries.delete(id);
      return null;
    }

    return entry.svg;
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

export const svgTreeStore = new SvgTreeStore();
