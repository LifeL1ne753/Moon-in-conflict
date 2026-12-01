import {
  BUILDING_DISPLAY_NAMES,
  getBuildingDefinition,
  getUnitDefinition,
  MAP_ECONOMY_CONFIG,
  type BuildingTypeId
} from '../config';
import {
  computeRadarOutpostBounds,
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
  OreDeposit,
  OwnerId,
  PlacementValidationResult,
  PlayerEconomy,
  TileCoord,
  UnitEntity
} from '../types/game';

export interface TechCheckResult {
  unlocked: boolean;
  missing: BuildingTypeId[];
}

/**
 * Prüft die Tech-Tree-Voraussetzungen aus src/config/buildings.json auf dem jeweiligen Planeten.
 */
export function checkTechRequirements(
  owner: OwnerId,
  buildingType: BuildingTypeId,
  buildings: BuildingEntity[]
): TechCheckResult {
  const def = getBuildingDefinition(buildingType);
  const requires = def.requires ?? [];
  const missing: BuildingTypeId[] = [];

  for (const reqType of requires) {
    const hasCompleted = buildings.some(
      (b) => b.owner === owner && b.type === reqType && b.status === 'completed'
    );
    if (!hasCompleted) {
      missing.push(reqType);
    }
  }

  return { unlocked: missing.length === 0, missing };
}

/**
 * Findet die nächste Erzquelle innerhalb des Sammler-Suchradius (35 Felder) ab Raffinerie-Mitte.
 */
export function findNearestOreInRefineryRadius(
  footprint: GridAABB,
  map: GameMapData
): { deposit: OreDeposit; distanceTiles: number; occupied: boolean } | null {
  if (map.planet !== 'earth') return null;
  const searchRadius = getUnitDefinition('ore_harvester').autoSearchRadiusTiles ?? 35;
  const cx = (footprint.minX + footprint.maxX + 1) * 0.5;
  const cy = (footprint.minY + footprint.maxY + 1) * 0.5;

  let best: { deposit: OreDeposit; distanceTiles: number; occupied: boolean } | null = null;
  for (const dep of map.oreDeposits) {
    const dx = dep.topLeft.tx + 1 - cx;
    const dy = dep.topLeft.ty + 1 - cy;
    const dist = Math.hypot(dx, dy);
    if (dist <= searchRadius && (!best || dist < best.distanceTiles)) {
      best = {
        deposit: dep,
        distanceTiles: dist,
        occupied: dep.occupiedByHarvesterId !== null
      };
    }
  }
  return best;
}

function findCoveredHe3Vein(footprint: GridAABB, map: GameMapData): He3Vein | null {
  for (const vein of map.he3Veins) {
    const veinAABB: GridAABB = {
      minX: vein.topLeft.tx,
      maxX: vein.topLeft.tx + 1,
      minY: vein.topLeft.ty,
      maxY: vein.topLeft.ty + 1
    };
    if (isFootprintInsideAABB(veinAABB, footprint)) {
      return vein;
    }
  }
  return null;
}

/**
 * Verbindlicher AABB-Bauzonen- & Platzierungs-Validator für Erde & Mond gemäß docs/03 & docs/06:
 * - Kein 2. Erd-HQ; Mond-HQs werden über Orbital-Transporter entfaltet
 * - 41×41 HQ-Bauzone (Erde & Mond)
 * - 12×12 Radar-Außenposten exklusiv auf der Erde (nur Metall-Raffinerien, Einheit <= 12 F, keine Überlappung)
 * - ³He-Extraktor exklusiv auf dem Mond direkt über einer 2×2 ³He-Ader innerhalb eigener HQ-Zone
 */
