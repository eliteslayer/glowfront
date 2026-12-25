import {
  GameMode,
  RoomSettings,
  TeamId,
  WEAPONS,
  WeaponId,
  DURATION_OPTIONS,
  SCORE_LIMIT_OPTIONS,
  ARENA_RADIUS_OPTIONS,
  MAX_SPOTS,
  BOT_LEVEL_IDS,
  MAX_SOLO_BOTS,
  BotLevel,
} from './rules';

export type Phase = 'lobby' | 'countdown' | 'live' | 'finished';

export interface PlayerView {
  id: string;
  name: string;
  spot: number | null;
  team: TeamId | null;
  weapon: WeaponId;
  ready: boolean;
  calibrated: boolean;
  connected: boolean;
  /** True for computer-controlled opponents. */
  bot: boolean;
  alive: boolean;
  health: number;
  ammo: number;
  reloading: boolean;
  /** Server time (ms) at which respawn happens, or 0. */
  respawnAt: number;
  /** Server time (ms) until which the player cannot be hurt, or 0. */
  protectedUntil: number;
  kills: number;
  deaths: number;
  shots: number;
  hits: number;
}

export interface Standing {
  playerId: string;
  name: string;
  team: TeamId | null;
  kills: number;
  deaths: number;
  shots: number;
  hits: number;
  rank: number;
}

export interface MatchResults {
  mode: GameMode;
  standings: Standing[];
  /** Teams mode only. 'draw' when scores are level. */
  winnerTeam: TeamId | 'draw' | null;
  teamScores: Record<TeamId, number> | null;
  reason: 'time' | 'score' | 'forfeit';
}

export interface RoomState {
  code: string;
  phase: Phase;
  hostId: string;
  settings: RoomSettings;
  players: PlayerView[];
  countdownEndsAt: number;
  endsAt: number;
  /** Server clock at the moment this snapshot was taken. */
  serverNow: number;
  teamScores: Record<TeamId, number> | null;
  results: MatchResults | null;
}

export type GameEvent =
  | { type: 'shot'; shooterId: string }
  | { type: 'hit'; shooterId: string; targetId: string; damage: number; targetHealth: number }
  | { type: 'kill'; shooterId: string; targetId: string }
  | { type: 'respawn'; playerId: string }
  | { type: 'start' }
  | { type: 'end' };

/* ------------------------------------------------------------- client → server */

/** Solo practice: the room is created with this many computer opponents. */
export interface SoloOptions {
  bots: number;
  level: BotLevel;
}

export type ClientMessage =
  | { t: 'create'; name: string; solo?: SoloOptions }
  | { t: 'join'; code: string; name: string }
  | { t: 'resume'; code: string; token: string }
  | { t: 'leave' }
  | { t: 'addBot'; level: BotLevel }
  | { t: 'removeBot'; id: string }
  | { t: 'setSpot'; spot: number }
  | { t: 'setWeapon'; weapon: WeaponId }
  | { t: 'setSettings'; settings: Partial<RoomSettings> }
  | { t: 'calibrated'; value: boolean }
  | { t: 'ready'; value: boolean }
  | { t: 'start' }
  | { t: 'fire'; yaw: number; aimed: boolean }
  | { t: 'reload' }
  | { t: 'rematch' }
  | { t: 'ping'; at: number };

/* ------------------------------------------------------------- server → client */

export type ServerMessage =
  | { t: 'joined'; code: string; playerId: string; token: string; state: RoomState }
  | { t: 'state'; state: RoomState }
  | { t: 'event'; event: GameEvent }
  | { t: 'left' }
  | { t: 'error'; code: string; message: string }
  | { t: 'pong'; at: number; serverNow: number };

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O
export const ROOM_CODE_LENGTH = 4;
export const NAME_MAX = 16;

export function normaliseName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const cleaned = raw.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
  return cleaned.length > 0 ? cleaned : null;
}

export function normaliseCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase();
  if (code.length !== ROOM_CODE_LENGTH) return null;
  for (const ch of code) if (!ROOM_CODE_ALPHABET.includes(ch)) return null;
  return code;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function parseLevel(v: unknown): BotLevel | null {
  return typeof v === 'string' && (BOT_LEVEL_IDS as string[]).includes(v) ? (v as BotLevel) : null;
}

/** Validate untrusted JSON from a socket. Returns null when malformed. */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (!isObj(raw) || typeof raw.t !== 'string') return null;
  switch (raw.t) {
    case 'create': {
      const name = normaliseName(raw.name);
      if (!name) return null;
      if (raw.solo === undefined) return { t: 'create', name };
      if (!isObj(raw.solo)) return null;
      const bots = num(raw.solo.bots);
      const level = parseLevel(raw.solo.level);
      if (bots === null || !Number.isInteger(bots) || bots < 1 || bots > MAX_SOLO_BOTS || !level) return null;
      return { t: 'create', name, solo: { bots, level } };
    }
    case 'addBot': {
      const level = parseLevel(raw.level);
      return level ? { t: 'addBot', level } : null;
    }
    case 'removeBot':
      return typeof raw.id === 'string' && raw.id.length > 0 && raw.id.length <= 100
        ? { t: 'removeBot', id: raw.id }
        : null;
    case 'join': {
      const name = normaliseName(raw.name);
      const code = normaliseCode(raw.code);
      return name && code ? { t: 'join', code, name } : null;
    }
    case 'resume': {
      const code = normaliseCode(raw.code);
      if (!code || typeof raw.token !== 'string' || raw.token.length > 100) return null;
      return { t: 'resume', code, token: raw.token };
    }
    case 'leave':
    case 'start':
    case 'reload':
    case 'rematch':
      return { t: raw.t };
    case 'setSpot': {
      const spot = num(raw.spot);
      if (spot === null || !Number.isInteger(spot) || spot < 0 || spot >= MAX_SPOTS) return null;
      return { t: 'setSpot', spot };
    }
    case 'setWeapon':
      return typeof raw.weapon === 'string' && raw.weapon in WEAPONS
        ? { t: 'setWeapon', weapon: raw.weapon as WeaponId }
        : null;
    case 'setSettings': {
      if (!isObj(raw.settings)) return null;
      const s = raw.settings;
      const out: Partial<RoomSettings> = {};
      if (s.mode !== undefined) {
        if (s.mode !== 'ffa' && s.mode !== 'teams') return null;
        out.mode = s.mode;
      }
      if (s.durationSec !== undefined) {
        const v = num(s.durationSec);
        if (v === null || !DURATION_OPTIONS.includes(v)) return null;
        out.durationSec = v;
      }
      if (s.scoreLimit !== undefined) {
        const v = num(s.scoreLimit);
        if (v === null || !SCORE_LIMIT_OPTIONS.includes(v)) return null;
        out.scoreLimit = v;
      }
      if (s.arenaRadiusM !== undefined) {
        const v = num(s.arenaRadiusM);
        if (v === null || !ARENA_RADIUS_OPTIONS.includes(v)) return null;
        out.arenaRadiusM = v;
      }
      return { t: 'setSettings', settings: out };
    }
    case 'calibrated':
    case 'ready':
      return typeof raw.value === 'boolean' ? { t: raw.t, value: raw.value } : null;
    case 'fire': {
      const yaw = num(raw.yaw);
      if (yaw === null || typeof raw.aimed !== 'boolean') return null;
      return { t: 'fire', yaw, aimed: raw.aimed };
    }
    case 'ping': {
      const at = num(raw.at);
      return at === null ? null : { t: 'ping', at };
    }
    default:
      return null;
  }
}
