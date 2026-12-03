import { getBuildingDefinition } from '../config';
import { makeFootprintAABB } from '../map/zones';
import type {
  BuildingEntity,
  GameMapData,
  GridAABB,
  OwnerId,
  PlacementValidationResult,
  PlayerEconomy,
  TileCoord,
  UnitEntity,
  WallBendMode,
  WallChainPreview,
  WallSegmentPreview
} from '../types/game';
import { allocateBuildingId } from './buildingLifecycle';
import { validateBuildingPlacement } from './buildingPlacement';
import { getPlanetMetal, spendMetal } from './economy';
import { checkWallPassageRuleMulti } from './wallPassageCheck';

export const MAX_WALL_CHAIN_TILES = 82;

/**
 * Erzeugt eine lückenlose, orthogonal zusammenhängende 1×1-Kette (Linie oder L-Winkel)
 * zwischen `start` und `end` gemäß der gewählten Knickrichtung (`hv` = horizontal→vertikal,
 * `vh` = vertikal→horizontal).
 */
export function generateWallChainTiles(
  start: TileCoord,
  end: TileCoord,
  bendMode: WallBendMode
): { tiles: TileCoord[]; truncated: boolean } {
  const tiles: TileCoord[] = [];
  let truncated = false;

  const pushTile = (tx: number, ty: number): boolean => {
    if (tiles.length >= MAX_WALL_CHAIN_TILES) {
      truncated = true;
      return false;
    }
    tiles.push({ tx, ty });
    return true;
  };

  const stepX = end.tx >= start.tx ? 1 : -1;
  const stepY = end.ty >= start.ty ? 1 : -1;

  if (bendMode === 'hv') {
    for (let x = start.tx; ; x += stepX) {
      if (!pushTile(x, start.ty)) return { tiles, truncated };
      if (x === end.tx) break;
    }
    if (start.ty !== end.ty) {
      for (let y = start.ty + stepY; ; y += stepY) {
        if (!pushTile(end.tx, y)) return { tiles, truncated };
        if (y === end.ty) break;
      }
    }
  } else {
    for (let y = start.ty; ; y += stepY) {
      if (!pushTile(start.tx, y)) return { tiles, truncated };
      if (y === end.ty) break;
    }
    if (start.tx !== end.tx) {
      for (let x = start.tx + stepX; ; x += stepX) {
        if (!pushTile(x, end.ty)) return { tiles, truncated };
        if (x === end.tx) break;
      }
    }
  }

  return { tiles, truncated };
}

/**
 * Validiert eine komplette geplante Mauerlinie / einen L-Winkel aus 1×1-Segmenten:
 * - Prüft jedes Segment einzeln auf Terrain, Zonen und Überschneidungen
 * - Simuliert die BFS-Durchgangspflicht (`wallPassageCheck.ts`) gemeinsam für ALLE gültigen Segmente
 * - Berechnet Gesamtkosten (`40 M × Anzahl gültiger Segmente`)
 */