export function validateBuildingPlacement(
  owner: OwnerId,
  buildingType: BuildingTypeId,
  topLeft: TileCoord,
  map: GameMapData,
  buildings: BuildingEntity[],
  units: UnitEntity[],
  economy: PlayerEconomy,
  checkCost = true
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

  if (buildingType === 'hq' || !def.planets.includes(map.planet)) {
    return fail(
      map.planet === 'earth' ? 'Auf der Erde nicht baubar' : 'Auf dem Mond nicht baubar'
    );
  }

  const tech = checkTechRequirements(owner, buildingType, buildings);
  if (!tech.unlocked) {
    const names = tech.missing.map((id) => BUILDING_DISPLAY_NAMES[id]).join(' & ');
    return fail(`Benötigt: ${names}`);
  }

  if (!isAABBInMapBounds(footprint, map.cols, map.rows)) {
    return fail('Außerhalb der Kartenbegrenzung');
  }

  // Zentrums-Sperrzone (nur Erde)
  const centerZone = map.zones.find(
    (z) => z.kind === 'center_no_build' && z.planets.includes(map.planet)
  );
  if (centerZone && doZonesOverlap(footprint, centerZone.bounds)) {
    return fail('Zentrums-Sperrzone (20×20): absolutes Bauverbot');
  }

  // Berge & blockierte Felder
  for (let ty = footprint.minY; ty <= footprint.maxY; ty++) {
    for (let tx = footprint.minX; tx <= footprint.maxX; tx++) {
      const idx = ty * map.cols + tx;
      if (map.mountainLevel[idx] > 0) {
        return fail('Feld durch Gebirge blockiert');
      }
      if (map.blocked[idx] !== 0) {
        return fail('Feld durch Gebäude blockiert');
      }
    }
  }

  for (const b of buildings) {
    if (doZonesOverlap(footprint, b.footprint)) {
      return fail('Überschneidung mit bestehendem Gebäude');
    }
  }

  // Erzadern (Erde) sind niemals bebaubar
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
  } else {
    // Auf dem Mond: ³He-Extraktor MUSS eine 2×2 ³He-Ader abdecken; andere Gebäude dürfen Adern nicht blockieren
    if (buildingType === 'he3_extractor') {
      const vein = findCoveredHe3Vein(footprint, map);
      if (!vein) {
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
  }

  // Eigene HQ-Bauzonen auf diesem Planeten prüfen
  const ownHqZones = map.zones.filter((z) => z.kind === 'hq_build' && z.owner === owner);
  if (ownHqZones.length === 0) {
    return fail(
      map.planet === 'moon'
        ? 'Kein Mond-HQ vorhanden (per Orbital-Transporter landen)'
        : 'Kein eigenes HQ vorhanden'
    );
  }

  const isInsideOwnHqZone = ownHqZones.some((z) => isFootprintInsideAABB(footprint, z.bounds));

  // Radar-Außenposten-Sonderregel (nur auf der Erde)
  if (buildingType === 'radar' && map.planet === 'earth') {
    if (isInsideOwnHqZone) {
      const cost = def.cost ?? 0;
      if (checkCost && economy.metal < cost) {
        return fail(`Nicht genug Metall (${cost} benötigt)`, {
          isInsideOwnHqZone: true,
          createsOutpostZone: false
        });
      }
      return {
        valid: true,
        reason: 'HQ-Zone · Radar (keine Außenposten-Zone)',
        footprint,
        isInsideOwnHqZone: true,
        createsOutpostZone: false,
        outpostZoneBounds: null,
        nearestOreInRadius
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
    const radarCenterX = (topLeft.tx + 1) * map.tileSize;
    const radarCenterY = (topLeft.ty + 1) * map.tileSize;
    const maxDistPx = reqRadius * map.tileSize;

    const hasNearbyUnit = units.some(
      (u) => u.owner === owner && Math.hypot(u.x - radarCenterX, u.y - radarCenterY) <= maxDistPx
    );
    if (!hasNearbyUnit) {
      return fail(`Eigene Einheit im Radius ≤ ${reqRadius} Felder erforderlich`, {
        createsOutpostZone: true,
        outpostZoneBounds
      });
    }

    const cost = def.cost ?? 0;
    if (checkCost && economy.metal < cost) {
      return fail(`Nicht genug Metall (${cost} benötigt)`, {
        createsOutpostZone: true,
        outpostZoneBounds
      });
    }

    return {
      valid: true,
      reason: 'Gültiger 12×12 Radar-Außenposten (nur Raffinerien)',
      footprint,
      isInsideOwnHqZone: false,
      createsOutpostZone: true,
      outpostZoneBounds,
      nearestOreInRadius
    };
  }

  // Alle anderen Gebäude (und Radar auf dem Mond): innerhalb eigener HQ-Zone oder (Erde-Raffinerie) Außenposten
  if (!isInsideOwnHqZone) {
    const allowedInOutpost =
      map.planet === 'earth' &&
      def.allowedInOutpostZone === true &&
      MAP_ECONOMY_CONFIG.map.zones.radarOutpostZone.allowedBuildings.includes(buildingType);

    if (!allowedInOutpost) {
      return fail('Nur innerhalb der eigenen 41×41 HQ-Bauzone baubar');
    }

    const insideOwnOutpost = map.zones.some(
      (z) =>
        z.kind === 'radar_outpost' &&
        z.owner === owner &&
        !z.pending &&
        isFootprintInsideAABB(footprint, z.bounds)
    );

    if (!insideOwnOutpost) {
      return fail('Raffinerie nur in HQ-Zone oder fertigem 12×12 Radar-Außenposten');
    }
  }

  const cost = def.cost ?? 0;
  if (checkCost && economy.metal < cost) {
    return fail(`Nicht genug Metall (${cost} benötigt)`, { isInsideOwnHqZone });
  }

  return {
    valid: true,
    reason:
      buildingType === 'he3_extractor'
        ? 'Bereit zum Bauen (³He-Ader abgedeckt · +2,0 ³He/s)'
        : isInsideOwnHqZone
          ? 'Bereit zum Bauen (HQ-Bauzone)'
          : 'Bereit zum Bauen (Radar-Außenposten)',
    footprint,
    isInsideOwnHqZone,
    createsOutpostZone: false,
    outpostZoneBounds: null,
    nearestOreInRadius
  };
}

/**
 * Sucht ausgehend von einer Wunsch-Tile-Position die nächstgelegene gültige Baufläche.
 */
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
    if (isTileInAABB(tx, ty, b.footprint)) {
      return b;
    }
  }
  return null;
}
