import {
  encodeFogRle,
  type FilteredMatchSnapshot,
  type FilteredPlanetSnapshot
} from '../network/protocol';
import {
  isBuildingVisibleTo,
  isTileActivelyVisible,
  isUnitVisibleTo
} from '../simulation/fogOfWar';
import { hasNoEarthHq, type PlanetWorldState } from '../simulation/matchState';
import type {
  BuildingEntity,
  CombatProjectile,
  ExplosionEffect,
  FloatingText,
  FogOfWarState,
  MapZone,
  MatchResult,
  OrbitalTransitMission,
  OwnerId,
  PlayerEconomy,
  UnitEntity
} from '../types/game';
import type { AuthoritativeSimulation } from './authoritativeSim';

export interface SnapshotFogTracker {
  earth: number;
  moon: number;
}

const FOG_RLE_CACHE = new WeakMap<FogOfWarState, { version: number; rle: number[] }>();

function getCachedFogRle(fog: FogOfWarState): number[] {
  const cached = FOG_RLE_CACHE.get(fog);
  if (cached && cached.version === fog.version) {
    return cached.rle;
  }
  const rle = encodeFogRle(fog.tiles);
  FOG_RLE_CACHE.set(fog, { version: fog.version, rle });
  return rle;
}

function mapOwner(owner: OwnerId, viewer: OwnerId): OwnerId {
  return owner === viewer ? 'player' : 'opponent';
}

function cloneUnitForViewer(unit: UnitEntity, viewer: OwnerId): UnitEntity {
  const isOwn = unit.owner === viewer;
  return {
    ...unit,
    owner: mapOwner(unit.owner, viewer),
    selected: false,
    anchorPos: { x: unit.anchorPos.x, y: unit.anchorPos.y },
    path: isOwn ? unit.path.map((p) => ({ x: p.x, y: p.y })) : [],
    cargo: isOwn ? unit.cargo.map((c) => cloneUnitForViewer(c, viewer)) : [],
    harvester: unit.harvester ? { ...unit.harvester } : undefined,
    orbital: unit.orbital
      ? {
          ...unit.orbital,
          deployTargetTopLeft: unit.orbital.deployTargetTopLeft
            ? { ...unit.orbital.deployTargetTopLeft }
            : null
        }
      : undefined
  };
}

function cloneBuildingForViewer(building: BuildingEntity, viewer: OwnerId): BuildingEntity {
  const isOwn = building.owner === viewer;
  return {
    ...building,
    owner: mapOwner(building.owner, viewer),
    topLeft: { ...building.topLeft },
    footprint: { ...building.footprint },
    productionQueue: isOwn ? building.productionQueue.map((q) => ({ ...q })) : [],
    rallyPoint: isOwn && building.rallyPoint ? { ...building.rallyPoint } : null
  };
}

function buildPlanetSnapshot(
  world: PlanetWorldState,
  viewer: OwnerId,
  revealEnemyMoonHq: boolean,
  fogTracker: SnapshotFogTracker,
  forceFullFog: boolean
): FilteredPlanetSnapshot {
  const viewerFog = world.fog[viewer];
  const map = world.map;

  // 1. Gebäude strikt nach Fog of War filtern
  const visibleBuildings: BuildingEntity[] = [];
  const visibleBuildingIds = new Set<number>();
  for (const b of world.buildings) {
    if (b.owner === viewer || isBuildingVisibleTo(b, viewerFog, map, revealEnemyMoonHq)) {
      visibleBuildings.push(cloneBuildingForViewer(b, viewer));
      visibleBuildingIds.add(b.id);
    }
  }

  // 2. Einheiten strikt nach Fog of War filtern
  const visibleUnits: UnitEntity[] = [];
  const visibleUnitIds = new Set<number>();
  for (const u of world.units) {
    if (u.owner === viewer || isUnitVisibleTo(u, viewerFog, map)) {
      visibleUnits.push(cloneUnitForViewer(u, viewer));
      visibleUnitIds.add(u.id);
    }
  }

  // 3. Projektile nur senden, wenn eigen oder Start-/Aktuelle Position sichtbar
  const visibleProjectiles: CombatProjectile[] = [];
  for (const p of world.projectiles) {
    if (p.owner === viewer) {
      visibleProjectiles.push({ ...p, owner: 'player' });
      continue;
    }
    const sx = Math.floor(p.startX / map.tileSize);
    const sy = Math.floor(p.startY / map.tileSize);
    const cx = Math.floor(p.x / map.tileSize);
    const cy = Math.floor(p.y / map.tileSize);
    if (isTileActivelyVisible(viewerFog, sx, sy) || isTileActivelyVisible(viewerFog, cx, cy)) {
      visibleProjectiles.push({ ...p, owner: 'opponent' });
    }
  }

  // 4. Explosionen nur an aktiv sichtbaren Positionen
  const visibleExplosions: ExplosionEffect[] = [];
  for (const ex of world.explosions) {
    const tx = Math.floor(ex.x / map.tileSize);
    const ty = Math.floor(ex.y / map.tileSize);
    if (isTileActivelyVisible(viewerFog, tx, ty)) {
      visibleExplosions.push({ ...ex });
    }
  }

  // 5. Schwebetexte nur für eigene Erträge (kein Leak gegnerischer Raffinerien)
  const visibleFloatingTexts: FloatingText[] = [];
  for (const ft of world.floatingTexts) {
    if (ft.owner === viewer) {
      visibleFloatingTexts.push({
        ...ft,
        color: ft.text.includes('³He') ? '#67E8F9' : '#FDE68A',
        owner: 'player'
      });
    }
  }

  // 6. Zonen: feste Start-HQs + Sperrzone + eigene Zonen + nur sichtbare feindliche Außenposten/Mond-HQs
  const visibleZones: MapZone[] = [];
  for (const z of map.zones) {
    if (z.kind === 'center_no_build') {
      visibleZones.push({ ...z, bounds: { ...z.bounds }, planets: [...z.planets] });
      continue;
    }
    if (z.owner === viewer) {
      visibleZones.push({
        ...z,
        owner: 'player',
        bounds: { ...z.bounds },
        planets: [...z.planets]
      });
      continue;
    }
    const isInitialEarthHq =
      world.planet === 'earth' &&
      z.kind === 'hq_build' &&
      (z.id === 'hq_zone_player' || z.id === 'hq_zone_opponent');
    const sourceVisible =
      (z.sourceBuildingId !== undefined && visibleBuildingIds.has(z.sourceBuildingId)) ||
      (z.kind === 'hq_build' &&
        world.planet === 'moon' &&
        visibleBuildings.some((b) => b.owner === 'opponent' && b.zoneId === z.id));

    if (isInitialEarthHq || sourceVisible) {
      visibleZones.push({
        ...z,
        owner: z.owner ? mapOwner(z.owner, viewer) : undefined,
        bounds: { ...z.bounds },
        planets: [...z.planets]
      });
    }
  }

  // 7. Erzquellen-Belegung & sichtbare Zuweisungszahl (0..3) nur für sichtbare Sammler
  const oreOccupied: Record<string, number | null> = {};
  const oreAssignedCount: Record<string, number> = {};
  for (const dep of map.oreDeposits) {
    oreOccupied[dep.id] =
      dep.occupiedByHarvesterId !== null && visibleUnitIds.has(dep.occupiedByHarvesterId)
        ? dep.occupiedByHarvesterId
        : null;
    let count = 0;
    for (const u of visibleUnits) {
      if (u.type === 'ore_harvester' && u.harvester?.targetDepositId === dep.id) {
        count++;
      }
    }
    oreAssignedCount[dep.id] = count;
  }

  // 8. Fog-of-War RLE-Delta (nur senden wenn Version geändert oder Full-Resync, RLE gecacht)
  let fogRle: number[] | undefined;
  if (forceFullFog || fogTracker[world.planet] !== viewerFog.version) {
    fogRle = getCachedFogRle(viewerFog);
    fogTracker[world.planet] = viewerFog.version;
  }

  return {
    planet: world.planet,
    buildings: visibleBuildings,
    units: visibleUnits,
    projectiles: visibleProjectiles,
    explosions: visibleExplosions,
    floatingTexts: visibleFloatingTexts,
    zones: visibleZones,
    oreOccupied,
    oreAssignedCount,
    fogVersion: viewerFog.version,
    fogRle
  };
}

