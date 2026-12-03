import {
  BUILDINGS_CONFIG,
  getBuildingDefinition,
  MAP_ECONOMY_CONFIG,
  type BuildingTypeId
} from '../config';
import {
  computeRadarOutpostBounds,
  countEarthRadars,
  doZonesOverlap,
  findContainingRadarOutpostZone,
  getRadarOutpostBuildingCounts,
  isAABBInMapBounds,
  isBuildingAllowedInRadarOutpost
} from '../map/zones';
import type {
  BuildingEntity,
  GameMapData,
  GridAABB,
  OwnerId,
  PlacementValidationResult,
  PlayerEconomy,
  TileCoord,
  UnitEntity
} from '../types/game';

export type PlacementFailFn = (
  reason: string,
  extra?: {
    isInsideOwnHqZone?: boolean;
    createsOutpostZone?: boolean;
    outpostZoneBounds?: GridAABB | null;
  }
) => PlacementValidationResult;

/**
 * Validiert Radar-Platzierung auf der Erde:
 * - Maximal 3 Radarstationen pro Spieler auf der Erde (inkl. im Bau befindlicher)
 * - In HQ-Zone: keine Außenposten-Zone
 * - Außerhalb HQ-Zone: 12×12 Außenposten-Zone ohne Überlappung + eigene Einheit im Radius <= 12 F
 */
export function validateEarthRadarPlacement(
  owner: OwnerId,
  topLeft: TileCoord,
  footprint: GridAABB,
  isInsideOwnHqZone: boolean,
  map: GameMapData,
  buildings: BuildingEntity[],
  units: UnitEntity[],
  economy: PlayerEconomy,
  checkCost: boolean,
  fail: PlacementFailFn
): PlacementValidationResult {
  const def = getBuildingDefinition('radar');
  const maxEarthRadars =
    def.maxPerPlayerOnEarth ?? BUILDINGS_CONFIG.buildingRules.maxEarthRadarsPerPlayer ?? 3;
  const currentRadars = countEarthRadars(owner, buildings);
  if (currentRadars >= maxEarthRadars) {
    return fail(`Radar-Limit erreicht (max. ${maxEarthRadars} Radarstationen auf der Erde)`, {
      isInsideOwnHqZone
    });
  }

  const cost = def.cost ?? 0;
  if (isInsideOwnHqZone) {
    if (checkCost && economy.metalEarth < cost) {
      return fail(`Nicht genug Metall (${cost} benötigt)`, { isInsideOwnHqZone: true });
    }
    return {
      valid: true,
      reason: `HQ-Zone · Radar ${currentRadars + 1}/${maxEarthRadars} (keine Außenposten-Zone)`,
      footprint,
      isInsideOwnHqZone: true,
      createsOutpostZone: false,
      outpostZoneBounds: null,
      nearestOreInRadius: null
    };
  }

  const outpostZoneBounds = computeRadarOutpostBounds(topLeft);
  if (!isAABBInMapBounds(outpostZoneBounds, map.cols, map.rows)) {
    return fail('12×12 Außenposten-Zone ragt über den Kartenrand', {
      createsOutpostZone: true,
      outpostZoneBounds
    });
  }

  for (const zone of map.zones) {
    if (!zone.planets.includes('earth')) continue;
    if (doZonesOverlap(outpostZoneBounds, zone.bounds)) {
      return fail('Zonen-Überschneidung! Zonen dürfen nur Kante an Kante liegen', {
        createsOutpostZone: true,
        outpostZoneBounds
      });
    }
  }

  const reqRadius =
    def.outsideHqRequiresFriendlyUnitRadius ??
    MAP_ECONOMY_CONFIG.map.zones.radarOutpostZone.requiresFriendlyUnitRadiusOutsideHq;
  const radarCx = (topLeft.tx + 1) * map.tileSize;
  const radarCy = (topLeft.ty + 1) * map.tileSize;
  const maxDistPx = reqRadius * map.tileSize;

  const hasNearbyUnit = units.some(
    (u) => u.owner === owner && Math.hypot(u.x - radarCx, u.y - radarCy) <= maxDistPx
  );
  if (!hasNearbyUnit) {
    return fail(`Eigene Einheit im Radius ≤ ${reqRadius} Felder erforderlich`, {
      createsOutpostZone: true,
      outpostZoneBounds
    });
  }

  if (checkCost && economy.metalEarth < cost) {
    return fail(`Nicht genug Metall (${cost} benötigt)`, {
      createsOutpostZone: true,
      outpostZoneBounds
    });
  }

  return {
    valid: true,
    reason: `Gültiger 12×12 Radar-Außenposten (${currentRadars + 1}/${maxEarthRadars}) · max. 10 Türme, 2 Raff.`,
    footprint,
    isInsideOwnHqZone: false,
    createsOutpostZone: true,
    outpostZoneBounds,
    nearestOreInRadius: null
  };
}

/**
 * Prüft Bauzulassung und Gebäude-Limits innerhalb einer 12×12 Radar-Außenposten-Zone:
 * - Nur erlaubte Gebäude (Metall-Raffinerie, Mauer, Boden-Turm, Flak-Turm)
 * - Maximal 10 Verteidigungstürme (Boden + Flak gesamt) pro Radar-Außenposten
 * - Maximal 2 Metall-Raffinerien pro Radar-Außenposten
 */
export function validateRadarOutpostBuildingRules(
  owner: OwnerId,
  buildingType: BuildingTypeId,
  footprint: GridAABB,
  map: GameMapData,
  buildings: BuildingEntity[]
): { ok: true; detail: string } | { ok: false; reason: string } {
  const def = getBuildingDefinition(buildingType);
  const allowedInOutpost =
    map.planet === 'earth' &&
    def.allowedInOutpostZone === true &&
    isBuildingAllowedInRadarOutpost(buildingType);

  if (!allowedInOutpost) {
    return {
      ok: false,
      reason:
        map.planet === 'moon'
          ? 'Nur innerhalb der eigenen 41×41 Mond-Außenposten-Zone baubar'
          : 'Nur innerhalb der eigenen 41×41 HQ-Bauzone baubar'
    };
  }

  const outpostZone = findContainingRadarOutpostZone(footprint, owner, map.zones, false);
  if (!outpostZone) {
    return { ok: false, reason: 'Nur in HQ-Zone oder fertigem 12×12 Radar-Außenposten baubar' };
  }

  const outpostCfg = MAP_ECONOMY_CONFIG.map.zones.radarOutpostZone;
  const maxTurrets = outpostCfg.maxTurretsPerOutpost ?? 10;
  const maxRefineries = outpostCfg.maxRefineriesPerOutpost ?? 2;
  const counts = getRadarOutpostBuildingCounts(outpostZone, owner, buildings);

  if (buildingType === 'turret_ground' || buildingType === 'turret_aa') {
    if (counts.turrets >= maxTurrets) {
      return {
        ok: false,
        reason: `Außenposten-Limit: max. ${maxTurrets} Türme pro Radar-Zone (${counts.turrets}/${maxTurrets})`
      };
    }
    return { ok: true, detail: ` · Türme ${counts.turrets + 1}/${maxTurrets}` };
  }

  if (buildingType === 'metal_refinery') {
    if (counts.refineries >= maxRefineries) {
      return {
        ok: false,
        reason: `Außenposten-Limit: max. ${maxRefineries} Raffinerien pro Radar-Zone (${counts.refineries}/${maxRefineries})`
      };
    }
    return { ok: true, detail: ` · Raff. ${counts.refineries + 1}/${maxRefineries}` };
  }

  return { ok: true, detail: '' };
}
