import { describe, expect, it } from "vitest";
import {
  DETECT_CONSECUTIVE,
  FLIP_COOLDOWN_MS,
  PowerScaleDetector,
  type PowerSample,
} from "../src/inverter/powerScale.js";

/** Decoded at x1 on 10x firmware: PV right, AC sinks 10x too small. */
const buggy: PowerSample = { pvW: 7600, loadW: 50, battW: 700, gridW: -10, genW: 0 };
/** Correctly decoded reading: PV balances into load + charge + export. */
const healthy: PowerSample = { pvW: 7600, loadW: 500, battW: 7000, gridW: -100, genW: 0 };
/** Decoded at x10 on normal firmware: AC sinks 10x too large. */
const overScaled: PowerSample = { pvW: 7600, loadW: 5000, battW: 70000, gridW: -1000, genW: 0 };

describe("PowerScaleDetector", () => {
  it("flips to x10 after the required consecutive in-band samples", () => {
    const d = new PowerScaleDetector();
    for (let i = 1; i < DETECT_CONSECUTIVE; i++) {
      expect(d.sample(buggy, 1, i * 5000)).toBeNull();
    }
    expect(d.sample(buggy, 1, DETECT_CONSECUTIVE * 5000)).toBe(10);
  });

  it("an out-of-band sample resets the streak", () => {
    const d = new PowerScaleDetector();
    let t = 0;
    for (let i = 0; i < DETECT_CONSECUTIVE - 1; i++) d.sample(buggy, 1, (t += 5000));
    // One balanced reading wipes the accumulated evidence...
    expect(d.sample(healthy, 1, (t += 5000))).toBeNull();
    // ...so a full streak is needed again.
    for (let i = 1; i < DETECT_CONSECUTIVE; i++) {
      expect(d.sample(buggy, 1, (t += 5000))).toBeNull();
    }
    expect(d.sample(buggy, 1, (t += 5000))).toBe(10);
  });

  it("balanced readings never vote", () => {
    const d = new PowerScaleDetector();
    for (let i = 1; i <= 100; i++) expect(d.sample(healthy, 1, i * 5000)).toBeNull();
  });

  it("low PV and night readings never vote", () => {
    const d = new PowerScaleDetector();
    for (let i = 1; i <= 100; i++) {
      expect(d.sample({ ...buggy, pvW: 800 }, 1, i * 5000)).toBeNull();
      expect(d.sample({ pvW: 0, loadW: 45, battW: -45, gridW: 0, genW: 0 }, 1, i * 5000)).toBeNull();
    }
  });

  it("erratic CT ratios outside the band never vote", () => {
    // A broken CT reading ~1/3 of the true load: ratio ~3, not ~10.
    const halfBroken: PowerSample = { pvW: 7600, loadW: 2500, battW: 0, gridW: 0, genW: 0 };
    const d = new PowerScaleDetector();
    for (let i = 1; i <= 100; i++) expect(d.sample(halfBroken, 1, i * 5000)).toBeNull();
  });

  it("stays quiet when non-PV sources dominate (balance says nothing)", () => {
    // Grid-import-heavy: load fed mostly from the grid, PV small vs. sinks.
    const importing: PowerSample = { pvW: 1200, loadW: 120, battW: 0, gridW: 1000, genW: 0 };
    const d = new PowerScaleDetector();
    for (let i = 1; i <= 100; i++) expect(d.sample(importing, 1, i * 5000)).toBeNull();
  });

  it("flips back from a wrong x10 (over-scaled readings)", () => {
    const d = new PowerScaleDetector();
    let flip: 1 | 10 | null = null;
    for (let i = 1; i <= DETECT_CONSECUTIVE && flip === null; i++) {
      flip = d.sample(overScaled, 10, i * 5000);
    }
    expect(flip).toBe(1);
  });

  it("allows at most one flip per hour", () => {
    const d = new PowerScaleDetector();
    let t = 0;
    let flip: 1 | 10 | null = null;
    for (let i = 0; i < DETECT_CONSECUTIVE && flip === null; i++) {
      flip = d.sample(buggy, 1, (t += 5000));
    }
    expect(flip).toBe(10);
    // Contradicting evidence right after the flip is held back for an hour.
    for (let i = 0; i < DETECT_CONSECUTIVE * 2; i++) {
      expect(d.sample(overScaled, 10, (t += 5000))).toBeNull();
    }
    // Once the cooldown has passed, the accumulated evidence may flip back.
    t += FLIP_COOLDOWN_MS;
    expect(d.sample(overScaled, 10, (t += 5000))).toBe(1);
  });
});
