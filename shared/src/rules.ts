/**
 * Glowfront game rules and geometry.
 *
 * Everything here is original game design. The genre ("phone as a laser-tag
 * blaster, played face to face") is a general idea; the numbers, names and
 * mechanics below are our own.
 *
 * World frame: metres, x = east, y = north, origin = arena centre.
 * Yaw: radians, counter-clockwise from +x (the standard math convention).
 */

export interface Vec2 {
  x: number;
  y: number;
}

export const MAX_SPOTS = 6;
export const MAX_PLAYERS_FFA = 4;
export const MAX_PLAYERS_TEAMS = 6;
export const MIN_PLAYERS = 2;

export const MAX_HEALTH = 100;
export const RESPAWN_MS = 5000;
export const SPAWN_PROTECTION_MS = 2000;
export const COUNTDOWN_MS = 10_000;
export const DISCONNECT_GRACE_MS = 30_000;

/** Physical radius of a player's "hit circle" in metres. */
export const HIT_RADIUS_M = 0.4;
/** Extra lock-on window (radians) when the player is aiming down sights. */
export const AIM_ASSIST_ADS_RAD = (5 * Math.PI) / 180;
/** Lock-on window when firing from the hip. */
export const AIM_ASSIST_HIP_RAD = (1 * Math.PI) / 180;

export type GameMode = 'ffa' | 'teams';
export type TeamId = 'A' | 'B';
export type WeaponId = 'pulse' | 'burst' | 'rail';

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  blurb: string;
  damage: number;
  cooldownMs: number;
  magazine: number;
  reloadMs: number;
}

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  pulse: {
    id: 'pulse',
    name: 'Pulse',
    blurb: 'Balanced all-rounder. Four hits to eliminate.',
    damage: 25,
    cooldownMs: 350,
    magazine: 12,
    reloadMs: 1600,
  },
  burst: {
    id: 'burst',
    name: 'Burst',
    blurb: 'Fast and light. Ten hits to eliminate.',
    damage: 10,
    cooldownMs: 130,
    magazine: 30,
    reloadMs: 2000,
  },
  rail: {
    id: 'rail',
    name: 'Rail',
    blurb: 'Slow and heavy. Two hits to eliminate.',
    damage: 50,
    cooldownMs: 1100,
    magazine: 4,
    reloadMs: 2400,
  },
};

export const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];

export interface RoomSettings {
  mode: GameMode;
  /** Match length in seconds. */
  durationSec: number;
  /** FFA: kills to win. Teams: team kills to win. */
  scoreLimit: number;
  /** Circumradius of the player ring, metres. */
  arenaRadiusM: number;
}

export const DURATION_OPTIONS = [120, 180, 300];
export const SCORE_LIMIT_OPTIONS = [10, 15, 25];
export const ARENA_RADIUS_OPTIONS = [1.5, 2, 2.5, 3, 4];

export const DEFAULT_SETTINGS: RoomSettings = {
  mode: 'ffa',
  durationSec: 180,
  scoreLimit: 10,
  arenaRadiusM: 2.5,
};

export function maxPlayersFor(mode: GameMode): number {
  return mode === 'teams' ? MAX_PLAYERS_TEAMS : MAX_PLAYERS_FFA;
}

/* -------------------------------------------------------------------- bots */

export type BotLevel = 'easy' | 'normal' | 'hard';
export const BOT_LEVEL_IDS: BotLevel[] = ['easy', 'normal', 'hard'];
export const MAX_SOLO_BOTS = 3;

export interface BotSpec {
  name: string;
  /** A bot takes a shot every `minDelayMs`..`maxDelayMs` (uniformly random) while it has a target. */
  minDelayMs: number;
  maxDelayMs: number;
  /** Standard deviation of the bot's aiming error, radians. Bots always hip-fire. */
  aimErrorRad: number;
}

const deg = (d: number) => (d * Math.PI) / 180;

export const BOT_LEVELS: Record<BotLevel, BotSpec> = {
  easy: { name: 'Easy', minDelayMs: 1400, maxDelayMs: 2600, aimErrorRad: deg(28) },
  normal: { name: 'Normal', minDelayMs: 900, maxDelayMs: 1700, aimErrorRad: deg(15) },
  hard: { name: 'Hard', minDelayMs: 650, maxDelayMs: 1300, aimErrorRad: deg(9) },
};

export const BOT_NAMES = ['Echo', 'Flux', 'Nova-9', 'Orbit', 'Pixel', 'Quark', 'Rift', 'Spark'];

/* ---------------------------------------------------------------- geometry */

export function wrapAngle(a: number): number {
  let r = (a + Math.PI) % (2 * Math.PI);
  if (r < 0) r += 2 * Math.PI;
  return r - Math.PI;
}

/** Spot `i` sits on a regular hexagon of circumradius `radius`. */
export function spotAngle(spot: number): number {
  return (spot * 2 * Math.PI) / MAX_SPOTS;
}

export function spotPosition(spot: number, radius: number): Vec2 {
  const a = spotAngle(spot);
  return { x: radius * Math.cos(a), y: radius * Math.sin(a) };
}

/** In team mode the team is decided by the spot: even = A, odd = B (alternating around the ring). */
export function spotTeam(spot: number): TeamId {
  return spot % 2 === 0 ? 'A' : 'B';
}

export function bearing(from: Vec2, to: Vec2): number {
  return Math.atan2(to.y - from.y, to.x - from.x);
}

/** World yaw from `spot` toward the arena centre. */
export function yawToCentre(spot: number): number {
  return wrapAngle(spotAngle(spot) + Math.PI);
}

/** World yaw from `spot` toward the next spot around the ring. Facing the centre, that spot is 60° to your right. */
export function yawToNeighbour(spot: number, radius = 1): number {
  const from = spotPosition(spot, radius);
  const to = spotPosition((spot + 1) % MAX_SPOTS, radius);
  return bearing(from, to);
}

export interface Target {
  id: string;
  pos: Vec2;
}

export interface ShotResult {
  id: string;
  distance: number;
  offAxisRad: number;
}

/**
 * Hitscan test. A target is hit when the angle between the shot direction and
 * the direction to the target is within the angle the hit circle subtends,
 * plus an aim-assist window. The nearest hit target wins.
 */
export function resolveShot(
  origin: Vec2,
  yaw: number,
  targets: Target[],
  assistRad: number,
  hitRadius = HIT_RADIUS_M,
): ShotResult | null {
  let best: ShotResult | null = null;
  for (const t of targets) {
    const dx = t.pos.x - origin.x;
    const dy = t.pos.y - origin.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 1e-6) continue;
    const off = Math.abs(wrapAngle(Math.atan2(dy, dx) - yaw));
    const window = Math.atan2(hitRadius, distance) + assistRad;
    if (off <= window && (!best || distance < best.distance)) {
      best = { id: t.id, distance, offAxisRad: off };
    }
  }
  return best;
}