export function validateWallChainPlacement(
  owner: OwnerId,
  start: TileCoord,
  end: TileCoord,
  bendMode: WallBendMode,
  hasExplicitStart: boolean,
  map: GameMapData,
  buildings: BuildingEntity[],
  units: UnitEntity[],
  economy: PlayerEconomy,
  checkCost = true
): { validation: PlacementValidationResult; wallChain: WallChainPreview } {
  const wallDef = getBuildingDefinition('wall');
  const unitCost = wallDef.cost ?? 40;
  const { tiles, truncated } = generateWallChainTiles(start, end, bendMode);

  const segments: WallSegmentPreview[] = [];
  const validFootprints: GridAABB[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let allInsideHq = true;

  for (const tile of tiles) {
    const check = validateBuildingPlacement(
      owner,
      'wall',
      tile,
      map,
      buildings,
      units,
      economy,
      false,
      true
    );
    segments.push({
      tile,
      footprint: check.footprint,
      valid: check.valid,
      reason: check.reason
    });
    if (check.valid) {
      validFootprints.push(check.footprint);
      if (!check.isInsideOwnHqZone) allInsideHq = false;
    }
    if (tile.tx < minX) minX = tile.tx;
    if (tile.tx > maxX) maxX = tile.tx;
    if (tile.ty < minY) minY = tile.ty;
    if (tile.ty > maxY) maxY = tile.ty;
  }

  const validCount = validFootprints.length;
  const totalCost = validCount * unitCost;
  const combinedFootprint: GridAABB = {
    minX: Number.isFinite(minX) ? minX : start.tx,
    maxX: Number.isFinite(maxX) ? maxX : start.tx,
    minY: Number.isFinite(minY) ? minY : start.ty,
    maxY: Number.isFinite(maxY) ? maxY : start.ty
  };

  let passageBlocked = false;
  let valid = true;
  let reason = '';

  if (validCount === 0) {
    valid = false;
    reason = segments[0]?.reason ?? 'Keine gültigen Mauersegmente';
  } else {
    // Gemeinsame BFS-Durchgangspflicht für die gesamte geplante L-Kette
    const passage = checkWallPassageRuleMulti(owner, validFootprints, map, buildings);
    if (!passage.valid) {
      passageBlocked = true;
      valid = false;
      reason = passage.reason ?? 'Durchgangspflicht: Mindestens 1 Durchgangsfeld muss frei bleiben';
    } else if (checkCost && getPlanetMetal(economy, map.planet) < totalCost) {
      valid = false;
      const feLabel = map.planet === 'moon' ? 'Mond-Fe' : 'Fe';
      reason = `Nicht genug ${feLabel} (${totalCost} Fe für ${validCount}× Mauer benötigt)`;
    } else {
      const blockedCount = segments.length - validCount;
      const blockedNote = blockedCount > 0 ? ` · ${blockedCount} blockiert` : '';
      const truncNote = truncated ? ` · max. ${MAX_WALL_CHAIN_TILES} Seg.` : '';
      if (!hasExplicitStart) {
        reason = `Bereit (${validCount}× · ${totalCost} Fe) · 1. Tippen = Start · 2. Tippen = L-Ende`;
      } else if (segments.length === 1) {
        reason = `Startpunkt gesetzt (${totalCost} Fe) · 2. Tippen für Linie/L-Winkel`;
      } else {
        reason = `${validCount}/${segments.length} Segmente bereit · ${totalCost} Fe${blockedNote}${truncNote}`;
      }
    }
  }

  return {
    validation: {
      valid,
      reason,
      footprint: combinedFootprint,
      isInsideOwnHqZone: validCount > 0 && allInsideHq,
      createsOutpostZone: false,
      outpostZoneBounds: null,
      nearestOreInRadius: null
    },
    wallChain: {
      start: { ...start },
      end: { ...end },
      bendMode,
      hasExplicitStart,
      segments,
      validCount,
      totalCost,
      passageBlocked,
      truncated
    }
  };
}

/**
 * Baut alle gültigen Segmente einer geplanten Mauerlinie / eines L-Winkels atomar
 * (autoritative Prüfung inkl. kombinierter BFS-Durchgangspflicht & Gesamtkosten).
 */
export function placeWallChain(
  owner: OwnerId,
  start: TileCoord,
  end: TileCoord,
  bendMode: WallBendMode,
  map: GameMapData,
  buildings: BuildingEntity[],
  units: UnitEntity[],
  economy: PlayerEconomy
): { placed: BuildingEntity[]; totalCost: number; reason: string } {
  const { validation, wallChain } = validateWallChainPlacement(
    owner,
    start,
    end,
    bendMode,
    true,
    map,
    buildings,
    units,
    economy,
    true
  );

  if (!validation.valid || wallChain.validCount === 0) {
    return { placed: [], totalCost: 0, reason: validation.reason };
  }

  if (!spendMetal(economy, wallChain.totalCost, map.planet)) {
    const feLabel = map.planet === 'moon' ? 'Mond-Fe' : 'Fe';
    return {
      placed: [],
      totalCost: 0,
      reason: `Nicht genug ${feLabel} (${wallChain.totalCost} Fe benötigt)`
    };
  }

  const def = getBuildingDefinition('wall');
  const buildTimeSec = def.buildTime ?? 4;
  const placed: BuildingEntity[] = [];

  for (const seg of wallChain.segments) {
    if (!seg.valid) continue;
    const id = allocateBuildingId();
    const building: BuildingEntity = {
      id,
      type: 'wall',
      owner,
      planet: map.planet,
      topLeft: { ...seg.tile },
      widthTiles: 1,
      heightTiles: 1,
      footprint: makeFootprintAABB(seg.tile, 1, 1),
      hp: def.hp,
      maxHp: def.hp,
      shield: 0,
      maxShield: 0,
      status: 'constructing',
      level: 1,
      upgradingToLevel: null,
      upgradeProgressSec: 0,
      upgradeTimeSec: 0,
      extensions: [],
      buildProgressSec: 0,
      buildTimeSec,
      productionQueue: [],
      rallyPoint: null,
      harvesterId: null,
      autoRespawnEnabled: false,
      harvesterRespawnTimer: 0,
      harvesterRespawnActive: false,
      sellingRemainingSec: null,
      attackCooldownSec: 0,
      turretAngle: 0,
      isFiring: false,
      lastDamagedAtMs: -10000,
      lastAttackerUnitId: null,
      catapultTimerSec: 0,
      storedHe3: 0
    };
    buildings.push(building);
    placed.push(building);
  }

  return {
    placed,
    totalCost: wallChain.totalCost,
    reason:
      placed.length === 1
        ? `Bau gestartet: Schutzmauer (${wallChain.totalCost} Fe)`
        : `Bau gestartet: ${placed.length}× Schutzmauer (${wallChain.totalCost} Fe)`
  };
}
