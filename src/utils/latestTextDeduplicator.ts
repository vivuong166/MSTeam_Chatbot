export class LatestTextDeduplicator {
  private readonly seen = new Map<string, number>();

  constructor(
    private readonly ttlMs = 10 * 60 * 1000,
    private readonly maxEntries = 500,
    private readonly now: () => number = Date.now
  ) {}

  isDuplicate(key: string): boolean {
    const now = this.now();
    this.removeExpired(now);
    if (this.seen.has(key)) {
      return true;
    }

    this.seen.set(key, now);
    this.trimToLimit();
    return false;
  }

  private removeExpired(now: number): void {
    for (const [key, createdAt] of this.seen) {
      if (now - createdAt > this.ttlMs) {
        this.seen.delete(key);
      }
    }
  }

  private trimToLimit(): void {
    while (this.seen.size > this.maxEntries) {
      const oldestKey = this.seen.keys().next().value;
      if (!oldestKey) {
        return;
      }
      this.seen.delete(oldestKey);
    }
  }
}
