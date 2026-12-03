import { WebSocket } from 'ws';
import type { EarthContinentId } from '../config/themes';
import type { PauseStatePayload, ServerMessage } from '../network/protocol';
import type { OwnerId } from '../types/game';
import type { AuthoritativeSimulation } from './authoritativeSim';
import type { RoomSeat } from './roomSeats';
import { buildFilteredSnapshot } from './snapshotBuilder';

export function sendToSeat(seat: RoomSeat, msg: ServerMessage): void {
  if (!seat.ws || seat.ws.readyState !== WebSocket.OPEN) return;
  seat.ws.send(JSON.stringify(msg));
}

export function sendMatchStartedToSeat(
  sim: AuthoritativeSimulation,
  roomCode: string,
  continent: EarthContinentId,
  seat: RoomSeat,
  other: RoomSeat | null,
  tickCount: number,
  nowMs: number
): void {
  const snapshot = buildFilteredSnapshot(
    sim,
    seat.slot,
    tickCount,
    nowMs,
    seat.fogTracker,
    true
  );
  sendToSeat(seat, {
    type: 'MATCH_STARTED',
    roomCode,
    slot: seat.slot,
    continent,
    playerColor: seat.color,
    opponentColor: other?.color ?? 'crimson',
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
  for (const seat of [seats.player, seats.opponent]) {
    if (!seat?.connected) continue;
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
  graceRemainingSec: number
): void {
  const remappedDisconnected: OwnerId | null =
    disconnectedSlot === null ? null : disconnectedSlot === seat.slot ? 'player' : 'opponent';
  const pause: PauseStatePayload = {
    paused,
    reason: paused ? 'Verbindung zum Gegner unterbrochen – Reconnect-Kulanzzeit läuft' : '',
    disconnectedSlot: remappedDisconnected,
    remainingSec: Math.ceil(graceRemainingSec)
  };
  sendToSeat(seat, { type: 'PAUSE_STATE', pause });
}

export function sendRoomJoinedToSeat(
  roomCode: string,
  seat: RoomSeat,
  lobby: import('../network/protocol').LobbyState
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
  paused: boolean,
  disconnectedSlot: OwnerId | null,
  graceRemainingSec: number
): void {
  for (const seat of [seats.player, seats.opponent]) {
    if (seat?.connected) {
      sendPauseStateToSeat(seat, paused, disconnectedSlot, graceRemainingSec);
    }
  }
}
