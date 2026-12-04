import { PRODUCTION_BUILDINGS } from '../config';
import { DEFAULT_EARTH_CONTINENT, type EarthContinentId } from '../config/themes';
import { generateGameMap } from '../map/mapGenerator';
import { generateMoonMapForContinent } from '../map/moonMapGenerator';
import { AStarPathfinder } from '../pathfinding/astar';
import type {
  ArtilleryStrike,
  BuildingEntity,
  CombatProjectile,
  ExplosionEffect,
  FloatingText,
  FogOfWarState,
  GameMapData,
  MatchMode,
  MatchResult,
  MatchStats,
  OwnerId,
  PlanetId,
  TargetFeedback,
  TeamId,
  UnitEntity
} from '../types/game';
import { createInitialHqBuildings } from './buildings';
import { createFogOfWarState } from './fogOfWar';
import { SpatialUnitSeparator } from './spatialGrid';
import { areEnemies, createOwnerRecord, getActiveOwners, getTeamOfOwner } from './teams';

/** Ganzzahlige 2×-Punktewertung (vermeidet Kommazahlen): Mauer +1 (0,5×2), Einheit +2 (1,0×2), Gebäude +4 (2,0×2) */
export const SCORE_POINTS_WALL = 1;
export const SCORE_POINTS_UNIT = 2;
export const SCORE_POINTS_BUILDING = 4;

export interface PlanetWorldState {
  planet: PlanetId;
  map: GameMapData;
  pathfinder: AStarPathfinder;
  separator: SpatialUnitSeparator;
  buildings: BuildingEntity[];
  units: UnitEntity[];
  projectiles: CombatProjectile[];
  artilleryStrikes: ArtilleryStrike[];
  explosions: ExplosionEffect[];
  feedbacks: TargetFeedback[];
  floatingTexts: FloatingText[];
  /** Team Links (`player` & `ally`) und Team Rechts (`opponent` & `opponent2`) teilen jeweils ihr FogOfWarState */
  fog: Record<OwnerId, FogOfWarState>;
}

export function createPlanetWorld(
  planet: PlanetId,
  continent: EarthContinentId = DEFAULT_EARTH_CONTINENT,
  activeSlots?: readonly OwnerId[]
): PlanetWorldState {
  const map =
    planet === 'earth'
      ? generateGameMap(continent, activeSlots)
      : generateMoonMapForContinent(continent);
  const pathfinder = new AStarPathfinder(map);
  const buildings = planet === 'earth' ? createInitialHqBuildings(map) : [];

  // Geteilte Team-Sicht: Verbündete desselben Teams referenzieren exakt dieselbe FogOfWarState-Instanz
  const teamLeftFog = createFogOfWarState(map.cols, map.rows);
  const teamRightFog = createFogOfWarState(map.cols, map.rows);
  const fog: Record<OwnerId, FogOfWarState> = {
    player: teamLeftFog,
    ally: teamLeftFog,
    ally2: teamLeftFog,
    opponent: teamRightFog,
    opponent2: teamRightFog,
    opponent3: teamRightFog
  };
  pathfinder.setFogSources(teamLeftFog.tiles, teamRightFog.tiles);

  return {
    planet,
    map,
    pathfinder,
    separator: new SpatialUnitSeparator(),
    buildings,
    units: [],
    projectiles: [],
    artilleryStrikes: [],
    explosions: [],
    feedbacks: [],
    floatingTexts: [],
    fog
  };
}

export function createInitialMatchStats(): MatchStats {
  return {
    durationSec: 0,
    unitsBuilt: createOwnerRecord(() => 0),
    unitsLost: createOwnerRecord(() => 0),
    buildingsDestroyed: createOwnerRecord(() => 0),
    feHarvested: createOwnerRecord(() => 0),
    scores: createOwnerRecord(() => 0)
  };
}

/**
 * Vergibt matchweite Punkte nach 2×-Skalierung ausschließlich für zerstörte gegnerische Ziele:
 * - Mauer (`wall`): +1 Punkt
 * - Einheit: +2 Punkte
 * - Gebäude (außer Mauer): +4 Punkte
 */
export function awardUnitKillScore(
  stats: MatchStats,
  killer: OwnerId,
  victimOwner: OwnerId
): number {
  if (!areEnemies(killer, victimOwner)) return 0;
  stats.scores[killer] = (stats.scores[killer] ?? 0) + SCORE_POINTS_UNIT;
  return SCORE_POINTS_UNIT;
}

