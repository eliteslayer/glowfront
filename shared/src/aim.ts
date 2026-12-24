import { wrapAngle } from './rules';

type Vec3 = [number, number, number];

/**
 * Tracks how far the phone has turned about the *vertical* axis, regardless of
 * how the phone is held (portrait, landscape, tilted up or down).
 *
 * It integrates the gyroscope's angular velocity projected onto the gravity
 * direction (from the accelerometer). Platforms disagree about axis signs and
 * units, so the raw output is only meaningful once mapped through
 * {@link AimCalibration}, which learns sign and scale from two known targets.
 */
export class YawTracker {
  private g: Vec3 | null = null;
  /** Accumulated turn in the sensor's own units/sign. */
  raw = 0;

  /**
   * @param dt seconds since previous sample
   * @param omega gyroscope reading [x, y, z] in device axes
   * @param accel accelerometer reading including gravity [x, y, z]
   */
  update(dt: number, omega: Vec3, accel: Vec3): void {
    if (!(dt > 0) || dt > 0.5) return;
    const m = Math.hypot(accel[0], accel[1], accel[2]);
    if (m < 1e-6) return;
    const a: Vec3 = [accel[0] / m, accel[1] / m, accel[2] / m];
    if (!this.g) this.g = a;
    else {
      const k = 0.1; // low-pass so hand jitter does not swing the gravity estimate
      const g: Vec3 = [
        this.g[0] + k * (a[0] - this.g[0]),
        this.g[1] + k * (a[1] - this.g[1]),
        this.g[2] + k * (a[2] - this.g[2]),
      ];
      const gm = Math.hypot(g[0], g[1], g[2]) || 1;
      this.g = [g[0] / gm, g[1] / gm, g[2] / gm];
    }
    const rate = omega[0] * this.g[0] + omega[1] * this.g[1] + omega[2] * this.g[2];
    this.raw += rate * dt;
  }

  reset(): void {
    this.raw = 0;
    this.g = null;
  }
}

/**
 * Two-point calibration: the player points at two spots whose world bearings
 * are known (the arena centre, then the neighbouring spot). From the two raw
 * readings we derive a linear map raw → world yaw. That absorbs platform
 * differences in sign and units.
 */
export class AimCalibration {
  private r1 = 0;
  private w1 = 0;
  private k = 1;
  complete = false;

  /** Minimum raw change between the two points to trust the scale. */
  static readonly MIN_SPAN = 0.15;

  begin(raw: number, worldYaw: number): void {
    this.r1 = raw;
    this.w1 = worldYaw;
    this.complete = false;
  }

  /** Returns false when the player did not turn enough between the two points. */
  finish(raw: number, worldYaw: number): boolean {
    const dr = raw - this.r1;
    if (!Number.isFinite(dr) || Math.abs(dr) < AimCalibration.MIN_SPAN) return false;
    const dw = wrapAngle(worldYaw - this.w1);
    this.k = dw / dr;
    this.complete = true;
    return true;
  }

  /** Quick re-centre: keep sign/scale, just redefine "pointing at the centre". */
  recentre(raw: number, worldYaw: number): void {
    this.r1 = raw;
    this.w1 = worldYaw;
  }

  yawAt(raw: number): number {
    return wrapAngle(this.w1 + this.k * (raw - this.r1));
  }

  /** Learned sign (+1 / −1) and the scale relative to radians, for diagnostics. */
  get sign(): number {
    return this.k >= 0 ? 1 : -1;
  }
  get scale(): number {
    return Math.abs(this.k);
  }
}
