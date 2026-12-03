import { getBuildingDefinition, MAP_ECONOMY_CONFIG, type BuildingTypeId } from '../config';
import type { BuildingEntity, GameMapData, GridAABB, MapZone, OwnerId, PlanetId, TileCoord } from '../types/game';

/**
 * Prüft gemäß docs/06 Abschnitt 2.1 (AABB-Prüfformel), ob zwei Raster-Zonen
 * sich überschneiden. Kante-an-Kante-Kontakt ist erlaubt (allowEdgeAdjacency: true).
 */
export function doZonesOverlap(a: GridAABB, b: GridAABB): boolean {
  return !(a.maxX < b.minX || a.minX > b.maxX || a.maxY < b.minY || a.minY > b.maxY);
}

/**
 * Prüft, ob eine Tile-Koordinate (tx, ty) innerhalb einer AABB-Zone liegt.
 */
export function isTileInAABB(tx: number, ty: number, bounds: GridAABB): boolean {
  return tx >= bounds.minX && tx <= bounds.maxX && ty >= bounds.minY && ty <= bounds.maxY;
}

/**
 * Prüft, ob eine komplette Grundfläche vollständig innerhalb einer AABB-Zone liegt.
 */
export function isFootprintInsideAABB(footprint: GridAABB, container: GridAABB): boolean {
  return (
    footprint.minX >= container.minX &&
    footprint.maxX <= container.maxX &&
    footprint.minY >= container.minY &&
    footprint.maxY <= container.maxY
  );
}

/**
 * Prüft, ob eine Grundfläche vollständig innerhalb der Kartenbegrenzung liegt.
 */
export function isAABBInMapBounds(bounds: GridAABB, cols: number, rows: number): boolean {
  return bounds.minX >= 0 && bounds.maxX < cols && bounds.minY >= 0 && bounds.maxY < rows;
}

/**
 * Berechnet die Grundflächen-AABB aus topLeft und Breite/Höhe in Feldern.
 */
export function makeFootprintAABB(topLeft: TileCoord, width: number, height: number): GridAABB {
  return {
    minX: topLeft.tx,
    maxX: topLeft.tx + width - 1,
    minY: topLeft.ty,
    maxY: topLeft.ty + height - 1
  };
}

/**
 * Erzeugt ein symmetrisches HQ-Bauquadrat (41×41) um ein HQ- (5×5) oder Mond-Außenposten-Zentrum (3×3).
 */
export function createHqBuildZone(
  id: string,
  owner: OwnerId,
  centerX: number,
  centerY: number
): MapZone {
  const extent = Math.floor(MAP_ECONOMY_CONFIG.map.zones.hqBuildZone.squareSize / 2);
  return {
    id,
    kind: 'hq_build',
    owner,
    bounds: {
      minX: centerX - extent,
      maxX: centerX + extent,
      minY: centerY - extent,
      maxY: centerY + extent
    },
    planets: ['earth', 'moon']
  };
}

/**
 * Berechnet die 12×12 Außenposten-Bauzone (5 Felder Baurand) um eine 2×2 Radar-Station.
 */
export function computeRadarOutpostBounds(radarTopLeft: TileCoord): GridAABB {
  const margin = MAP_ECONOMY_CONFIG.map.zones.radarOutpostZone.marginTiles;
  return {
    minX: radarTopLeft.tx - margin,
    maxX: radarTopLeft.tx + 1 + margin,
    minY: radarTopLeft.ty - margin,
    maxY: radarTopLeft.ty + 1 + margin
  };
}

/**
 * Erzeugt eine 12×12 Radar-Außenposten-Zone auf Erde (Raffinerie, Mauer, Türme)
 * oder Mond (Mond-Erzschürfer, Mauer, Türme).
 */
export function createRadarOutpostZone(
  id: string,
  owner: OwnerId,
  sourceBuildingId: number,
  radarTopLeft: TileCoord,
  pending: boolean,
  planet: PlanetId = 'earth'
): MapZone {
  return {
    id,
    kind: 'radar_outpost',
    owner,
    sourceBuildingId,
    bounds: computeRadarOutpostBounds(radarTopLeft),
    planets: [planet],
    pending
  };
}

/**
 * Prüft gemäß map_economy.json, ob ein Gebäudetyp in einer 12×12 Radar-Außenposten-Zone gebaut werden darf.
 */
export function isBuildingAllowedInRadarOutpost(
  buildingType: BuildingTypeId,
  planet?: PlanetId
): boolean {
  if (!MAP_ECONOMY_CONFIG.map.zones.radarOutpostZone.allowedBuildings.includes(buildingType)) {
    return false;
  }
  if (planet) {
    return getBuildingDefinition(buildingType).planets.includes(planet);
  }
  return true;
}

