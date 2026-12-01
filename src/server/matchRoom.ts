import { WebSocket } from 'ws';
import { EARTH_CONTINENT_THEMES, type EarthContinentId } from '../config/themes';
import {
  DISCONNECT_GRACE_SEC,
  type LobbyState,
  type PauseStatePayload,
  type PlayerIntent,
  type ServerMessage
} from '../network/protocol';
import type { OwnerId, PlanetId, TeamColorId } from '../types/game';
import { AuthoritativeSimulation } from './authoritativeSim';
import {
  buildLobbyState,
  createRoomSeat,
  getTakenColors,
  validateColorSelection,
  validateContinentSelection,
  type RoomSeat
} from './roomSeats';
import { buildFilteredSnapshot } from './snapshotBuilder';

export type { RoomSeat } from './roomSeats';

const SNAPSHOT_EVERY_TICKS = 2; // 10 Hz Snapshots bei 20 Hz Server-Simulation

export class MatchRoom {
  readonly roomCode: string;
  readonly seats: Record<OwnerId, RoomSeat | null> = { player: null, opponent: null };

  continent: EarthContinentId;
  status: LobbyState['status'] = 'waiting';
  countdownSec: number | null = null;
  lastActivityAt = Date.now();

  private sim: AuthoritativeSimulation | null = null;
  private tickCount = 0;
  private countdownAccumSec = 0;

  private paused = false;
  private disconnectedSlot: OwnerId | null = null;
  private graceRemainingSec = 0;
  private lastPauseBroadcastSec = -1;

  constructor(roomCode: string, continent: EarthContinentId = 'europa') {
    this.roomCode = roomCode;
    this.continent = EARTH_CONTINENT_THEMES[continent] ? continent : 'europa';
  }

  addSeat(ws: WebSocket, slot: OwnerId, name: string, preferredColor?: TeamColorId): RoomSeat {
    const seat = createRoomSeat(ws, slot, name, getTakenColors(this.seats), preferredColor);
    this.seats[slot] = seat;
    this.lastActivityAt = Date.now();
    return seat;
  }

  findSeatBySocket(ws: WebSocket): RoomSeat | null {
    if (this.seats.player?.ws === ws) return this.seats.player;
    if (this.seats.opponent?.ws === ws) return this.seats.opponent;
    return null;
  }

  findSeatByToken(token: string): RoomSeat | null {
    if (this.seats.player?.sessionToken === token) return this.seats.player;
    if (this.seats.opponent?.sessionToken === token) return this.seats.opponent;
    return null;
  }

  isEmpty(): boolean {
    return !this.seats.player?.connected && !this.seats.opponent?.connected;
  }

  getLobbyState(): LobbyState {
    return buildLobbyState(
      this.roomCode,
      this.continent,
      this.status,
      this.countdownSec,
      this.seats
    );
  }

  selectColor(seat: RoomSeat, color: TeamColorId): string | null {
    const err = validateColorSelection(this.status, color, this.getOtherSeat(seat.slot));
    if (err) return err;
    seat.color = color;
    this.lastActivityAt = Date.now();
    this.broadcastLobby();
    return null;
  }

  selectContinent(seat: RoomSeat, continent: EarthContinentId): string | null {
    const err = validateContinentSelection(seat, this.status, continent);
    if (err) return err;
    this.continent = continent;
    this.lastActivityAt = Date.now();
    this.broadcastLobby();
    return null;
  }

  setReady(seat: RoomSeat, ready: boolean): void {
    if (this.status !== 'waiting' && this.status !== 'countdown') return;
    seat.ready = ready;
    this.lastActivityAt = Date.now();
    this.evaluateLobbyCountdown();
    this.broadcastLobby();
  }

