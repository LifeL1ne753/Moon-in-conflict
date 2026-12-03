import type { EarthContinentId } from '../config/themes';
import type {
  BotDifficulty,
  MatchMode,
  OwnerId,
  PlanetId,
  SlotKind,
  TeamColorId,
  TeamId
} from '../types/game';
import {
  DEFAULT_WS_PORT,
  type ClientMessage,
  type FilteredMatchSnapshot,
  type LobbyState,
  type PauseStatePayload,
  type PlayerIntent,
  type ServerMessage
} from './protocol';

const STORAGE_KEY = 'moon_in_conflict_reconnect_v1';

export interface StoredReconnectInfo {
  wsUrl: string;
  roomCode: string;
  sessionToken: string;
  slot: OwnerId;
  savedAtMs: number;
}

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface WsClientCallbacks {
  onConnectionChange: (state: ConnectionState) => void;
  onRoomJoined: (roomCode: string, slot: OwnerId, lobby: LobbyState) => void;
  onLobbyUpdate: (lobby: LobbyState) => void;
  onMatchStarted: (payload: Extract<ServerMessage, { type: 'MATCH_STARTED' }>) => void;
  onSnapshot: (snapshot: FilteredMatchSnapshot) => void;
  onPauseState: (pause: PauseStatePayload) => void;
  onToast: (message: string, variant: 'info' | 'danger') => void;
  onError: (message: string) => void;
}

export function getDefaultWsUrl(): string {
  const params = new URLSearchParams(window.location.search);
  const override = params.get('ws');
  if (override && (override.startsWith('ws://') || override.startsWith('wss://'))) {
    return override;
  }
  if (window.location.protocol === 'https:') {
    return `wss://${window.location.host}/ws`;
  }
  const host = window.location.hostname || 'localhost';
  return `ws://${host}:${DEFAULT_WS_PORT}`;
}

