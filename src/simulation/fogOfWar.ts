import { getBuildingDefinition, getUnitDefinition } from '../config';
import type {
  BuildingEntity,
  FogOfWarState,
  GameMapData,
  OwnerId,
  UnitEntity
} from '../types/game';

/**
 * Einmalig beim Start vorberechnete Sichtkreis-Offsets (dx, dy) pro Radius (gepackt als Int16Array).
 * Vermeidet wiederholte sqrt/Distanz- und Schleifenberechnungen bei vielen Einheiten.
 */
const CIRCLE_OFFSET_CACHE = new Map<number, Int16Array>();

const PRECOMPUTED_RADII = [4, 5, 6, 7, 8, 9, 10, 12, 14, 18];

function buildCircleOffsets(radiusTiles: number): Int16Array {
  const r = Math.max(1, Math.round(radiusTiles));
  const rSq = (radiusTiles + 0.15) * (radiusTiles + 0.15);
  const pairs: number[] = [];

  for (let dy = -r; dy <= r; dy++) {
    const dySq = dy * dy;
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dySq <= rSq) {
        pairs.push(dx, dy);
      }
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
  isLowPower: boolean;
  revealEnemyMoonHqs: boolean;
}

const FOG_TRACKERS = new WeakMap<FogOfWarState, FogTrackerSnapshot>();

function getTracker(fog: FogOfWarState): FogTrackerSnapshot {
  let tracker = FOG_TRACKERS.get(fog);
  if (!tracker) {
    tracker = {
      unitTiles: new Map<number, number>(),
      buildingSig: '',
      isLowPower: false,
      revealEnemyMoonHqs: false
    };
    FOG_TRACKERS.set(fog, tracker);
  }
  return tracker;
}

/**
 * Erzeugt ein kompaktes Uint8Array(30.000) für den Nebel des Krieges pro Planet & Spieler:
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
 * Prüft per Dirty-Flag und Kachel-Vergleich, ob mindestens eine Einheit ein neues Rasterfeld
 * betreten hat oder sich Gebäude-/Energie-/Mond-HQ-Status geändert haben.
 * Berechnet den Fog of War nur dann neu – spart auf Smartphones massiv Rechenzeit.
 */
export function syncFogOfWarIfDirty(
  fog: FogOfWarState,
  owner: OwnerId,
  map: GameMapData,
  buildings: BuildingEntity[],
  units: UnitEntity[],
  isLowPower: boolean,
  revealEnemyMoonHqs = false,
  onEnemyObstacleRevealed?: () => void
): boolean {
  const tracker = getTracker(fog);
  const cols = fog.cols;
  const ts = map.tileSize;
  let dirty = fog.dirty;

  if (tracker.isLowPower !== isLowPower || tracker.revealEnemyMoonHqs !== revealEnemyMoonHqs) {
    dirty = true;
  }

  // Prüfen, ob mindestens eine eigene Einheit ein neues Rasterfeld betreten hat oder hinzugekommen/weg ist
  let ownUnitCount = 0;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.owner !== owner) continue;
    ownUnitCount++;
    const tileIdx = Math.floor(u.y / ts) * cols + Math.floor(u.x / ts);
    if (tracker.unitTiles.get(u.id) !== tileIdx) {
      dirty = true;
    }
  }
  if (ownUnitCount !== tracker.unitTiles.size) {
    dirty = true;
  }

  // Kompakte Signatur für eigene Gebäude + ggf. aufgedeckten gegnerischen Mond-Außenposten
  let buildingSig = '';
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b.owner === owner) {
      buildingSig += `${b.id}:${b.status === 'completed' ? 1 : 0};`;
    } else if (revealEnemyMoonHqs && map.planet === 'moon' && b.type === 'moon_outpost') {
      buildingSig += `e${b.id};`;
    }
  }
  if (buildingSig !== tracker.buildingSig) {
    dirty = true;
  }

  if (!dirty) {
    return false;
  }

  // Tracker-Zustand aktualisieren
  tracker.unitTiles.clear();
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.owner !== owner) continue;
    tracker.unitTiles.set(u.id, Math.floor(u.y / ts) * cols + Math.floor(u.x / ts));
  }
  tracker.buildingSig = buildingSig;
  tracker.isLowPower = isLowPower;
  tracker.revealEnemyMoonHqs = revealEnemyMoonHqs;

  return recomputeFogOfWar(
    fog,
    owner,
    map,
    buildings,
    units,
    isLowPower,
    revealEnemyMoonHqs,
    onEnemyObstacleRevealed
  );
}

