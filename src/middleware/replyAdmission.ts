import { AppError } from "../utils/appError";

/** Bounds local test traffic. Caller-supplied user keys are not authenticated identities. */
export class ReplyAdmission {
  private readonly arrivals = new Map<string, number[]>();
  private globalArrivals: number[] = [];
  private readonly active = new Map<string, number>();
  private globalActive = 0;

  constructor(private readonly now: () => number = Date.now,
    private readonly limits = { perKeyPerMinute: 20, globalPerMinute: 120, perKeyConcurrent: 2, globalConcurrent: 8 }) {}

  enter(key: string): () => void {
    const now = this.now();
    const cutoff = now - 60_000;
    this.globalArrivals = this.globalArrivals.filter(time => time > cutoff);
    for (const [stored, arrivals] of this.arrivals) {
      const fresh = arrivals.filter(time => time > cutoff);
      if (fresh.length) this.arrivals.set(stored, fresh);
      else this.arrivals.delete(stored);
    }
    const keyArrivals = this.arrivals.get(key) || [];
    if (this.globalActive >= this.limits.globalConcurrent || (this.active.get(key) || 0) >= this.limits.perKeyConcurrent ||
        this.globalArrivals.length >= this.limits.globalPerMinute || keyArrivals.length >= this.limits.perKeyPerMinute)
      throw new AppError(429, "LOCAL_RATE_LIMIT", "Quá nhiều yêu cầu thử nghiệm. Bạn chờ một chút rồi gửi lại nhé.");
    keyArrivals.push(now);
    this.arrivals.set(key, keyArrivals);
    this.globalArrivals.push(now);
    this.active.set(key, (this.active.get(key) || 0) + 1);
    this.globalActive++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const count = (this.active.get(key) || 1) - 1;
      if (count) this.active.set(key, count);
      else this.active.delete(key);
      this.globalActive--;
    };
  }
}

export const replyAdmission = new ReplyAdmission();
