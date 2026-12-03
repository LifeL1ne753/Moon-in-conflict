import { WebSocket } from 'ws';
import { DEFAULT_EARTH_CONTINENT } from '../config/themes';
import type { ClientMessage, ServerMessage } from '../network/protocol';
import { MatchRoom } from './matchRoom';

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 5;
const ROOM_IDLE_CLEANUP_MS = 10 * 60 * 1000;

export class RoomManager {
  private readonly rooms = new Map<string, MatchRoom>();
  private readonly socketToRoom = new Map<WebSocket, MatchRoom>();

  getRoomCount(): number {
    return this.rooms.size;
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
        if (ctx.room.isEmpty() && ctx.room.status !== 'in_match') {
          this.rooms.delete(ctx.room.roomCode);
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
    const room = this.socketToRoom.get(ws);
    if (!room) return;
    this.socketToRoom.delete(ws);
    room.handleDisconnect(ws);
    if (room.isEmpty() && room.status !== 'in_match') {
      this.rooms.delete(room.roomCode);
    }
  }

  tickAll(dtSec: number, nowMs: number): void {
    for (const [code, room] of this.rooms) {
      room.tick(dtSec, nowMs);
      if (room.isEmpty() && nowMs - room.lastActivityAt > ROOM_IDLE_CLEANUP_MS) {
        this.rooms.delete(code);
      } else if (room.status === 'finished' && room.isEmpty() && nowMs - room.lastActivityAt > 30_000) {
        this.rooms.delete(code);
      }
    }
  }

  private onCreateRoom(
    ws: WebSocket,
    msg: Extract<ClientMessage, { type: 'CREATE_ROOM' }>
  ): void {
    this.detachExistingSocket(ws);
    const code = this.generateUniqueRoomCode();
    const room = new MatchRoom(code, msg.continent ?? DEFAULT_EARTH_CONTINENT);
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
    if (room.status !== 'waiting' && room.status !== 'countdown') {
      this.sendError(ws, 'Dieses Match läuft bereits oder ist beendet');
      return;
    }
    const freeSlot = room.findFreeJoinSlot();
    if (!freeSlot) {
      this.sendError(ws, `Raum ist bereits voll (${room.mode})`);
      return;
    }

    this.detachExistingSocket(ws);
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

  private detachExistingSocket(ws: WebSocket): void {
    if (this.socketToRoom.has(ws)) {
      this.handleDisconnect(ws);
    }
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

  private send(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  private sendError(ws: WebSocket, message: string): void {
    this.send(ws, { type: 'ERROR', message });
  }
}
