import { describe, expect, it } from 'vitest';
import {
  AimCalibration,
  GameError,
  Room,
  YawTracker,
  parseClientMessage,
  resolveShot,
  spotPosition,
  spotTeam,
  wrapAngle,
  yawToCentre,
  yawToNeighbour,
  WEAPONS,
  RESPAWN_MS,
  COUNTDOWN_MS,
  type GameEvent,
} from './index';

function makeRoom(names: string[], mode: 'ffa' | 'teams' = 'ffa') {
  let t = 1_000_000;
  const events: GameEvent[] = [];
  const room = new Room('ABCD', () => t, (e) => events.push(e));
  names.forEach((n) => room.addPlayer(n, n));
  if (mode === 'teams') room.setSettings(room.hostId, { mode });
  for (const n of names) {
    room.setCalibrated(n, true);
    if (n !== room.hostId) room.setReady(n, true);
  }
  return {
    room,
    events,
    advance: (ms: number) => {
      t += ms;
      room.tick();
    },
    spotOf: (id: string) => room.snapshot().players.find((p) => p.id === id)!.spot!,
    view: (id: string) => room.snapshot().players.find((p) => p.id === id)!,
  };
}

function goLive(ctx: ReturnType<typeof makeRoom>) {
  ctx.room.start(ctx.room.hostId);
  ctx.advance(COUNTDOWN_MS + 1);
  expect(ctx.room.phase).toBe('live');
}

/** World yaw from shooter's spot to target's spot. */
function aimAt(ctx: ReturnType<typeof makeRoom>, from: string, to: string) {
  const r = ctx.room.settings.arenaRadiusM;
  const a = spotPosition(ctx.spotOf(from), r);
  const b = spotPosition(ctx.spotOf(to), r);
  return Math.atan2(b.y - a.y, b.x - a.x);
}

describe('geometry', () => {
  it('wraps angles', () => {
    expect(wrapAngle(3 * Math.PI)).toBeCloseTo(-Math.PI, 6);
    expect(wrapAngle(-3 * Math.PI / 2)).toBeCloseTo(Math.PI / 2, 6);
  });

  it('neighbour is 60° clockwise of the centre bearing (equilateral triangle)', () => {
    for (let s = 0; s < 6; s++) {
      const d = wrapAngle(yawToNeighbour(s) - yawToCentre(s));
      expect(d).toBeCloseTo(-Math.PI / 3, 6); // facing the centre, the next spot is 60° to your right (clockwise)
    }
  });

  it('alternates teams around the ring', () => {
    expect([0, 1, 2, 3, 4, 5].map(spotTeam).join('')).toBe('ABABAB');
  });

  it('hits the nearest target on the line and misses off-axis', () => {
    const o = { x: 0, y: 0 };
    const ts = [
      { id: 'far', pos: { x: 4, y: 0 } },
      { id: 'near', pos: { x: 2, y: 0.05 } },
    ];
    expect(resolveShot(o, 0, ts, 0)?.id).toBe('near');
    expect(resolveShot(o, Math.PI / 2, ts, 0)).toBeNull();
    // 20° off: miss even with ADS assist at 2m (0.4m ≈ 11.3°, +5°)
    expect(resolveShot(o, (20 * Math.PI) / 180, ts, (5 * Math.PI) / 180)).toBeNull();
  });
});

