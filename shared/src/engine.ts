import {
  BOT_LEVELS,
  BOT_NAMES,
  BotLevel,
  bearing,
  AIM_ASSIST_ADS_RAD,
  AIM_ASSIST_HIP_RAD,
  COUNTDOWN_MS,
  DEFAULT_SETTINGS,
  DISCONNECT_GRACE_MS,
  MAX_HEALTH,
  MAX_SPOTS,
  MIN_PLAYERS,
  RESPAWN_MS,
  RoomSettings,
  SPAWN_PROTECTION_MS,
  TeamId,
  WEAPONS,
  WeaponId,
  maxPlayersFor,
  resolveShot,
  spotPosition,
  spotTeam,
} from './rules';
import type { GameEvent, MatchResults, Phase, PlayerView, RoomState, Standing } from './protocol';

export class GameError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

interface Player {
  id: string;
  name: string;
  spot: number | null;
  weapon: WeaponId;
  ready: boolean;
  calibrated: boolean;
  connected: boolean;
  disconnectedAt: number;
  /** Computer-controlled opponent. Always connected, calibrated and ready. */
  bot: boolean;
  level: BotLevel;
  nextShotAt: number;
  alive: boolean;
  health: number;
  ammo: number;
  reloadingUntil: number;
  lastFireAt: number;
  protectedUntil: number;
  respawnAt: number;
  kills: number;
  deaths: number;
  shots: number;
  hits: number;
}

/** Order in which free spots are offered, spreading players around the ring. */
const FFA_SPOT_ORDER = [0, 3, 1, 4, 2, 5];

export type Clock = () => number;
export type Emit = (event: GameEvent) => void;

/**
 * Authoritative game state for one room. Pure logic: no sockets, no timers.
 * The host process calls `tick()` regularly and forwards `emit`ted events.
 */
export class Room {
  phase: Phase = 'lobby';
  settings: RoomSettings = { ...DEFAULT_SETTINGS };
  hostId = '';
  private players = new Map<string, Player>();
  private countdownEndsAt = 0;
  private endsAt = 0;
  private results: MatchResults | null = null;
  private botSeq = 0;

  /** Source of randomness for bots; replace in tests for determinism. */
  rng: () => number = Math.random;

  constructor(
    public readonly code: string,
    private now: Clock = Date.now,
    private emit: Emit = () => {},
  ) {}

  /* ------------------------------------------------------------ membership */

  get size(): number {
    return this.players.size;
  }

  has(id: string): boolean {
    return this.players.has(id);
  }

  /** Connected human players (bots do not keep a room alive). */
  connectedCount(): number {
    let n = 0;
    for (const p of this.players.values()) if (p.connected && !p.bot) n++;
    return n;
  }

  /** Human players, connected or not. */
  humanCount(): number {
    let n = 0;
    for (const p of this.players.values()) if (!p.bot) n++;
    return n;
  }

  addPlayer(id: string, name: string): void {
    this.insert(id, name, false, 'normal');
  }

  /** Host adds a computer opponent in the lobby. Returns the bot's id. */
  addBot(requesterId: string, level: BotLevel): string {
    this.requireLobby();
    if (requesterId !== this.hostId) throw new GameError('not_host', 'Only the host can add bots.');
    if (!(level in BOT_LEVELS)) throw new GameError('bad_level', 'Unknown bot level.');
    const used = new Set([...this.players.values()].map((p) => p.name.toLowerCase()));
    let name = '';
    for (let i = 0; !name; i++) {
      const base = BOT_NAMES[i % BOT_NAMES.length]!;
      const candidate = i < BOT_NAMES.length ? `Bot ${base}` : `Bot ${base} ${Math.floor(i / BOT_NAMES.length) + 1}`;
      if (!used.has(candidate.toLowerCase())) name = candidate;
    }
    const id = `bot-${++this.botSeq}`;
    this.insert(id, name, true, level);
    return id;
  }

  removeBot(requesterId: string, botId: string): void {
    this.requireLobby();
    if (requesterId !== this.hostId) throw new GameError('not_host', 'Only the host can remove bots.');
    if (!this.players.get(botId)?.bot) throw new GameError('no_player', 'Unknown bot.');
    this.players.delete(botId);
  }

