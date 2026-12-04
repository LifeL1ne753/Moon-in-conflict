import { WebSocket } from 'ws';
import { DEFAULT_EARTH_CONTINENT } from '../config/themes';
import {
  EMPTY_LOBBY_GRACE_SEC,
  MAX_ACTIVE_ROOMS as PROTOCOL_MAX_ACTIVE_ROOMS,
  WAITING_LOBBY_IDLE_TIMEOUT_SEC,
  type ClientMessage,
  type LeaderboardEntry,
  type ServerCapacityStatus,
  type ServerMessage
} from '../network/protocol';
import { LeaderboardStore } from './leaderboard';
import { MatchRoom } from './matchRoom';

export const MAX_ACTIVE_ROOMS = PROTOCOL_MAX_ACTIVE_ROOMS;
export const EMPTY_LOBBY_GRACE_MS = EMPTY_LOBBY_GRACE_SEC * 1000;
export const WAITING_LOBBY_IDLE_TIMEOUT_MS = WAITING_LOBBY_IDLE_TIMEOUT_SEC * 1000;

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 5;
const ROOM_IDLE_CLEANUP_MS = 10 * 60 * 1000;

export interface RoomManagerOptions {
  maxActiveRooms?: number;
  emptyLobbyGraceMs?: number;
  waitingLobbyIdleMs?: number;
  leaderboardFilePath?: string;
}