/**
 * Aktualisiert die Sichtbarkeits-Maske eines Spielers auf einem Planeten mithilfe
 * vorberechneter Kreis-Offsets. Erhöht `fog.version` nur, wenn sich mindestens ein Feld ändert.
 * Meldet über `onEnemyObstacleRevealed`, sobald eine bisher unerkundete (0 -> 2) feindliche
 * Mauer oder Struktur aufgedeckt wurde, damit betroffene A*-Pfade neu berechnet werden.
 */
export function recomputeFogOfWar(
  fog: FogOfWarState,
  owner: OwnerId,
  map: GameMapData,
  buildings: BuildingEntity[],
  units: UnitEntity[],
  isLowPower: boolean,
  revealEnemyMoonHqs = false,
  onEnemyObstacleRevealed?: () => void
): boolean {
  const { cols, rows, tiles } = fog;
  const ownCode = owner === 'player' ? 1 : 2;
  const flags = { changed: false, revealedEnemyObstacle: false };

  // Aktive Sicht (2) vorübergehend mit Sentinel (3) markieren, um exakte Änderungen ohne Kopie zu erkennen
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] === 2) {
      tiles[i] = 3;
    }
  }

  // Eigene Gebäude
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b.owner !== owner) continue;
    const def = getBuildingDefinition(b.type);
    // Bei Energiemangel schaltet Radar-Aufklärung ab (Basis-Nahsicht 4 bleibt für Gebäude selbst)
    let sightTiles = def.sight;
    if (b.type === 'radar' && isLowPower) {
      sightTiles = 4;
    }
    if (b.status === 'constructing') {
      sightTiles = Math.min(sightTiles, 6);
    }
    const cx = Math.floor((b.footprint.minX + b.footprint.maxX + 1) * 0.5);
    const cy = Math.floor((b.footprint.minY + b.footprint.maxY + 1) * 0.5);
    stampPrecomputedCircle(tiles, cols, rows, cx, cy, sightTiles, map.blocked, map.buildingOwner, ownCode, flags);
  }

  // Eigene Einheiten (inklusive Erzsammler mit 6 Feldern Sicht)
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.owner !== owner) continue;
    const def = getUnitDefinition(u.type);
    const cx = Math.floor(u.x / map.tileSize);
    const cy = Math.floor(u.y / map.tileSize);
    stampPrecomputedCircle(tiles, cols, rows, cx, cy, def.sight, map.blocked, map.buildingOwner, ownCode, flags);
  }

  // Sonderregel docs/01 Abschnitt 3.2: Ist das gegnerische Erd-HQ zerstört, wird der Mond-Außenposten aufgedeckt
  if (revealEnemyMoonHqs && map.planet === 'moon') {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.owner !== owner && b.type === 'moon_outpost') {
        const cx = Math.floor((b.footprint.minX + b.footprint.maxX + 1) * 0.5);
        const cy = Math.floor((b.footprint.minY + b.footprint.maxY + 1) * 0.5);
        stampPrecomputedCircle(tiles, cols, rows, cx, cy, 5, map.blocked, map.buildingOwner, ownCode, flags);
      }
    }
  }

  // Nicht mehr beleuchtete Sentinel-Felder (3) auf erkundet/abgedunkelt (1) herabstufen
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] === 3) {
      tiles[i] = 1;
      flags.changed = true;
    }
  }

  fog.dirty = false;
  if (flags.changed) {
    fog.version++;
  }
  if (flags.revealedEnemyObstacle) {
    onEnemyObstacleRevealed?.();
  }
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
  ownCode: number,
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
        buildingOwner[idx] !== ownCode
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
  revealEnemyMoonHq: boolean
): boolean {
  if (revealEnemyMoonHq && map.planet === 'moon' && building.type === 'moon_outpost') {
    return true;
  }
  for (let ty = building.footprint.minY; ty <= building.footprint.maxY; ty++) {
    for (let tx = building.footprint.minX; tx <= building.footprint.maxX; tx++) {
      if (isTileActivelyVisible(fog, tx, ty)) {
        return true;
      }
    }
  }
  return false;
}