describe('aim tracking', () => {
  it('integrates yaw about gravity regardless of phone orientation', () => {
    // Phone upright, y axis up (accelerometer reads +g on y). User turns 90° over 1s.
    const tr = new YawTracker();
    for (let i = 0; i < 100; i++) tr.update(0.01, [0, Math.PI / 2, 0], [0, 9.8, 0]);
    expect(tr.raw).toBeCloseTo(Math.PI / 2, 2);
    // Same turn with phone lying flat: rate shows on z axis.
    const flat = new YawTracker();
    for (let i = 0; i < 100; i++) flat.update(0.01, [0, 0, Math.PI / 2], [0, 0, 9.8]);
    expect(flat.raw).toBeCloseTo(Math.PI / 2, 2);
  });

  it('ignores rotation that is not about the vertical axis', () => {
    const tr = new YawTracker();
    for (let i = 0; i < 100; i++) tr.update(0.01, [3, 0, 3], [0, 9.8, 0]);
    expect(tr.raw).toBeCloseTo(0, 6);
  });

  it('calibration learns sign and unit scale from two points', () => {
    // Pretend the platform reports degrees with inverted sign.
    const cal = new AimCalibration();
    const spot = 2;
    const w1 = yawToCentre(spot);
    const w2 = yawToNeighbour(spot);
    const toRaw = (worldDelta: number) => -(worldDelta * 180) / Math.PI;
    cal.begin(10, w1);
    expect(cal.finish(10 + toRaw(wrapAngle(w2 - w1)), w2)).toBe(true);
    expect(cal.sign).toBe(-1);
    const turnedWorld = 0.3;
    expect(cal.yawAt(10 + toRaw(turnedWorld))).toBeCloseTo(wrapAngle(w1 + turnedWorld), 6);
  });

  it('rejects calibration when the player barely turned', () => {
    const cal = new AimCalibration();
    cal.begin(0, 0);
    expect(cal.finish(0.01, 1)).toBe(false);
    expect(cal.complete).toBe(false);
  });
});

describe('room lifecycle', () => {
  it('rejects ready before calibration and start before everyone is ready', () => {
    let t = 0;
    const room = new Room('ABCD', () => t);
    room.addPlayer('a', 'a');
    room.addPlayer('b', 'b');
    expect(() => room.setReady('b', true)).toThrow(GameError);
    room.setCalibrated('a', true);
    room.setCalibrated('b', true);
    expect(() => room.start('a')).toThrow(/not ready/);
    room.setReady('b', true);
    expect(() => room.start('b')).toThrow(/host/);
    room.start('a');
    expect(room.phase).toBe('countdown');
    t += COUNTDOWN_MS;
    room.tick();
    expect(room.phase).toBe('live');
  });

  it('assigns distinct spots, caps players, and blocks late joiners', () => {
    const ctx = makeRoom(['a', 'b', 'c', 'd']);
    const spots = new Set(ctx.room.snapshot().players.map((p) => p.spot));
    expect(spots.size).toBe(4);
    expect(() => ctx.room.addPlayer('e', 'e')).toThrow(/full/);
    goLive(ctx);
    expect(() => ctx.room.addPlayer('f', 'f')).toThrow(/progress/);
  });

  it('refuses duplicate names (case-insensitive)', () => {
    const room = new Room('ABCD');
    room.addPlayer('a', 'Sam');
    expect(() => room.addPlayer('b', 'sam')).toThrow(/name/i);
  });

  it('migrates host when the host leaves', () => {
    const ctx = makeRoom(['a', 'b']);
    ctx.room.removePlayer('a');
    expect(ctx.room.hostId).toBe('b');
  });

  it('drops players who stay disconnected in the lobby', () => {
    const ctx = makeRoom(['a', 'b']);
    ctx.room.setConnected('b', false);
    ctx.advance(31_000);
    expect(ctx.room.has('b')).toBe(false);
  });
});

