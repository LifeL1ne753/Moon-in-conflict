import { MAP_ECONOMY_CONFIG } from '../config';
import { getContinentInfo, type EarthContinentId } from '../config/themes';
import type { MapSizePresetId, MatchMode, OwnerId, TeamId } from '../types/game';

export const ALL_OWNERS: readonly OwnerId[] = [
  'player',
  'ally',
  'ally2',
  'opponent',
  'opponent2',
  'opponent3'
];

export const OWNERS_1V1: readonly OwnerId[] = ['player', 'opponent'];
export const OWNERS_2V2: readonly OwnerId[] = ['player', 'ally', 'opponent', 'opponent2'];
export const OWNERS_3V3: readonly OwnerId[] = ALL_OWNERS;

export const TEAM_SLOTS_1V1: Record<TeamId, readonly OwnerId[]> = {
  teamLeft: ['player'],
  teamRight: ['opponent']
};

export const TEAM_SLOTS_2V2: Record<TeamId, readonly OwnerId[]> = {
  teamLeft: ['player', 'ally'],
  teamRight: ['opponent', 'opponent2']
};

export const TEAM_SLOTS_3V3: Record<TeamId, readonly OwnerId[]> = {
  teamLeft: ['player', 'ally', 'ally2'],
  teamRight: ['opponent', 'opponent2', 'opponent3']
};

export function getAllowedTeamSlotsForSize(
  team: TeamId,
  sizePreset: MapSizePresetId
): readonly OwnerId[] {
  if (sizePreset === 'small') return TEAM_SLOTS_1V1[team];
  if (sizePreset === 'medium') return TEAM_SLOTS_2V2[team];
  return TEAM_SLOTS_3V3[team];
}

export function getAllowedSlotsForSize(sizePreset: MapSizePresetId): readonly OwnerId[] {
  if (sizePreset === 'small') return OWNERS_1V1;
  if (sizePreset === 'medium') return OWNERS_2V2;
  return OWNERS_3V3;
}

export function getAllowedSlotsForContinent(continent: EarthContinentId): readonly OwnerId[] {
  return getAllowedSlotsForSize(getContinentInfo(continent).sizePreset);
}

export function getAllowedTeamSlotsForContinent(
  team: TeamId,
  continent: EarthContinentId
): readonly OwnerId[] {
  return getAllowedTeamSlotsForSize(team, getContinentInfo(continent).sizePreset);
}

export function getActiveOwners(
  mode: MatchMode,
  activeSlots?: readonly OwnerId[]
): readonly OwnerId[] {
  if (activeSlots && activeSlots.length > 0) return activeSlots;
  if (mode === '3v3') return OWNERS_3V3;
  if (mode === '2v2') return OWNERS_2V2;
  return OWNERS_1V1;
}

export function isClassic1v1Slots(activeSlots: readonly OwnerId[]): boolean {
  return (
    activeSlots.length === 2 &&
    activeSlots.includes('player') &&
    activeSlots.includes('opponent')
  );
}

export function deriveMatchModeFromSlots(activeSlots: readonly OwnerId[]): MatchMode {
  if (isClassic1v1Slots(activeSlots)) return '1v1';
  if (
    activeSlots.length > 4 ||
    activeSlots.includes('ally2') ||
    activeSlots.includes('opponent3')
  ) {
    return '3v3';
  }
  return '2v2';
}

export function formatMatchupLabel(activeSlots: readonly OwnerId[]): string {
  const left = activeSlots.filter((s) => getTeamOfOwner(s) === 'teamLeft').length;
  const right = activeSlots.filter((s) => getTeamOfOwner(s) === 'teamRight').length;
  return `${left}v${right}`;
}

export function getTeammatesInActiveSlots(
  owner: OwnerId,
  activeSlots?: readonly OwnerId[]
): OwnerId[] {
  const team = getTeamOfOwner(owner);
  const pool = activeSlots ? activeSlots : ALL_OWNERS;
  return pool.filter((s) => s !== owner && getTeamOfOwner(s) === team);
}

export function getTeammateInActiveSlots(
  owner: OwnerId,
  activeSlots?: readonly OwnerId[]
): OwnerId | null {
  return getTeammatesInActiveSlots(owner, activeSlots)[0] ?? null;
}

export function getTeamOfOwner(owner: OwnerId): TeamId {
  return owner === 'player' || owner === 'ally' || owner === 'ally2' ? 'teamLeft' : 'teamRight';
}

export function getEnemyTeam(team: TeamId): TeamId {
  return team === 'teamLeft' ? 'teamRight' : 'teamLeft';
}

export function getTeamMembers(team: TeamId, mode: MatchMode): readonly OwnerId[] {
  if (mode === '3v3') return TEAM_SLOTS_3V3[team];
  if (mode === '2v2') return TEAM_SLOTS_2V2[team];
  return TEAM_SLOTS_1V1[team];
}

export function getTeammateOwner(owner: OwnerId, mode: MatchMode): OwnerId | null {
  if (mode === '1v1') return null;
  const members = getTeamMembers(getTeamOfOwner(owner), mode);
  return members.find((m) => m !== owner) ?? null;
}

export function areAllies(a: OwnerId, b: OwnerId): boolean {
  return getTeamOfOwner(a) === getTeamOfOwner(b);
}

