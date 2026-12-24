import { DeviceMotion } from 'expo-sensors';
import { AimCalibration, YawTracker, yawToCentre, yawToNeighbour } from '../../../shared/src/index';

type Vec3 = [number, number, number];

/**
 * Owns the motion sensors and the calibration that turns raw gyro integration
 * into a world-frame aiming direction (see shared/src/aim.ts for the maths).
 */
export class AimController {
  private tracker = new YawTracker();
  private cal = new AimCalibration();
  private sub: { remove: () => void } | null = null;
  private lastT = 0;
  private samples = 0;
  private step: 0 | 1 | 2 = 0; // 0 = idle, 1 = waiting for first point, 2 = waiting for second
  private spot = 0;

  get calibrated(): boolean {
    return this.cal.complete;
  }
  get hasSignal(): boolean {
    return this.samples > 5;
  }
  get calibrationStep() {
    return this.step;
  }

  async start(): Promise<boolean> {
    if (this.sub) return true;
    if (!(await DeviceMotion.isAvailableAsync())) return false;
    DeviceMotion.setUpdateInterval(16);
    this.lastT = 0;
    this.sub = DeviceMotion.addListener((m) => {
      const rr = m.rotationRate;
      const g = m.accelerationIncludingGravity;
      if (!rr || !g) return;
      const now = Date.now();
      const dt = this.lastT ? (now - this.lastT) / 1000 : 0;
      this.lastT = now;
      // Expo: alpha = about z, beta = about x, gamma = about y. Units/sign are learned by calibration.
      const omega: Vec3 = [rr.beta, rr.gamma, rr.alpha];
      this.tracker.update(dt, omega, [g.x, g.y, g.z]);
      this.samples++;
    });
    return true;
  }

  stop() {
    this.sub?.remove();
    this.sub = null;
    this.samples = 0;
  }

  /** Begin (or restart) the two-point calibration for a player standing on `spot`. */
  beginCalibration(spot: number) {
    this.spot = spot;
    this.step = 1;
    this.cal = new AimCalibration();
  }

  /** Player confirms they are aiming at the centre of the arena. */
  captureCentre() {
    this.cal.begin(this.tracker.raw, yawToCentre(this.spot));
    this.step = 2;
  }

  /** Player confirms they are aiming at the next spot. Returns false if they have not turned enough. */
  captureNeighbour(): boolean {
    const ok = this.cal.finish(this.tracker.raw, yawToNeighbour(this.spot));
    if (ok) this.step = 0;
    return ok;
  }

  cancelCalibration() {
    this.step = 0;
  }

  /** Quick re-centre while playing: "I am aiming at the arena centre right now". */
  recentre() {
    if (this.cal.complete) this.cal.recentre(this.tracker.raw, yawToCentre(this.spot));
  }

  /** Current aim direction as a world yaw in radians. */
  yaw(): number {
    return this.cal.yawAt(this.tracker.raw);
  }

  /** Learned sensor sign (+1/−1) — handy to display when debugging calibration. */
  debug() {
    return { sign: this.cal.sign, scale: this.cal.scale, raw: this.tracker.raw };
  }
}
