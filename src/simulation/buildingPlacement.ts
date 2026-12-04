import {
  BUILDING_DISPLAY_NAMES,
  BUILDINGS_CONFIG,
  getBuildingDefinition,
  type BuildingTypeId
} from '../config';
import {
  countMoonMiners,
  doZonesOverlap,
  isAABBInMapBounds,
  isFootprintInsideAABB,
  isTileInAABB,
  makeFootprintAABB
} from '../map/zones';
import type {
  BuildingEntity,
  GameMapData,
  GridAABB,
  He3Vein,
  OwnerId,
  PlacementValidationResult,
  PlanetId,
  PlayerEconomy,
  TileCoord,
  UnitEntity
} from '../types/game';
import { countBaseArtilleryForOwner, getBaseArtilleryConfig } from './baseArtillery';
import { canAffordHe3, getPlanetMetal } from './economy';
import { findNearestOreInRefineryRadius } from './harvesterRouting';
import {
  validateRadarOutpostBuildingRules,
  validateRadarPlacement
} from './radarPlacementRules';
import { checkWallPassageRule } from './wallPassageCheck';

export { findNearestOreInRefineryRadius } from './harvesterRouting';

export interface TechCheckResult {
  unlocked: boolean;
  missing: BuildingTypeId[];
  missingHqLevel?: number;
}

/**
 * Prüft die Tech-Tree-Voraussetzungen aus src/config/buildings.json auf dem jeweiligen Planeten.
 * Auf dem Mond erfüllt der Mond-Außenposten (`moon_outpost`) die Basis-Voraussetzung `hq`.
 * Prüft zusätzlich `requiresHqLevel` (z. B. HQ Stufe 2 für Raumhafen, HQ Stufe 3 für Superwaffe).
 */
export function checkTechRequirements(
  owner: OwnerId,
  buildingType: BuildingTypeId,
  buildings: BuildingEntity[],
  planet: PlanetId = 'earth',
  hqTechLevel?: number,
  allBuildings?: BuildingEntity[]
): TechCheckResult {
  const def = getBuildingDefinition(buildingType);
  const requires = def.requires ?? [];
  const missing: BuildingTypeId[] = [];

  for (const reqType of requires) {
    const hasCompleted = buildings.some((b) => {
      if (b.owner !== owner || b.status !== 'completed') return false;
      if (reqType === 'hq') return b.type === 'hq' || b.type === 'moon_outpost';
      return b.type === reqType;
    });
    if (!hasCompleted) {
      missing.push(reqType === 'hq' && planet === 'moon' ? 'moon_outpost' : reqType);
    }
  }

  let missingHqLevel: number | undefined;
  if (def.requiresHqLevel && def.requiresHqLevel > 1) {
    let effectiveLevel = hqTechLevel ?? 1;
    const hqScanList = allBuildings ?? buildings;
    for (const b of hqScanList) {
      if (
        b.owner === owner &&
        b.status === 'completed' &&
        b.hp > 0 &&
        (b.type === 'hq' || b.type === 'moon_outpost') &&
        (b.level ?? 1) > effectiveLevel
      ) {
        effectiveLevel = b.level;
      }
    }
    if (effectiveLevel < def.requiresHqLevel) {
      missingHqLevel = def.requiresHqLevel;
    }
  }

  return {
    unlocked: missing.length === 0 && missingHqLevel === undefined,
    missing,
    missingHqLevel
  };
}

function findCoveredHe3Vein(footprint: GridAABB, map: GameMapData): He3Vein | null {
  for (const vein of map.he3Veins) {
    const veinAABB: GridAABB = {
      minX: vein.topLeft.tx,
      maxX: vein.topLeft.tx + 1,
      minY: vein.topLeft.ty,
      maxY: vein.topLeft.ty + 1
    };
    if (isFootprintInsideAABB(veinAABB, footprint)) return vein;
  }
  return null;
}

/**
 * Verbindlicher AABB-Bauzonen- & Platzierungs-Validator für Erde & Mond:
 * - 41×41 HQ-Bauzone (Erde) bzw. Mond-Außenposten-Bauzone (Mond, max. 1 gleichzeitig)
 * - 12×12 Radar-Außenposten (Erde): erlaubt Metall-Raffinerien, Mauern und Verteidigungstürme
 * - Durchgangspflicht per BFS beim Platzieren von Mauern (mind. 1 Feld frei für HQ/Radar)
 * - ³He-Extraktor exklusiv auf dem Mond direkt über einer 2×2 ³He-Ader
 */