function mapEconomyForViewer(economy: PlayerEconomy): PlayerEconomy {
  return {
    ...economy,
    owner: 'player',
    planets: {
      earth: { ...economy.planets.earth },
      moon: { ...economy.planets.moon }
    }
  };
}

function mapMatchResultForViewer(result: MatchResult, viewer: OwnerId): MatchResult {
  const enemy: OwnerId = viewer === 'player' ? 'opponent' : 'player';
  const remappedWinner = mapOwner(result.winner, viewer);
  return {
    winner: remappedWinner,
    reason: result.reason,
    stats: {
      durationSec: result.stats.durationSec,
      unitsBuilt: {
        player: result.stats.unitsBuilt[viewer],
        opponent: result.stats.unitsBuilt[enemy]
      },
      unitsLost: {
        player: result.stats.unitsLost[viewer],
        opponent: result.stats.unitsLost[enemy]
      },
      buildingsDestroyed: {
        player: result.stats.buildingsDestroyed[viewer],
        opponent: result.stats.buildingsDestroyed[enemy]
      }
    }
  };
}

/**
 * Erstellt einen vollständig nach Fog of War gefilterten und perspektivisch
 * auf den Empfänger (`viewer` -> `'player'`) abgebildeten Match-Snapshot.
 */
export function buildFilteredSnapshot(
  sim: AuthoritativeSimulation,
  viewer: OwnerId,
  tick: number,
  serverNowMs: number,
  fogTracker: SnapshotFogTracker,
  forceFullFog: boolean
): FilteredMatchSnapshot {
  const enemy: OwnerId = viewer === 'player' ? 'opponent' : 'player';
  const revealEnemyMoonHq = hasNoEarthHq(enemy, sim.planets.earth.buildings);

  const ownMissions: OrbitalTransitMission[] = sim.orbitalMissions
    .filter((m) => m.unit.owner === viewer)
    .map((m) => ({
      ...m,
      unit: cloneUnitForViewer(m.unit, viewer)
    }));

  return {
    tick,
    serverNowMs,
    simTimeSec: sim.simTimeSec,
    playerEconomy: mapEconomyForViewer(sim.economies[viewer]),
    opponentLowPower: {
      earth: sim.economies[enemy].planets.earth.isLowPower,
      moon: sim.economies[enemy].planets.moon.isLowPower
    },
    orbitalMissions: ownMissions,
    revealEnemyMoonHq,
    matchResult: sim.matchResult ? mapMatchResultForViewer(sim.matchResult, viewer) : null,
    planets: {
      earth: buildPlanetSnapshot(
        sim.planets.earth,
        viewer,
        revealEnemyMoonHq,
        fogTracker,
        forceFullFog
      ),
      moon: buildPlanetSnapshot(
        sim.planets.moon,
        viewer,
        revealEnemyMoonHq,
        fogTracker,
        forceFullFog
      )
    }
  };
}