  requestHostStart(seat: RoomSeat): string | null {
    if (!seat.isHost) return 'Nur der Sitzungshost kann das Match starten';
    if (this.status !== 'waiting' && this.status !== 'countdown') return 'Match läuft bereits';
    const p = this.seats.player;
    const o = this.seats.opponent;
    if (!p?.connected || !o?.connected) return 'Warte auf zweiten Spieler im Raum';
    if (!p.ready || !o.ready) return 'Beide Spieler müssen zuerst "Bereit" bestätigen';
    this.startMatchNow();
    return null;
  }

  handleCommand(seat: RoomSeat, planet: PlanetId, intent: PlayerIntent): void {
    if (this.status !== 'in_match' || !this.sim) return;
    if (this.paused) {
      this.sendToSeat(seat, {
        type: 'COMMAND_REJECTED',
        reason: 'Match ist wegen Verbindungsabbruch pausiert'
      });
      return;
    }
    this.lastActivityAt = Date.now();
    const res = this.sim.applyIntent(seat.slot, planet, intent, Date.now());
    if (!res.ok && res.reason) {
      this.sendToSeat(seat, { type: 'COMMAND_REJECTED', reason: res.reason });
    }
  }

  handleLeave(seat: RoomSeat): void {
    this.lastActivityAt = Date.now();
    if (this.status === 'in_match' && this.sim && !this.sim.matchResult) {
      const winnerSlot: OwnerId = seat.slot === 'player' ? 'opponent' : 'player';
      seat.connected = false;
      seat.ws = null;
      this.paused = false;
      this.disconnectedSlot = null;
      this.graceRemainingSec = 0;
      this.sim.forceVictory(winnerSlot, 'Gegner hat das Match aktiv verlassen.');
      this.status = 'finished';
      this.broadcastPauseState();
      this.broadcastSnapshots(Date.now(), true);
      return;
    }

    this.seats[seat.slot] = null;
    this.cancelCountdown();

    if (seat.isHost && this.seats.opponent) {
      const promoted = this.seats.opponent;
      promoted.slot = 'player';
      promoted.isHost = true;
      promoted.ready = false;
      this.seats.player = promoted;
      this.seats.opponent = null;
      this.sendToSeat(promoted, {
        type: 'ROOM_JOINED',
        roomCode: this.roomCode,
        sessionToken: promoted.sessionToken,
        slot: promoted.slot,
        lobby: this.getLobbyState()
      });
      this.sendToSeat(promoted, {
        type: 'TOAST',
        message: 'Host hat den Raum verlassen – du bist jetzt der neue Host',
        variant: 'info'
      });
      return;
    }

    this.broadcastLobby();
  }

  handleDisconnect(ws: WebSocket): void {
    const seat = this.findSeatBySocket(ws);
    if (!seat) return;
    seat.ws = null;
    seat.connected = false;
    this.lastActivityAt = Date.now();

    if (this.status === 'waiting' || this.status === 'countdown') {
      this.handleLeave(seat);
      return;
    }

    if (this.status === 'in_match' && this.sim && !this.sim.matchResult) {
      this.paused = true;
      if (this.disconnectedSlot === null) {
        this.disconnectedSlot = seat.slot;
        this.graceRemainingSec = DISCONNECT_GRACE_SEC;
        this.lastPauseBroadcastSec = DISCONNECT_GRACE_SEC;
      }
      this.broadcastPauseState();
      const other = this.getOtherSeat(seat.slot);
      if (other?.connected) {
        this.sendToSeat(other, {
          type: 'TOAST',
          message: `Verbindung zum Gegner unterbrochen – Match für ${DISCONNECT_GRACE_SEC}s pausiert`,
          variant: 'danger'
        });
      }
    }
  }

