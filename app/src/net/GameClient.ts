import type { ClientMessage, GameEvent, RoomState, ServerMessage, SoloOptions } from '../../../shared/src/index';

export type ConnStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting';

export interface Snapshot {
  status: ConnStatus;
  state: RoomState | null;
  playerId: string;
  error: string | null;
  /** Round-trip time in ms, or 0 when unknown. */
  rttMs: number;
}

type Listener = () => void;
type EventListener = (e: GameEvent) => void;

const RESUME_DELAYS_MS = [500, 1000, 2000, 3000, 5000, 5000, 5000, 5000];

/**
 * Thin WebSocket wrapper. Keeps the latest room snapshot, estimates the server
 * clock offset, and transparently resumes the session after a dropped connection.
 */
export class GameClient {
  private ws: WebSocket | null = null;
  private snap: Snapshot = { status: 'idle', state: null, playerId: '', error: null, rttMs: 0 };
  private listeners = new Set<Listener>();
  private eventListeners = new Set<EventListener>();
  private clockOffset = 0;
  private session: { code: string; token: string } | null = null;
  private url = '';
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private retry = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private intentionalClose = false;

  /* ---- external-store API (useSyncExternalStore) ---- */
  subscribe = (l: Listener) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  getSnapshot = () => this.snap;
  onEvent(l: EventListener) {
    this.eventListeners.add(l);
    return () => {
      this.eventListeners.delete(l);
    };
  }

  /** Server-synchronised "now" in ms. */
  serverNow(): number {
    return Date.now() + this.clockOffset;
  }

  private set(patch: Partial<Snapshot>) {
    this.snap = { ...this.snap, ...patch };
    this.listeners.forEach((l) => l());
  }

  clearError() {
    if (this.snap.error) this.set({ error: null });
  }

  /* ---- connection ---- */

  private open(url: string, first: ClientMessage): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false;
      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch {
        reject(new Error('Invalid server address.'));
        return;
      }
      this.ws = ws;
      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          ws.close();
          reject(new Error('Could not reach the server.'));
        }
      }, 8000);
      ws.onopen = () => {
        clearTimeout(timeout);
        settled = true;
        ws.send(JSON.stringify(first));
        this.startPing();
        resolve();
      };
      ws.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(new Error('Could not reach the server.'));
        }
      };
      ws.onmessage = (ev) => this.onMessage(ev.data as string);
      ws.onclose = () => {
        clearTimeout(timeout);
        this.stopPing();
        if (this.ws === ws) this.ws = null;
        if (!settled) {
          settled = true;
          reject(new Error('Could not reach the server.'));
          return;
        }
        this.onClosed();
      };
    });
  }

  async create(url: string, name: string, solo?: SoloOptions): Promise<void> {
    await this.begin(url, solo ? { t: 'create', name, solo } : { t: 'create', name });
  }

  async join(url: string, code: string, name: string): Promise<void> {
    await this.begin(url, { t: 'join', code, name });
  }

  private async begin(url: string, msg: ClientMessage) {
    this.teardown();
    this.url = url;
    this.intentionalClose = false;
    this.set({ status: 'connecting', error: null, state: null, playerId: '' });
    try {
      await this.open(url, msg);
    } catch (e) {
      this.set({ status: 'idle', error: (e as Error).message });
      throw e;
    }
  }

  leave() {
    this.send({ t: 'leave' });
    this.teardown();
    this.set({ status: 'idle', state: null, playerId: '', error: null });
  }

  private teardown() {
    this.intentionalClose = true;
    this.session = null;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.stopPing();
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onclose = null;
      ws.onerror = null;
      ws.onmessage = null;
      try {
        ws.close();
      } catch {
        /* ignore */
      }
    }
  }

  private onClosed() {
    if (this.intentionalClose || !this.session) {
      this.set({ status: 'idle', state: null });
      return;
    }
    this.set({ status: 'reconnecting' });
    this.scheduleResume();
  }

  private scheduleResume() {
    const delay = RESUME_DELAYS_MS[this.retry];
    if (delay === undefined || !this.session) {
      this.session = null;
      this.retry = 0;
      this.set({ status: 'idle', state: null, error: 'Connection lost.' });
      return;
    }
    this.retry++;
    this.retryTimer = setTimeout(async () => {
      if (!this.session) return;
      try {
        await this.open(this.url, { t: 'resume', code: this.session.code, token: this.session.token });
      } catch {
        this.scheduleResume();
      }
    }, delay);
  }

  /* ---- messaging ---- */

  send(msg: ClientMessage) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(msg));
  }

  private onMessage(raw: string) {
    let msg: ServerMessage;
    try {
      msg = JSON.parse(raw) as ServerMessage;
    } catch {
      return;
    }
    switch (msg.t) {
      case 'joined':
        this.session = { code: msg.code, token: msg.token };
        this.retry = 0;
        this.syncClock(msg.state.serverNow);
        this.set({ status: 'connected', playerId: msg.playerId, state: msg.state, error: null });
        break;
      case 'state':
        this.syncClock(msg.state.serverNow, true);
        this.set({ state: msg.state });
        break;
      case 'event':
        this.eventListeners.forEach((l) => l(msg.event));
        break;
      case 'error':
        if (msg.code === 'gone') {
          this.session = null;
          this.teardown();
          this.set({ status: 'idle', state: null, error: 'Your session expired.' });
        } else {
          this.set({ error: msg.message });
        }
        break;
      case 'left':
        break;
      case 'pong': {
        const rtt = Date.now() - msg.at;
        this.clockOffset = msg.serverNow + rtt / 2 - Date.now();
        this.set({ rttMs: rtt });
        break;
      }
    }
  }

  /** Coarse offset from state pushes; refined by pings. State pushes carry one-way latency, so only seed it. */
  private syncClock(serverNow: number, onlyIfUnset = false) {
    if (onlyIfUnset && this.clockOffset !== 0) return;
    this.clockOffset = serverNow - Date.now();
  }

  private startPing() {
    this.stopPing();
    const ping = () => this.send({ t: 'ping', at: Date.now() });
    ping();
    this.pingTimer = setInterval(ping, 4000);
  }

  private stopPing() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }
}
