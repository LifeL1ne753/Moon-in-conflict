import { WebSocket } from 'ws';
import { EARTH_CONTINENT_THEMES, type EarthContinentId } from '../config/themes';
import {
  DISCONNECT_GRACE_SEC,
  type LobbyState,
  type PlayerIntent,
  type ServerMessage
} from '../network/protocol';
import { getActiveOwners } from '../simulation/teams';
import type { MatchMode, OwnerId, PlanetId, TeamColorId, TeamId } from '../types/game';
import { AuthoritativeSimulation } from './authoritativeSim';
import {
  processSeatLeave,
  resolveRoomGraceTimeout,
  type RoomDisconnectContext
} from './roomLifecycle';
import {
  broadcastRoomPauseState,
  broadcastRoomSnapshots,
  broadcastToastToRoom,
  sendMatchStartedToSeat,
  sendPauseStateToSeat,
  sendRoomJoinedToSeat,
  sendToSeat
} from './roomMessaging';
import {
  buildLobbyState,
  createEmptySeatsRecord,
  createRoomSeat,
  findFreeSlotForJoin,
  findFreeSlotInTeam,
  getOccupiedSeats,
  getTakenColors,
  validateColorSelection,
  validateContinentSelection,
  type RoomSeat
} from './roomSeats';

export type { RoomSeat } from './roomSeats';

const SNAPSHOT_EVERY_TICKS = 2; // 10 Hz Snapshots bei 20 Hz Server-Simulation

export class MatchRoom {
  readonly roomCode: string;
  readonly mode: MatchMode;
  readonly seats: Record<OwnerId, RoomSeat | null> = createEmptySeatsRecord();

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

  constructor(roomCode: string, mode: MatchMode = '1v1', continent: EarthContinentId = 'europa') {
    this.roomCode = roomCode;
    this.mode = mode;
    this.continent = EARTH_CONTINENT_THEMES[continent] ? continent : 'europa';
  }

  getRequiredPlayerCount(): number { return this.mode === '2v2' ? 4 : 2; }
  findFreeJoinSlot(): OwnerId | null { return findFreeSlotForJoin(this.seats, this.mode); }

  addSeat(
    ws: WebSocket,
    slot: OwnerId,
    name: string,
    isHost: boolean,
    preferredColor?: TeamColorId
  ): RoomSeat {
    const seat = createRoomSeat(
      ws,
      slot,
      name,
      getTakenColors(this.seats, this.mode),
      isHost,
      preferredColor
    );
    this.seats[slot] = seat;
    this.lastActivityAt = Date.now();
    return seat;
  }

  findSeatBySocket(ws: WebSocket): RoomSeat | null {
    return getOccupiedSeats(this.seats, this.mode).find((s) => s.ws === ws) ?? null;
  }

  findSeatByToken(token: string): RoomSeat | null {
    return getOccupiedSeats(this.seats, this.mode).find((s) => s.sessionToken === token) ?? null;
  }

  isEmpty(): boolean {
    return getOccupiedSeats(this.seats, this.mode).every((s) => !s.connected);
  }

  getLobbyState(): LobbyState {
    return buildLobbyState(
      this.roomCode,
      this.mode,
      this.continent,
      this.status,
      this.countdownSec,
      this.seats
    );
  }

  selectColor(seat: RoomSeat, color: TeamColorId): string | null {
    const err = validateColorSelection(seat, this.status, color, this.seats, this.mode);
    if (err) return err;
    seat.color = color;
    this.lastActivityAt = Date.now();
    this.broadcastLobby();
    return null;
  }

  selectTeam(seat: RoomSeat, targetTeam: TeamId): string | null {
    if (this.mode !== '2v2') return 'Team-Auswahl ist nur im 2v2-Modus verfügbar';
    if (this.status !== 'waiting' && this.status !== 'countdown') {
      return 'Team kann nach Match-Start nicht mehr geändert werden';
    }
    if (targetTeam !== 'teamLeft' && targetTeam !== 'teamRight') return 'Ungültiges Team';
    if (seat.team === targetTeam) return null;

    const freeSlot = findFreeSlotInTeam(this.seats, targetTeam, this.mode);
    if (!freeSlot) return 'Dieses Team ist bereits voll (max. 2 Spieler pro Team)';

    this.seats[seat.slot] = null;
    seat.slot = freeSlot;
    seat.team = targetTeam;
    seat.ready = false;
    this.seats[freeSlot] = seat;
    this.cancelCountdown();
    this.lastActivityAt = Date.now();

    sendRoomJoinedToSeat(this.roomCode, seat, this.getLobbyState());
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
    const check = this.checkAllPlayersReady();
    if (!check.ok) return check.reason;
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
    processSeatLeave(this.createLifecycleContext(), seat);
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
      broadcastToastToRoom(
        this.seats,
        this.mode,
        `Verbindung zu ${seat.name} unterbrochen – Match für ${DISCONNECT_GRACE_SEC}s pausiert`,
        'danger',
        seat
      );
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
      sendRoomJoinedToSeat(this.roomCode, seat, this.getLobbyState());
      this.broadcastLobby();
      return seat;
    }