/**
 * Findet die eigene 12×12 Radar-Außenposten-Zone, in der eine Grundfläche vollständig liegt.
 */
export function findContainingRadarOutpostZone(
  footprint: GridAABB,
  owner: OwnerId,
  zones: MapZone[],
  includePending = false,
  planet?: PlanetId
): MapZone | null {
  for (const z of zones) {
    if (z.kind !== 'radar_outpost' || z.owner !== owner) continue;
    if (planet && !z.planets.includes(planet)) continue;
    if (!includePending && z.pending) continue;
    if (isFootprintInsideAABB(footprint, z.bounds)) return z;
  }
  return null;
}

/**
 * Zählt Verteidigungstürme (Boden + Flak), Fe-Raffinerien und Mond-Erzschürfer
 * innerhalb einer einzelnen 12×12 Radar-Außenposten-Bauzone.
 */
export function getRadarOutpostBuildingCounts(
  zone: MapZone,
  owner: OwnerId,
  buildings: BuildingEntity[]
): { turrets: number; refineries: number; moonMiners: number } {
  let turrets = 0;
  let refineries = 0;
  let moonMiners = 0;
  for (const b of buildings) {
    if (b.owner !== owner || b.hp <= 0) continue;
    if (!isFootprintInsideAABB(b.footprint, zone.bounds)) continue;
    if (b.type === 'turret_ground' || b.type === 'turret_aa') turrets++;
    else if (b.type === 'metal_refinery') refineries++;
    else if (b.type === 'moon_miner') moonMiners++;
  }
  return { turrets, refineries, moonMiners };
}

/**
 * Zählt alle aktiven und im Bau befindlichen Radarstationen eines Spielers auf dem angegebenen Planeten.
 */
export function countRadarsOnPlanet(
  owner: OwnerId,
  planet: PlanetId,
  buildings: BuildingEntity[]
): number {
  let count = 0;
  for (const b of buildings) {
    if (b.owner === owner && b.planet === planet && b.type === 'radar' && b.hp > 0) {
      count++;
    }
  }
  return count;
}

/**
 * Zählt alle aktiven und im Bau befindlichen Radarstationen eines Spielers auf der Erde.
 */
export function countEarthRadars(owner: OwnerId, buildings: BuildingEntity[]): number {
  return countRadarsOnPlanet(owner, 'earth', buildings);
}

/**
 * Zählt alle aktiven und im Bau befindlichen Radarstationen eines Spielers auf dem Mond (max. 1).
 */
export function countMoonRadars(owner: OwnerId, buildings: BuildingEntity[]): number {
  return countRadarsOnPlanet(owner, 'moon', buildings);
}

/**
 * Zählt alle aktiven und im Bau befindlichen Mond-Erzschürfer eines Spielers auf dem Mond (max. 2).
 */
export function countMoonMiners(owner: OwnerId, buildings: BuildingEntity[]): number {
  let count = 0;
  for (const b of buildings) {
    if (b.owner === owner && b.planet === 'moon' && b.type === 'moon_miner' && b.hp > 0) {
      count++;
    }
  }
  return count;
}

/**
 * Liefert die exakte 2×2-topLeft-Koordinate des Zentrums-Vorkommens für eine beliebige Kartengröße.
 */
export function getCenterDepositTopLeft(
  cols = MAP_ECONOMY_CONFIG.map.gridCols,
  rows = MAP_ECONOMY_CONFIG.map.gridRows
): TileCoord {
  return {
    tx: Math.floor(cols / 2) - 1,
    ty: Math.floor(rows / 2) - 1
  };
}

/**
 * Spiegelt eine 2×2-topLeft-Koordinate exakt 180°-punktsymmetrisch am Kartenmittelpunkt.
 */
export function mirrorPointTopLeft2x2(topLeft: TileCoord, cols: number, rows: number): TileCoord {
  return { tx: cols - 2 - topLeft.tx, ty: rows - 2 - topLeft.ty };
}

/**
 * Erzeugt die 20×20 Zentrums-Sperrzone (nur Erde) punktsymmetrisch für jede Kartengröße
 * (`200×150`, `250×200`, `300×300`) exakt gemäß `marginTiles` aus map_economy.json.
 */
export function createCenterNoBuildZone(
  cols = MAP_ECONOMY_CONFIG.map.gridCols,
  rows = MAP_ECONOMY_CONFIG.map.gridRows
): MapZone {
  const cfg = MAP_ECONOMY_CONFIG.map.zones.centerNoBuildZone;
  const margin = cfg.marginTiles;
  const centerTopLeft = getCenterDepositTopLeft(cols, rows);
  return {
    id: 'center_no_build',
    kind: 'center_no_build',
    bounds: {
      minX: centerTopLeft.tx - margin,
      maxX: centerTopLeft.tx + 1 + margin,
      minY: centerTopLeft.ty - margin,
      maxY: centerTopLeft.ty + 1 + margin
    },
    planets: cfg.planets as PlanetId[]
  };
}

