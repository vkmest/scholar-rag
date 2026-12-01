import { describe, expect, it } from "vitest";
import { RatePacer } from "../src/services/ratePacer";

const clock = (start = 0) => {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
};

describe("RatePacer", () => {
  it("lets requests through until the per-minute budget is used", () => {
    const c = clock();
    const pacer = new RatePacer(100, c.now);
    expect(pacer.waitTime(40)).toBe(0);
    pacer.record(40);
    expect(pacer.waitTime(40)).toBe(0);
    pacer.record(40);
    expect(pacer.waitTime(40)).toBe(60_000); // only 20 left, must wait for the first batch to expire
  });

  it("waits only until enough earlier units leave the rolling window", () => {
    const c = clock();
    const pacer = new RatePacer(100, c.now);
    pacer.record(50);
    c.advance(20_000);
    pacer.record(50);
    c.advance(10_000);
    // First batch (t=0) expires at t=60s; now is t=30s.
    expect(pacer.waitTime(30)).toBe(30_000);
    c.advance(30_000);
    expect(pacer.waitTime(30)).toBe(0);
  });

  it("block() pauses everything for the given time (after a 429)", () => {
    const c = clock();
    const pacer = new RatePacer(100, c.now);
    pacer.block(42_000);
    expect(pacer.waitTime(1)).toBe(42_000);
    c.advance(42_000);
    expect(pacer.waitTime(20)).toBe(0);
  });

  it("never asks for more than one window when a batch exceeds the limit", () => {
    const pacer = new RatePacer(10, clock().now);
    expect(pacer.waitTime(50)).toBe(0);
  });
});