  handleReconnect(ws: WebSocket, token: string): RoomSeat | null {
    const seat = this.findSeatByToken(token);
    if (!seat) return null;

    if (seat.ws && seat.ws !== ws && seat.ws.readyState === WebSocket.OPEN) {
      seat.ws.close(4001, 'Replaced by new connection');
    }

    seat.ws = ws;
    seat.connected = true;
    seat.fogTracker = { earth: -1, moon: -1 };
    this.lastActivityAt = Date.now();

    if (this.status === 'waiting' || this.status === 'countdown') {
      this.sendToSeat(seat, {
        type: 'ROOM_JOINED',
        roomCode: this.roomCode,
        sessionToken: seat.sessionToken,
        slot: seat.slot,
        lobby: this.getLobbyState()
      });
      this.broadcastLobby();
      return seat;
    }

    if ((this.status === 'in_match' || this.status === 'finished') && this.sim) {
      const other = this.getOtherSeat(seat.slot);
      if (this.paused && this.seats.player?.connected && this.seats.opponent?.connected) {
        this.paused = false;
        this.disconnectedSlot = null;
        this.graceRemainingSec = 0;
        this.broadcastPauseState();
        if (other?.connected) {
          this.sendToSeat(other, {
            type: 'TOAST',
            message: 'Gegner ist wieder verbunden – Match wird fortgesetzt!',
            variant: 'info'
          });
        }
      }

      const snap = buildFilteredSnapshot(
        this.sim,
        seat.slot,
        this.tickCount,
        Date.now(),
        seat.fogTracker,
        true
      );
      this.sendToSeat(seat, {
        type: 'MATCH_STARTED',
        roomCode: this.roomCode,
        slot: seat.slot,
        continent: this.continent,
        playerColor: seat.color,
        opponentColor: other?.color ?? 'crimson',
        snapshot: snap
      });
      this.sendToSeat(seat, {
        type: 'TOAST',
        message: 'Verbindung wiederhergestellt – Spielstand synchronisiert',
        variant: 'info'
      });
      if (this.paused) this.sendPauseStateToSeat(seat);
    }

    return seat;
  }

  tick(dtSec: number, nowMs: number): void {
    if (this.status === 'countdown') {
      this.countdownAccumSec += dtSec;
      if (this.countdownAccumSec >= 1.0) {
        this.countdownAccumSec -= 1.0;
        const next = (this.countdownSec ?? 1) - 1;
        if (next <= 0) {
          this.startMatchNow();
        } else {
          this.countdownSec = next;
          this.broadcastLobby();
        }
      }
      return;
    }

    if (this.status !== 'in_match' || !this.sim) return;

    if (this.paused) {
      this.graceRemainingSec = Math.max(0, this.graceRemainingSec - dtSec);
      const ceilSec = Math.ceil(this.graceRemainingSec);
      if (ceilSec !== this.lastPauseBroadcastSec) {
        this.lastPauseBroadcastSec = ceilSec;
        this.broadcastPauseState();
      }
      if (this.graceRemainingSec <= 0) this.resolveGraceTimeout(nowMs);
      return;
    }

    this.sim.step(dtSec, nowMs);
    this.tickCount++;

    if (this.sim.matchResult) {
      this.status = 'finished';
      this.broadcastSnapshots(nowMs, true);
      return;
    }

    if (this.tickCount % SNAPSHOT_EVERY_TICKS === 0) {
      this.broadcastSnapshots(nowMs, false);
    }
  }

  sendToSeat(seat: RoomSeat, msg: ServerMessage): void {
    if (!seat.ws || seat.ws.readyState !== WebSocket.OPEN) return;
    seat.ws.send(JSON.stringify(msg));
  }

  broadcastLobby(): void {
    const msg: ServerMessage = { type: 'LOBBY_UPDATE', lobby: this.getLobbyState() };
    for (const seat of [this.seats.player, this.seats.opponent]) {
      if (seat) this.sendToSeat(seat, msg);
    }
  }

  private evaluateLobbyCountdown(): void {
    const p = this.seats.player;
    const o = this.seats.opponent;
    if (p?.connected && o?.connected && p.ready && o.ready) {
      if (this.status !== 'countdown') {
        this.status = 'countdown';
        this.countdownSec = 3;
        this.countdownAccumSec = 0;
      }
    } else {
      this.cancelCountdown();
    }
  }