describe('combat', () => {
  it('a pulse blaster eliminates in four hits, scores, respawns with protection', () => {
    const ctx = makeRoom(['a', 'b']);
    goLive(ctx);
    const yaw = aimAt(ctx, 'a', 'b');
    for (let i = 0; i < 4; i++) {
      ctx.room.fire('a', yaw, true);
      ctx.advance(WEAPONS.pulse.cooldownMs);
    }
    const a = ctx.view('a');
    const b = ctx.view('b');
    expect(a.kills).toBe(1);
    expect(a.hits).toBe(4);
    expect(b.alive).toBe(false);
    expect(b.deaths).toBe(1);
    expect(ctx.events.some((e) => e.type === 'kill')).toBe(true);

    // dead players cannot be hit or shoot
    const before = ctx.view('a').health;
    ctx.room.fire('b', aimAt(ctx, 'b', 'a'), true);
    expect(ctx.view('a').health).toBe(before);

    ctx.advance(RESPAWN_MS);
    const b2 = ctx.view('b');
    expect(b2.alive).toBe(true);
    expect(b2.health).toBe(100);
    expect(b2.protectedUntil).toBeGreaterThan(0);

    // spawn protection absorbs a shot
    ctx.room.fire('a', yaw, true);
    expect(ctx.view('b').health).toBe(100);
  });

  it('enforces fire cooldown, magazine and reload', () => {
    const ctx = makeRoom(['a', 'b']);
    goLive(ctx);
    const yaw = aimAt(ctx, 'a', 'b') + 1; // miss on purpose
    ctx.room.fire('a', yaw, false);
    ctx.room.fire('a', yaw, false); // too soon
    expect(ctx.view('a').shots).toBe(1);
    for (let i = 0; i < 11; i++) {
      ctx.advance(WEAPONS.pulse.cooldownMs);
      ctx.room.fire('a', yaw, false);
    }
    expect(ctx.view('a').ammo).toBe(0);
    expect(ctx.view('a').reloading).toBe(true);
    ctx.advance(WEAPONS.pulse.cooldownMs);
    ctx.room.fire('a', yaw, false); // reloading: ignored
    expect(ctx.view('a').shots).toBe(12);
    ctx.advance(WEAPONS.pulse.reloadMs);
    expect(ctx.view('a').ammo).toBe(12);
    expect(ctx.view('a').reloading).toBe(false);
  });

  it('hip fire is less forgiving than aiming down sights', () => {
    const ctx = makeRoom(['a', 'b']);
    goLive(ctx);
    const r = ctx.room.settings.arenaRadiusM;
    const dist = Math.hypot(
      spotPosition(ctx.spotOf('a'), r).x - spotPosition(ctx.spotOf('b'), r).x,
      spotPosition(ctx.spotOf('a'), r).y - spotPosition(ctx.spotOf('b'), r).y,
    );
    const base = Math.atan2(0.4, dist);
    const yaw = aimAt(ctx, 'a', 'b') + base + (3 * Math.PI) / 180; // just outside hip window, inside ADS
    ctx.room.fire('a', yaw, false);
    expect(ctx.view('b').health).toBe(100);
    ctx.advance(400);
    ctx.room.fire('a', yaw, true);
    expect(ctx.view('b').health).toBe(75);
  });

  it('ends on score limit with correct ranking', () => {
    const ctx = makeRoom(['a', 'b']);
    ctx.room.setSettings('a', { scoreLimit: 10 });
    goLive(ctx);
    const yaw = aimAt(ctx, 'a', 'b');
    // use rail: swap not allowed in live; use pulse repeatedly with respawns.
    let guard = 0;
    while (ctx.room.phase === 'live' && guard++ < 500) {
      ctx.room.fire('a', yaw, true);
      ctx.advance(WEAPONS.pulse.cooldownMs + 1);
      if (!ctx.view('b').alive) ctx.advance(RESPAWN_MS);
      else if (ctx.view('b').protectedUntil) ctx.advance(2100);
    }
    expect(ctx.room.phase).toBe('finished');
    const res = ctx.room.snapshot().results!;
    expect(res.reason).toBe('score');
    expect(res.standings[0]).toMatchObject({ playerId: 'a', rank: 1, kills: 10 });
    expect(res.standings[1]).toMatchObject({ playerId: 'b', rank: 2 });
  });

  it('ends on time and reports ties as shared rank', () => {
    const ctx = makeRoom(['a', 'b']);
    goLive(ctx);
    ctx.advance(ctx.room.settings.durationSec * 1000 + 1);
    const res = ctx.room.snapshot().results!;
    expect(res.reason).toBe('time');
    expect(res.standings.map((s) => s.rank)).toEqual([1, 1]);
  });

  it('forfeits when the only opponent disconnects', () => {
    const ctx = makeRoom(['a', 'b']);
    goLive(ctx);
    ctx.room.setConnected('b', false);
    ctx.advance(100);
    expect(ctx.room.phase).toBe('finished');
    expect(ctx.room.snapshot().results!.reason).toBe('forfeit');
  });

  it('rematch returns to a clean lobby', () => {
    const ctx = makeRoom(['a', 'b']);
    goLive(ctx);
    ctx.advance(ctx.room.settings.durationSec * 1000 + 1);
    expect(() => ctx.room.rematch('b')).toThrow(/host/);
    ctx.room.rematch('a');
    expect(ctx.room.phase).toBe('lobby');
    expect(ctx.view('a').kills).toBe(0);
    expect(ctx.view('b').ready).toBe(false);
  });
});