export function resolveMaxActiveRooms(
  envValue: string | undefined = process.env.MAX_ROOMS
): number {
  if (!envValue) return MAX_ACTIVE_ROOMS;
  const parsed = Number.parseInt(envValue.trim(), 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : MAX_ACTIVE_ROOMS;
}

export class RoomManager {
  private readonly maxActiveRooms: number;
  private readonly emptyLobbyGraceMs: number;
  private readonly waitingLobbyIdleMs: number;
  private readonly rooms = new Map<string, MatchRoom>();
  private readonly socketToRoom = new Map<WebSocket, MatchRoom>();
  private readonly connectedSockets = new Set<WebSocket>();
  private readonly leaderboard: LeaderboardStore;

  constructor(options: RoomManagerOptions = {}) {
    this.maxActiveRooms =
      options.maxActiveRooms !== undefined && options.maxActiveRooms >= 1
        ? Math.floor(options.maxActiveRooms)
        : resolveMaxActiveRooms();
    this.emptyLobbyGraceMs = options.emptyLobbyGraceMs ?? EMPTY_LOBBY_GRACE_MS;
    this.waitingLobbyIdleMs = options.waitingLobbyIdleMs ?? WAITING_LOBBY_IDLE_TIMEOUT_MS;
    this.leaderboard = new LeaderboardStore(options.leaderboardFilePath);
  }

  getRoomCount(): number {
    return this.rooms.size;
  }

  getMaxRooms(): number {
    return this.maxActiveRooms;
  }

  getLeaderboard(): LeaderboardEntry[] {
    return this.leaderboard.getTop5();
  }

  getServerStatus(): ServerCapacityStatus {
    return {
      activeRooms: this.rooms.size,
      maxRooms: this.maxActiveRooms,
      leaderboard: this.leaderboard.getTop5()
    };
  }

  handleConnect(ws: WebSocket): void {
    this.connectedSockets.add(ws);
    this.sendServerStatus(ws);
  }

  handleMessage(ws: WebSocket, raw: string): void {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw) as ClientMessage;
    } catch {
      this.sendError(ws, 'Ungültiges JSON-Nachrichtenformat');
      return;
    }

    if (!msg || typeof msg.type !== 'string') {
      this.sendError(ws, 'Fehlender Nachrichtentyp');
      return;
    }

    switch (msg.type) {
      case 'PING':
        this.send(ws, { type: 'PONG', clientTimeMs: msg.clientTimeMs, serverTimeMs: Date.now() });
        return;

      case 'CREATE_ROOM':
        this.onCreateRoom(ws, msg);
        return;

      case 'JOIN_ROOM':
        this.onJoinRoom(ws, msg);
        return;

      case 'RECONNECT':
        this.onReconnect(ws, msg);
        return;

      case 'SELECT_COLOR': {
        const ctx = this.requireSeated(ws);
        if (!ctx) return;
        const err = ctx.room.selectColor(ctx.seat, msg.color);
        if (err) this.sendError(ws, err);
        return;
      }

      case 'SELECT_TEAM': {
        const ctx = this.requireSeated(ws);
        if (!ctx) return;
        const err = ctx.room.selectTeam(ctx.seat, msg.team);
        if (err) this.sendError(ws, err);
        return;
      }

      case 'SELECT_SLOT': {
        const ctx = this.requireSeated(ws);
        if (!ctx) return;
        const err = ctx.room.selectSlot(ctx.seat, msg.slot);
        if (err) this.sendError(ws, err);
        return;
      }

      case 'CONFIGURE_SLOT': {
        const ctx = this.requireSeated(ws);
        if (!ctx) return;
        const err = ctx.room.configureSlot(
          ctx.seat,
          msg.slot,
          msg.kind,
          msg.botDifficulty,
          msg.color
        );
        if (err) this.sendError(ws, err);
        return;
      }

      case 'SELECT_CONTINENT': {
        const ctx = this.requireSeated(ws);
        if (!ctx) return;
        const err = ctx.room.selectContinent(ctx.seat, msg.continent);
        if (err) this.sendError(ws, err);
        return;
      }

      case 'SET_READY': {
        const ctx = this.requireSeated(ws);
        if (!ctx) return;
        ctx.room.setReady(ctx.seat, Boolean(msg.ready));
        return;
      }

      case 'START_MATCH': {
        const ctx = this.requireSeated(ws);
        if (!ctx) return;
        const err = ctx.room.requestHostStart(ctx.seat);
        if (err) this.sendError(ws, err);
        return;
      }

      case 'LEAVE_MATCH': {
        const ctx = this.requireSeated(ws);
        if (!ctx) return;
        this.socketToRoom.delete(ws);
        ctx.room.handleLeave(ctx.seat);
        if (ctx.room.status === 'finished' && ctx.room.isEmpty()) {
          this.closeRoom(ctx.room);
        } else if (ctx.room.isWaitingLobby() && !ctx.room.hasAnyHumanSeat()) {
          this.closeRoom(ctx.room);
        } else {
          this.sendServerStatus(ws);
        }
        return;
      }

      case 'COMMAND': {
        const ctx = this.requireSeated(ws);
        if (!ctx) return;
        ctx.room.handleCommand(ctx.seat, msg.planet, msg.intent);
        return;
      }

      default:
        this.sendError(ws, 'Unbekannte Client-Nachricht');
    }
  }

  handleDisconnect(ws: WebSocket): void {
    this.connectedSockets.delete(ws);
    this.detachSocketFromRoom(ws);
  }

  tickAll(dtSec: number, nowMs: number): void {
    for (const room of [...this.rooms.values()]) {
      room.tick(dtSec, nowMs, this.emptyLobbyGraceMs);

      if (room.status === 'finished' && room.isEmpty()) {
        this.closeRoom(room);
      } else if (room.isEmptyLobbyGraceExpired(nowMs, this.emptyLobbyGraceMs)) {
        this.closeRoom(room);
      } else if (room.isWaitingLobbyIdleExpired(nowMs, this.waitingLobbyIdleMs)) {
        this.closeRoom(room, 'Lobby wurde nach 5 Minuten Inaktivität automatisch geschlossen.');
      } else if (room.isEmpty() && nowMs - room.lastActivityAt > ROOM_IDLE_CLEANUP_MS) {
        this.closeRoom(room);
      }
    }
  }

  broadcastServerStatus(): void {
    const msg = this.buildServerStatusMessage();
    for (const ws of this.connectedSockets) {
      if (!this.socketToRoom.has(ws)) {
        this.send(ws, msg);
      }
    }
  }

  private onCreateRoom(
    ws: WebSocket,
    msg: Extract<ClientMessage, { type: 'CREATE_ROOM' }>
  ): void {
    if (this.rooms.size >= this.maxActiveRooms) {
      this.sendServerStatus(ws);
      this.sendError(
        ws,
        `Server-Limit erreicht: Es sind bereits ${this.rooms.size} von ${this.maxActiveRooms} Lobbys/Matches aktiv.`
      );
      return;
    }

    this.detachSocketFromRoom(ws);
    const code = this.generateUniqueRoomCode();
    const room = new MatchRoom(code, msg.continent ?? DEFAULT_EARTH_CONTINENT, (entries) => {
      if (this.leaderboard.recordCompletedMatchScores(entries)) {
        this.broadcastServerStatus();
      }
    });
    const seat = room.addSeat(ws, 'player', msg.playerName ?? 'Host', true, msg.preferredColor);

    this.rooms.set(code, room);
    this.socketToRoom.set(ws, room);

    this.send(ws, {
      type: 'ROOM_JOINED',
      roomCode: code,
      sessionToken: seat.sessionToken,
      slot: seat.slot,
      lobby: room.getLobbyState()
    });
    this.broadcastServerStatus();
  }

  private onJoinRoom(
    ws: WebSocket,
    msg: Extract<ClientMessage, { type: 'JOIN_ROOM' }>
  ): void {
    const code = (msg.roomCode ?? '').trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      this.sendError(ws, `Raum "${code}" wurde nicht gefunden`);
      return;
    }
    if (!room.isWaitingLobby()) {
      this.sendError(ws, 'Dieses Match läuft bereits oder ist beendet');
      return;
    }
    const freeSlot = room.findFreeJoinSlot();
    if (!freeSlot) {
      this.sendError(ws, `Raum ist bereits voll (${room.mode})`);
      return;
    }

    this.detachSocketFromRoom(ws);
    const seat = room.addSeat(ws, freeSlot, msg.playerName ?? 'Gast', false);
    this.socketToRoom.set(ws, room);

    this.send(ws, {
      type: 'ROOM_JOINED',
      roomCode: code,
      sessionToken: seat.sessionToken,
      slot: seat.slot,
      lobby: room.getLobbyState()
    });
    room.broadcastLobby();
  }

  private onReconnect(
    ws: WebSocket,
    msg: Extract<ClientMessage, { type: 'RECONNECT' }>
  ): void {
    const code = (msg.roomCode ?? '').trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      this.sendError(ws, `Raum "${code}" existiert nicht mehr`);
      return;
    }
    const seat = room.handleReconnect(ws, msg.sessionToken);
    if (!seat) {
      this.sendError(ws, 'Ungültiges Sitzungs-Token für Reconnect');
      return;
    }
    this.socketToRoom.set(ws, room);
  }

  private detachSocketFromRoom(ws: WebSocket): void {
    const room = this.socketToRoom.get(ws);
    if (!room) return;
    this.socketToRoom.delete(ws);
    room.handleDisconnect(ws);
    if (room.status === 'finished' && room.isEmpty()) {
      this.closeRoom(room);
    }
  }

  private closeRoom(room: MatchRoom, reason?: string): void {
    if (!this.rooms.has(room.roomCode)) return;
    if (reason) {
      room.notifyRoomClosed(reason);
    }
    for (const sock of room.getConnectedSockets()) {
      this.socketToRoom.delete(sock);
    }
    for (const [sock, mappedRoom] of this.socketToRoom) {
      if (mappedRoom === room) {
        this.socketToRoom.delete(sock);
      }
    }
    this.rooms.delete(room.roomCode);
    this.broadcastServerStatus();
  }

  private requireSeated(ws: WebSocket) {
    const room = this.socketToRoom.get(ws);
    if (!room) {
      this.sendError(ws, 'Nicht in einem Raum verbunden');
      return null;
    }
    const seat = room.findSeatBySocket(ws);
    if (!seat) {
      this.sendError(ws, 'Sitzung nicht gefunden');
      return null;
    }
    return { room, seat };
  }

  private generateUniqueRoomCode(): string {
    for (let attempt = 0; attempt < 100; attempt++) {
      let code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
        code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    return `${Date.now().toString(36).slice(-5).toUpperCase()}`;
  }

  private buildServerStatusMessage(): ServerMessage {
    return {
      type: 'SERVER_STATUS',
      activeRooms: this.rooms.size,
      maxRooms: this.maxActiveRooms,
      leaderboard: this.leaderboard.getTop5()
    };
  }

  private sendServerStatus(ws: WebSocket): void {
    this.send(ws, this.buildServerStatusMessage());
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  private sendError(ws: WebSocket, message: string): void {
    this.send(ws, { type: 'ERROR', message });
  }
}
