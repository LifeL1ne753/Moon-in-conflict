import { randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  EARTH_CONTINENT_THEMES,
  TEAM_COLOR_LIST,
  TEAM_COLOR_PRESETS,
  type EarthContinentId
} from '../config/themes';
import type { LobbyPlayerInfo, LobbyState } from '../network/protocol';
import type { OwnerId, TeamColorId } from '../types/game';
import type { SnapshotFogTracker } from './snapshotBuilder';

export interface RoomSeat {
  slot: OwnerId;
  sessionToken: string;
  name: string;
  color: TeamColorId;
  ready: boolean;
  connected: boolean;
  isHost: boolean;
  ws: WebSocket | null;
  fogTracker: SnapshotFogTracker;
}

export function createRoomSeat(
  ws: WebSocket,
  slot: OwnerId,
  name: string,
  takenColors: Set<TeamColorId>,
  preferredColor?: TeamColorId
): RoomSeat {
  const color: TeamColorId =
    preferredColor && TEAM_COLOR_PRESETS[preferredColor] && !takenColors.has(preferredColor)
      ? preferredColor
      : TEAM_COLOR_LIST.find((c) => !takenColors.has(c.id))?.id ?? 'cyan';

  return {
    slot,
    sessionToken: randomUUID(),
    name: sanitizePlayerName(name, slot === 'player' ? 'Kommandant 1' : 'Kommandant 2'),
    color,
    ready: false,
    connected: true,
    isHost: slot === 'player',
    ws,
    fogTracker: { earth: -1, moon: -1 }
  };
}

export function buildLobbyState(
  roomCode: string,
  continent: EarthContinentId,
  status: LobbyState['status'],
  countdownSec: number | null,
  seats: Record<OwnerId, RoomSeat | null>
): LobbyState {
  const players: LobbyPlayerInfo[] = [];
  for (const slot of ['player', 'opponent'] as const) {
    const seat = seats[slot];
    if (!seat) continue;
    players.push({
      slot: seat.slot,
      name: seat.name,
      color: seat.color,
      ready: seat.ready,
      connected: seat.connected,
      isHost: seat.isHost
    });
  }
  return { roomCode, continent, status, countdownSec, players };
}

export function validateColorSelection(
  status: LobbyState['status'],
  color: TeamColorId,
  otherSeat: RoomSeat | null
): string | null {
  if (status !== 'waiting' && status !== 'countdown') {
    return 'Farbe kann nach Match-Start nicht mehr geändert werden';
  }
  if (!TEAM_COLOR_PRESETS[color]) return 'Ungültiges Farb-Preset';
  if (otherSeat && otherSeat.color === color) {
    return 'Diese Farbe ist bereits vom anderen Spieler belegt';
  }
  return null;
}

export function validateContinentSelection(
  seat: RoomSeat,
  status: LobbyState['status'],
  continent: EarthContinentId
): string | null {
  if (!seat.isHost) return 'Nur der Sitzungshost kann den Erdkontinent wählen';
  if (status !== 'waiting' && status !== 'countdown') {
    return 'Kontinent kann nach Match-Start nicht mehr geändert werden';
  }
  if (!EARTH_CONTINENT_THEMES[continent]) return 'Unbekannter Erdkontinent';
  return null;
}

export function getTakenColors(seats: Record<OwnerId, RoomSeat | null>): Set<TeamColorId> {
  const set = new Set<TeamColorId>();
  if (seats.player) set.add(seats.player.color);
  if (seats.opponent) set.add(seats.opponent.color);
  return set;
}

function sanitizePlayerName(raw: string | undefined, fallback: string): string {
  const cleaned = (raw ?? '').trim().replace(/\s+/g, ' ').slice(0, 20);
  return cleaned.length > 0 ? cleaned : fallback;
}