    if ((this.status === 'in_match' || this.status === 'finished') && this.sim) {
      const nowMs = Date.now();
      const restoredFrom = this.sim.restoreReconnectedOwner(seat.slot);
      const allActiveConnected = getOccupiedSeats(this.seats, this.mode).every(
        (s) => s.connected || this.sim!.delegatedTo.has(s.slot)
      );

      if (this.paused && allActiveConnected) {
        this.clearPause();
        this.broadcastPauseState();
        broadcastToastToRoom(
          this.seats,
          this.mode,
          `${seat.name} ist wieder verbunden – Match wird fortgesetzt!`,
          'info',
          seat
        );
      } else if (restoredFrom) {
        broadcastToastToRoom(
          this.seats,
          this.mode,
          `${seat.name} ist wieder verbunden – Einheiten & Gebäude zurückgegeben!`,
          'info',
          seat
        );
      }

      sendMatchStartedToSeat(
        this.sim,
        this.roomCode,
        this.mode,
        this.continent,
        seat,
        this.seats,
        this.tickCount,
        nowMs
      );
      this.sendToSeat(seat, {
        type: 'TOAST',
        message: 'Verbindung wiederhergestellt – Spielstand synchronisiert',
        variant: 'info'
      });
      if (this.paused) {
        const dcName = this.disconnectedSlot ? this.seats[this.disconnectedSlot]?.name ?? null : null;
        sendPauseStateToSeat(
          seat,
          this.paused,
          this.disconnectedSlot,
          dcName,
          this.graceRemainingSec,
          this.mode
        );
      }
      if (restoredFrom) this.broadcastSnapshots(nowMs, true);
    }

    return seat;
  }

  tick(dtSec: number, nowMs: number): void {
    if (this.status === 'countdown') {
      this.countdownAccumSec += dtSec;
      if (this.countdownAccumSec >= 1.0) {
        this.countdownAccumSec -= 1.0;
        const next = (this.countdownSec ?? 1) - 1;
        if (next <= 0) this.startMatchNow();
        else {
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
      if (this.graceRemainingSec <= 0) {
        resolveRoomGraceTimeout(this.createLifecycleContext(), nowMs);
      }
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

  sendToSeat(seat: RoomSeat, msg: ServerMessage): void { sendToSeat(seat, msg); }

  broadcastLobby(): void {
    const msg: ServerMessage = { type: 'LOBBY_UPDATE', lobby: this.getLobbyState() };
    for (const seat of getOccupiedSeats(this.seats, this.mode)) this.sendToSeat(seat, msg);
  }

  private checkAllPlayersReady(): { ok: boolean; reason: string } {
    const slots = getActiveOwners(this.mode);
    const connected = slots.map((s) => this.seats[s]).filter((s): s is RoomSeat => Boolean(s?.connected));
    if (connected.length < slots.length) {
      return {
        ok: false,
        reason:
          this.mode === '2v2'
            ? `Warte auf alle 4 Spieler (${connected.length}/4 im Raum)`
            : 'Warte auf zweiten Spieler im Raum'
      };
    }
    if (!connected.every((s) => s.ready)) {
      return {
        ok: false,
        reason:
          this.mode === '2v2'
            ? 'Alle 4 Spieler müssen zuerst "Bereit" bestätigen'
            : 'Beide Spieler müssen zuerst "Bereit" bestätigen'
      };
    }
    return { ok: true, reason: '' };
  }

  private evaluateLobbyCountdown(): void {
    if (this.checkAllPlayersReady().ok) {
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

  private clearPause(): void {
    this.paused = false;
    this.disconnectedSlot = null;
    this.graceRemainingSec = 0;
  }

  private startMatchNow(): void {
    const occupied = getOccupiedSeats(this.seats, this.mode);
    if (occupied.length < this.getRequiredPlayerCount()) return;

    this.status = 'in_match';
    this.countdownSec = null;
    this.tickCount = 0;
    this.clearPause();
    for (const seat of occupied) seat.fogTracker = { earth: -1, moon: -1 };

    this.sim = new AuthoritativeSimulation(
      {
        onNotifyOwner: (owner, message, variant = 'info') => {
          const target = this.seats[owner];
          if (target?.connected) this.sendToSeat(target, { type: 'TOAST', message, variant });
        }
      },
      this.mode
    );

    const nowMs = Date.now();
    for (const seat of occupied) {
      sendMatchStartedToSeat(
        this.sim,
        this.roomCode,
        this.mode,
        this.continent,
        seat,
        this.seats,
        this.tickCount,
        nowMs
      );
    }
  }

  private broadcastSnapshots(nowMs: number, forceFullFog: boolean): void {
    if (!this.sim) return;
    broadcastRoomSnapshots(this.sim, this.seats, this.mode, this.tickCount, nowMs, forceFullFog);
  }

  private broadcastPauseState(): void {
    const dcName = this.disconnectedSlot ? this.seats[this.disconnectedSlot]?.name ?? null : null;
    broadcastRoomPauseState(
      this.seats,
      this.mode,
      this.paused,
      this.disconnectedSlot,
      dcName,
      this.graceRemainingSec
    );
  }

  private createLifecycleContext(): RoomDisconnectContext {
    return {
      roomCode: this.roomCode,
      mode: this.mode,
      seats: this.seats,
      sim: this.sim,
      status: this.status,
      paused: this.paused,
      disconnectedSlot: this.disconnectedSlot,
      graceRemainingSec: this.graceRemainingSec,
      getLobbyState: () => this.getLobbyState(),
      cancelCountdown: () => this.cancelCountdown(),
      broadcastLobby: () => this.broadcastLobby(),
      broadcastPauseState: () => this.broadcastPauseState(),
      broadcastSnapshots: (nowMs, full) => this.broadcastSnapshots(nowMs, full),
      sendToSeat: (seat, msg) => this.sendToSeat(seat, msg),
      setStatus: (s) => { this.status = s; },
      clearPause: () => this.clearPause()
    };
  }
}
