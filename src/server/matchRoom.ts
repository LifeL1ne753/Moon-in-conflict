import { WebSocket } from 'ws';
import {
  DEFAULT_EARTH_CONTINENT,
  EARTH_CONTINENT_THEMES,
  getContinentInfo,
  type EarthContinentId
} from '../config/themes';
import {
  DISCONNECT_GRACE_SEC,
  EMPTY_LOBBY_GRACE_SEC,
  type LeaderboardEntry,
  type LobbyState,
  type PlayerIntent,
  type ServerMessage
} from '../network/protocol';
import {
  deriveMatchModeFromSlots,
  getAllowedSlotsForContinent,
  getTeamOfOwner
} from '../simulation/teams';
import type {
  BotDifficulty,
  MatchMode,
  OwnerId,
  PlanetId,
  SlotKind,
  TeamColorId,
  TeamId
} from '../types/game';
import { AuthoritativeSimulation } from './authoritativeSim';
import {
  processSeatLeave,
  pruneDisconnectedWaitingSeats,
  resolveRoomGraceTimeout,
  syncReconnectedInMatchSeat,
  type RoomDisconnectContext
} from './roomLifecycle';
import {
  broadcastRoomPauseState,
  broadcastRoomSnapshots,
  broadcastToastToRoom,
  sendMatchStartedToSeat,
  sendRoomJoinedToSeat,
  sendToSeat
} from './roomMessaging';
import {
  buildLobbyState,
  checkRoomStartEligibility,
  createBotSeat,
  createEmptySeatsRecord,
  createRoomSeat,
  enforceContinentSlotLimits,
  findFreeSlotForJoin,
  findFreeSlotInTeam,
  getActiveSlotIds,
  getBotSeats,
  getHumanSeats,
  getTakenColors,
  validateColorSelection,
  validateContinentSelection,
  type RoomSeat
} from './roomSeats';

export type { RoomSeat } from './roomSeats';

const SNAPSHOT_EVERY_TICKS = 2; // 10 Hz Snapshots bei 20 Hz Server-Simulation

export class MatchRoom {
  readonly roomCode: string;
  readonly seats: Record<OwnerId, RoomSeat | null> = createEmptySeatsRecord();

  mode: MatchMode = '1v1';
  continent: EarthContinentId;
  status: LobbyState['status'] = 'waiting';
  countdownSec: number | null = null;
  lastActivityAt = Date.now();
  emptyLobbySinceMs: number | null = null;

  private sim: AuthoritativeSimulation | null = null;
  private tickCount = 0;
  private countdownAccumSec = 0;

  private paused = false;
  private disconnectedSlot: OwnerId | null = null;
  private graceRemainingSec = 0;
  private lastPauseBroadcastSec = -1;
  private leaderboardRecorded = false;
  private readonly onMatchCompleted?: (entries: LeaderboardEntry[]) => void;

  constructor(
    roomCode: string,
    continent: EarthContinentId = DEFAULT_EARTH_CONTINENT,
    onMatchCompleted?: (entries: LeaderboardEntry[]) => void
  ) {
    this.roomCode = roomCode;
    this.continent = EARTH_CONTINENT_THEMES[continent] ? continent : DEFAULT_EARTH_CONTINENT;
    this.onMatchCompleted = onMatchCompleted;
  }

