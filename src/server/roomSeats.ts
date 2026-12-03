import { randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  EARTH_CONTINENT_THEMES,
  TEAM_COLOR_LIST,
  TEAM_COLOR_PRESETS,
  type EarthContinentId
} from '../config/themes';
import type { LobbyPlayerInfo, LobbyState } from '../network/protocol';
import {
  getActiveOwners,
  getTeamMembers,
  getTeamOfOwner,
  mapOwnerToViewerPerspective
} from '../simulation/teams';
import type { MatchMode, OwnerId, TeamColorId, TeamId } from '../types/game';
import type { SnapshotFogTracker } from './snapshotBuilder';

export interface RoomSeat {
  slot: OwnerId;
  team: TeamId;
  sessionToken: string;
  name: string;
  color: TeamColorId;
  ready: boolean;
  connected: boolean;
  isHost: boolean;
  ws: WebSocket | null;
  fogTracker: SnapshotFogTracker;
}

export function createEmptySeatsRecord(): Record<OwnerId, RoomSeat | null> {
  return {
    player: null,
    ally: null,
    opponent: null,
    opponent2: null
  };
}

export function getOccupiedSeats(
  seats: Record<OwnerId, RoomSeat | null>,
  mode: MatchMode
): RoomSeat[] {
  const out: RoomSeat[] = [];
  for (const slot of getActiveOwners(mode)) {
    const seat = seats[slot];
    if (seat) out.push(seat);
  }
  return out;
}

export function findFreeSlotForJoin(
  seats: Record<OwnerId, RoomSeat | null>,
  mode: MatchMode
): OwnerId | null {
  if (mode === '1v1') {
    if (!seats.player) return 'player';
    if (!seats.opponent) return 'opponent';
    return null;
  }

  const leftSlots = getTeamMembers('teamLeft', '2v2');
  const rightSlots = getTeamMembers('teamRight', '2v2');
  const leftCount = leftSlots.filter((s) => seats[s] !== null).length;
  const rightCount = rightSlots.filter((s) => seats[s] !== null).length;

  const preferred = leftCount <= rightCount ? leftSlots : rightSlots;
  const fallback = leftCount <= rightCount ? rightSlots : leftSlots;

  for (const s of preferred) {
    if (!seats[s]) return s;
  }
  for (const s of fallback) {
    if (!seats[s]) return s;
  }
  return null;
}

export function findFreeSlotInTeam(
  seats: Record<OwnerId, RoomSeat | null>,
  team: TeamId,
  mode: MatchMode
): OwnerId | null {
  for (const slot of getTeamMembers(team, mode)) {
    if (!seats[slot]) return slot;
  }
  return null;
}

export function createRoomSeat(
  ws: WebSocket,
  slot: OwnerId,
  name: string,
  takenColors: Set<TeamColorId>,
  isHost: boolean,
  preferredColor?: TeamColorId
): RoomSeat {
  const color: TeamColorId =
    preferredColor && TEAM_COLOR_PRESETS[preferredColor] && !takenColors.has(preferredColor)
      ? preferredColor
      : TEAM_COLOR_LIST.find((c) => !takenColors.has(c.id))?.id ?? 'cyan';

  const fallbackIndex =
    slot === 'player' ? 1 : slot === 'ally' ? 2 : slot === 'opponent' ? 3 : 4;

  return {
    slot,
    team: getTeamOfOwner(slot),
    sessionToken: randomUUID(),
    name: sanitizePlayerName(name, `Kommandant ${fallbackIndex}`),
    color,
    ready: false,
    connected: true,
    isHost,
    ws,
    fogTracker: { earth: -1, moon: -1 }
  };
}

export function buildLobbyState(
  roomCode: string,
  mode: MatchMode,
  continent: EarthContinentId,
  status: LobbyState['status'],
  countdownSec: number | null,
  seats: Record<OwnerId, RoomSeat | null>
): LobbyState {
  const players: LobbyPlayerInfo[] = [];
  for (const slot of getActiveOwners(mode)) {
    const seat = seats[slot];
    if (!seat) continue;
    players.push({
      slot: seat.slot,
      team: seat.team,
      name: seat.name,
      color: seat.color,
      ready: seat.ready,
      connected: seat.connected,
      isHost: seat.isHost
    });
  }
  return { roomCode, mode, continent, status, countdownSec, players };
}

export function validateColorSelection(
  seat: RoomSeat,
  status: LobbyState['status'],
  color: TeamColorId,
  seats: Record<OwnerId, RoomSeat | null>,
  mode: MatchMode
): string | null {
  if (status !== 'waiting' && status !== 'countdown') {
    return 'Farbe kann nach Match-Start nicht mehr geändert werden';
  }
  if (!TEAM_COLOR_PRESETS[color]) return 'Ungültiges Farb-Preset';
  for (const other of getOccupiedSeats(seats, mode)) {
    if (other !== seat && other.color === color) {
      return `Diese Farbe ist bereits von ${other.name} belegt`;
    }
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

export function getTakenColors(
  seats: Record<OwnerId, RoomSeat | null>,
  mode: MatchMode
): Set<TeamColorId> {
  const set = new Set<TeamColorId>();
  for (const seat of getOccupiedSeats(seats, mode)) {
    set.add(seat.color);
  }
  return set;
}

export function buildViewerColorAndNameMaps(
  viewer: RoomSeat,
  seats: Record<OwnerId, RoomSeat | null>,
  mode: MatchMode
): {
  ownerColors: Record<OwnerId, TeamColorId>;
  playerNames: Partial<Record<OwnerId, string>>;
  teammateName: string | null;
  primaryOpponentColor: TeamColorId;
} {
  const ownerColors: Record<OwnerId, TeamColorId> = {
    player: viewer.color,
    ally: viewer.color,
    opponent: viewer.color === 'crimson' ? 'cyan' : 'crimson',
    opponent2: viewer.color === 'amber' ? 'violet' : 'amber'
  };
  const playerNames: Partial<Record<OwnerId, string>> = {};
  let teammateName: string | null = null;

  for (const seat of getOccupiedSeats(seats, mode)) {
    const mapped = mapOwnerToViewerPerspective(seat.slot, viewer.slot);
    ownerColors[mapped] = seat.color;
    playerNames[mapped] = seat.name;
    if (mapped === 'ally') {
      teammateName = seat.name;
    }
  }

  return {
    ownerColors,
    playerNames,
    teammateName,
    primaryOpponentColor: ownerColors.opponent
  };
}

function sanitizePlayerName(raw: string | undefined, fallback: string): string {
  const cleaned = (raw ?? '').trim().replace(/\s+/g, ' ').slice(0, 20);
  return cleaned.length > 0 ? cleaned : fallback;
}