export function validateBuildingPlacement(
  owner: OwnerId,
  buildingType: BuildingTypeId,
  topLeft: TileCoord,
  map: GameMapData,
  buildings: BuildingEntity[],
  units: UnitEntity[],
  economy: PlayerEconomy,
  checkCost = true,
  skipPassageCheck = false,
  allBuildings?: BuildingEntity[]
): PlacementValidationResult {
  const def = getBuildingDefinition(buildingType);
  const [w, h] = def.size;
  const footprint = makeFootprintAABB(topLeft, w, h);
  const nearestOreInRadius =
    buildingType === 'metal_refinery' ? findNearestOreInRefineryRadius(footprint, map) : null;

  const fail = (
    reason: string,
    extra?: {
      isInsideOwnHqZone?: boolean;
      createsOutpostZone?: boolean;
      outpostZoneBounds?: GridAABB | null;
    }
  ): PlacementValidationResult => ({
    valid: false,
    reason,
    footprint,
    isInsideOwnHqZone: extra?.isInsideOwnHqZone ?? false,
    createsOutpostZone: extra?.createsOutpostZone ?? false,
    outpostZoneBounds: extra?.outpostZoneBounds ?? null,
    nearestOreInRadius
  });

  if (buildingType === 'hq' || buildingType === 'moon_outpost' || !def.planets.includes(map.planet)) {
    return fail(
      map.planet === 'earth' ? 'Auf der Erde nicht baubar' : 'Auf dem Mond nicht direkt baubar'
    );
  }

  const tech = checkTechRequirements(
    owner,
    buildingType,
    buildings,
    map.planet,
    economy.hqTechLevel,
    allBuildings
  );
  if (!tech.unlocked) {
    const parts: string[] = [];
    if (tech.missingHqLevel) parts.push(`HQ Stufe ${tech.missingHqLevel}`);
    for (const id of tech.missing) parts.push(BUILDING_DISPLAY_NAMES[id]);
    return fail(`Benötigt: ${parts.join(' & ')}`);
  }

  let moonMinerCount = 0;
  let maxMoonMiners = 2;
  if (buildingType === 'moon_miner' && map.planet === 'moon') {
    maxMoonMiners =
      def.maxPerPlayerOnMoon ?? BUILDINGS_CONFIG.buildingRules.maxMoonMinersPerPlayer ?? 2;
    moonMinerCount = countMoonMiners(owner, buildings);
    if (moonMinerCount >= maxMoonMiners) {
      return fail(`Limit erreicht (max. ${maxMoonMiners} Mond-Erzschürfer gleichzeitig)`);
    }
  }

  if (buildingType === 'base_artillery') {
    const maxArtillery = getBaseArtilleryConfig().maxPerPlayer;
    const currentArtillery = countBaseArtilleryForOwner(owner, allBuildings ?? buildings);
    if (currentArtillery >= maxArtillery) {
      return fail(`Limit erreicht (max. ${maxArtillery} Superwaffe gleichzeitig)`);
    }
  }

  if (!isAABBInMapBounds(footprint, map.cols, map.rows)) {
    return fail('Außerhalb der Kartenbegrenzung');
  }

  const centerZone = map.zones.find(
    (z) => z.kind === 'center_no_build' && z.planets.includes(map.planet)
  );
  if (centerZone && doZonesOverlap(footprint, centerZone.bounds)) {
    return fail('Zentrums-Sperrzone (20×20): absolutes Bauverbot');
  }

  for (let ty = footprint.minY; ty <= footprint.maxY; ty++) {
    for (let tx = footprint.minX; tx <= footprint.maxX; tx++) {
      const idx = ty * map.cols + tx;
      if (map.mountainLevel[idx] > 0) return fail('Feld durch Gebirge blockiert');
      if (map.blocked[idx] !== 0) return fail('Feld durch Gebäude blockiert');
    }
  }

  for (const b of buildings) {
    if (doZonesOverlap(footprint, b.footprint)) {
      return fail('Überschneidung mit bestehendem Gebäude');
    }
  }

  if (map.planet === 'earth') {
    for (const dep of map.oreDeposits) {
      const depAABB: GridAABB = {
        minX: dep.topLeft.tx,
        maxX: dep.topLeft.tx + 1,
        minY: dep.topLeft.ty,
        maxY: dep.topLeft.ty + 1
      };
      if (doZonesOverlap(footprint, depAABB)) {
        return fail('Erzader ist unbebaubar (Raffinerie daneben bauen)');
      }
    }
  } else if (buildingType === 'he3_extractor') {
    if (!findCoveredHe3Vein(footprint, map)) {
      return fail('Muss direkt auf einer 2×2 ³He-Ader platziert werden');
    }
  } else {
    for (const vein of map.he3Veins) {
      const veinAABB: GridAABB = {
        minX: vein.topLeft.tx,
        maxX: vein.topLeft.tx + 1,
        minY: vein.topLeft.ty,
        maxY: vein.topLeft.ty + 1
      };
      if (doZonesOverlap(footprint, veinAABB)) {
        return fail('³He-Ader ist für ³He-Extraktoren reserviert');
      }
    }
  }

  const ownHqZones = map.zones.filter((z) => z.kind === 'hq_build' && z.owner === owner);
  if (ownHqZones.length === 0) {
    return fail(
      map.planet === 'moon'
        ? 'Kein Mond-Außenposten vorhanden (per Orbital-Transporter landen)'
        : 'Kein eigenes HQ vorhanden'
    );
  }

  const isInsideOwnHqZone = ownHqZones.some((z) => isFootprintInsideAABB(footprint, z.bounds));

  // Radar-Außenposten-Sonderregel & Limit (Erde: max. 3 · Mond: max. 1)
  if (buildingType === 'radar') {
    return validateRadarPlacement(
      owner,
      topLeft,
      footprint,
      isInsideOwnHqZone,
      map,
      buildings,
      units,
      economy,
      checkCost,
      fail
    );
  }

  // Alle anderen Gebäude: innerhalb eigener HQ-Zone oder fertigem 12×12 Radar-Außenposten
  let outpostDetail = '';
  if (!isInsideOwnHqZone) {
    const outpostCheck = validateRadarOutpostBuildingRules(
      owner,
      buildingType,
      footprint,
      map,
      buildings
    );
    if (!outpostCheck.ok) {
      return fail(outpostCheck.reason);
    }
    outpostDetail = outpostCheck.detail;
  }

  // Durchgangspflicht per BFS: Mauer (oder weiteres Gebäude bei bestehenden Mauern) darf HQ/Radar nicht einmauern
  if (
    !skipPassageCheck &&
    (buildingType === 'wall' || buildings.some((b) => b.owner === owner && b.type === 'wall'))
  ) {
    const passage = checkWallPassageRule(owner, footprint, map, buildings);
    if (!passage.valid) {
      return fail(passage.reason ?? 'Mindestens 1 Durchgangsfeld muss frei bleiben', {
        isInsideOwnHqZone
      });
    }
  }

  const cost = def.cost ?? 0;
  const costHe3 = def.costHe3 ?? 0;
  const availableMetal = getPlanetMetal(economy, map.planet);
  if (checkCost && availableMetal < cost) {
    const planetLabel = map.planet === 'moon' ? 'Mond-Fe' : 'Fe';
    return fail(`Nicht genug ${planetLabel} (${cost} Fe benötigt)`, { isInsideOwnHqZone });
  }
  if (checkCost && costHe3 > 0 && !canAffordHe3(economy, costHe3, map.planet)) {
    return fail(`Nicht genug ³He (${costHe3} ³He benötigt)`, { isInsideOwnHqZone });
  }

  return {
    valid: true,
    reason:
      buildingType === 'he3_extractor'
        ? 'Bereit zum Bauen (³He-Ader abgedeckt · +2,0 ³He/s)'
        : buildingType === 'moon_miner'
          ? `Bereit zum Bauen (Erzschürfer ${moonMinerCount + 1}/${maxMoonMiners} · +${def.passiveMetalPerSec ?? 10} Mond-Fe/s)`
          : isInsideOwnHqZone
            ? map.planet === 'moon'
              ? 'Bereit zum Bauen (Mond-Außenposten-Zone)'
              : 'Bereit zum Bauen (HQ-Bauzone)'
            : `Bereit zum Bauen (Radar-Außenposten${outpostDetail})`,
    footprint,
    isInsideOwnHqZone,
    createsOutpostZone: false,
    outpostZoneBounds: null,
    nearestOreInRadius
  };
}

