import { PRODUCTION_BUILDINGS } from '../config';
import { generateGameMap } from '../map/mapGenerator';
import { generateMoonMap } from '../map/moonMapGenerator';
import { AStarPathfinder } from '../pathfinding/astar';
import type {
  BuildingEntity,
  CombatProjectile,
  ExplosionEffect,
  FloatingText,
  FogOfWarState,
  GameMapData,
  MatchResult,
  MatchStats,
  OwnerId,
  PlanetId,
  TargetFeedback,
  UnitEntity
} from '../types/game';
import { createInitialHqBuildings } from './buildings';
import { createFogOfWarState } from './fogOfWar';
import { SpatialUnitSeparator } from './spatialGrid';

export interface PlanetWorldState {
  planet: PlanetId;
  map: GameMapData;
  pathfinder: AStarPathfinder;
  separator: SpatialUnitSeparator;
  buildings: BuildingEntity[];
  units: UnitEntity[];
  projectiles: CombatProjectile[];
  explosions: ExplosionEffect[];
  feedbacks: TargetFeedback[];
  floatingTexts: FloatingText[];
  fog: Record<OwnerId, FogOfWarState>;
}

export function createPlanetWorld(planet: PlanetId): PlanetWorldState {
  const map = planet === 'earth' ? generateGameMap() : generateMoonMap();
  const pathfinder = new AStarPathfinder(map);
  const buildings = planet === 'earth' ? createInitialHqBuildings(map) : [];
  const fog = {
    player: createFogOfWarState(map.cols, map.rows),
    opponent: createFogOfWarState(map.cols, map.rows)
  };
  pathfinder.setFogSources(fog.player.tiles, fog.opponent.tiles);

  return {
    planet,
    map,
    pathfinder,
    separator: new SpatialUnitSeparator(),
    buildings,
    units: [],
    projectiles: [],
    explosions: [],
    feedbacks: [],
    floatingTexts: [],
    fog
  };
}

export function createInitialMatchStats(): MatchStats {
  return {
    durationSec: 0,
    unitsBuilt: { player: 0, opponent: 0 },
    unitsLost: { player: 0, opponent: 0 },
    buildingsDestroyed: { player: 0, opponent: 0 }
  };
}

/**
 * Prüft Sieg-/Niederlage-Bedingung über beide Planeten (Erde & Mond):
 * Zerstörung aller feindlichen Hauptquartiere, Mond-Außenposten UND Produktionsgebäude.
 */
export function evaluateMatchResult(
  earthBuildings: BuildingEntity[],
  moonBuildings: BuildingEntity[],
  stats: MatchStats
): MatchResult | null {
  const hasVitalStructures = (owner: OwnerId): boolean => {
    const check = (list: BuildingEntity[]) =>
      list.some(
        (b) =>
          b.owner === owner &&
          b.hp > 0 &&
          (b.type === 'hq' || b.type === 'moon_outpost' || PRODUCTION_BUILDINGS.includes(b.type))
      );
    return check(earthBuildings) || check(moonBuildings);
  };

  const playerAlive = hasVitalStructures('player');
  const opponentAlive = hasVitalStructures('opponent');

  if (!opponentAlive) {
    return {
      winner: 'player',
      reason: 'Alle feindlichen Hauptquartiere, Mond-Außenposten und Produktionsgebäude wurden zerstört.',
      stats: { ...stats }
    };
  }
  if (!playerAlive) {
    return {
      winner: 'opponent',
      reason: 'Alle eigenen Hauptquartiere, Mond-Außenposten und Produktionsgebäude wurden zerstört.',
      stats: { ...stats }
    };
  }
  return null;
}

export function hasNoEarthHq(owner: OwnerId, earthBuildings: BuildingEntity[]): boolean {
  return !earthBuildings.some((b) => b.owner === owner && b.type === 'hq' && b.hp > 0);
}
