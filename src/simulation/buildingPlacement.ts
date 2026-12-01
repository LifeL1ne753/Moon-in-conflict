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
 * Prüft die Tech-Tree-Voraussetzungen aus src/config/buildings.json
 * (z. B. Radar-Station + Flugfeld als Voraussetzung für den Raumhafen).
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

/**
 * Verbindlicher AABB-Bauzonen- & Platzierungs-Validator gemäß docs/03 und docs/06:
 * - Kein 2. Erd-HQ
 * - Tech-Tree-Voraussetzungen
 * - Keine Überlappung mit Bergen, Erzadern, bestehenden Gebäuden oder Zentrums-Sperrzone
 * - 41×41 HQ-Bauzone (alle freigeschalteten Gebäude)
 * - 12×12 Radar-Außenposten außerhalb HQ (eigene Einheit <= 12 Felder, strikte AABB-Nicht-Überschneidung,
 *   Kante an Kante erlaubt, nur Metall-Raffinerien baubar)
 * - Radar innerhalb eigener HQ-Zone erzeugt KEINE Außenposten-Zone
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

  if (buildingType === 'hq' || def.buildableOnEarth === false || !def.planets.includes('earth')) {
    return fail('Auf der Erde nicht baubar');
  }

  const tech = checkTechRequirements(owner, buildingType, buildings);
  if (!tech.unlocked) {
    const names = tech.missing.map((id) => BUILDING_DISPLAY_NAMES[id]).join(' & ');
    return fail(`Benötigt: ${names}`);
  }

  if (!isAABBInMapBounds(footprint, map.cols, map.rows)) {
    return fail('Außerhalb der Kartenbegrenzung');
  }

  // Zentrums-Sperrzone prüfen (absolutes Bauverbot)
  const centerZone = map.zones.find((z) => z.kind === 'center_no_build');
  if (centerZone && doZonesOverlap(footprint, centerZone.bounds)) {
    return fail('Zentrums-Sperrzone (20×20): absolutes Bauverbot');
  }

  // Grundfläche: Berge, bestehende Gebäude (inkl. im Bau) und Erzadern prüfen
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

  // Zonen-Regeln prüfen
  const ownHqZone = map.zones.find((z) => z.kind === 'hq_build' && z.owner === owner);
  if (!ownHqZone) {
    return fail('Kein eigenes HQ vorhanden');
  }

  const isInsideOwnHqZone = isFootprintInsideAABB(footprint, ownHqZone.bounds);

  if (buildingType === 'radar') {
    if (isInsideOwnHqZone) {
      // Radar innerhalb HQ-Zone -> keine zusätzliche Außenposten-Zone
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

    // Radar außerhalb HQ-Zone -> erzeugt 12×12 Außenposten-Bauzone
    const outpostZoneBounds = computeRadarOutpostBounds(topLeft);

    if (!isAABBInMapBounds(outpostZoneBounds, map.cols, map.rows)) {
      return fail('12×12 Außenposten-Zone ragt über den Kartenrand', {
        createsOutpostZone: true,
        outpostZoneBounds
      });
    }

    // Strikte Nicht-Überschneidung gegen ALLE Bau- und Sperrzonen (Kante an Kante erlaubt)
    for (const zone of map.zones) {
      if (!zone.planets.includes('earth')) continue;
      if (doZonesOverlap(outpostZoneBounds, zone.bounds)) {
        return fail('Zonen-Überschneidung! Zonen dürfen nur Kante an Kante liegen', {
          createsOutpostZone: true,
          outpostZoneBounds
        });
      }
    }

    // Truppen-Bindung: eigene Einheit innerhalb <= 12 Felder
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

  // Alle anderen Gebäude: Entweder in eigener HQ-Zone oder (nur Raffinerie) in eigenem fertigem Radar-Außenposten
  if (!isInsideOwnHqZone) {
    const allowedInOutpost =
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
    reason: isInsideOwnHqZone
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
 * Sucht ausgehend von einer Wunsch-Tile-Position die nächstgelegene gültige Baufläche (für Bot / Auto-Snap).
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

/**
 * Hilfsfunktion: Prüft, ob ein Weltpunkt auf einem Gebäude liegt.
 */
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
