import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type Server as HttpServer } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  GameError,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  Room,
  parseClientMessage,
  type ClientMessage,
  type GameEvent,
  type ServerMessage,
} from '../../shared/src/index';

export interface ServerOptions {
  port?: number;
  maxRooms?: number;
  /** Rooms with no connected players are deleted after this many ms. */
  emptyRoomTtlMs?: number;
  tickMs?: number;
  /** Messages per second allowed per socket before it is dropped. */
  rateLimitPerSec?: number;
}

interface Session {
  playerId: string;
  token: string;
  roomCode: string;
  socket: WebSocket | null;
}

interface RoomEntry {
  room: Room;
  sessions: Map<string, Session>; // by playerId
  emptySince: number;
}

const MAX_PAYLOAD = 2048;

export interface RunningServer {
  http: HttpServer;
  port: number;
  close(): Promise<void>;
  roomCount(): number;
}

export function startServer(opts: ServerOptions = {}): Promise<RunningServer> {
  const maxRooms = opts.maxRooms ?? 200;
  const emptyTtl = opts.emptyRoomTtlMs ?? 60_000;
  const tickMs = opts.tickMs ?? 100;
  const rateLimit = opts.rateLimitPerSec ?? 60;

  const rooms = new Map<string, RoomEntry>();
  const bySocket = new WeakMap<WebSocket, Session>();

  const http = createServer((req, res) => {
    if (req.url === '/healthz') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
      return;
    }
    res.writeHead(404).end();
  });
  const wss = new WebSocketServer({ server: http, maxPayload: MAX_PAYLOAD });

  const send = (ws: WebSocket | null, msg: ServerMessage) => {
    if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
  };
  const broadcast = (entry: RoomEntry, msg: ServerMessage) => {
    const data = JSON.stringify(msg);
    for (const s of entry.sessions.values()) {
      if (s.socket && s.socket.readyState === s.socket.OPEN) s.socket.send(data);
    }
  };
  const pushState = (entry: RoomEntry) => broadcast(entry, { t: 'state', state: entry.room.snapshot() });

  const newCode = (): string => {
    for (let i = 0; i < 50; i++) {
      const bytes = randomBytes(ROOM_CODE_LENGTH);
      let code = '';
      for (const b of bytes) code += ROOM_CODE_ALPHABET[b % ROOM_CODE_ALPHABET.length];
      if (!rooms.has(code)) return code;
    }
    throw new GameError('busy', 'Could not allocate a room code.');
  };

  const createRoom = (): RoomEntry => {
    if (rooms.size >= maxRooms) throw new GameError('busy', 'Server is busy. Try again shortly.');
    const code = newCode();
    const entry: RoomEntry = { room: null as unknown as Room, sessions: new Map(), emptySince: 0 };
    entry.room = new Room(code, Date.now, (event: GameEvent) => broadcast(entry, { t: 'event', event }));
    rooms.set(code, entry);
    return entry;
  };

  const attach = (entry: RoomEntry, ws: WebSocket, playerId: string, token: string) => {
    const session: Session = { playerId, token, roomCode: entry.room.code, socket: ws };
    entry.sessions.set(playerId, session);
    bySocket.set(ws, session);
    entry.emptySince = 0;
    send(ws, { t: 'joined', code: entry.room.code, playerId, token, state: entry.room.snapshot() });
    pushState(entry);
  };

  const detach = (ws: WebSocket, explicit: boolean) => {
    const session = bySocket.get(ws);
    if (!session) return;
    bySocket.delete(ws);
    const entry = rooms.get(session.roomCode);
    if (!entry) return;
    if (session.socket === ws) session.socket = null;
    if (explicit) {
      entry.sessions.delete(session.playerId);
      entry.room.removePlayer(session.playerId);
    } else {
      entry.room.setConnected(session.playerId, false);
    }
    markEmpty(entry);
    pushState(entry);
  };

  const markEmpty = (entry: RoomEntry) => {
    if (entry.room.connectedCount() === 0 && !entry.emptySince) entry.emptySince = Date.now();
  };

  const handle = (ws: WebSocket, msg: ClientMessage) => {
    if (msg.t === 'ping') return send(ws, { t: 'pong', at: msg.at, serverNow: Date.now() });

    let session = bySocket.get(ws);

    if (msg.t === 'create' || msg.t === 'join' || msg.t === 'resume') {
      if (session) throw new GameError('already_joined', 'Leave your current room first.');
      if (msg.t === 'resume') {
        const entry = rooms.get(msg.code);
        const s = [...(entry?.sessions.values() ?? [])].find((x) => x.token === msg.token);
        if (!entry || !s || !entry.room.has(s.playerId)) throw new GameError('gone', 'That session has expired.');
        if (s.socket && s.socket !== ws) {
          bySocket.delete(s.socket);
          s.socket.close(4000, 'replaced');
        }
        entry.room.setConnected(s.playerId, true);
        attach(entry, ws, s.playerId, s.token);
        return;
      }
      const playerId = randomUUID();
      const token = randomBytes(24).toString('base64url');
      let entry: RoomEntry;
      if (msg.t === 'create') {
        entry = createRoom();
        try {
          entry.room.addPlayer(playerId, msg.name);
          if (msg.solo) for (let i = 0; i < msg.solo.bots; i++) entry.room.addBot(playerId, msg.solo.level);
        } catch (e) {
          rooms.delete(entry.room.code);
          throw e;
        }
      } else {
        const found = rooms.get(msg.code);
        if (!found) throw new GameError('no_room', 'No room with that code.');
        entry = found;
        entry.room.addPlayer(playerId, msg.name);
      }
      attach(entry, ws, playerId, token);
      return;
    }

    if (!session) throw new GameError('not_joined', 'Join a room first.');
    const entry = rooms.get(session.roomCode);
    if (!entry) throw new GameError('no_room', 'Room closed.');
    const room = entry.room;
    const id = session.playerId;

    switch (msg.t) {
      case 'leave':
        detach(ws, true);
        send(ws, { t: 'left' });
        return;
      case 'addBot':
        room.addBot(id, msg.level);
        break;
      case 'removeBot':
        room.removeBot(id, msg.id);
        break;
      case 'setSpot':
        room.setSpot(id, msg.spot);
        break;
      case 'setWeapon':
        room.setWeapon(id, msg.weapon);
        break;
      case 'setSettings':
        room.setSettings(id, msg.settings);
        break;
      case 'calibrated':
        room.setCalibrated(id, msg.value);
        break;
      case 'ready':
        room.setReady(id, msg.value);
        break;
      case 'start':
        room.start(id);
        break;
      case 'rematch':
        room.rematch(id);
        break;
      case 'reload':
        room.reload(id);
        break;
      case 'fire':
        room.fire(id, msg.yaw, msg.aimed);
        break;
    }
    pushState(entry);
  };

  wss.on('connection', (ws) => {
    let windowStart = Date.now();
    let count = 0;
    ws.on('message', (data, isBinary) => {
      const now = Date.now();
      if (now - windowStart >= 1000) {
        windowStart = now;
        count = 0;
      }
      if (++count > rateLimit) {
        ws.close(1008, 'rate limit');
        return;
      }
      if (isBinary) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(data.toString());
      } catch {
        return send(ws, { t: 'error', code: 'bad_json', message: 'Malformed message.' });
      }
      const msg = parseClientMessage(parsed);
      if (!msg) return send(ws, { t: 'error', code: 'bad_message', message: 'Invalid message.' });
      try {
        handle(ws, msg);
      } catch (e) {
        if (e instanceof GameError) send(ws, { t: 'error', code: e.code, message: e.message });
        else {
          console.error('handler error', e);
          send(ws, { t: 'error', code: 'internal', message: 'Something went wrong.' });
        }
      }
    });
    ws.on('close', () => detach(ws, false));
    ws.on('error', () => detach(ws, false));
  });

  const timer = setInterval(() => {
    const now = Date.now();
    for (const [code, entry] of rooms) {
      if (entry.room.tick()) pushState(entry);
      // forget sessions whose players were pruned by the engine
      for (const [pid] of entry.sessions) if (!entry.room.has(pid)) entry.sessions.delete(pid);
      markEmpty(entry);
      if (entry.room.humanCount() === 0 || (entry.emptySince && now - entry.emptySince > emptyTtl)) {
        rooms.delete(code);
      }
    }
  }, tickMs);

  return new Promise((resolve) => {
    http.listen(opts.port ?? 0, () => {
      const addr = http.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        http,
        port,
        roomCount: () => rooms.size,
        close: () =>
          new Promise<void>((done) => {
            clearInterval(timer);
            for (const c of wss.clients) c.terminate();
            wss.close(() => http.close(() => done()));
          }),
      });
    });
  });
}