  private insert(id: string, name: string, bot: boolean, level: BotLevel): void {
    if (this.phase !== 'lobby') throw new GameError('in_progress', 'A match is already in progress.');
    if (this.players.size >= maxPlayersFor(this.settings.mode)) throw new GameError('room_full', 'This room is full.');
    const lower = name.toLowerCase();
    for (const p of this.players.values()) {
      if (p.name.toLowerCase() === lower) throw new GameError('name_taken', 'That name is already used in this room.');
    }
    const player: Player = {
      id,
      name,
      spot: null,
      weapon: 'pulse',
      ready: bot,
      calibrated: bot,
      connected: true,
      disconnectedAt: 0,
      bot,
      level,
      nextShotAt: 0,
      alive: true,
      health: MAX_HEALTH,
      ammo: WEAPONS.pulse.magazine,
      reloadingUntil: 0,
      lastFireAt: 0,
      protectedUntil: 0,
      respawnAt: 0,
      kills: 0,
      deaths: 0,
      shots: 0,
      hits: 0,
    };
    this.players.set(id, player);
    player.spot = this.pickFreeSpot();
    if (!this.hostId && !bot) this.hostId = id;
  }

  removePlayer(id: string): void {
    if (!this.players.delete(id)) return;
    if (this.hostId === id) this.migrateHost();
    if (this.phase === 'live') this.checkEnd();
  }

  setConnected(id: string, connected: boolean): void {
    const p = this.players.get(id);
    if (!p) return;
    p.connected = connected;
    p.disconnectedAt = connected ? 0 : this.now();
    if (!connected) {
      p.ready = false;
      if (this.hostId === id) this.migrateHost();
    }
  }

  private migrateHost(): void {
    // Only humans can host; bots never do.
    let next = '';
    for (const p of this.players.values()) {
      if (p.connected && !p.bot) {
        next = p.id;
        break;
      }
    }
    if (!next) {
      for (const p of this.players.values()) {
        if (!p.bot) {
          next = p.id;
          break;
        }
      }
    }
    this.hostId = next;
  }

  private pickFreeSpot(): number | null {
    const taken = new Set<number>();
    const teamCount: Record<TeamId, number> = { A: 0, B: 0 };
    for (const p of this.players.values()) {
      if (p.spot !== null) {
        taken.add(p.spot);
        teamCount[spotTeam(p.spot)]++;
      }
    }
    if (this.settings.mode === 'teams') {
      const preferred: TeamId = teamCount.A <= teamCount.B ? 'A' : 'B';
      for (const team of [preferred, preferred === 'A' ? 'B' : 'A'] as TeamId[]) {
        for (let s = 0; s < MAX_SPOTS; s++) if (!taken.has(s) && spotTeam(s) === team) return s;
      }
      return null;
    }
    for (const s of FFA_SPOT_ORDER) if (!taken.has(s)) return s;
    return null;
  }

  /* ----------------------------------------------------------------- lobby */

  private requireLobby(): void {
    if (this.phase !== 'lobby') throw new GameError('not_lobby', 'You can only change that in the lobby.');
  }

  private player(id: string): Player {
    const p = this.players.get(id);
    if (!p) throw new GameError('no_player', 'Unknown player.');
    return p;
  }

  setSpot(id: string, spot: number): void {
    this.requireLobby();
    const p = this.player(id);
    if (!Number.isInteger(spot) || spot < 0 || spot >= MAX_SPOTS) throw new GameError('bad_spot', 'Invalid spot.');
    for (const o of this.players.values()) {
      if (o.id !== id && o.spot === spot) throw new GameError('spot_taken', 'That spot is taken.');
    }
    p.spot = spot;
    p.ready = false;
    p.calibrated = false; // physical position changed
  }

  setWeapon(id: string, weapon: WeaponId): void {
    this.requireLobby();
    const p = this.player(id);
    if (!(weapon in WEAPONS)) throw new GameError('bad_weapon', 'Unknown blaster.');
    p.weapon = weapon;
    p.ammo = WEAPONS[weapon].magazine;
  }

  setSettings(id: string, patch: Partial<RoomSettings>): void {
    this.requireLobby();
    if (id !== this.hostId) throw new GameError('not_host', 'Only the host can change settings.');
    const next: RoomSettings = { ...this.settings, ...patch };
    if (next.mode !== this.settings.mode) {
      if (this.players.size > maxPlayersFor(next.mode)) {
        throw new GameError('too_many', 'Too many players for that mode.');
      }
      this.settings = next;
      this.reassignSpotsForMode();
      return;
    }
    this.settings = next;
  }

