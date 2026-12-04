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
  OrbitalTransitMission,
  OwnerId,
  PlanetId,
  TargetFeedback,
  TeamId,
  UnitEntity
} from '../types/game';
import { cleanupDestroyedBuilding, createInitialHqBuildings } from './buildingLifecycle';
import { createFogOfWarState } from './fogOfWar';
import { cleanupHarvesterFromDeposits } from './harvesterRouting';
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

export function isHqBuilding(building: Pick<BuildingEntity, 'type'>): boolean {
  return building.type === 'hq' || building.type === 'moon_outpost';
}

/**
 * Prüft, ob ein Spieler noch mindestens ein intaktes HQ (`hq` oder `moon_outpost`) besitzt.
 * Sobald ein Spieler kein HQ mehr besitzt, gilt er sofort als besiegt.
 */
export function ownerHasHq(
  owner: OwnerId,
  earthBuildings: readonly BuildingEntity[],
  moonBuildings: readonly BuildingEntity[],
  includeDelegatedOriginal = false
): boolean {
  const check = (list: readonly BuildingEntity[]) =>
    list.some(
      (b) =>
        (b.owner === owner || (includeDelegatedOriginal && b.originalOwner === owner)) &&
        b.hp > 0 &&
        isHqBuilding(b)
    );
  return check(earthBuildings) || check(moonBuildings);
}

/**
 * Prüft, ob ein Team noch mindestens ein intaktes HQ (`hq` oder `moon_outpost`) besitzt.
 */
export function teamHasHq(
  team: TeamId,
  activeOwners: readonly OwnerId[],
  earthBuildings: readonly BuildingEntity[],
  moonBuildings: readonly BuildingEntity[]
): boolean {
  const members = activeOwners.filter((o) => getTeamOfOwner(o) === team);
  const check = (list: readonly BuildingEntity[]) =>
    list.some((b) => members.includes(b.owner) && b.hp > 0 && isHqBuilding(b));
  return check(earthBuildings) || check(moonBuildings);
}

/**
 * Liefert alle aktiven Spieler ohne verbleibendes HQ (sofort besiegt).
 */
export function getDefeatedOwners(
  activeOwners: readonly OwnerId[],
  earthBuildings: readonly BuildingEntity[],
  moonBuildings: readonly BuildingEntity[],
  includeDelegatedOriginal = true
): OwnerId[] {
  return activeOwners.filter(
    (owner) => !ownerHasHq(owner, earthBuildings, moonBuildings, includeDelegatedOriginal)
  );
}

export interface DefeatCleanupHooks {
  selectedBuildingId: number | null;
  unloadModeTransportId: number | null;
  artilleryTargetBuildingId?: number | null;
  clearSelectedBuilding: () => void;
  clearUnloadMode: () => void;
  clearArtilleryTargetMode?: () => void;
  syncEconomy: (owner: OwnerId) => void;
}

/**
 * Entfernt bei Ausscheiden eines Spielers (Verlust des letzten HQ im Team-Match) sofort
 * sämtliche verbleibenden Gebäude, Bauzonen, Einheiten und Orbital-Missionen dieses Spielers.
 */
export function eliminateDefeatedOwnerAssets(
  owner: OwnerId,
  planets: Record<PlanetId, PlanetWorldState>,
  orbitalMissions: OrbitalTransitMission[],
  nowMs: number,
  hooks?: DefeatCleanupHooks
): void {
  for (const world of [planets.earth, planets.moon]) {
    const ts = world.map.tileSize;
    for (let i = world.buildings.length - 1; i >= 0; i--) {
      const b = world.buildings[i];
      if (b.owner !== owner) continue;
      if (hooks?.selectedBuildingId === b.id) hooks.clearSelectedBuilding();
      if (hooks?.artilleryTargetBuildingId === b.id) hooks.clearArtilleryTargetMode?.();
      cleanupDestroyedBuilding(b, world.map);
      world.explosions.push({
        x: (b.topLeft.tx + b.widthTiles * 0.5) * ts,
        y: (b.topLeft.ty + b.heightTiles * 0.5) * ts,
        radius: Math.max(b.widthTiles, b.heightTiles) * ts * 0.55,
        color: '#F97316',
        createdAt: nowMs,
        durationMs: 650,
        kind: 'building'
      });
      world.buildings.splice(i, 1);
    }

    for (let z = world.map.zones.length - 1; z >= 0; z--) {
      if (world.map.zones[z].owner === owner) {
        world.map.zones.splice(z, 1);
      }
    }

    for (let i = world.units.length - 1; i >= 0; i--) {
      const u = world.units[i];
      if (u.owner !== owner) continue;
      if (hooks?.unloadModeTransportId === u.id) hooks.clearUnloadMode();
      if (u.type === 'ore_harvester') {
        cleanupHarvesterFromDeposits(u.id, world.map);
      }
      world.explosions.push({
        x: u.x,
        y: u.y,
        radius: 18,
        color: '#FB923C',
        createdAt: nowMs,
        durationMs: 420,
        kind: 'unit'
      });
      world.units.splice(i, 1);
    }

    world.fog[owner].dirty = true;
  }

  for (let i = orbitalMissions.length - 1; i >= 0; i--) {
    if (orbitalMissions[i].unit.owner === owner) {
      orbitalMissions.splice(i, 1);
    }
  }

  hooks?.syncEconomy(owner);
}

/**
 * Prüft das absolute HQ-Siegkriterium über beide Planeten (Erde & Mond):
 * Ausschließlich die Zerstörung der HQs (`hq`, `moon_outpost`) entscheidet – keine Abhängigkeit
 * von verbleibenden Produktionsgebäuden.
 */
export function evaluateMatchResult(
  earthBuildings: BuildingEntity[],
  moonBuildings: BuildingEntity[],
  stats: MatchStats,
  mode: MatchMode = '1v1',
  activeSlots?: readonly OwnerId[]
): MatchResult | null {
  const active = getActiveOwners(mode, activeSlots);
  const leftHasHq = teamHasHq('teamLeft', active, earthBuildings, moonBuildings);
  const rightHasHq = teamHasHq('teamRight', active, earthBuildings, moonBuildings);

  if (!rightHasHq && leftHasHq) {
    return {
      winner: 'player',
      winnerTeam: 'teamLeft',
      endCause: 'hq_destroyed',
      reason:
        active.length > 2
          ? 'Alle gegnerischen HQs (Team Rechts) wurden zerstört.'
          : 'Das gegnerische HQ wurde zerstört.',
      stats: cloneStats(stats)
    };
  }
  if (!leftHasHq && rightHasHq) {
    return {
      winner: 'opponent',
      winnerTeam: 'teamRight',
      endCause: 'hq_destroyed',
      reason:
        active.length > 2
          ? 'Alle eigenen HQs (Team Links) wurden zerstört.'
          : 'Dein HQ wurde zerstört.',
      stats: cloneStats(stats)
    };
  }
  if (!leftHasHq && !rightHasHq) {
    const sumTeamScore = (team: TeamId) =>
      active
        .filter((o) => getTeamOfOwner(o) === team)
        .reduce((acc, o) => acc + (stats.scores[o] ?? 0), 0);
    const leftWins = sumTeamScore('teamLeft') >= sumTeamScore('teamRight');
    return {
      winner: leftWins ? 'player' : 'opponent',
      winnerTeam: leftWins ? 'teamLeft' : 'teamRight',
      endCause: 'hq_destroyed',
      reason: 'Beide Seiten verloren gleichzeitig ihr letztes HQ – Entscheidung nach Punktzahl.',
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