  findFreeJoinSlot(): OwnerId | null {
    return findFreeSlotForJoin(this.seats, this.continent);
  }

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
      getTakenColors(this.seats),
      isHost,
      preferredColor
    );
    this.seats[slot] = seat;
    this.syncModeFromSeats();
    this.emptyLobbySinceMs = null;
    this.lastActivityAt = Date.now();
    return seat;
  }

  findSeatBySocket(ws: WebSocket): RoomSeat | null {
    return getHumanSeats(this.seats).find((s) => s.ws === ws) ?? null;
  }

  findSeatByToken(token: string): RoomSeat | null {
    return getHumanSeats(this.seats).find((s) => s.sessionToken === token) ?? null;
  }

  hasAnyHumanSeat(): boolean {
    return getHumanSeats(this.seats).length > 0;
  }

  isWaitingLobby(): boolean {
    return this.status === 'waiting' || this.status === 'countdown';
  }

  isEmpty(): boolean {
    return getHumanSeats(this.seats).every((s) => !s.connected);
  }

  getConnectedSockets(): WebSocket[] {
    const out: WebSocket[] = [];
    for (const seat of getHumanSeats(this.seats)) {
      if (seat.connected && seat.ws) out.push(seat.ws);
    }
    return out;
  }

  isEmptyLobbyGraceExpired(nowMs: number, graceMs: number): boolean {
    return (
      this.isWaitingLobby() &&
      this.isEmpty() &&
      this.emptyLobbySinceMs !== null &&
      nowMs - this.emptyLobbySinceMs >= graceMs
    );
  }

  isWaitingLobbyIdleExpired(nowMs: number, idleMs: number): boolean {
    return this.isWaitingLobby() && nowMs - this.lastActivityAt >= idleMs;
  }

  notifyRoomClosed(reason: string): void {
    const msg: ServerMessage = { type: 'ROOM_CLOSED', reason };
    for (const seat of getHumanSeats(this.seats)) {
      if (seat.connected) this.sendToSeat(seat, msg);
    }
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
    const err = validateColorSelection(seat, this.status, color, this.seats);
    if (err) return err;
    seat.color = color;
    this.lastActivityAt = Date.now();
    this.broadcastLobby();
    return null;
  }

  selectTeam(seat: RoomSeat, targetTeam: TeamId): string | null {
    if (this.status !== 'waiting' && this.status !== 'countdown') {
      return 'Team kann nach Match-Start nicht mehr geändert werden';
    }
    if (targetTeam !== 'teamLeft' && targetTeam !== 'teamRight') return 'Ungültiges Team';
    if (seat.team === targetTeam) return null;

    const freeSlot = findFreeSlotInTeam(this.seats, targetTeam, this.continent);
    if (!freeSlot) {
      const perTeam = getContinentInfo(this.continent).maxSlots / 2;
      return `Dieses Team ist bereits voll (max. ${perTeam} Slots pro Team auf diesem Kontinent)`;
    }
    return this.moveHumanToSlot(seat, freeSlot);
  }

  selectSlot(seat: RoomSeat, targetSlot: OwnerId): string | null {
    if (this.status !== 'waiting' && this.status !== 'countdown') {
      return 'Slot kann nach Match-Start nicht mehr geändert werden';
    }
    if (!getAllowedSlotsForContinent(this.continent).includes(targetSlot)) {
      return 'Dieser Slot ist für die gewählte Kartengröße nicht verfügbar';
    }
    if (seat.slot === targetSlot) return null;
    if (this.seats[targetSlot] !== null) return 'Dieser Slot ist bereits belegt';
    return this.moveHumanToSlot(seat, targetSlot);
  }

  configureSlot(
    hostSeat: RoomSeat,
    targetSlot: OwnerId,
    kind: SlotKind,
    botDifficulty: BotDifficulty = 'medium',
    preferredColor?: TeamColorId
  ): string | null {
    if (!hostSeat.isHost) return 'Nur der Sitzungshost kann Slots konfigurieren';
    if (this.status !== 'waiting' && this.status !== 'countdown') {
      return 'Slots können nach Match-Start nicht mehr geändert werden';
    }
    if (!getAllowedSlotsForContinent(this.continent).includes(targetSlot)) {
      return 'Dieser Slot ist für die gewählte Kartengröße nicht verfügbar';
    }
    const existing = this.seats[targetSlot];
    if (existing && existing.kind === 'human') {
      return 'Ein durch einen Spieler belegter Slot kann nicht überschrieben werden';
    }

    if (kind === 'empty') {
      this.seats[targetSlot] = null;
    } else if (kind === 'bot') {
      const diff: BotDifficulty =
        botDifficulty === 'easy' || botDifficulty === 'hard' ? botDifficulty : 'medium';
      const taken = getTakenColors(this.seats);
      if (existing) taken.delete(existing.color);
      if (preferredColor && taken.has(preferredColor)) {
        return 'Diese Farbe ist bereits vergeben';
      }
      const nextColor = preferredColor ?? existing?.color;
      this.seats[targetSlot] = createBotSeat(targetSlot, diff, taken, nextColor);
    } else {
      return 'Spieler-Slots werden durch Beitritt oder Slot-Wechsel belegt';
    }

    this.syncModeFromSeats();
    this.cancelCountdown();
    this.lastActivityAt = Date.now();
    this.broadcastLobby();
    return null;
  }

  selectContinent(seat: RoomSeat, continent: EarthContinentId): string | null {
    const err = validateContinentSelection(seat, this.status, continent);
    if (err) return err;
    const adjusted = enforceContinentSlotLimits(this.seats, continent);
    if (!adjusted.ok) return adjusted.reason ?? 'Kontinentwechsel wegen Slot-Limit nicht möglich';

    this.continent = continent;
    this.syncModeFromSeats();
    this.cancelCountdown();
    this.lastActivityAt = Date.now();
    const lobby = this.getLobbyState();
    for (const moved of adjusted.relocatedHumans) {
      sendRoomJoinedToSeat(this.roomCode, moved, lobby);
    }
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
    const check = checkRoomStartEligibility(this.seats, false, this.continent);
    if (!check.ok) return check.reason;
    this.startMatchNow();
    return null;
  }

  handleCommand(seat: RoomSeat, planet: PlanetId, intent: PlayerIntent): void {
    if (this.status !== 'in_match' || !this.sim) return;
    if (this.sim.isOwnerDefeated(seat.slot)) {
      this.sendToSeat(seat, {
        type: 'COMMAND_REJECTED',
        reason: 'Du wurdest besiegt – dein HQ wurde zerstört'
      });
      return;
    }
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
    const nowMs = Date.now();
    this.lastActivityAt = nowMs;
    processSeatLeave(this.createLifecycleContext(), seat);
    if (this.isWaitingLobby() && this.hasAnyHumanSeat() && this.isEmpty()) {
      if (this.emptyLobbySinceMs === null) this.emptyLobbySinceMs = nowMs;
    }
  }

  handleDisconnect(ws: WebSocket, nowMs = Date.now()): void {
    const seat = this.findSeatBySocket(ws);
    if (!seat) return;
    seat.ws = null;
    seat.connected = false;
    seat.disconnectedAtMs = nowMs;
    this.lastActivityAt = nowMs;

    if (this.isWaitingLobby()) {
      this.cancelCountdown();
      if (this.isEmpty()) {
        if (this.emptyLobbySinceMs === null) this.emptyLobbySinceMs = nowMs;
      } else {
        this.broadcastLobby();
      }
      return;
    }

    if (
      this.status === 'in_match' &&
      this.sim &&
      !this.sim.matchResult &&
      !this.sim.isOwnerDefeated(seat.slot)
    ) {
      this.paused = true;
      if (this.disconnectedSlot === null) {
        this.disconnectedSlot = seat.slot;
        this.graceRemainingSec = DISCONNECT_GRACE_SEC;
        this.lastPauseBroadcastSec = DISCONNECT_GRACE_SEC;
      }
      this.broadcastPauseState();
      broadcastToastToRoom(
        this.seats,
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
    seat.disconnectedAtMs = null;
    seat.fogTracker = { earth: -1, moon: -1 };
    this.emptyLobbySinceMs = null;
    this.lastActivityAt = Date.now();

    if (this.isWaitingLobby()) {
      sendRoomJoinedToSeat(this.roomCode, seat, this.getLobbyState());
      this.broadcastLobby();
      return seat;
    }

    if ((this.status === 'in_match' || this.status === 'finished') && this.sim) {
      syncReconnectedInMatchSeat(this.createLifecycleContext(), seat, this.continent, this.tickCount);
    }

    return seat;
  }

  tick(
    dtSec: number,
    nowMs: number,
    emptyLobbyGraceMs = EMPTY_LOBBY_GRACE_SEC * 1000
  ): void {
    if (this.isWaitingLobby() && !this.isEmpty()) {
      pruneDisconnectedWaitingSeats(this.createLifecycleContext(), nowMs, emptyLobbyGraceMs);
    }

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
      this.recordCompletedMatchToLeaderboard();
      this.broadcastSnapshots(nowMs, true);
      return;
    }

    if (this.tickCount % SNAPSHOT_EVERY_TICKS === 0) {
      this.broadcastSnapshots(nowMs, false);
    }
  }

  sendToSeat(seat: RoomSeat, msg: ServerMessage): void {
    sendToSeat(seat, msg);
  }

  broadcastLobby(): void {
    const msg: ServerMessage = { type: 'LOBBY_UPDATE', lobby: this.getLobbyState() };
    for (const seat of getHumanSeats(this.seats)) this.sendToSeat(seat, msg);
  }

  private moveHumanToSlot(seat: RoomSeat, targetSlot: OwnerId): string | null {
    this.seats[seat.slot] = null;
    seat.slot = targetSlot;
    seat.team = getTeamOfOwner(targetSlot);
    seat.ready = false;
    this.seats[targetSlot] = seat;
    this.syncModeFromSeats();
    this.cancelCountdown();
    this.lastActivityAt = Date.now();
    sendRoomJoinedToSeat(this.roomCode, seat, this.getLobbyState());
    this.broadcastLobby();
    return null;
  }

  private syncModeFromSeats(): void {
    this.mode = deriveMatchModeFromSlots(getActiveSlotIds(this.seats));
  }

  private evaluateLobbyCountdown(): void {
    const check = checkRoomStartEligibility(this.seats, true, this.continent);
    if (check.ok && check.autoCountdownEligible) {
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
    const activeSlots = getActiveSlotIds(this.seats);
    if (activeSlots.length < 2) return;

    this.mode = deriveMatchModeFromSlots(activeSlots);
    this.status = 'in_match';
    this.countdownSec = null;
    this.emptyLobbySinceMs = null;
    this.lastActivityAt = Date.now();
    this.tickCount = 0;
    this.leaderboardRecorded = false;
    this.clearPause();
    const humans = getHumanSeats(this.seats);
    for (const seat of humans) seat.fogTracker = { earth: -1, moon: -1 };

    const botAssignments = getBotSeats(this.seats).map((b) => ({
      owner: b.slot,
      difficulty: b.botDifficulty ?? ('medium' as BotDifficulty)
    }));

    this.sim = new AuthoritativeSimulation(
      {
        onNotifyOwner: (owner, message, variant = 'info') => {
          const target = this.seats[owner];
          if (target?.kind === 'human' && target.connected) {
            this.sendToSeat(target, { type: 'TOAST', message, variant });
          }
        }
      },
      this.mode,
      activeSlots,
      botAssignments,
      this.continent
    );

    const nowMs = Date.now();
    for (const seat of humans) {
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

  private recordCompletedMatchToLeaderboard(): void {
    if (this.leaderboardRecorded || !this.sim || !this.onMatchCompleted) return;
    this.leaderboardRecorded = true;
    const entries: LeaderboardEntry[] = [];
    for (const seat of getHumanSeats(this.seats)) {
      const score = Math.floor(this.sim.stats.scores[seat.slot] ?? 0);
      if (score > 0) {
        entries.push({ name: seat.name, score });
      }
    }
    if (entries.length > 0) {
      this.onMatchCompleted(entries);
    }
  }

  private broadcastSnapshots(nowMs: number, forceFullFog: boolean): void {
    if (!this.sim) return;
    broadcastRoomSnapshots(this.sim, this.seats, this.tickCount, nowMs, forceFullFog);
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
