import { randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  DEFAULT_EARTH_CONTINENT,
  EARTH_CONTINENT_THEMES,
  getContinentInfo,
  getMaxSlotsForContinent,
  TEAM_COLOR_LIST,
  TEAM_COLOR_PRESETS,
  type EarthContinentId
} from '../config/themes';
import type { LobbyPlayerInfo, LobbyState } from '../network/protocol';
import {
  ALL_OWNERS,
  createOwnerRecord,
  deriveMatchModeFromSlots,
  getAllowedSlotsForContinent,
  getAllowedTeamSlotsForContinent,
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
  disconnectedAtMs: number | null;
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
  return createOwnerRecord(() => null);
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
 * Sucht einen freien Slot im Rahmen des Slot-Limits des gewählten Kontinents
 * (6 bei Groß 300×300, 4 bei Mittel 250×200, 2 bei Klein 200×150) und balanciert Team Links & Rechts.
 */
export function findFreeSlotForJoin(
  seats: Record<OwnerId, RoomSeat | null>,
  continent: EarthContinentId = DEFAULT_EARTH_CONTINENT
): OwnerId | null {
  const leftSlots = getAllowedTeamSlotsForContinent('teamLeft', continent);
  const rightSlots = getAllowedTeamSlotsForContinent('teamRight', continent);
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
  team: TeamId,
  continent: EarthContinentId = DEFAULT_EARTH_CONTINENT
): OwnerId | null {
  for (const slot of getAllowedTeamSlotsForContinent(team, continent)) {
    if (!seats[slot]) return slot;
  }
  return null;
}

/**
 * Passt bestehende Slots beim Kontinent-Wechsel an das neue Slot-Limit an:
 * - Lehnt Wechsel ab, falls mehr menschliche Spieler im Raum sind als der Zielkontinent erlaubt.
 * - Entfernt Bots auf nicht mehr zulässigen Slots und verschiebt Menschen auf freie erlaubte Slots.
 */
export function enforceContinentSlotLimits(
  seats: Record<OwnerId, RoomSeat | null>,
  continent: EarthContinentId
): { ok: boolean; reason?: string; relocatedHumans: RoomSeat[] } {
  const info = getContinentInfo(continent);
  const allowed = getAllowedSlotsForContinent(continent);
  const humans = getHumanSeats(seats);
  if (humans.length > info.maxSlots) {
    return {
      ok: false,
      reason: `${info.name} erlaubt maximal ${info.maxSlots} Slots (aktuell ${humans.length} Spieler im Raum)`,
      relocatedHumans: []
    };
  }

  // Bots außerhalb der erlaubten Slots zuerst räumen
  for (const slot of ALL_OWNERS) {
    if (allowed.includes(slot)) continue;
    const seat = seats[slot];
    if (seat && seat.kind === 'bot') {
      seats[slot] = null;
    }
  }

  const relocatedHumans: RoomSeat[] = [];
  for (const slot of ALL_OWNERS) {
    if (allowed.includes(slot)) continue;
    const seat = seats[slot];
    if (!seat || seat.kind !== 'human') continue;

    // Freien erlaubten Slot suchen (bevorzugt eigenes Team; sonst Bot verdrängen)
    let target =
      findFreeSlotInTeam(seats, seat.team, continent) ??
      findFreeSlotForJoin(seats, continent);

    if (!target) {
      const replaceableBot = allowed.find((s) => seats[s]?.kind === 'bot');
      if (replaceableBot) {
        seats[replaceableBot] = null;
        target = replaceableBot;
      }
    }
    if (!target) {
      return {
        ok: false,
        reason: `Nicht genug freie Slots auf ${info.name}`,
        relocatedHumans
      };
    }

    seats[slot] = null;
    seat.slot = target;
    seat.team = getTeamOfOwner(target);
    seat.ready = false;
    seats[target] = seat;
    relocatedHumans.push(seat);
  }

  return { ok: true, relocatedHumans };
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

  const fallbackIndex = ALL_OWNERS.indexOf(slot) + 1;

  return {
    slot,
    team: getTeamOfOwner(slot),
    kind: 'human',
    sessionToken: randomUUID(),
    name: sanitizePlayerName(name, `Kommandant ${fallbackIndex}`),
    color,
    ready: false,
    connected: true,
    disconnectedAtMs: null,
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
    disconnectedAtMs: null,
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
  return {
    roomCode,
    mode,
    continent,
    maxSlots: getMaxSlotsForContinent(continent),
    status,
    countdownSec,
    players
  };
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
  requireSoloHostReady: boolean,
  continent: EarthContinentId = DEFAULT_EARTH_CONTINENT
): { ok: boolean; reason: string; autoCountdownEligible: boolean } {
  const occupied = getOccupiedSeats(seats);
  const maxSlots = getMaxSlotsForContinent(continent);
  if (occupied.length > maxSlots) {
    return {
      ok: false,
      reason: `Maximal ${maxSlots} Slots auf diesem Kontinent erlaubt`,
      autoCountdownEligible: false
    };
  }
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
  const fallbackPool = TEAM_COLOR_LIST.map((c) => c.id).filter((id) => id !== viewer.color);
  const ownerColors: Record<OwnerId, TeamColorId> = {
    player: viewer.color,
    ally: fallbackPool[0] ?? 'cyan',
    ally2: fallbackPool[1] ?? 'green',
    opponent: fallbackPool[2] ?? 'crimson',
    opponent2: fallbackPool[3] ?? 'amber',
    opponent3: fallbackPool[4] ?? 'violet'
  };
  const playerNames: Partial<Record<OwnerId, string>> = {};
  const allyNames: string[] = [];

  for (const seat of getOccupiedSeats(seats)) {
    const mapped = mapOwnerToViewerPerspective(seat.slot, viewer.slot);
    ownerColors[mapped] = seat.color;
    playerNames[mapped] = seat.name;
    if (mapped === 'ally' || mapped === 'ally2') {
      allyNames.push(seat.name);
    }
  }

  return {
    ownerColors,
    playerNames,
    teammateName: allyNames.length > 0 ? allyNames.join(' & ') : null,
    primaryOpponentColor: ownerColors.opponent
  };
}

function sanitizePlayerName(raw: string | undefined, fallback: string): string {
  const cleaned = (raw ?? '').trim().replace(/\s+/g, ' ').slice(0, 20);
  return cleaned.length > 0 ? cleaned : fallback;
}
