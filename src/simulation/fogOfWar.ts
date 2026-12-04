import { getBuildingDefinition } from '../config';
import type {
  BuildingEntity,
  FogOfWarState,
  GameMapData,
  OwnerId,
  UnitEntity
} from '../types/game';
import { getUnitEffectiveSight } from './stealth';
import { areAllies, getTeamCode, getTeamOfOwner, TEAM_SLOTS_3V3 } from './teams';

const CIRCLE_OFFSET_CACHE = new Map<number, Int16Array>();
const PRECOMPUTED_RADII = [4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18];

function buildCircleOffsets(radiusTiles: number): Int16Array {
  const r = Math.max(1, Math.round(radiusTiles));
  const rSq = (radiusTiles + 0.15) * (radiusTiles + 0.15);
  const pairs: number[] = [];
  for (let dy = -r; dy <= r; dy++) {
    const dySq = dy * dy;
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dySq <= rSq) pairs.push(dx, dy);
    }
  }
  return new Int16Array(pairs);
}

for (const radius of PRECOMPUTED_RADII) {
  CIRCLE_OFFSET_CACHE.set(radius, buildCircleOffsets(radius));
}

function getCircleOffsets(radiusTiles: number): Int16Array {
  const key = Math.max(1, Math.round(radiusTiles));
  let cached = CIRCLE_OFFSET_CACHE.get(key);
  if (!cached) {
    cached = buildCircleOffsets(key);
    CIRCLE_OFFSET_CACHE.set(key, cached);
  }
  return cached;
}

interface FogTrackerSnapshot {
  unitTiles: Map<number, number>;
  buildingSig: string;
  lowPowerSig: string;
  revealSig: string;
}

const FOG_TRACKERS = new WeakMap<FogOfWarState, FogTrackerSnapshot>();

function getTracker(fog: FogOfWarState): FogTrackerSnapshot {
  let tracker = FOG_TRACKERS.get(fog);
  if (!tracker) {
    tracker = {
      unitTiles: new Map<number, number>(),
      buildingSig: '',
      lowPowerSig: '',
      revealSig: ''
    };
    FOG_TRACKERS.set(fog, tracker);
  }
  return tracker;
}

export type LowPowerInput = boolean | Partial<Record<OwnerId, boolean>>;
export type RevealEnemyMoonInput = boolean | ReadonlySet<OwnerId>;

function isOwnerLowPower(owner: OwnerId, input: LowPowerInput): boolean {
  return typeof input === 'boolean' ? input : Boolean(input[owner]);
}

function isEnemyMoonRevealed(enemyOwner: OwnerId, input: RevealEnemyMoonInput): boolean {
  return typeof input === 'boolean' ? input : input.has(enemyOwner);
}

function buildLowPowerSig(teamRep: OwnerId, input: LowPowerInput): string {
  if (typeof input === 'boolean') return input ? '1' : '0';
  const owners = TEAM_SLOTS_3V3[getTeamOfOwner(teamRep)];
  return owners.map((o) => (input[o] ? '1' : '0')).join('');
}

function buildRevealSig(input: RevealEnemyMoonInput): string {
  if (typeof input === 'boolean') return input ? '1' : '0';
  return Array.from(input).sort().join(',');
}

/**
 * Erzeugt ein kompaktes Uint8Array(30.000) für den Nebel des Krieges pro Planet & Team:
 * - 0 = unerkundet (dunkler Schleier)
 * - 1 = erkundet (abgedunkelt, Terrain lesbar, Gegner verborgen)
 * - 2 = aktiv sichtbar (volle Sicht auf Gegner)
 */
export function createFogOfWarState(cols: number, rows: number): FogOfWarState {
  return {
    cols,
    rows,
    tiles: new Uint8Array(cols * rows),
    version: 1,
    dirty: true
  };
}

export function markFogDirty(fog: FogOfWarState): void {
  fog.dirty = true;
}

/**
 * Prüft per Dirty-Flag und Kachel-Vergleich für das gesamte Team von `owner` (in 1v1 nur
 * `owner`, in 2v2 geteilte Echtzeit-Sicht mit dem Teamkollegen), ob eine Neuberechnung nötig ist.
 */