describe('teams', () => {
  it('teams follow spot parity, shots pass through teammates, team score decides', () => {
    const ctx = makeRoom(['a', 'b', 'c', 'd'], 'teams');
    const snap = ctx.room.snapshot();
    const teams = snap.players.map((p) => p.team);
    expect(teams.filter((t) => t === 'A')).toHaveLength(2);
    expect(teams.filter((t) => t === 'B')).toHaveLength(2);
    goLive(ctx);
    const a = ctx.view('a');
    const mate = snap.players.find((p) => p.team === a.team && p.id !== 'a')!;
    const foe = snap.players.find((p) => p.team !== a.team)!;
    ctx.room.fire('a', aimAt(ctx, 'a', mate.id), true);
    expect(ctx.view(mate.id).health).toBe(100);
    ctx.advance(400);
    ctx.room.fire('a', aimAt(ctx, 'a', foe.id), true);
    expect(ctx.view(foe.id).health).toBe(75);
  });

  it('requires both teams to be populated', () => {
    let t = 0;
    const room = new Room('ABCD', () => t);
    room.addPlayer('a', 'a');
    room.addPlayer('b', 'b');
    room.setSettings('a', { mode: 'teams' });
    room.setSpot('b', 2); // same team as a (spot 0)
    for (const id of ['a', 'b']) room.setCalibrated(id, true);
    room.setReady('b', true);
    expect(() => room.start('a')).toThrow(/team/i);
  });
});

describe('protocol validation', () => {
  it('accepts valid and rejects malformed messages', () => {
    expect(parseClientMessage({ t: 'create', name: '  Sam  ' })).toEqual({ t: 'create', name: 'Sam' });
    expect(parseClientMessage({ t: 'join', code: 'abcd', name: 'X' })).toEqual({ t: 'join', code: 'ABCD', name: 'X' });
    expect(parseClientMessage({ t: 'join', code: 'ABCI', name: 'X' })).toBeNull(); // I not allowed
    expect(parseClientMessage({ t: 'fire', yaw: NaN, aimed: true })).toBeNull();
    expect(parseClientMessage({ t: 'fire', yaw: 1, aimed: true })).toEqual({ t: 'fire', yaw: 1, aimed: true });
    expect(parseClientMessage({ t: 'setSpot', spot: 9 })).toBeNull();
    expect(parseClientMessage({ t: 'setSettings', settings: { durationSec: 7 } })).toBeNull();
    expect(parseClientMessage({ t: 'nope' })).toBeNull();
    expect(parseClientMessage('hi')).toBeNull();
  });

  it('strips markup and control characters from names', () => {
    expect(parseClientMessage({ t: 'create', name: '<b>Hi</b>\u0000' })).toEqual({ t: 'create', name: 'bHi/b' });
  });
});

