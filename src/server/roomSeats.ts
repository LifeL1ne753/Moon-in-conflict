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
  ALL_OWNERS,
  deriveMatchModeFromSlots,
  getTeamMembers,
  getTeamOfOwner,
  mapOwnerToViewerPerspective
} from '../simulation/teams';
import type { BotDifficulty, MatchMode, OwnerId, TeamColorId, TeamId } from '../types/game';
import type { SnapshotFogTracker } from './snapshotBuilder';

export interface RoomSeat {
  slot: OwnerId;
  team: TeamId;
  kind: 'human' | 'bot';
  botDifficulty?: BotDifficulty;
  sessionToken: string;
  name: string;
  color: TeamColorId;
  ready: boolean;
  connected: boolean;
  isHost: boolean;
  ws: WebSocket | null;
  fogTracker: SnapshotFogTracker;
}

export const BOT_DIFFICULTY_LABELS: Record<BotDifficulty, string> = {
  easy: 'Leicht',
  medium: 'Mittel',
  hard: 'Schwer'
};

export function createEmptySeatsRecord(): Record<OwnerId, RoomSeat | null> {
  return {
    player: null,
    ally: null,
    opponent: null,
    opponent2: null
  };
}

export function getOccupiedSeats(
  seats: Record<OwnerId, RoomSeat | null>
): RoomSeat[] {
  const out: RoomSeat[] = [];
  for (const slot of ALL_OWNERS) {
    const seat = seats[slot];
    if (seat) out.push(seat);
  }
  return out;
}

export function getHumanSeats(seats: Record<OwnerId, RoomSeat | null>): RoomSeat[] {
  return getOccupiedSeats(seats).filter((s) => s.kind === 'human');
}

export function getBotSeats(seats: Record<OwnerId, RoomSeat | null>): RoomSeat[] {
  return getOccupiedSeats(seats).filter((s) => s.kind === 'bot');
}

export function getActiveSlotIds(seats: Record<OwnerId, RoomSeat | null>): OwnerId[] {
  return getOccupiedSeats(seats).map((s) => s.slot);
}

/**
 * Sucht einen freien (leeren) Slot in der 4-Slot-Lobby und balanciert Team Links & Team Rechts.
 * Im leeren Standard-Raum mit Host in `player` (Links) wird der erste Gast nach `opponent` (Rechts) gesetzt.
 */
export function findFreeSlotForJoin(seats: Record<OwnerId, RoomSeat | null>): OwnerId | null {
  const leftSlots = getTeamMembers('teamLeft', '2v2');
  const rightSlots = getTeamMembers('teamRight', '2v2');
  const leftCount = leftSlots.filter((s) => seats[s] !== null).length;
  const rightCount = rightSlots.filter((s) => seats[s] !== null).length;

  const preferred = rightCount < leftCount ? rightSlots : leftSlots;
  const fallback = preferred === rightSlots ? leftSlots : rightSlots;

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
  team: TeamId
): OwnerId | null {
  for (const slot of getTeamMembers(team, '2v2')) {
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
    kind: 'human',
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

export function createBotSeat(
  slot: OwnerId,
  difficulty: BotDifficulty,
  takenColors: Set<TeamColorId>,
  preferredColor?: TeamColorId
): RoomSeat {
  const color: TeamColorId =
    preferredColor && TEAM_COLOR_PRESETS[preferredColor] && !takenColors.has(preferredColor)
      ? preferredColor
      : TEAM_COLOR_LIST.find((c) => !takenColors.has(c.id))?.id ?? 'crimson';

  return {
    slot,
    team: getTeamOfOwner(slot),
    kind: 'bot',
    botDifficulty: difficulty,
    sessionToken: `bot_${slot}`,
    name: `Bot (${BOT_DIFFICULTY_LABELS[difficulty]})`,
    color,
    ready: true,
    connected: true,
    isHost: false,
    ws: null,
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
  const occupied = getOccupiedSeats(seats);
  const mode: MatchMode = deriveMatchModeFromSlots(occupied.map((s) => s.slot));
  const players: LobbyPlayerInfo[] = occupied.map((seat) => ({
    slot: seat.slot,
    team: seat.team,
    kind: seat.kind,
    botDifficulty: seat.botDifficulty,
    name: seat.name,
    color: seat.color,
    ready: seat.ready,
    connected: seat.connected,
    isHost: seat.isHost
  }));
  return { roomCode, mode, continent, status, countdownSec, players };
}

export function validateColorSelection(
  seat: RoomSeat,
  status: LobbyState['status'],
  color: TeamColorId,
  seats: Record<OwnerId, RoomSeat | null>
): string | null {
  if (status !== 'waiting' && status !== 'countdown') {
    return 'Farbe kann nach Match-Start nicht mehr geändert werden';
  }
  if (!TEAM_COLOR_PRESETS[color]) return 'Ungültiges Farb-Preset';
  for (const other of getOccupiedSeats(seats)) {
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

export function checkRoomStartEligibility(
  seats: Record<OwnerId, RoomSeat | null>,
  requireSoloHostReady: boolean
): { ok: boolean; reason: string; autoCountdownEligible: boolean } {
  const occupied = getOccupiedSeats(seats);
  if (occupied.length < 2) {
    return {
      ok: false,
      reason: 'Mindestens 2 besetzte Slots erforderlich (Spieler oder Bot)',
      autoCountdownEligible: false
    };
  }
  const leftCount = occupied.filter((s) => s.team === 'teamLeft').length;
  const rightCount = occupied.filter((s) => s.team === 'teamRight').length;
  if (leftCount === 0 || rightCount === 0) {
    return {
      ok: false,
      reason: 'Beide Teams (Links & Rechts) benötigen mindestens 1 besetzten Slot',
      autoCountdownEligible: false
    };
  }
  const humans = occupied.filter((s) => s.kind === 'human');
  if (humans.length === 0 || !humans.every((h) => h.connected)) {
    return {
      ok: false,
      reason: 'Warte auf Verbindung aller Spieler',
      autoCountdownEligible: false
    };
  }
  const allHumansReady = humans.every((h) => h.ready);
  if (humans.length >= 2 && !allHumansReady) {
    return {
      ok: false,
      reason: 'Alle menschlichen Spieler müssen zuerst "Bereit" bestätigen',
      autoCountdownEligible: false
    };
  }
  if (humans.length === 1 && requireSoloHostReady && !allHumansReady) {
    return {
      ok: false,
      reason: 'Klicke auf "Match starten", sobald die Slots konfiguriert sind',
      autoCountdownEligible: false
    };
  }
  return {
    ok: true,
    reason: '',
    autoCountdownEligible: humans.length >= 2 && allHumansReady
  };
}

export function getTakenColors(seats: Record<OwnerId, RoomSeat | null>): Set<TeamColorId> {
  const set = new Set<TeamColorId>();
  for (const seat of getOccupiedSeats(seats)) set.add(seat.color);
  return set;
}

export function buildViewerColorAndNameMaps(
  viewer: RoomSeat,
  seats: Record<OwnerId, RoomSeat | null>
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

  for (const seat of getOccupiedSeats(seats)) {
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
