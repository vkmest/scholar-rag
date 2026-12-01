/**
 * Client-side pacing for a "N units per rolling minute" quota.
 *
 * Gemini's free tier counts every embedded text as one request and allows
 * 100 per minute. Instead of firing requests and hitting 429 errors, we wait
 * until the next batch fits into the rolling 60-second window.
 */
export class RatePacer {
  private log: { t: number; n: number }[] = [];

  constructor(
    public perMinute: number,
    private readonly now: () => number = () => Date.now(),
  ) {}

  private prune() {
    const t = this.now();
    this.log = this.log.filter((e) => t - e.t < 60_000);
  }

  /** Milliseconds to wait before `n` more units fit into the window (0 = send now). */
  waitTime(n: number): number {
    this.prune();
    const need = Math.min(n, this.perMinute);
    let free = this.perMinute - this.log.reduce((sum, e) => sum + e.n, 0);
    if (free >= need) return 0;
    const t = this.now();
    for (const entry of this.log) {
      free += entry.n;
      if (free >= need) return Math.max(0, entry.t + 60_000 - t);
    }
    return 60_000;
  }

  /** Records that `n` units were just sent. */
  record(n: number) {
    this.log.push({ t: this.now(), n });
  }

  /** Treats the window as full for the next `ms` milliseconds (used after a 429). */
  block(ms: number) {
    this.log.push({ t: this.now() - 60_000 + ms, n: this.perMinute });
  }
}