export function syncFogOfWarIfDirty(
  fog: FogOfWarState,
  owner: OwnerId,
  map: GameMapData,
  buildings: BuildingEntity[],
  units: UnitEntity[],
  lowPower: LowPowerInput,
  revealEnemyMoonHqs: RevealEnemyMoonInput = false,
  onEnemyObstacleRevealed?: () => void
): boolean {
  const tracker = getTracker(fog);
  const cols = fog.cols;
  const ts = map.tileSize;
  const lowPowerSig = buildLowPowerSig(owner, lowPower);
  const revealSig = buildRevealSig(revealEnemyMoonHqs);
  let dirty = fog.dirty;

  if (tracker.lowPowerSig !== lowPowerSig || tracker.revealSig !== revealSig) {
    dirty = true;
  }

  let teamUnitCount = 0;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!areAllies(u.owner, owner)) continue;
    teamUnitCount++;
    const tileIdx = (Math.floor(u.y / ts) * cols + Math.floor(u.x / ts)) * 2 + (u.stealthed ? 1 : 0);
    if (tracker.unitTiles.get(u.id) !== tileIdx) {
      dirty = true;
    }
  }
  if (teamUnitCount !== tracker.unitTiles.size) {
    dirty = true;
  }

  let buildingSig = '';
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (areAllies(b.owner, owner)) {
      buildingSig += `${b.id}:${b.owner}:${b.status === 'completed' ? 1 : 0};`;
    } else if (b.type === 'base_artillery' && b.hp > 0) {
      buildingSig += `art${b.id}:${b.status === 'completed' ? 1 : 0};`;
    } else if (
      map.planet === 'moon' &&
      b.type === 'moon_outpost' &&
      isEnemyMoonRevealed(b.owner, revealEnemyMoonHqs)
    ) {
      buildingSig += `e${b.id};`;
    }
  }
  if (buildingSig !== tracker.buildingSig) {
    dirty = true;
  }

  if (!dirty) {
    return false;
  }

  tracker.unitTiles.clear();
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!areAllies(u.owner, owner)) continue;
    tracker.unitTiles.set(
      u.id,
      (Math.floor(u.y / ts) * cols + Math.floor(u.x / ts)) * 2 + (u.stealthed ? 1 : 0)
    );
  }
  tracker.buildingSig = buildingSig;
  tracker.lowPowerSig = lowPowerSig;
  tracker.revealSig = revealSig;

  return recomputeFogOfWar(
    fog,
    owner,
    map,
    buildings,
    units,
    lowPower,
    revealEnemyMoonHqs,
    onEnemyObstacleRevealed
  );
}

/**
 * Berechnet die geteilte Team-Sichtbarkeits-Maske auf einem Planeten mithilfe vorberechneter
 * Kreis-Offsets. Jedes Gebäude nutzt die eigene Planeten-Energiebilanz seines Besitzers.
 */
