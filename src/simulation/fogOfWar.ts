import { getBuildingDefinition, getUnitDefinition } from '../config';
import type {
  BuildingEntity,
  FogOfWarState,
  GameMapData,
  OwnerId,
  UnitEntity
} from '../types/game';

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
    version: 1
  };
}

/**
 * Aktualisiert die Sichtbarkeits-Maske eines Spielers auf einem Planeten.
 * - Berücksichtigt Sichtweiten aller eigenen Gebäude (inkl. Radar mit 18 Feldern)
 *   und Einheiten (inkl. autonomer Erzsammler mit 6 Feldern).
 * - Bei Energiemangel auf dem Planeten schaltet die Radar-Aufklärung ab (docs/03 & docs/06).
 * - Optionale Aufdeckung gegnerischer Mond-HQs nach Zerstörung ihres Erd-HQs (docs/01 Abschnitt 3.2).
 */
export function recomputeFogOfWar(
  fog: FogOfWarState,
  owner: OwnerId,
  map: GameMapData,
  buildings: BuildingEntity[],
  units: UnitEntity[],
  isLowPower: boolean,
  revealEnemyMoonHqs = false
): void {
  const { cols, rows, tiles } = fog;

  // Aktive Sicht (2) -> erkundet/abgedunkelt (1) herabstufen; unerkundet (0) bleibt 0
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] === 2) {
      tiles[i] = 1;
    }
  }

  // Eigene Gebäude
  for (const b of buildings) {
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
    const cx = (b.footprint.minX + b.footprint.maxX + 1) * 0.5;
    const cy = (b.footprint.minY + b.footprint.maxY + 1) * 0.5;
    revealCircle(tiles, cols, rows, cx, cy, sightTiles);
  }

  // Eigene Einheiten (inklusive Erzsammler mit 6 Feldern Sicht)
  for (const u of units) {
    if (u.owner !== owner) continue;
    const def = getUnitDefinition(u.type);
    const cx = u.x / map.tileSize;
    const cy = u.y / map.tileSize;
    revealCircle(tiles, cols, rows, cx, cy, def.sight);
  }

  // Sonderregel docs/01 Abschnitt 3.2: Ist das gegnerische Erd-HQ zerstört, werden Mond-HQs markiert/aufgedeckt
  if (revealEnemyMoonHqs && map.planet === 'moon') {
    for (const b of buildings) {
      if (b.owner !== owner && b.type === 'hq') {
        const cx = (b.footprint.minX + b.footprint.maxX + 1) * 0.5;
        const cy = (b.footprint.minY + b.footprint.maxY + 1) * 0.5;
        revealCircle(tiles, cols, rows, cx, cy, 5);
      }
    }
  }

  fog.version++;
}

function revealCircle(
  tiles: Uint8Array,
  cols: number,
  rows: number,
  cx: number,
  cy: number,
  radiusTiles: number
): void {
  const rSq = radiusTiles * radiusTiles;
  const minX = Math.max(0, Math.floor(cx - radiusTiles));
  const maxX = Math.min(cols - 1, Math.ceil(cx + radiusTiles));
  const minY = Math.max(0, Math.floor(cy - radiusTiles));
  const maxY = Math.min(rows - 1, Math.ceil(cy + radiusTiles));

  for (let ty = minY; ty <= maxY; ty++) {
    const dy = ty + 0.5 - cy;
    const dySq = dy * dy;
    const rowOff = ty * cols;
    for (let tx = minX; tx <= maxX; tx++) {
      const dx = tx + 0.5 - cx;
      if (dx * dx + dySq <= rSq) {
        tiles[rowOff + tx] = 2;
      }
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
  if (revealEnemyMoonHq && map.planet === 'moon' && building.type === 'hq') {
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