/**
 * Prüft, ob eine Zone für den aktuell aktiven Planeten gültig/sichtbar ist.
 */
export function isZoneActiveOnPlanet(zone: MapZone, planet: PlanetId): boolean {
  return zone.planets.includes(planet);
}

/**
 * Prüft paarweise für eine Liste von Zonen, dass sich keine zwei Zonen überschneiden
 * (Kante-an-Kante ist erlaubt). Wirft bei Verstoß einen Fehler.
 */
export function assertNoZoneOverlaps(zones: MapZone[]): void {
  for (let i = 0; i < zones.length; i++) {
    for (let j = i + 1; j < zones.length; j++) {
      if (doZonesOverlap(zones[i].bounds, zones[j].bounds)) {
        throw new Error(
          `Ungültige Kartenkonfiguration: Zonen "${zones[i].id}" und "${zones[j].id}" überlappen sich.`
        );
      }
    }
  }
}

/**
 * Spiegelt eine 2×2-topLeft-Koordinate in alle 4 Kartenquadranten (TL, BL, TR, BR).
 */
export function mirrorQuadTopLeft2x2(
  tl: TileCoord,
  cols: number,
  rows: number
): { tl: TileCoord; bl: TileCoord; tr: TileCoord; br: TileCoord } {
  return {
    tl: { tx: tl.tx, ty: tl.ty },
    bl: { tx: tl.tx, ty: rows - 2 - tl.ty },
    tr: { tx: cols - 2 - tl.tx, ty: tl.ty },
    br: { tx: cols - 2 - tl.tx, ty: rows - 2 - tl.ty }
  };
}

/**
 * Prüft, ob ein fertiges Gebäude eine eigene Bauzone bereitstellt (`hq`, `moon_outpost`
 * oder eine außerhalb der HQ-Zone platzierte Außenposten-Radarstation).
 */
export function isBuildZoneProvider(building: BuildingEntity, map?: GameMapData): boolean {
  if (building.status !== 'completed') return false;
  if (building.type === 'hq' || building.type === 'moon_outpost') return true;
  if (building.type !== 'radar') return false;
  if (building.isOutpostRadar) return true;
  if (map && building.zoneId) {
    return map.zones.some(
      (z) => z.id === building.zoneId && z.kind === 'radar_outpost' && !z.pending
    );
  }
  return false;
}

/**
 * Findet nach einer erfolgreichen Gebäudeplatzierung automatisch das zuständige Bauzonengebäude:
 * - `hq` innerhalb einer eigenen Erd-HQ-Bauzone
 * - `moon_outpost` innerhalb einer eigenen Mond-Außenposten-Bauzone
 * - sonst die zugehörige Außenposten-Radarstation (`radar`)
 */
export function findResponsibleZoneBuilding(
  footprint: GridAABB,
  planet: PlanetId,
  map: GameMapData,
  buildings: BuildingEntity[],
  owner: OwnerId,
  fallbackBuildingId?: number | null
): BuildingEntity | null {
  for (const z of map.zones) {
    if (z.kind !== 'hq_build' || z.owner !== owner) continue;
    if (!z.planets.includes(planet)) continue;
    if (isFootprintInsideAABB(footprint, z.bounds)) {
      const targetType: BuildingTypeId = planet === 'earth' ? 'hq' : 'moon_outpost';
      const byZone = buildings.find(
        (b) => b.owner === owner && b.type === targetType && b.zoneId === z.id && b.hp > 0
      );
      if (byZone) return byZone;
      const anyHq = buildings.find(
        (b) => b.owner === owner && b.type === targetType && b.hp > 0
      );
      if (anyHq) return anyHq;
    }
  }

  for (const z of map.zones) {
    if (z.kind !== 'radar_outpost' || z.owner !== owner || z.pending) continue;
    if (!z.planets.includes(planet)) continue;
    if (isFootprintInsideAABB(footprint, z.bounds)) {
      const radar = buildings.find(
        (b) =>
          b.owner === owner &&
          b.type === 'radar' &&
          b.status === 'completed' &&
          b.hp > 0 &&
          (b.id === z.sourceBuildingId || b.zoneId === z.id)
      );
      if (radar) return radar;
    }
  }

  if (fallbackBuildingId !== undefined && fallbackBuildingId !== null) {
    const fb = buildings.find(
      (b) => b.id === fallbackBuildingId && b.owner === owner && b.hp > 0 && isBuildZoneProvider(b, map)
    );
    if (fb) return fb;
  }

  const baseType: BuildingTypeId = planet === 'earth' ? 'hq' : 'moon_outpost';
  return buildings.find((b) => b.owner === owner && b.type === baseType && b.hp > 0) ?? null;
}
