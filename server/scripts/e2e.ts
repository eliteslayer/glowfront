/**
 * End-to-end smoke test over real WebSockets and real time (~15 s).
 * Two bots join a room, calibrate, start, and one eliminates the other.
 *
 *   npm run e2e            # spins up its own in-process server
 *   npm run e2e -- ws://host:8080   # against a running server
 */
import WebSocket from 'ws';
import { startServer } from '../src/server';
import {
  spotPosition,
  type ClientMessage,
  type GameEvent,
  type RoomState,
  type ServerMessage,
} from '../../shared/src/index';

class Bot {
  ws: WebSocket;
  state!: RoomState;
  id = '';
  events: GameEvent[] = [];
  errors: string[] = [];
  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.on('message', (d) => {
      const m = JSON.parse(d.toString()) as ServerMessage;
      if (m.t === 'joined') {
        this.id = m.playerId;
        this.state = m.state;
      } else if (m.t === 'state') this.state = m.state;
      else if (m.t === 'event') this.events.push(m.event);
      else if (m.t === 'error') this.errors.push(m.message);
    });
  }
  ready() {
    return new Promise<void>((r) => this.ws.once('open', () => r()));
  }
  send(m: ClientMessage) {
    this.ws.send(JSON.stringify(m));
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(pred: () => boolean, ms: number, what: string) {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`);
    await sleep(20);
  }
}

async function main() {
  const external = process.argv[2];
  const local = external ? null : await startServer({ port: 0 });
  const url = external ?? `ws://127.0.0.1:${local!.port}`;
  console.log('server:', url);

  const a = new Bot(url);
  const b = new Bot(url);
  await Promise.all([a.ready(), b.ready()]);
  a.send({ t: 'create', name: 'AlphaBot' });
  await until(() => !!a.state, 3000, 'room creation');
  b.send({ t: 'join', code: a.state.code, name: 'BetaBot' });
  await until(() => a.state.players.length === 2, 3000, 'second player');
  console.log('room', a.state.code, 'with', a.state.players.map((p) => p.name).join(', '));

  a.send({ t: 'calibrated', value: true });
  b.send({ t: 'calibrated', value: true });
  b.send({ t: 'ready', value: true });
  await until(() => a.state.players.every((p) => p.calibrated) && a.state.players.some((p) => p.ready), 2000, 'ready');
  a.send({ t: 'start' });
  await until(() => a.state.phase === 'countdown', 2000, 'countdown');
  console.log('countdown started; waiting for GO …');
  await until(() => a.state.phase === 'live', 15_000, 'live phase');
  console.log('LIVE');

  const r = a.state.settings.arenaRadiusM;
  const me = a.state.players.find((p) => p.id === a.id)!;
  const foe = a.state.players.find((p) => p.id === b.id)!;
  const p0 = spotPosition(me.spot!, r);
  const p1 = spotPosition(foe.spot!, r);
  const yaw = Math.atan2(p1.y - p0.y, p1.x - p0.x);

  for (let i = 0; i < 4; i++) {
    a.send({ t: 'fire', yaw, aimed: true });
    await sleep(400);
  }
  await until(() => a.events.some((e) => e.type === 'kill'), 3000, 'kill event');
  const after = b.state.players.find((p) => p.id === b.id)!;
  if (after.alive) throw new Error('victim should be eliminated');
  const shooter = a.state.players.find((p) => p.id === a.id)!;
  console.log(`OK: ${shooter.name} has ${shooter.kills} kill(s), ${shooter.hits}/${shooter.shots} shots landed`);

  a.ws.close();
  b.ws.close();
  await local?.close();
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error('E2E FAILED:', e);
    process.exit(1);
  },
);