export function recomputeFogOfWar(
  fog: FogOfWarState,
  owner: OwnerId,
  map: GameMapData,
  buildings: BuildingEntity[],
  units: UnitEntity[],
  lowPower: LowPowerInput,
  revealEnemyMoonHqs: RevealEnemyMoonInput = false,
  onEnemyObstacleRevealed?: () => void
): boolean {
  const { cols, rows, tiles } = fog;
  const ownTeamCode = getTeamCode(owner);
  const flags = { changed: false, revealedEnemyObstacle: false };

  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] === 2) tiles[i] = 3;
  }

  // Alle Gebäude des eigenen Teams (in 2v2 inkl. Teamkollege)
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!areAllies(b.owner, owner)) continue;
    const def = getBuildingDefinition(b.type);
    let sightTiles = def.sight;
    if (b.type === 'radar' && isOwnerLowPower(b.owner, lowPower)) {
      sightTiles = 4;
    }
    if (b.status === 'constructing') {
      sightTiles = Math.min(sightTiles, 6);
    }
    const cx = Math.floor((b.footprint.minX + b.footprint.maxX + 1) * 0.5);
    const cy = Math.floor((b.footprint.minY + b.footprint.maxY + 1) * 0.5);
    stampPrecomputedCircle(tiles, cols, rows, cx, cy, sightTiles, map.blocked, map.buildingOwner, ownTeamCode, flags);
  }

  // Alle Einheiten des eigenen Teams (inkl. erhöhtem Sichtfeld getarnter Aufklärer/Buggies)
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!areAllies(u.owner, owner)) continue;
    const sightTiles = getUnitEffectiveSight(u);
    const cx = Math.floor(u.x / map.tileSize);
    const cy = Math.floor(u.y / map.tileSize);
    stampPrecomputedCircle(tiles, cols, rows, cx, cy, sightTiles, map.blocked, map.buildingOwner, ownTeamCode, flags);
  }

  // Sonderregel Patch 5: Feindliche Basis-Artillerie durchbricht den Fog of War permanent ab Baubeginn
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!areAllies(b.owner, owner) && b.type === 'base_artillery' && b.hp > 0) {
      const cx = Math.floor((b.footprint.minX + b.footprint.maxX + 1) * 0.5);
      const cy = Math.floor((b.footprint.minY + b.footprint.maxY + 1) * 0.5);
      stampPrecomputedCircle(tiles, cols, rows, cx, cy, 4, map.blocked, map.buildingOwner, ownTeamCode, flags);
    }
  }

  // Sonderregel docs/01 Abschnitt 3.2: Ist das Erd-HQ eines Gegners zerstört, wird dessen Mond-Außenposten aufgedeckt
  if (map.planet === 'moon') {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (
        !areAllies(b.owner, owner) &&
        b.type === 'moon_outpost' &&
        isEnemyMoonRevealed(b.owner, revealEnemyMoonHqs)
      ) {
        const cx = Math.floor((b.footprint.minX + b.footprint.maxX + 1) * 0.5);
        const cy = Math.floor((b.footprint.minY + b.footprint.maxY + 1) * 0.5);
        stampPrecomputedCircle(tiles, cols, rows, cx, cy, 5, map.blocked, map.buildingOwner, ownTeamCode, flags);
      }
    }
  }

  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] === 3) {
      tiles[i] = 1;
      flags.changed = true;
    }
  }

  fog.dirty = false;
  if (flags.changed) fog.version++;
  if (flags.revealedEnemyObstacle) onEnemyObstacleRevealed?.();
  return flags.changed;
}

function stampPrecomputedCircle(
  tiles: Uint8Array,
  cols: number,
  rows: number,
  cx: number,
  cy: number,
  radiusTiles: number,
  blocked: Uint8Array,
  buildingOwner: Uint8Array,
  ownTeamCode: number,
  outFlags: { changed: boolean; revealedEnemyObstacle: boolean }
): void {
  const offsets = getCircleOffsets(radiusTiles);
  for (let i = 0; i < offsets.length; i += 2) {
    const tx = cx + offsets[i];
    const ty = cy + offsets[i + 1];
    if (tx < 0 || tx >= cols || ty < 0 || ty >= rows) continue;
    const idx = ty * cols + tx;
    const prev = tiles[idx];
    if (prev < 2) {
      outFlags.changed = true;
      if (
        prev === 0 &&
        blocked[idx] === 2 &&
        buildingOwner[idx] !== 0 &&
        buildingOwner[idx] !== ownTeamCode
      ) {
        outFlags.revealedEnemyObstacle = true;
      }
      tiles[idx] = 2;
    } else if (prev === 3) {
      tiles[idx] = 2;
    }
  }
}

export function isTileActivelyVisible(fog: FogOfWarState, tx: number, ty: number): boolean {
  if (tx < 0 || tx >= fog.cols || ty < 0 || ty >= fog.rows) return false;
  return fog.tiles[ty * fog.cols + tx] === 2;
}

export function isUnitVisibleTo(
  unit: UnitEntity,
  fog: FogOfWarState,
  map: GameMapData
): boolean {
  const tx = Math.floor(unit.x / map.tileSize);
  const ty = Math.floor(unit.y / map.tileSize);
  return isTileActivelyVisible(fog, tx, ty);
}

export function isBuildingVisibleTo(
  building: BuildingEntity,
  fog: FogOfWarState,
  map: GameMapData,
  revealEnemyMoonHq: RevealEnemyMoonInput
): boolean {
  if (building.type === 'base_artillery' && building.hp > 0) {
    return true;
  }
  if (
    map.planet === 'moon' &&
    building.type === 'moon_outpost' &&
    isEnemyMoonRevealed(building.owner, revealEnemyMoonHq)
  ) {
    return true;
  }
  for (let ty = building.footprint.minY; ty <= building.footprint.maxY; ty++) {
    for (let tx = building.footprint.minX; tx <= building.footprint.maxX; tx++) {
      if (isTileActivelyVisible(fog, tx, ty)) return true;
    }
  }
  return false;
}