describe('bots (solo practice)', () => {
  function soloRoom(level: 'easy' | 'normal' | 'hard', bots = 2) {
    let t = 5_000_000;
    const events: GameEvent[] = [];
    const room = new Room('SOLO', () => t, (e) => events.push(e));
    // deterministic pseudo-random sequence
    let seed = 12345;
    room.rng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    room.addPlayer('me', 'Me');
    for (let i = 0; i < bots; i++) room.addBot('me', level);
    room.setCalibrated('me', true);
    return { room, events, advance: (ms: number) => ((t += ms), room.tick()) };
  }

  it('adds bots that are ready and calibrated, and lets a lone human start a match', () => {
    const { room } = soloRoom('normal', 2);
    const snap = room.snapshot();
    expect(snap.players.filter((p) => p.bot)).toHaveLength(2);
    expect(snap.players.filter((p) => p.bot).every((p) => p.ready && p.calibrated && p.connected)).toBe(true);
    expect(new Set(snap.players.map((p) => p.spot)).size).toBe(3);
    expect(snap.hostId).toBe('me');
    room.start('me');
    expect(room.phase).toBe('countdown');
  });

  it('only the host can add/remove bots, only in the lobby, and respects capacity', () => {
    const { room } = soloRoom('easy', 3); // human + 3 bots = FFA cap of 4
    expect(() => room.addBot('me', 'easy')).toThrow(GameError);
    const bot = room.snapshot().players.find((p) => p.bot)!;
    expect(() => room.removeBot('stranger', bot.id)).toThrow(GameError);
    expect(() => room.removeBot('me', 'me')).toThrow(GameError); // cannot remove a human
    room.removeBot('me', bot.id);
    expect(room.size).toBe(3);
    room.addBot('me', 'easy');
    room.start('me');
    expect(() => room.addBot('me', 'easy')).toThrow(GameError);
  });

  it('does not count bots as connected humans and never makes a bot the host', () => {
    const { room } = soloRoom('normal', 2);
    expect(room.connectedCount()).toBe(1);
    expect(room.humanCount()).toBe(1);
    room.removePlayer('me');
    expect(room.humanCount()).toBe(0);
    expect(room.hostId).toBe('');
  });

  it('bots shoot, score and respawn during a live match; the match ends on the score limit', () => {
    const { room, events, advance } = soloRoom('hard', 2);
    room.setSettings('me', { scoreLimit: 10, durationSec: 300 });
    room.start('me');
    advance(COUNTDOWN_MS + 1);
    expect(room.phase).toBe('live');
    for (let i = 0; i < 3000 && room.phase === 'live'; i++) advance(100); // up to 5 simulated minutes
    expect(events.some((e) => e.type === 'shot' && e.shooterId.startsWith('bot-'))).toBe(true);
    expect(events.some((e) => e.type === 'hit')).toBe(true);
    expect(events.some((e) => e.type === 'kill')).toBe(true);
    expect(events.some((e) => e.type === 'respawn')).toBe(true);
    expect(room.phase).toBe('finished');
  });

  it('easy bots are far less dangerous than hard bots', () => {
    const damage = (level: 'easy' | 'hard') => {
      let hits = 0;
      for (let run = 0; run < 5; run++) {
        const { room, events, advance } = soloRoom(level, 1);
        room.rng = (() => {
          let s = 777 + run * 31;
          return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
        })();
        room.setSettings('me', { durationSec: 300, scoreLimit: 25 });
        room.start('me');
        advance(COUNTDOWN_MS + 1);
        for (let i = 0; i < 1200 && room.phase === 'live'; i++) advance(100);
        hits += events.filter((e) => e.type === 'hit' && e.shooterId.startsWith('bot-')).length;
      }
      return hits;
    };
    expect(damage('hard')).toBeGreaterThan(damage('easy'));
  });

  it('teams mode: bots on the human\'s team never shoot the human', () => {
    const { room, events, advance } = soloRoom('hard', 1);
    room.setSettings('me', { mode: 'teams', durationSec: 120, scoreLimit: 25 });
    // one bot lands on the opposite team (spots alternate), so make a second bot to land with the human
    room.addBot('me', 'hard');
    const snap = room.snapshot();
    const me = snap.players.find((p) => p.id === 'me')!;
    const allies = snap.players.filter((p) => p.bot && p.team === me.team);
    expect(allies.length + snap.players.filter((p) => p.bot && p.team !== me.team).length).toBe(2);
    room.start('me');
    advance(COUNTDOWN_MS + 1);
    for (let i = 0; i < 600 && room.phase === 'live'; i++) advance(100);
    for (const a of allies) {
      expect(events.some((e) => e.type === 'hit' && e.shooterId === a.id && e.targetId === 'me')).toBe(false);
    }
  });

  it('validates solo options and bot messages', () => {
    expect(parseClientMessage({ t: 'create', name: 'A', solo: { bots: 2, level: 'hard' } })).toEqual({
      t: 'create',
      name: 'A',
      solo: { bots: 2, level: 'hard' },
    });
    expect(parseClientMessage({ t: 'create', name: 'A', solo: { bots: 9, level: 'hard' } })).toBeNull();
    expect(parseClientMessage({ t: 'create', name: 'A', solo: { bots: 1, level: 'godlike' } })).toBeNull();
    expect(parseClientMessage({ t: 'addBot', level: 'easy' })).toEqual({ t: 'addBot', level: 'easy' });
    expect(parseClientMessage({ t: 'addBot', level: 5 })).toBeNull();
    expect(parseClientMessage({ t: 'removeBot', id: 'bot-1' })).toEqual({ t: 'removeBot', id: 'bot-1' });
    expect(parseClientMessage({ t: 'removeBot' })).toBeNull();
  });
});
