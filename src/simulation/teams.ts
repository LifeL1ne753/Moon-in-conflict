import type { MatchMode, OwnerId, TeamId } from '../types/game';

export const ALL_OWNERS: readonly OwnerId[] = ['player', 'ally', 'opponent', 'opponent2'];
export const OWNERS_1V1: readonly OwnerId[] = ['player', 'opponent'];

export const TEAM_SLOTS_2V2: Record<TeamId, readonly OwnerId[]> = {
  teamLeft: ['player', 'ally'],
  teamRight: ['opponent', 'opponent2']
};

export const TEAM_SLOTS_1V1: Record<TeamId, readonly OwnerId[]> = {
  teamLeft: ['player'],
  teamRight: ['opponent']
};

export function getActiveOwners(
  mode: MatchMode,
  activeSlots?: readonly OwnerId[]
): readonly OwnerId[] {
  if (activeSlots && activeSlots.length > 0) return activeSlots;
  return mode === '2v2' ? ALL_OWNERS : OWNERS_1V1;
}

export function isClassic1v1Slots(activeSlots: readonly OwnerId[]): boolean {
  return (
    activeSlots.length === 2 &&
    activeSlots.includes('player') &&
    activeSlots.includes('opponent')
  );
}

export function deriveMatchModeFromSlots(activeSlots: readonly OwnerId[]): MatchMode {
  return isClassic1v1Slots(activeSlots) ? '1v1' : '2v2';
}

export function formatMatchupLabel(activeSlots: readonly OwnerId[]): string {
  const left = activeSlots.filter((s) => getTeamOfOwner(s) === 'teamLeft').length;
  const right = activeSlots.filter((s) => getTeamOfOwner(s) === 'teamRight').length;
  return `${left}v${right}`;
}

export function getTeammateInActiveSlots(
  owner: OwnerId,
  activeSlots?: readonly OwnerId[]
): OwnerId | null {
  const mate = getTeammateOwner(owner, '2v2');
  if (!mate) return null;
  if (!activeSlots) return mate;
  return activeSlots.includes(mate) ? mate : null;
}

export function getTeamOfOwner(owner: OwnerId): TeamId {
  return owner === 'player' || owner === 'ally' ? 'teamLeft' : 'teamRight';
}

export function getEnemyTeam(team: TeamId): TeamId {
  return team === 'teamLeft' ? 'teamRight' : 'teamLeft';
}

export function getTeamMembers(team: TeamId, mode: MatchMode): readonly OwnerId[] {
  return mode === '2v2' ? TEAM_SLOTS_2V2[team] : TEAM_SLOTS_1V1[team];
}

export function getTeammateOwner(owner: OwnerId, mode: MatchMode): OwnerId | null {
  if (mode !== '2v2') return null;
  switch (owner) {
    case 'player':
      return 'ally';
    case 'ally':
      return 'player';
    case 'opponent':
      return 'opponent2';
    case 'opponent2':
      return 'opponent';
  }
}

export function areAllies(a: OwnerId, b: OwnerId): boolean {
  return getTeamOfOwner(a) === getTeamOfOwner(b);
}

export function areEnemies(a: OwnerId, b: OwnerId): boolean {
  return getTeamOfOwner(a) !== getTeamOfOwner(b);
}

/**
 * Kompakter Team-Code für `map.buildingOwner` (Uint8Array):
 * 0 = kein Gebäude, 1 = Team Links (player/ally), 2 = Team Rechts (opponent/opponent2).
 */
export function getTeamCode(owner: OwnerId): 1 | 2 {
  return getTeamOfOwner(owner) === 'teamLeft' ? 1 : 2;
}

export function isLocalTeamOwner(owner: OwnerId): boolean {
  return owner === 'player' || owner === 'ally';
}

export function isEnemyTeamOwner(owner: OwnerId): boolean {
  return owner === 'opponent' || owner === 'opponent2';
}

export function getSlotCornerLabel(slot: OwnerId, mode: MatchMode): string {
  if (mode === '1v1') {
    return slot === 'player' ? 'Links Unten (30, 119)' : 'Rechts Oben (169, 30)';
  }
  switch (slot) {
    case 'player':
      return 'Links Unten (30, 119)';
    case 'ally':
      return 'Links Oben (30, 30)';
    case 'opponent':
      return 'Rechts Oben (169, 30)';
    case 'opponent2':
      return 'Rechts Unten (169, 119)';
  }
}

export function getSlotHqCenter(slot: OwnerId): { tx: number; ty: number } {
  switch (slot) {
    case 'player':
      return { tx: 30, ty: 119 };
    case 'ally':
      return { tx: 30, ty: 30 };
    case 'opponent':
      return { tx: 169, ty: 30 };
    case 'opponent2':
      return { tx: 169, ty: 119 };
  }
}

export function mapOwnerToViewerPerspective(owner: OwnerId, viewer: OwnerId): OwnerId {
  if (owner === viewer) return 'player';
  if (areAllies(owner, viewer)) return 'ally';
  const viewerTeam = getTeamOfOwner(viewer);
  if (viewerTeam === 'teamLeft') {
    return owner === 'opponent2' ? 'opponent2' : 'opponent';
  }
  return owner === 'ally' ? 'opponent2' : 'opponent';
}

export function createOwnerRecord<T>(factory: (owner: OwnerId) => T): Record<OwnerId, T> {
  return {
    player: factory('player'),
    ally: factory('ally'),
    opponent: factory('opponent'),
    opponent2: factory('opponent2')
  };
}