  /** After a mode switch every player must re-confirm. Spots stay put (team = spot parity in teams mode). */
  private reassignSpotsForMode(): void {
    for (const p of this.players.values()) p.ready = p.bot;
  }

  setCalibrated(id: string, value: boolean): void {
    const p = this.player(id);
    if (this.phase === 'lobby') {
      p.calibrated = value;
      if (!value) p.ready = false;
    } else {
      p.calibrated = value;
    }
  }

  setReady(id: string, value: boolean): void {
    this.requireLobby();
    const p = this.player(id);
    if (value) {
      if (p.spot === null) throw new GameError('no_spot', 'Pick a spot first.');
      if (!p.calibrated) throw new GameError('not_calibrated', 'Calibrate your aim first.');
    }
    p.ready = value;
  }

  teamOf(id: string): TeamId | null {
    const p = this.players.get(id);
    if (!p || p.spot === null || this.settings.mode !== 'teams') return null;
    return spotTeam(p.spot);
  }

  /* ----------------------------------------------------------------- start */

  start(id: string): void {
    this.requireLobby();
    if (id !== this.hostId) throw new GameError('not_host', 'Only the host can start the match.');
    const active = [...this.players.values()].filter((p) => p.connected);
    if (active.length < MIN_PLAYERS) throw new GameError('need_players', 'At least two players are needed.');
    for (const p of active) {
      if (p.spot === null) throw new GameError('no_spot', `${p.name} has no spot.`);
      if (!p.calibrated) throw new GameError('not_calibrated', `${p.name} has not calibrated.`);
      if (p.id !== this.hostId && !p.ready) throw new GameError('not_ready', `${p.name} is not ready.`);
    }
    if (this.settings.mode === 'teams') {
      const t = { A: 0, B: 0 };
      for (const p of active) t[spotTeam(p.spot as number)]++;
      if (t.A === 0 || t.B === 0) throw new GameError('need_teams', 'Both teams need at least one player.');
    }
    // Drop anyone who is not connected; they cannot play.
    for (const p of [...this.players.values()]) if (!p.connected) this.players.delete(p.id);
    this.phase = 'countdown';
    this.countdownEndsAt = this.now() + COUNTDOWN_MS;
    this.results = null;
  }

  rematch(id: string): void {
    if (this.phase !== 'finished') throw new GameError('not_finished', 'The match is not over yet.');
    if (id !== this.hostId) throw new GameError('not_host', 'Only the host can start a rematch.');
    this.toLobby();
  }

  private toLobby(): void {
    this.phase = 'lobby';
    this.results = null;
    this.countdownEndsAt = 0;
    this.endsAt = 0;
    for (const p of [...this.players.values()]) {
      if (!p.connected) {
        this.players.delete(p.id);
        continue;
      }
      this.resetPlayerForMatch(p);
      p.ready = p.bot;
    }
    if (!this.players.has(this.hostId)) this.migrateHost();
  }

  private resetPlayerForMatch(p: Player): void {
    p.alive = true;
    p.health = MAX_HEALTH;
    p.ammo = WEAPONS[p.weapon].magazine;
    p.reloadingUntil = 0;
    p.lastFireAt = 0;
    p.protectedUntil = 0;
    p.respawnAt = 0;
    p.nextShotAt = 0;
    p.kills = 0;
    p.deaths = 0;
    p.shots = 0;
    p.hits = 0;
  }

  /* ------------------------------------------------------------------ play */