  private cancelCountdown(): void {
    if (this.status === 'countdown') {
      this.status = 'waiting';
      this.countdownSec = null;
      this.countdownAccumSec = 0;
    }
  }

  private startMatchNow(): void {
    const p = this.seats.player;
    const o = this.seats.opponent;
    if (!p || !o) return;

    this.status = 'in_match';
    this.countdownSec = null;
    this.tickCount = 0;
    this.paused = false;
    this.disconnectedSlot = null;
    this.graceRemainingSec = 0;
    p.fogTracker = { earth: -1, moon: -1 };
    o.fogTracker = { earth: -1, moon: -1 };

    this.sim = new AuthoritativeSimulation({
      onNotifyOwner: (owner, message, variant = 'info') => {
        const target = this.seats[owner];
        if (target?.connected) this.sendToSeat(target, { type: 'TOAST', message, variant });
      }
    });

    const nowMs = Date.now();
    for (const seat of [p, o]) {
      const other = this.getOtherSeat(seat.slot)!;
      const snap = buildFilteredSnapshot(
        this.sim,
        seat.slot,
        this.tickCount,
        nowMs,
        seat.fogTracker,
        true
      );
      this.sendToSeat(seat, {
        type: 'MATCH_STARTED',
        roomCode: this.roomCode,
        slot: seat.slot,
        continent: this.continent,
        playerColor: seat.color,
        opponentColor: other.color,
        snapshot: snap
      });
    }
  }

  private resolveGraceTimeout(nowMs: number): void {
    if (!this.sim || this.sim.matchResult) return;
    const pConn = !!this.seats.player?.connected;
    const oConn = !!this.seats.opponent?.connected;
    this.paused = false;
    this.disconnectedSlot = null;

    if (pConn && !oConn) {
      this.sim.forceVictory(
        'player',
        `Gegner hat die Verbindung verloren (${DISCONNECT_GRACE_SEC}s Kulanzzeit abgelaufen).`
      );
    } else if (oConn && !pConn) {
      this.sim.forceVictory(
        'opponent',
        `Gegner hat die Verbindung verloren (${DISCONNECT_GRACE_SEC}s Kulanzzeit abgelaufen).`
      );
    } else {
      this.status = 'finished';
      return;
    }

    this.status = 'finished';
    this.broadcastPauseState();
    this.broadcastSnapshots(nowMs, true);
  }

  private broadcastSnapshots(nowMs: number, forceFullFog: boolean): void {
    if (!this.sim) return;
    for (const seat of [this.seats.player, this.seats.opponent]) {
      if (!seat?.connected) continue;
      const snapshot = buildFilteredSnapshot(
        this.sim,
        seat.slot,
        this.tickCount,
        nowMs,
        seat.fogTracker,
        forceFullFog
      );
      this.sendToSeat(seat, { type: 'STATE_SNAPSHOT', snapshot });
    }
  }

  private broadcastPauseState(): void {
    for (const seat of [this.seats.player, this.seats.opponent]) {
      if (seat?.connected) this.sendPauseStateToSeat(seat);
    }
  }

  private sendPauseStateToSeat(seat: RoomSeat): void {
    const remappedDisconnected: OwnerId | null =
      this.disconnectedSlot === null
        ? null
        : this.disconnectedSlot === seat.slot
          ? 'player'
          : 'opponent';
    const pause: PauseStatePayload = {
      paused: this.paused,
      reason: this.paused ? 'Verbindung zum Gegner unterbrochen – Reconnect-Kulanzzeit läuft' : '',
      disconnectedSlot: remappedDisconnected,
      remainingSec: Math.ceil(this.graceRemainingSec)
    };
    this.sendToSeat(seat, { type: 'PAUSE_STATE', pause });
  }

  private getOtherSeat(slot: OwnerId): RoomSeat | null {
    return slot === 'player' ? this.seats.opponent : this.seats.player;
  }
}
