/**
 * Detector for the "10x too small" firmware: some newer Deye control boards
 * report AC-side powers (grid, load, generator) in 10 W units and battery
 * current in 0.1 A units, while PV power and all voltages keep their usual
 * scales (see ha-solarman #298 / #1072). Whether a given inverter does this
 * depends on its firmware version, so it can't be keyed off the device type.
 *
 * The fingerprint: PV power is always decoded correctly, and on a hybrid
 * the PV must flow into battery + load + grid. With the bug, the decoded
 * sinks sum to ~PV/10; with correct units they balance within losses. A
 * broken or missing CT gives erratic ratios, not a stable 10, so requiring
 * the ratio to sit in a tight band for many consecutive samples avoids
 * false positives — and mixed-scale firmware (if any) never matches and is
 * left untouched.
 */

/** Consecutive in-band samples required before flipping the scale. */
export const DETECT_CONSECUTIVE = 30;
/** Minimum time between two flips (self-correction can't oscillate). */
export const FLIP_COOLDOWN_MS = 3_600_000;

/** The fields of a decoded live reading the detector looks at. */
export interface PowerSample {
  pvW: number;
  loadW: number;
  /** Positive = charging. */
  battW: number;
  /** Positive = importing. */
  gridW: number;
  genW: number;
}

export class PowerScaleDetector {
  private votes = 0;
  private voteTarget: 1 | 10 | null = null;
  /** -Infinity: the very first flip needs no cooldown. */
  private lastFlipAt = -Infinity;

  /**
   * Feed one decoded reading (decoded with `current` as the scale).
   * Returns the new scale when enough evidence accumulated, else null.
   */
  sample(r: PowerSample, current: 1 | 10, now = Date.now()): 1 | 10 | null {
    // Where the PV power ends up, as decoded (same scale on every term).
    const sinks = r.loadW + Math.max(0, r.battW) + Math.max(0, -r.gridW);
    // Non-PV sources: when these are significant the balance says nothing.
    const sources = Math.max(0, -r.battW) + Math.max(0, r.gridW) + r.genW;
    const valid = r.pvW >= 1000 && sinks >= 300 && sources <= sinks * 0.5;
    if (!valid) {
      this.reset();
      return null;
    }

    const ratio = r.pvW / sinks;
    let target: 1 | 10 | null = null;
    if (current === 1 && ratio >= 7 && ratio <= 13) {
      // Sinks decode to ~PV/10: the raw registers are in 10 W units.
      target = 10;
    } else if (current === 10 && ratio >= 1 / 13 && ratio <= 1 / 7) {
      // Sinks decode to ~PV*10: we are over-scaling — flip back.
      target = 1;
    }
    if (target === null) {
      this.reset();
      return null;
    }

    if (this.voteTarget !== target) {
      this.voteTarget = target;
      this.votes = 0;
    }
    this.votes++;
    if (this.votes < DETECT_CONSECUTIVE) return null;
    if (now - this.lastFlipAt < FLIP_COOLDOWN_MS) return null;
    this.lastFlipAt = now;
    this.reset();
    return target;
  }

  private reset(): void {
    this.votes = 0;
    this.voteTarget = null;
  }
}