export function findNearestValidPlacement(
  owner: OwnerId,
  buildingType: BuildingTypeId,
  preferredTopLeft: TileCoord,
  searchRadius: number,
  map: GameMapData,
  buildings: BuildingEntity[],
  units: UnitEntity[],
  economy: PlayerEconomy,
  checkCost = false
): TileCoord | null {
  let bestTile: TileCoord | null = null;
  let bestDistSq = Infinity;

  for (let dy = -searchRadius; dy <= searchRadius; dy++) {
    for (let dx = -searchRadius; dx <= searchRadius; dx++) {
      const candidate: TileCoord = { tx: preferredTopLeft.tx + dx, ty: preferredTopLeft.ty + dy };
      const distSq = dx * dx + dy * dy;
      if (distSq >= bestDistSq) continue;

      const check = validateBuildingPlacement(
        owner,
        buildingType,
        candidate,
        map,
        buildings,
        units,
        economy,
        checkCost
      );
      if (check.valid) {
        bestTile = candidate;
        bestDistSq = distSq;
      }
    }
  }
  return bestTile;
}

export function findBuildingAtTile(
  tx: number,
  ty: number,
  buildings: BuildingEntity[],
  owner?: OwnerId
): BuildingEntity | null {
  for (const b of buildings) {
    if (owner && b.owner !== owner) continue;
    if (isTileInAABB(tx, ty, b.footprint)) return b;
  }
  return null;
}