  fire(id: string, yaw: number, aimed: boolean): void {
    if (this.phase !== 'live') return;
    const p = this.players.get(id);
    if (!p || !p.alive || !p.connected || p.spot === null) return;
    const now = this.now();
    const w = WEAPONS[p.weapon];
    if (p.reloadingUntil > now) return;
    if (now - p.lastFireAt < w.cooldownMs) return;
    if (p.ammo <= 0) {
      this.startReload(p, now);
      return;
    }
    p.lastFireAt = now;
    p.ammo--;
    p.shots++;
    this.emit({ type: 'shot', shooterId: id });

    const myTeam = this.teamOf(id);
    const targets = [];
    for (const o of this.players.values()) {
      if (o.id === id || !o.alive || !o.connected || o.spot === null) continue;
      if (myTeam && this.teamOf(o.id) === myTeam) continue; // shots pass through teammates
      targets.push({ id: o.id, pos: spotPosition(o.spot, this.settings.arenaRadiusM) });
    }
    const origin = spotPosition(p.spot, this.settings.arenaRadiusM);
    const result = resolveShot(origin, yaw, targets, aimed ? AIM_ASSIST_ADS_RAD : AIM_ASSIST_HIP_RAD);
    if (result) {
      const victim = this.players.get(result.id);
      if (victim && victim.protectedUntil <= now) this.applyHit(p, victim, w.damage, now);
    }
    if (p.ammo <= 0) this.startReload(p, now);
    this.checkEnd();
  }

  reload(id: string): void {
    if (this.phase !== 'live') return;
    const p = this.players.get(id);
    if (!p || !p.alive) return;
    const now = this.now();
    if (p.reloadingUntil > now || p.ammo >= WEAPONS[p.weapon].magazine) return;
    this.startReload(p, now);
  }

  private startReload(p: Player, now: number): void {
    if (p.reloadingUntil > now) return;
    p.reloadingUntil = now + WEAPONS[p.weapon].reloadMs;
  }

  private applyHit(shooter: Player, victim: Player, damage: number, now: number): void {
    shooter.hits++;
    victim.health = Math.max(0, victim.health - damage);
    this.emit({
      type: 'hit',
      shooterId: shooter.id,
      targetId: victim.id,
      damage,
      targetHealth: victim.health,
    });
    if (victim.health === 0) {
      victim.alive = false;
      victim.deaths++;
      victim.respawnAt = now + RESPAWN_MS;
      victim.reloadingUntil = 0;
      shooter.kills++;
      this.emit({ type: 'kill', shooterId: shooter.id, targetId: victim.id });
    }
  }

  /** Advance timers. Call ~10 times per second. Returns true if anything changed. */
  tick(): boolean {
    const now = this.now();
    let changed = false;
    if (this.phase === 'countdown') {
      if (now >= this.countdownEndsAt) {
        this.beginLive(now);
        changed = true;
      }
      return changed;
    }
    if (this.phase === 'live') {
      for (const p of this.players.values()) {
        if (p.reloadingUntil && p.reloadingUntil <= now) {
          p.reloadingUntil = 0;
          p.ammo = WEAPONS[p.weapon].magazine;
          changed = true;
        }
        if (!p.alive && p.respawnAt && p.respawnAt <= now && p.connected) {
          p.alive = true;
          p.health = MAX_HEALTH;
          p.ammo = WEAPONS[p.weapon].magazine;
          p.respawnAt = 0;
          p.protectedUntil = now + SPAWN_PROTECTION_MS;
          this.emit({ type: 'respawn', playerId: p.id });
          changed = true;
        }
      }
      if (this.runBots(now)) changed = true;
      if (this.checkEnd()) changed = true;
    }
    if (this.phase === 'lobby') {
      for (const p of [...this.players.values()]) {
        if (!p.connected && now - p.disconnectedAt > DISCONNECT_GRACE_MS) {
          this.removePlayer(p.id);
          changed = true;
        }
      }
    }
    return changed;
  }

  private botDelay(level: BotLevel): number {
    const spec = BOT_LEVELS[level];
    return spec.minDelayMs + this.rng() * (spec.maxDelayMs - spec.minDelayMs);
  }

