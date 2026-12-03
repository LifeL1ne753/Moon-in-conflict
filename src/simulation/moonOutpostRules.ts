import { BUILDINGS_CONFIG, getBuildingDefinition } from '../config';
import {
  createHqBuildZone,
  doZonesOverlap,
  isAABBInMapBounds,
  makeFootprintAABB
} from '../map/zones';
import type {
  BuildingEntity,
  GameMapData,
  GridAABB,
  OwnerId,
  TileCoord,
  UnitEntity
} from '../types/game';
import { getSlotHqCenter } from './teams';

/**
 * Prüft, ob ein Spieler bereits einen aktiven Mond-Außenposten besitzt oder gerade entfaltet.
 * Pro Spieler darf maximal 1 Mond-Außenposten gleichzeitig auf dem Mond existieren.
 */
export function hasMoonOutpostOrDeploying(
  owner: OwnerId,
  moonBuildings: BuildingEntity[],
  moonUnits: UnitEntity[]
): boolean {
  const maxAllowed =
    BUILDINGS_CONFIG.buildingRules.maxMoonOutpostsPerPlayer ??
    getBuildingDefinition('moon_outpost').maxPerPlayerOnMoon ??
    1;

  let count = 0;
  for (let i = 0; i < moonBuildings.length; i++) {
    const b = moonBuildings[i];
    if (b.owner === owner && b.type === 'moon_outpost' && b.hp > 0) count++;
  }
  for (let i = 0; i < moonUnits.length; i++) {
    const u = moonUnits[i];
    if (
      u.owner === owner &&
      u.hp > 0 &&
      u.type === 'orbital_transporter' &&
      u.orbital?.deployingHqSec !== null &&
      u.orbital?.deployingHqSec !== undefined
    ) {
      count++;
    }
  }
  return count >= maxAllowed;
}

export function validateMoonHqDeployTile(
  topLeft: TileCoord,
  moonMap: GameMapData,
  moonBuildings: BuildingEntity[]
): { valid: boolean; reason: string } {
  const [w, h] = getBuildingDefinition('moon_outpost').size;
  const footprint = makeFootprintAABB(topLeft, w, h);
  if (!isAABBInMapBounds(footprint, moonMap.cols, moonMap.rows)) {
    return { valid: false, reason: 'Außerhalb der Mondkarte' };
  }

  const zone = createHqBuildZone('check', 'player', topLeft.tx + 1, topLeft.ty + 1);
  if (!isAABBInMapBounds(zone.bounds, moonMap.cols, moonMap.rows)) {
    return { valid: false, reason: '41×41 Mond-Außenposten-Zone ragt über den Kartenrand' };
  }

  for (const existing of moonMap.zones) {
    if (doZonesOverlap(zone.bounds, existing.bounds)) {
      return { valid: false, reason: '41×41 Mond-Bauzone überschneidet bestehende Bauzone' };
    }
  }

  for (let ty = footprint.minY; ty <= footprint.maxY; ty++) {
    for (let tx = footprint.minX; tx <= footprint.maxX; tx++) {
      const idx = ty * moonMap.cols + tx;
      if (moonMap.mountainLevel[idx] > 0 || moonMap.blocked[idx] !== 0) {
        return { valid: false, reason: 'Landefläche durch Kraterwall oder Gebäude blockiert' };
      }
    }
  }

  for (const b of moonBuildings) {
    if (doZonesOverlap(footprint, b.footprint)) {
      return { valid: false, reason: 'Überschneidung mit bestehendem Mondgebäude' };
    }
  }

  for (const vein of moonMap.he3Veins) {
    const veinBox: GridAABB = {
      minX: vein.topLeft.tx,
      maxX: vein.topLeft.tx + 1,
      minY: vein.topLeft.ty,
      maxY: vein.topLeft.ty + 1
    };
    if (doZonesOverlap(footprint, veinBox)) {
      return { valid: false, reason: 'Mond-Außenposten nicht direkt auf einer ³He-Ader entfalten' };
    }
  }

  return { valid: true, reason: 'Gültiger Landeplatz für Mond-Außenposten' };
}

export function pickOrbitalLandingPoint(
  owner: OwnerId,
  map: GameMapData,
  buildings: BuildingEntity[]
): { x: number; y: number } {
  const ts = map.tileSize;
  const anchor =
    buildings.find((b) => b.owner === owner && b.type === 'spaceport' && b.status === 'completed') ??
    buildings.find(
      (b) =>
        b.owner === owner &&
        (b.type === 'hq' || b.type === 'moon_outpost') &&
        b.status === 'completed'
    );

  if (anchor) {
    const cx = Math.min(map.cols - 2, anchor.footprint.maxX + 2.5);
    const cy = (anchor.footprint.minY + anchor.footprint.maxY + 1) * 0.5;
    return { x: cx * ts, y: cy * ts };
  }

  const fallback = getSlotHqCenter(owner, map.cols, map.rows);
  return { x: (fallback.tx + 0.5) * ts, y: (fallback.ty + 0.5) * ts };
}
