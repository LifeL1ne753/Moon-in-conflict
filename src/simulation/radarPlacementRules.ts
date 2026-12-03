import {
  BUILDINGS_CONFIG,
  getBuildingDefinition,
  MAP_ECONOMY_CONFIG,
  type BuildingTypeId
} from '../config';
import {
  computeRadarOutpostBounds,
  countRadarsOnPlanet,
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
import { getPlanetMetal } from './economy';

export type PlacementFailFn = (
  reason: string,
  extra?: {
    isInsideOwnHqZone?: boolean;
    createsOutpostZone?: boolean;
    outpostZoneBounds?: GridAABB | null;
  }
) => PlacementValidationResult;

/**
 * Validiert Radar-Platzierung auf Erde (max. 3) und Mond (max. 1):
 * - In HQ- / Mond-Außenposten-Zone: keine Außenposten-Zone
 * - Außerhalb: 12×12 Außenposten-Zone ohne Überlappung + eigene Einheit im Radius <= 12 F
 */
export function validateRadarPlacement(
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
  const isMoon = map.planet === 'moon';
  const maxRadars = isMoon
    ? (def.maxPerPlayerOnMoon ?? BUILDINGS_CONFIG.buildingRules.maxMoonRadarsPerPlayer ?? 1)
    : (def.maxPerPlayerOnEarth ?? BUILDINGS_CONFIG.buildingRules.maxEarthRadarsPerPlayer ?? 3);
  const currentRadars = countRadarsOnPlanet(owner, map.planet, buildings);
  const planetWord = isMoon ? 'dem Mond' : 'der Erde';
  const feLabel = isMoon ? 'Mond-Fe' : 'Fe';

  if (currentRadars >= maxRadars) {
    return fail(`Radar-Limit erreicht (max. ${maxRadars} Radarstation${maxRadars === 1 ? '' : 'en'} auf ${planetWord})`, {
      isInsideOwnHqZone
    });
  }

  const cost = def.cost ?? 0;
  const availableFe = getPlanetMetal(economy, map.planet);
  if (isInsideOwnHqZone) {
    if (checkCost && availableFe < cost) {
      return fail(`Nicht genug ${feLabel} (${cost} Fe benötigt)`, { isInsideOwnHqZone: true });
    }
    return {
      valid: true,
      reason: `${isMoon ? 'Mond-Außenposten-Zone' : 'HQ-Zone'} · Radar ${currentRadars + 1}/${maxRadars} (keine Außenposten-Zone)`,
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
    if (!zone.planets.includes(map.planet)) continue;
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

  if (checkCost && availableFe < cost) {
    return fail(`Nicht genug ${feLabel} (${cost} Fe benötigt)`, {
      createsOutpostZone: true,
      outpostZoneBounds
    });
  }

  const outpostSummary = isMoon
    ? `Gültiger 12×12 Mond-Radar-Außenposten (${currentRadars + 1}/${maxRadars}) · Schürfer, Mauer, Türme`
    : `Gültiger 12×12 Radar-Außenposten (${currentRadars + 1}/${maxRadars}) · max. 10 Türme, 2 Raff.`;

  return {
    valid: true,
    reason: outpostSummary,
    footprint,
    isInsideOwnHqZone: false,
    createsOutpostZone: true,
    outpostZoneBounds,
    nearestOreInRadius: null
  };
}

/**
 * Prüft Bauzulassung und Gebäude-Limits innerhalb einer 12×12 Radar-Außenposten-Zone
 * auf Erde (Fe-Raffinerie, Mauer, Türme) und Mond (Mond-Erzschürfer, Mauer, Türme).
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
    def.planets.includes(map.planet) &&
    def.allowedInOutpostZone === true &&
    isBuildingAllowedInRadarOutpost(buildingType, map.planet);

  if (!allowedInOutpost) {
    return {
      ok: false,
      reason:
        map.planet === 'moon'
          ? 'Nur innerhalb der eigenen 41×41 Mond-Außenposten-Zone baubar'
          : 'Nur innerhalb der eigenen 41×41 HQ-Bauzone baubar'
    };
  }

  const outpostZone = findContainingRadarOutpostZone(footprint, owner, map.zones, false, map.planet);
  if (!outpostZone) {
    return {
      ok: false,
      reason:
        map.planet === 'moon'
          ? 'Nur in Mond-Außenposten-Zone oder fertigem 12×12 Mond-Radar-Außenposten baubar'
          : 'Nur in HQ-Zone oder fertigem 12×12 Radar-Außenposten baubar'
    };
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