export function areEnemies(a: OwnerId, b: OwnerId): boolean {
  return getTeamOfOwner(a) !== getTeamOfOwner(b);
}

/**
 * Kompakter Team-Code für `map.buildingOwner` (Uint8Array):
 * 0 = kein Gebäude, 1 = Team Links (player/ally/ally2), 2 = Team Rechts (opponent/opponent2/opponent3).
 */
export function getTeamCode(owner: OwnerId): 1 | 2 {
  return getTeamOfOwner(owner) === 'teamLeft' ? 1 : 2;
}

export function isLocalTeamOwner(owner: OwnerId): boolean {
  return owner === 'player' || owner === 'ally' || owner === 'ally2';
}

export function isEnemyTeamOwner(owner: OwnerId): boolean {
  return owner === 'opponent' || owner === 'opponent2' || owner === 'opponent3';
}

/**
 * Berechnet die punktsymmetrische HQ-Mittelpunkt-Koordinate für einen beliebigen Slot
 * auf jeder Kartengröße (Randabstand = 30 Felder, 4 Ecken + Links/Rechts Mitte bei 300×300).
 */
export function getSlotHqCenter(
  slot: OwnerId,
  cols = MAP_ECONOMY_CONFIG.map.gridCols,
  rows = MAP_ECONOMY_CONFIG.map.gridRows
): { tx: number; ty: number } {
  const edge = MAP_ECONOMY_CONFIG.map.hqEdgeMargin;
  const leftX = edge;
  const rightX = cols - 1 - edge;
  const topY = edge;
  const bottomY = rows - 1 - edge;
  const midLeftY = Math.floor(rows / 2);
  const midRightY = rows - 1 - midLeftY;

  switch (slot) {
    case 'player':
      return { tx: leftX, ty: bottomY };
    case 'ally':
      return { tx: leftX, ty: topY };
    case 'ally2':
      return { tx: leftX, ty: midLeftY };
    case 'opponent':
      return { tx: rightX, ty: topY };
    case 'opponent2':
      return { tx: rightX, ty: bottomY };
    case 'opponent3':
      return { tx: rightX, ty: midRightY };
  }
}

export function getSlotCornerLabel(
  slot: OwnerId,
  cols = MAP_ECONOMY_CONFIG.map.gridCols,
  rows = MAP_ECONOMY_CONFIG.map.gridRows
): string {
  const c = getSlotHqCenter(slot, cols, rows);
  switch (slot) {
    case 'player':
      return `Links Unten (${c.tx}, ${c.ty})`;
    case 'ally':
      return `Links Oben (${c.tx}, ${c.ty})`;
    case 'ally2':
      return `Links Mitte (${c.tx}, ${c.ty})`;
    case 'opponent':
      return `Rechts Oben (${c.tx}, ${c.ty})`;
    case 'opponent2':
      return `Rechts Unten (${c.tx}, ${c.ty})`;
    case 'opponent3':
      return `Rechts Mitte (${c.tx}, ${c.ty})`;
  }
}

/**
 * Bijektive 6-Spieler-Perspektivabbildung:
 * - `viewer` -> `'player'`
 * - Teamkollegen in kanonischer Reihenfolge -> `'ally'`, `'ally2'`
 * - Gegner in kanonischer Reihenfolge -> `'opponent'`, `'opponent2'`, `'opponent3'`
 */
export function mapOwnerToViewerPerspective(owner: OwnerId, viewer: OwnerId): OwnerId {
  if (owner === viewer) return 'player';
  const viewerTeam = getTeamOfOwner(viewer);
  if (areAllies(owner, viewer)) {
    const mates = TEAM_SLOTS_3V3[viewerTeam].filter((s) => s !== viewer);
    return mates.indexOf(owner) === 1 ? 'ally2' : 'ally';
  }
  const enemyTeam = getEnemyTeam(viewerTeam);
  const enemies = TEAM_SLOTS_3V3[enemyTeam];
  const idx = enemies.indexOf(owner);
  if (idx === 1) return 'opponent2';
  if (idx === 2) return 'opponent3';
  return 'opponent';
}

export function isValidOwnerId(value: unknown): value is OwnerId {
  return typeof value === 'string' && (ALL_OWNERS as readonly string[]).includes(value);
}

/**
 * Inverse Perspektivabbildung: übersetzt eine Client-Perspektiv-OwnerId (`'player'`, `'ally'`, `'ally2'`, ...)
 * wieder zurück in die kanonische Server-Slot-OwnerId des jeweiligen Zuschauers (`viewer`).
 */
export function unmapOwnerFromViewerPerspective(
  perspectiveOwner: OwnerId,
  viewer: OwnerId
): OwnerId {
  for (const raw of ALL_OWNERS) {
    if (mapOwnerToViewerPerspective(raw, viewer) === perspectiveOwner) {
      return raw;
    }
  }
  return perspectiveOwner;
}

export function createOwnerRecord<T>(factory: (owner: OwnerId) => T): Record<OwnerId, T> {
  return {
    player: factory('player'),
    ally: factory('ally'),
    ally2: factory('ally2'),
    opponent: factory('opponent'),
    opponent2: factory('opponent2'),
    opponent3: factory('opponent3')
  };
}
