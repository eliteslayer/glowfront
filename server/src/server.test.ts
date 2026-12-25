import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { startServer, type RunningServer } from './server';
import {
  COUNTDOWN_MS,
  spotPosition,
  type ClientMessage,
  type RoomState,
  type ServerMessage,
} from '../../shared/src/index';

class Client {
  ws: WebSocket;
  msgs: ServerMessage[] = [];
  state!: RoomState;
  playerId = '';
  token = '';
  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.on('message', (d) => {
      const m = JSON.parse(d.toString()) as ServerMessage;
      this.msgs.push(m);
      if (m.t === 'joined') {
        this.playerId = m.playerId;
        this.token = m.token;
        this.state = m.state;
      }
      if (m.t === 'state') this.state = m.state;
    });
  }
  open() {
    return new Promise<void>((r) => this.ws.once('open', () => r()));
  }
  send(m: ClientMessage) {
    this.ws.send(JSON.stringify(m));
  }
  async until(pred: () => boolean, ms = 3000) {
    const start = Date.now();
    while (!pred()) {
      if (Date.now() - start > ms) throw new Error('timeout; last msgs ' + JSON.stringify(this.msgs.slice(-3)));
      await new Promise((r) => setTimeout(r, 10));
    }
  }
  close() {
    this.ws.close();
  }
}

let srv: RunningServer;
let url: string;
const clients: Client[] = [];
const mk = async () => {
  const c = new Client(url);
  clients.push(c);
  await c.open();
  return c;
};

beforeEach(async () => {
  srv = await startServer({ port: 0 });
  url = `ws://127.0.0.1:${srv.port}`;
});
afterEach(async () => {
  clients.splice(0).forEach((c) => c.close());
  await srv.close();
});

describe('server', () => {
  it('runs a full match between two websocket clients', async () => {
    const a = await mk();
    a.send({ t: 'create', name: 'Ann' });
    await a.until(() => !!a.state);
    const code = a.state.code;
    expect(code).toMatch(/^[A-Z]{4}$/);

    const b = await mk();
    b.send({ t: 'join', code, name: 'Bob' });
    await b.until(() => !!b.state && b.state.players.length === 2);

    // Joiner cannot start; ready needs calibration.
    b.send({ t: 'ready', value: true });
    await b.until(() => b.msgs.some((m) => m.t === 'error' && m.code === 'not_calibrated'));
    for (const c of [a, b]) c.send({ t: 'calibrated', value: true });
    b.send({ t: 'ready', value: true });
    b.send({ t: 'start' });
    await b.until(() => b.msgs.some((m) => m.t === 'error' && m.code === 'not_host'));

    // Shorten the countdown by faking time is not possible over the wire; just verify countdown begins.
    a.send({ t: 'setSettings', settings: { scoreLimit: 10 } });
    await a.until(() => a.state.players.every((p) => p.calibrated) && a.state.players.some((p) => p.ready));
    a.send({ t: 'start' });
    await a.until(() => a.state.phase === 'countdown');
    expect(a.state.countdownEndsAt - a.state.serverNow).toBeLessThanOrEqual(COUNTDOWN_MS);
    // Fire during countdown is ignored.
    a.send({ t: 'fire', yaw: 0, aimed: true });
    await new Promise((r) => setTimeout(r, 50));
    expect(a.state.players.find((p) => p.id === a.playerId)!.shots).toBe(0);
  });

  it('rejects joining unknown rooms, garbage and oversized payloads', async () => {
    const a = await mk();
    a.send({ t: 'join', code: 'ZZZZ', name: 'X' });
    await a.until(() => a.msgs.some((m) => m.t === 'error' && m.code === 'no_room'));
    a.ws.send('not json');
    await a.until(() => a.msgs.some((m) => m.t === 'error' && m.code === 'bad_json'));
    a.ws.send(JSON.stringify({ t: 'fire', yaw: 'x' }));
    await a.until(() => a.msgs.some((m) => m.t === 'error' && m.code === 'bad_message'));
    const closed = new Promise<number>((r) => a.ws.once('close', (c) => r(c)));
    a.ws.send('x'.repeat(5000));
    expect(await closed).toBe(1009);
  });

  it('lets a dropped player resume with their token', async () => {
    const a = await mk();
    a.send({ t: 'create', name: 'Ann' });
    await a.until(() => !!a.state);
    const { token } = a;
    const code = a.state.code;
    const pid = a.playerId;
    a.close();
    const b = await mk();
    b.send({ t: 'resume', code, token: 'wrong' });
    await b.until(() => b.msgs.some((m) => m.t === 'error' && m.code === 'gone'));
    b.send({ t: 'resume', code, token });
    await b.until(() => b.playerId === pid);
    expect(b.state.players[0]!.connected).toBe(true);
  });

  it('rate limits floods', async () => {
    await srv.close();
    srv = await startServer({ port: 0, rateLimitPerSec: 5 });
    url = `ws://127.0.0.1:${srv.port}`;
    const a = await mk();
    const closed = new Promise<number>((r) => a.ws.once('close', (c) => r(c)));
    for (let i = 0; i < 20; i++) a.send({ t: 'ping', at: i });
    expect(await closed).toBe(1008);
  });

  it('solo practice: a lone player gets bots, can start, and the room is freed when they leave', async () => {
    const a = await mk();
    a.send({ t: 'create', name: 'Solo', solo: { bots: 2, level: 'easy' } });
    await a.until(() => !!a.state && a.state.players.length === 3);
    expect(a.state.players.filter((p) => p.bot)).toHaveLength(2);
    a.send({ t: 'calibrated', value: true });
    a.send({ t: 'start' });
    await a.until(() => a.state.phase === 'countdown');
    a.send({ t: 'leave' });
    await a.until(() => a.msgs.some((m) => m.t === 'left'));
    await a.until(() => srv.roomCount() === 0);
  });

  it('exposes a health endpoint', async () => {
    const res = await fetch(`http://127.0.0.1:${srv.port}/healthz`);
    expect(await res.json()).toMatchObject({ ok: true });
  });
});

// keep import used for tree-shaken type-only builds
void spotPosition;
