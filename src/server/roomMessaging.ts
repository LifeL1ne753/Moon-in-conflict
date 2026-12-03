import { WebSocket } from 'ws';
import type { EarthContinentId } from '../config/themes';
import type { LobbyState, PauseStatePayload, ServerMessage } from '../network/protocol';
import { mapOwnerToViewerPerspective } from '../simulation/teams';
import type { MatchMode, OwnerId } from '../types/game';
import type { AuthoritativeSimulation } from './authoritativeSim';
import {
  buildViewerColorAndNameMaps,
  getHumanSeats,
  type RoomSeat
} from './roomSeats';
import { buildFilteredSnapshot } from './snapshotBuilder';

export function sendToSeat(seat: RoomSeat, msg: ServerMessage): void {
  if (seat.kind !== 'human' || !seat.ws || seat.ws.readyState !== WebSocket.OPEN) return;
  seat.ws.send(JSON.stringify(msg));
}

export function sendMatchStartedToSeat(
  sim: AuthoritativeSimulation,
  roomCode: string,
  mode: MatchMode,
  continent: EarthContinentId,
  seat: RoomSeat,
  seats: Record<OwnerId, RoomSeat | null>,
  tickCount: number,
  nowMs: number
): void {
  if (seat.kind !== 'human') return;
  const snapshot = buildFilteredSnapshot(
    sim,
    seat.slot,
    tickCount,
    nowMs,
    seat.fogTracker,
    true
  );
  const { ownerColors, playerNames, teammateName, primaryOpponentColor } =
    buildViewerColorAndNameMaps(seat, seats);

  sendToSeat(seat, {
    type: 'MATCH_STARTED',
    roomCode,
    mode,
    activeSlots: [...sim.activeSlots],
    slot: seat.slot,
    team: seat.team,
    continent,
    playerColor: seat.color,
    opponentColor: primaryOpponentColor,
    ownerColors,
    playerNames,
    teammateName,
    snapshot
  });
}

export function broadcastRoomSnapshots(
  sim: AuthoritativeSimulation,
  seats: Record<OwnerId, RoomSeat | null>,
  tickCount: number,
  nowMs: number,
  forceFullFog: boolean
): void {
  for (const seat of getHumanSeats(seats)) {
    if (!seat.connected) continue;
    const snapshot = buildFilteredSnapshot(
      sim,
      seat.slot,
      tickCount,
      nowMs,
      seat.fogTracker,
      forceFullFog
    );
    sendToSeat(seat, { type: 'STATE_SNAPSHOT', snapshot });
  }
}

export function sendPauseStateToSeat(
  seat: RoomSeat,
  paused: boolean,
  disconnectedSlot: OwnerId | null,
  disconnectedName: string | null,
  graceRemainingSec: number,
  mode: MatchMode
): void {
  if (seat.kind !== 'human') return;
  const remappedDisconnected: OwnerId | null =
    disconnectedSlot === null
      ? null
      : mapOwnerToViewerPerspective(disconnectedSlot, seat.slot);

  const who = disconnectedName ?? 'Spieler';
  const reason = paused
    ? mode !== '1v1'
      ? `Verbindung zu ${who} unterbrochen – nach Ablauf übernimmt ggf. der Teamkollege`
      : `Verbindung zum Gegner (${who}) unterbrochen – Reconnect-Kulanzzeit läuft`
    : '';

  const pause: PauseStatePayload = {
    paused,
    reason,
    disconnectedSlot: remappedDisconnected,
    remainingSec: Math.ceil(graceRemainingSec)
  };
  sendToSeat(seat, { type: 'PAUSE_STATE', pause });
}

export function sendRoomJoinedToSeat(
  roomCode: string,
  seat: RoomSeat,
  lobby: LobbyState
): void {
  sendToSeat(seat, {
    type: 'ROOM_JOINED',
    roomCode,
    sessionToken: seat.sessionToken,
    slot: seat.slot,
    lobby
  });
}

export function broadcastRoomPauseState(
  seats: Record<OwnerId, RoomSeat | null>,
  mode: MatchMode,
  paused: boolean,
  disconnectedSlot: OwnerId | null,
  disconnectedName: string | null,
  graceRemainingSec: number
): void {
  for (const seat of getHumanSeats(seats)) {
    if (seat.connected) {
      sendPauseStateToSeat(seat, paused, disconnectedSlot, disconnectedName, graceRemainingSec, mode);
    }
  }
}

export function broadcastToastToRoom(
  seats: Record<OwnerId, RoomSeat | null>,
  message: string,
  variant: 'info' | 'danger' = 'info',
  excludeSeat?: RoomSeat
): void {
  for (const seat of getHumanSeats(seats)) {
    if (seat.connected && seat !== excludeSeat) {
      sendToSeat(seat, { type: 'TOAST', message, variant });
    }
  }
}