export function awardBuildingKillScore(
  stats: MatchStats,
  killer: OwnerId,
  victimBuilding: Pick<BuildingEntity, 'owner' | 'type'>
): number {
  if (!areEnemies(killer, victimBuilding.owner)) return 0;
  const pts = victimBuilding.type === 'wall' ? SCORE_POINTS_WALL : SCORE_POINTS_BUILDING;
  stats.scores[killer] = (stats.scores[killer] ?? 0) + pts;
  return pts;
}

/**
 * Prüft Team-Sieg-/Niederlage-Bedingung über beide Planeten (Erde & Mond):
 * Ein Match endet, sobald alle HQs (`hq`, `moon_outpost`) UND Produktionsgebäude eines gesamten Teams zerstört wurden.
 */
export function evaluateMatchResult(
  earthBuildings: BuildingEntity[],
  moonBuildings: BuildingEntity[],
  stats: MatchStats,
  mode: MatchMode = '1v1',
  activeSlots?: readonly OwnerId[]
): MatchResult | null {
  const active = getActiveOwners(mode, activeSlots);
  const teamHasVitalStructures = (team: TeamId): boolean => {
    const members = active.filter((o) => getTeamOfOwner(o) === team);
    const check = (list: BuildingEntity[]) =>
      list.some(
        (b) =>
          members.includes(b.owner) &&
          b.hp > 0 &&
          (b.type === 'hq' || b.type === 'moon_outpost' || PRODUCTION_BUILDINGS.includes(b.type))
      );
    return check(earthBuildings) || check(moonBuildings);
  };

  const leftAlive = teamHasVitalStructures('teamLeft');
  const rightAlive = teamHasVitalStructures('teamRight');

  if (!rightAlive) {
    return {
      winner: 'player',
      winnerTeam: 'teamLeft',
      reason:
        active.length > 2
          ? 'Alle HQs, Mond-Außenposten und Produktionsgebäude von Team Rechts wurden zerstört.'
          : 'Alle feindlichen Hauptquartiere, Mond-Außenposten und Produktionsgebäude wurden zerstört.',
      stats: cloneStats(stats)
    };
  }
  if (!leftAlive) {
    return {
      winner: 'opponent',
      winnerTeam: 'teamRight',
      reason:
        active.length > 2
          ? 'Alle HQs, Mond-Außenposten und Produktionsgebäude von Team Links wurden zerstört.'
          : 'Alle eigenen Hauptquartiere, Mond-Außenposten und Produktionsgebäude wurden zerstört.',
      stats: cloneStats(stats)
    };
  }
  return null;
}

export function hasNoEarthHq(owner: OwnerId, earthBuildings: BuildingEntity[]): boolean {
  return !earthBuildings.some((b) => b.owner === owner && b.type === 'hq' && b.hp > 0);
}

/**
 * Liefert alle aktiven Gegner-Owner, die ihr Erd-HQ verloren haben (deren Mond-Außenposten aufgedeckt wird).
 */
export function getRevealedEnemyMoonOwners(
  viewerTeam: TeamId,
  mode: MatchMode,
  earthBuildings: BuildingEntity[],
  activeSlots?: readonly OwnerId[]
): Set<OwnerId> {
  const enemyTeam: TeamId = viewerTeam === 'teamLeft' ? 'teamRight' : 'teamLeft';
  const active = getActiveOwners(mode, activeSlots);
  const revealed = new Set<OwnerId>();
  for (const enemy of active.filter((o) => getTeamOfOwner(o) === enemyTeam)) {
    if (hasNoEarthHq(enemy, earthBuildings)) {
      revealed.add(enemy);
    }
  }
  return revealed;
}

function cloneStats(stats: MatchStats): MatchStats {
  return {
    durationSec: stats.durationSec,
    unitsBuilt: { ...stats.unitsBuilt },
    unitsLost: { ...stats.unitsLost },
    buildingsDestroyed: { ...stats.buildingsDestroyed },
    feHarvested: stats.feHarvested ? { ...stats.feHarvested } : createOwnerRecord(() => 0),
    scores: stats.scores ? { ...stats.scores } : createOwnerRecord(() => 0)
  };
}
