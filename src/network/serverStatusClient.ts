import type { LeaderboardEntry, ServerCapacityStatus, ServerMessage } from './protocol';
import { getDefaultWsUrl } from './reconnectStorage';

export type ServerStatusConnection = 'connecting' | 'online' | 'offline';

const RETRY_DELAY_MS = 4000;

export function wsUrlToHttpEndpoint(wsUrl: string, path: string): string | null {
  try {
    const trimmed = wsUrl.trim();
    if (!trimmed.startsWith('ws://') && !trimmed.startsWith('wss://')) return null;
    const httpBase = trimmed.replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:');
    const url = new URL(httpBase);
    url.pathname = path;
    url.search = '';
    return url.toString();
  } catch {
    return null;
  }
}

export async function fetchServerLeaderboard(wsUrl: string): Promise<LeaderboardEntry[] | null> {
  const endpoint = wsUrlToHttpEndpoint(wsUrl, '/leaderboard');
  if (!endpoint) return null;
  try {
    const res = await fetch(endpoint, { method: 'GET', cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as { leaderboard?: unknown };
    if (!Array.isArray(data.leaderboard)) return null;
    return data.leaderboard
      .filter(
        (item): item is LeaderboardEntry =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as LeaderboardEntry).name === 'string' &&
          typeof (item as LeaderboardEntry).score === 'number' &&
          Number.isFinite((item as LeaderboardEntry).score)
      )
      .slice(0, 5)
      .map((item) => ({
        name: item.name.trim().slice(0, 16),
        score: Math.max(0, Math.floor(item.score))
      }));
  } catch {
    return null;
  }
}

/**
 * Passiver WebSocket-Status-Client für das Hauptmenü:
 * Empfängt Live-Kapazitätsupdates (SERVER_STATUS) vom Server,
 * ohne im Offline-/Lokal-Modus Fehlermeldungen anzuzeigen.
 */
export class ServerStatusClient {
  private readonly onStatus: (
    status: ServerCapacityStatus | null,
    connection: ServerStatusConnection
  ) => void;

  private ws: WebSocket | null = null;
  private wsUrl = getDefaultWsUrl();
  private active = false;
  private retryTimer: number | null = null;

  constructor(
    onStatus: (
      status: ServerCapacityStatus | null,
      connection: ServerStatusConnection
    ) => void
  ) {
    this.onStatus = onStatus;
  }

  start(wsUrl?: string): void {
    const nextUrl = (wsUrl ?? this.wsUrl).trim() || getDefaultWsUrl();
    const urlChanged = nextUrl !== this.wsUrl;
    this.wsUrl = nextUrl;

    if (this.active && !urlChanged && this.ws && this.ws.readyState <= WebSocket.OPEN) {
      return;
    }

    this.active = true;
    this.clearRetryTimer();
    this.closeSocketOnly();
    this.connect();
  }

  setServerUrl(wsUrl: string): void {
    const nextUrl = wsUrl.trim() || getDefaultWsUrl();
    if (nextUrl === this.wsUrl) return;
    this.wsUrl = nextUrl;
    if (this.active) {
      this.clearRetryTimer();
      this.closeSocketOnly();
      this.connect();
    }
  }

  stop(): void {
    this.active = false;
    this.clearRetryTimer();
    this.closeSocketOnly();
  }

  private connect(): void {
    if (!this.active) return;
    if (!this.wsUrl.startsWith('ws://') && !this.wsUrl.startsWith('wss://')) {
      this.onStatus(null, 'offline');
      return;
    }

    this.onStatus(null, 'connecting');
    let socket: WebSocket;
    try {
      socket = new WebSocket(this.wsUrl);
    } catch {
      this.onStatus(null, 'offline');
      this.scheduleRetry();
      return;
    }

    this.ws = socket;

    socket.addEventListener('message', (event) => {
      if (this.ws !== socket || !this.active) return;
      try {
        const msg = JSON.parse(String(event.data)) as ServerMessage;
        if (msg.type === 'SERVER_STATUS') {
          this.onStatus(
            {
              activeRooms: msg.activeRooms,
              maxRooms: msg.maxRooms,
              leaderboard: msg.leaderboard
            },
            'online'
          );
        }
      } catch {
        // ignore malformed status payloads
      }
    });

    socket.addEventListener('close', () => {
      if (this.ws !== socket) return;
      this.ws = null;
      if (!this.active) return;
      this.onStatus(null, 'offline');
      this.scheduleRetry();
    });

    socket.addEventListener('error', () => {
      // handled silently by close event
    });
  }

  private scheduleRetry(): void {
    if (!this.active || this.retryTimer !== null) return;
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      if (this.active) this.connect();
    }, RETRY_DELAY_MS);
  }

  private clearRetryTimer(): void {
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private closeSocketOnly(): void {
    if (!this.ws) return;
    const old = this.ws;
    this.ws = null;
    try {
      old.close();
    } catch {
      // ignore close errors
    }
  }
}
