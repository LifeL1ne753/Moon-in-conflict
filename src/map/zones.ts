import { MAP_ECONOMY_CONFIG } from '../config';
import type { GridAABB, MapZone, OwnerId, PlanetId } from '../types/game';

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
 * Erzeugt ein symmetrisches HQ-Bauquadrat (41×41) um ein 3×3-HQ-Zentrum.
 */
export function createHqBuildZone(
  id: string,
  owner: OwnerId,
  centerX: number,
  centerY: number
): MapZone {
  const margin = MAP_ECONOMY_CONFIG.map.zones.hqBuildZone.marginTiles;
  // 3x3 HQ footprint extends +-1 tile around centerTile, plus 19 margin tiles = 20 tiles each side -> 41x41
  const halfFootprint = 1;
  const extent = halfFootprint + margin;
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
 * Erzeugt die 20×20 Zentrums-Sperrzone (nur Erde) exakt aus map_economy.json.
 */
export function createCenterNoBuildZone(): MapZone {
  const cfg = MAP_ECONOMY_CONFIG.map.zones.centerNoBuildZone;
  return {
    id: 'center_no_build',
    kind: 'center_no_build',
    bounds: { ...cfg.bounds },
    planets: cfg.planets as PlanetId[]
  };
}

/**
 * Prüft, ob eine Zone für den aktuell aktiven Planeten gültig/sichtbar ist.
 */
export function isZoneActiveOnPlanet(zone: MapZone, planet: PlanetId): boolean {
  return zone.planets.includes(planet);
}