  private gaussian(): number {
    const u = Math.max(this.rng(), 1e-9);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.rng());
  }

  /** Bots pick a random live opponent and hip-fire at them with level-dependent error. Returns true if any bot shot. */
  private runBots(now: number): boolean {
    let acted = false;
    for (const b of this.players.values()) {
      if (!b.bot || !b.alive || b.spot === null) continue;
      if (b.nextShotAt === 0) {
        b.nextShotAt = now + this.botDelay(b.level); // first shot is not instant
        continue;
      }
      if (now < b.nextShotAt) continue;
      b.nextShotAt = now + this.botDelay(b.level);
      if (b.reloadingUntil > now) continue;
      const myTeam = this.teamOf(b.id);
      const foes: Player[] = [];
      for (const o of this.players.values()) {
        if (o.id === b.id || !o.alive || !o.connected || o.spot === null || o.protectedUntil > now) continue;
        if (myTeam && this.teamOf(o.id) === myTeam) continue;
        foes.push(o);
      }
      if (foes.length === 0) continue;
      const target = foes[Math.min(foes.length - 1, Math.floor(this.rng() * foes.length))]!;
      const r = this.settings.arenaRadiusM;
      const yaw = bearing(spotPosition(b.spot, r), spotPosition(target.spot!, r)) + this.gaussian() * BOT_LEVELS[b.level].aimErrorRad;
      this.fire(b.id, yaw, false);
      acted = true;
    }
    return acted;
  }

  private beginLive(now: number): void {
    for (const p of this.players.values()) this.resetPlayerForMatch(p);
    this.phase = 'live';
    this.endsAt = now + this.settings.durationSec * 1000;
    this.emit({ type: 'start' });
  }

  private teamScores(): Record<TeamId, number> | null {
    if (this.settings.mode !== 'teams') return null;
    const s: Record<TeamId, number> = { A: 0, B: 0 };
    for (const p of this.players.values()) {
      const t = this.teamOf(p.id);
      if (t) s[t] += p.kills;
    }
    return s;
  }

  private checkEnd(): boolean {
    if (this.phase !== 'live') return false;
    const now = this.now();
    let reason: MatchResults['reason'] | null = null;

    if (now >= this.endsAt) reason = 'time';

    if (!reason) {
      const ts = this.teamScores();
      if (ts) {
        if (ts.A >= this.settings.scoreLimit || ts.B >= this.settings.scoreLimit) reason = 'score';
      } else {
        for (const p of this.players.values()) if (p.kills >= this.settings.scoreLimit) reason = 'score';
      }
    }

    if (!reason) {
      // Forfeit when nobody is left to play against.
      const conn = [...this.players.values()].filter((p) => p.connected);
      if (this.settings.mode === 'teams') {
        const sides = new Set(conn.map((p) => this.teamOf(p.id)));
        if (sides.size < 2) reason = 'forfeit';
      } else if (conn.length < 2) {
        reason = 'forfeit';
      }
    }
    if (!reason) return false;
    this.finish(reason);
    return true;
  }

  private finish(reason: MatchResults['reason']): void {
    this.phase = 'finished';
    const list = [...this.players.values()];
    const ts = this.teamScores();
    // FFA ranks players; teams ranks players inside the overall list by kills too.
    list.sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || a.name.localeCompare(b.name));
    const standings: Standing[] = [];
    let rank = 0;
    list.forEach((p, i) => {
      const prev = list[i - 1];
      if (!prev || prev.kills !== p.kills || prev.deaths !== p.deaths) rank = i + 1;
      standings.push({
        playerId: p.id,
        name: p.name,
        team: this.teamOf(p.id),
        kills: p.kills,
        deaths: p.deaths,
        shots: p.shots,
        hits: p.hits,
        rank,
      });
    });
    let winnerTeam: MatchResults['winnerTeam'] = null;
    if (ts) winnerTeam = ts.A === ts.B ? 'draw' : ts.A > ts.B ? 'A' : 'B';
    this.results = { mode: this.settings.mode, standings, winnerTeam, teamScores: ts, reason };
    this.emit({ type: 'end' });
  }

  /* -------------------------------------------------------------- snapshot */

  snapshot(): RoomState {
    const now = this.now();
    const players: PlayerView[] = [...this.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      spot: p.spot,
      team: this.teamOf(p.id),
      weapon: p.weapon,
      ready: p.ready,
      calibrated: p.calibrated,
      connected: p.connected,
      bot: p.bot,
      alive: p.alive,
      health: p.health,
      ammo: p.ammo,
      reloading: p.reloadingUntil > now,
      respawnAt: p.respawnAt,
      protectedUntil: p.protectedUntil > now ? p.protectedUntil : 0,
      kills: p.kills,
      deaths: p.deaths,
      shots: p.shots,
      hits: p.hits,
    }));
    return {
      code: this.code,
      phase: this.phase,
      hostId: this.hostId,
      settings: { ...this.settings },
      players,
      countdownEndsAt: this.countdownEndsAt,
      endsAt: this.endsAt,
      serverNow: now,
      teamScores: this.teamScores(),
      results: this.results,
    };
  }
}