export function loadStoredReconnectInfo(): StoredReconnectInfo | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredReconnectInfo;
    if (!parsed.roomCode || !parsed.sessionToken || !parsed.wsUrl) return null;
    // Älter als 15 Minuten verwerfen
    if (Date.now() - parsed.savedAtMs > 15 * 60 * 1000) {
      sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearStoredReconnectInfo(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

/**
 * WebSocket-Netzwerkclient mit automatischem Sitzungs-Token-Reconnect
 * für instabile Mobilfunk-/WLAN-Verbindungen.
 */
export class GameWsClient {
  private readonly callbacks: WsClientCallbacks;
  private ws: WebSocket | null = null;
  private wsUrl = getDefaultWsUrl();
  private state: ConnectionState = 'disconnected';

  private roomCode: string | null = null;
  private sessionToken: string | null = null;
  private slot: OwnerId | null = null;
  private inActiveMatch = false;
  private intentionalClose = false;
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;

  constructor(callbacks: WsClientCallbacks) {
    this.callbacks = callbacks;
  }

  getConnectionState(): ConnectionState {
    return this.state;
  }

  getCurrentRoomCode(): string | null {
    return this.roomCode;
  }

  getCurrentSlot(): OwnerId | null {
    return this.slot;
  }

  setServerUrl(url: string): void {
    const trimmed = url.trim();
    if (trimmed) this.wsUrl = trimmed;
  }

  getServerUrl(): string {
    return this.wsUrl;
  }

  createRoom(
    mode: MatchMode,
    playerName: string,
    preferredColor: TeamColorId,
    continent: EarthContinentId
  ): void {
    this.connectAndSend({
      type: 'CREATE_ROOM',
      mode,
      playerName,
      preferredColor,
      continent
    });
  }

  joinRoom(roomCode: string, playerName: string): void {
    this.connectAndSend({
      type: 'JOIN_ROOM',
      roomCode: roomCode.trim().toUpperCase(),
      playerName
    });
  }

  reconnectWithStored(info: StoredReconnectInfo): void {
    this.wsUrl = info.wsUrl;
    this.roomCode = info.roomCode;
    this.sessionToken = info.sessionToken;
    this.slot = info.slot;
    this.connectAndSend({
      type: 'RECONNECT',
      roomCode: info.roomCode,
      sessionToken: info.sessionToken
    });
  }

  selectColor(color: TeamColorId): void {
    this.send({ type: 'SELECT_COLOR', color });
  }

  selectTeam(team: TeamId): void {
    this.send({ type: 'SELECT_TEAM', team });
  }

  selectSlot(slot: OwnerId): void {
    this.send({ type: 'SELECT_SLOT', slot });
  }

  configureSlot(
    slot: OwnerId,
    kind: SlotKind,
    botDifficulty?: BotDifficulty,
    color?: TeamColorId
  ): void {
    this.send({ type: 'CONFIGURE_SLOT', slot, kind, botDifficulty, color });
  }

  selectContinent(continent: EarthContinentId): void {
    this.send({ type: 'SELECT_CONTINENT', continent });
  }

  setReady(ready: boolean): void {
    this.send({ type: 'SET_READY', ready });
  }

  startMatch(): void {
    this.send({ type: 'START_MATCH' });
  }

  sendIntent(planet: PlanetId, intent: PlayerIntent): void {
    this.send({ type: 'COMMAND', planet, intent });
  }

  leaveRoomOrMatch(): void {
    this.inActiveMatch = false;
    this.intentionalClose = true;
    this.clearReconnectTimer();
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.send({ type: 'LEAVE_MATCH' });
    }
    this.roomCode = null;
    this.sessionToken = null;
    this.slot = null;
    clearStoredReconnectInfo();
    this.closeSocketOnly();
    this.setState('disconnected');
  }

  retryReconnectNow(): void {
    if (!this.roomCode || !this.sessionToken) return;
    this.clearReconnectTimer();
    this.reconnectAttempts = 0;
    this.connectAndSend({
      type: 'RECONNECT',
      roomCode: this.roomCode,
      sessionToken: this.sessionToken
    });
  }

  private connectAndSend(initialMessage: ClientMessage): void {
    this.intentionalClose = false;
    this.clearReconnectTimer();
    this.closeSocketOnly();
    this.setState(this.inActiveMatch ? 'reconnecting' : 'connecting');

    let socket: WebSocket;
    try {
      socket = new WebSocket(this.wsUrl);
    } catch {
      this.setState('disconnected');
      this.callbacks.onError(`Ungültige Server-Adresse: ${this.wsUrl}`);
      return;
    }

    this.ws = socket;

    socket.addEventListener('open', () => {
      if (this.ws !== socket) return;
      this.reconnectAttempts = 0;
      this.setState('connected');
      socket.send(JSON.stringify(initialMessage));
    });

    socket.addEventListener('message', (event) => {
      if (this.ws !== socket) return;
      this.handleRawMessage(String(event.data));
    });

    socket.addEventListener('close', () => {
      if (this.ws !== socket) return;
      this.ws = null;
      if (this.intentionalClose) {
        this.setState('disconnected');
        return;
      }
      if (this.inActiveMatch && this.roomCode && this.sessionToken) {
        this.scheduleAutoReconnect();
      } else {
        this.setState('disconnected');
        const hint = this.wsUrl.startsWith('wss://')
          ? 'Bitte Server-Status prüfen oder Adresse anpassen.'
          : 'Läuft der Server mit "npm run dev:full"?';
        this.callbacks.onError(`Verbindung zum Server (${this.wsUrl}) verloren. ${hint}`);
      }
    });

    socket.addEventListener('error', () => {
      // close event handles reconnect/error messaging
    });
  }

  private handleRawMessage(raw: string): void {
    let msg: ServerMessage;
    try {
      msg = JSON.parse(raw) as ServerMessage;
    } catch {
      return;
    }

    switch (msg.type) {
      case 'ROOM_JOINED':
        this.roomCode = msg.roomCode;
        this.sessionToken = msg.sessionToken;
        this.slot = msg.slot;
        this.saveReconnectInfo();
        this.callbacks.onRoomJoined(msg.roomCode, msg.slot, msg.lobby);
        break;

      case 'LOBBY_UPDATE':
        this.callbacks.onLobbyUpdate(msg.lobby);
        break;

      case 'MATCH_STARTED':
        this.roomCode = msg.roomCode;
        this.slot = msg.slot;
        this.inActiveMatch = !msg.snapshot.matchResult;
        this.saveReconnectInfo();
        this.callbacks.onMatchStarted(msg);
        break;

      case 'STATE_SNAPSHOT':
        if (msg.snapshot.matchResult) {
          this.inActiveMatch = false;
          clearStoredReconnectInfo();
        }
        this.callbacks.onSnapshot(msg.snapshot);
        break;

      case 'PAUSE_STATE':
        this.callbacks.onPauseState(msg.pause);
        break;

      case 'TOAST':
        this.callbacks.onToast(msg.message, msg.variant);
        break;

      case 'COMMAND_REJECTED':
        this.callbacks.onToast(msg.reason, 'danger');
        break;

      case 'ERROR':
        if (this.inActiveMatch && msg.message.includes('existiert nicht mehr')) {
          this.inActiveMatch = false;
          clearStoredReconnectInfo();
        }
        this.callbacks.onError(msg.message);
        break;

      case 'PONG':
        break;
    }
  }

  private scheduleAutoReconnect(): void {
    if (this.reconnectTimer !== null) return;
    this.setState('reconnecting');
    this.reconnectAttempts++;
    const delayMs = Math.min(4000, 700 + this.reconnectAttempts * 550);

    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.inActiveMatch || !this.roomCode || !this.sessionToken) return;
      this.connectAndSend({
        type: 'RECONNECT',
        roomCode: this.roomCode,
        sessionToken: this.sessionToken
      });
    }, delayMs);
  }

  private saveReconnectInfo(): void {
    if (!this.roomCode || !this.sessionToken || !this.slot) return;
    const data: StoredReconnectInfo = {
      wsUrl: this.wsUrl,
      roomCode: this.roomCode,
      sessionToken: this.sessionToken,
      slot: this.slot,
      savedAtMs: Date.now()
    };
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // ignore storage errors
    }
  }

  private send(msg: ClientMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(msg));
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

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private setState(next: ConnectionState): void {
    if (this.state === next) return;
    this.state = next;
    this.callbacks.onConnectionChange(next);
  }
}
