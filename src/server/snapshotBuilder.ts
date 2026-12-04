import {
  encodeFogRle,
  type FilteredMatchSnapshot,
  type FilteredPlanetSnapshot
} from '../network/protocol';
import { getBaseArtilleryConfig } from '../simulation/baseArtillery';
import {
  isBuildingVisibleTo,
  isTileActivelyVisible
} from '../simulation/fogOfWar';
import { getRevealedEnemyMoonOwners, type PlanetWorldState } from '../simulation/matchState';
import {
  isUnitVisibleAndDetectedTo,
  updateStealthDetection
} from '../simulation/stealth';
import {
  ALL_OWNERS,
  areAllies,
  createOwnerRecord,
  getEnemyTeam,
  getTeamMembers,
  getTeamOfOwner,
  mapOwnerToViewerPerspective
} from '../simulation/teams';
import type {
  BuildingEntity,
  CombatProjectile,
  ExplosionEffect,
  FloatingText,
  FogOfWarState,
  MapZone,
  MatchMode,
  MatchResult,
  OrbitalTransitMission,
  OwnerId,
  PlanetId,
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
  if (cached && cached.version === fog.version) return cached.rle;
  const rle = encodeFogRle(fog.tiles);
  FOG_RLE_CACHE.set(fog, { version: fog.version, rle });
  return rle;
}

function cloneUnitForViewer(unit: UnitEntity, viewer: OwnerId): UnitEntity {
  const isOwn = unit.owner === viewer;
  const isAllied = areAllies(unit.owner, viewer);
  return {
    ...unit,
    owner: mapOwnerToViewerPerspective(unit.owner, viewer),
    originalOwner: undefined,
    selected: false,
    weaponSwitchCooldownSec: isAllied ? unit.weaponSwitchCooldownSec : 0,
    anchorPos: { x: unit.anchorPos.x, y: unit.anchorPos.y },
    path: isAllied ? unit.path.map((p) => ({ x: p.x, y: p.y })) : [],
    moveGroupId: isAllied ? unit.moveGroupId : undefined,
    groupMoveSpeed: isAllied ? unit.groupMoveSpeed : undefined,
    cargo: isOwn ? unit.cargo.map((c) => cloneUnitForViewer(c, viewer)) : [],
    harvester: unit.harvester ? { ...unit.harvester } : undefined,
    orbital: unit.orbital
      ? {
          ...unit.orbital,
          deployTargetTopLeft: unit.orbital.deployTargetTopLeft
            ? { ...unit.orbital.deployTargetTopLeft }
            : null
        }
      : undefined,
    supply: unit.supply
      ? {
          ...unit.supply,
          senderOwner: mapOwnerToViewerPerspective(unit.supply.senderOwner, viewer),
          recipientOwner: mapOwnerToViewerPerspective(unit.supply.recipientOwner, viewer)
        }
      : undefined
  };
}

function cloneBuildingForViewer(building: BuildingEntity, viewer: OwnerId): BuildingEntity {
  const isOwn = building.owner === viewer;
  const isAllied = areAllies(building.owner, viewer);
  let artilleryPhase = building.artilleryPhase;
  let artilleryTimerSec = building.artilleryTimerSec;
  let artilleryTotalSec = building.artilleryTotalSec;

  if (!isAllied && building.type === 'base_artillery') {
    const warnSec = getBaseArtilleryConfig().warningThresholdSec;
    const isFinalWindow =
      building.status === 'completed' &&
      (building.artilleryPhase === 'ready' ||
        (typeof building.artilleryTimerSec === 'number' &&
          building.artilleryTimerSec > 0 &&
          building.artilleryTimerSec <= warnSec));
    if (!isFinalWindow) {
      artilleryPhase = building.status === 'completed' ? 'charging' : undefined;
      artilleryTimerSec = undefined;
      artilleryTotalSec = undefined;
    }
  }

  return {
    ...building,
    owner: mapOwnerToViewerPerspective(building.owner, viewer),
    originalOwner: undefined,
    topLeft: { ...building.topLeft },
    footprint: { ...building.footprint },
    extensions: [...(building.extensions ?? [])],
    overclockCooldownSec: isAllied ? building.overclockCooldownSec : 0,
    turretSwitchCooldownSec: isAllied ? building.turretSwitchCooldownSec : 0,
    weaponSwitchCooldownSec: isAllied ? building.weaponSwitchCooldownSec : 0,
    artilleryPhase,
    artilleryTimerSec,
    artilleryTotalSec,
    productionQueue: isOwn ? building.productionQueue.map((q) => ({ ...q })) : [],
    rallyPoint: isOwn && building.rallyPoint ? { ...building.rallyPoint } : null
  };
}

function buildPlanetSnapshot(
  world: PlanetWorldState,
  viewer: OwnerId,
  revealedEnemyMoonOwners: ReadonlySet<OwnerId>,
  fogTracker: SnapshotFogTracker,
  forceFullFog: boolean
): FilteredPlanetSnapshot {
  const viewerFog = world.fog[viewer];
  const map = world.map;

  // 1. Gebäude nach geteilter Team-Sicht (Fog of War) filtern
  const visibleBuildings: BuildingEntity[] = [];
  const visibleBuildingIds = new Set<number>();
  for (const b of world.buildings) {
    if (
      areAllies(b.owner, viewer) ||
      isBuildingVisibleTo(b, viewerFog, map, revealedEnemyMoonOwners)
    ) {
      visibleBuildings.push(cloneBuildingForViewer(b, viewer));
      visibleBuildingIds.add(b.id);
    }
  }

  // 2. Serverseitige Enttarnung aktualisieren und Einheiten nach Team-Sicht + Tarnung filtern
  updateStealthDetection(0, world.units, world.buildings, map);
  const visibleUnits: UnitEntity[] = [];
  const visibleUnitIds = new Set<number>();
  for (const u of world.units) {
    if (areAllies(u.owner, viewer) || isUnitVisibleAndDetectedTo(u, viewerFog, map)) {
      visibleUnits.push(cloneUnitForViewer(u, viewer));
      visibleUnitIds.add(u.id);
    }
  }

  // 3. Projektile (eigenes Team immer, Feinde nur wenn Start-/Position sichtbar)
  const visibleProjectiles: CombatProjectile[] = [];
  for (const p of world.projectiles) {
    const mappedOwner = mapOwnerToViewerPerspective(p.owner, viewer);
    if (areAllies(p.owner, viewer)) {
      visibleProjectiles.push({ ...p, owner: mappedOwner });
      continue;
    }
    const sx = Math.floor(p.startX / map.tileSize);
    const sy = Math.floor(p.startY / map.tileSize);
    const cx = Math.floor(p.x / map.tileSize);
    const cy = Math.floor(p.y / map.tileSize);
    if (isTileActivelyVisible(viewerFog, sx, sy) || isTileActivelyVisible(viewerFog, cx, cy)) {
      visibleProjectiles.push({ ...p, owner: mappedOwner });
    }
  }

  // 4. Explosionen an aktiv sichtbaren Positionen (Superwaffen-Einschläge immer sichtbar)
  const visibleExplosions: ExplosionEffect[] = [];
  for (const ex of world.explosions) {
    if (ex.kind === 'artillery_blast') {
      visibleExplosions.push({ ...ex });
      continue;
    }
    const tx = Math.floor(ex.x / map.tileSize);
    const ty = Math.floor(ex.y / map.tileSize);
    if (isTileActivelyVisible(viewerFog, tx, ty)) {
      visibleExplosions.push({ ...ex });
    }
  }

  // 4b. Fliegende globale Basis-Artillerie-Geschosse (für alle sichtbar)
  const visibleStrikes = world.artilleryStrikes.map((s) => ({
    ...s,
    owner: mapOwnerToViewerPerspective(s.owner, viewer)
  }));

  // 5. Schwebetexte nur für eigene Erträge / eigene erhaltene Team-Lieferungen
  const visibleFloatingTexts: FloatingText[] = [];
  for (const ft of world.floatingTexts) {
    if (ft.owner === viewer) {
      visibleFloatingTexts.push({
        ...ft,
        color: ft.color || (ft.text.includes('³He') ? '#67E8F9' : '#FDE68A'),
        owner: 'player'
      });
    }
  }

  // 6. Zonen: Sperrzone + alle Start-HQs + alle Zonen des eigenen Teams + sichtbare feindliche Zonen
  const visibleZones: MapZone[] = [];
  for (const z of map.zones) {
    if (z.kind === 'center_no_build') {
      visibleZones.push({ ...z, bounds: { ...z.bounds }, planets: [...z.planets] });
      continue;
    }
    if (z.owner && areAllies(z.owner, viewer)) {
      visibleZones.push({
        ...z,
        owner: mapOwnerToViewerPerspective(z.owner, viewer),
        originalOwner: undefined,
        bounds: { ...z.bounds },
        planets: [...z.planets]
      });
      continue;
    }
    const isInitialEarthHq =
      world.planet === 'earth' && z.kind === 'hq_build' && z.id.startsWith('hq_zone_');
    const sourceVisible =
      (z.sourceBuildingId !== undefined && visibleBuildingIds.has(z.sourceBuildingId)) ||
      (z.kind === 'hq_build' &&
        world.planet === 'moon' &&
        visibleBuildings.some((b) => b.zoneId === z.id));

    if (isInitialEarthHq || sourceVisible) {
      visibleZones.push({
        ...z,
        owner: z.owner ? mapOwnerToViewerPerspective(z.owner, viewer) : undefined,
        originalOwner: undefined,
        bounds: { ...z.bounds },
        planets: [...z.planets]
      });
    }
  }

  // 7. Erzquellen-Belegung & sichtbare Zuweisungszahl (0..3)
  const oreOccupied: Record<string, number | null> = {};
  const oreAssignedCount: Record<string, number> = {};
  for (const dep of map.oreDeposits) {
    oreOccupied[dep.id] =
      dep.occupiedByHarvesterId !== null && visibleUnitIds.has(dep.occupiedByHarvesterId)
        ? dep.occupiedByHarvesterId
        : null;
    let count = 0;
    for (const u of visibleUnits) {
      if (u.type === 'ore_harvester' && u.harvester?.targetDepositId === dep.id) count++;
    }
    oreAssignedCount[dep.id] = count;
  }

  // 8. Fog-of-War RLE-Delta (geteiltes Team-Fog gecacht pro Version)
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
    artilleryStrikes: visibleStrikes,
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
    globalExtensions: [...(economy.globalExtensions ?? [])],
    techUpgrades: [...(economy.techUpgrades ?? [])],
    planets: {
      earth: { ...economy.planets.earth },
      moon: { ...economy.planets.moon }
    }
  };
}

function mapMatchResultForViewer(
  result: MatchResult,
  viewer: OwnerId,
  mode: MatchMode
): MatchResult {
  const viewerTeam = getTeamOfOwner(viewer);
  const enemyTeam = getEnemyTeam(viewerTeam);
  const ownMembers = getTeamMembers(viewerTeam, mode);
  const enemyMembers = getTeamMembers(enemyTeam, mode);
  const won = result.winnerTeam
    ? result.winnerTeam === viewerTeam
    : areAllies(result.winner, viewer);

  const sumFor = (rec: Record<OwnerId, number>, members: readonly OwnerId[]) =>
    members.reduce((acc, o) => acc + (rec[o] ?? 0), 0);

  const makeTeamStat = (rec: Record<OwnerId, number> | undefined) => {
    const out = createOwnerRecord(() => 0);
    if (!rec) return out;
    out.player = sumFor(rec, ownMembers);
    out.opponent = sumFor(rec, enemyMembers);
    return out;
  };

  const mappedScores = createOwnerRecord(() => 0);
  if (result.stats.scores) {
    for (const rawOwner of ALL_OWNERS) {
      const mapped = mapOwnerToViewerPerspective(rawOwner, viewer);
      mappedScores[mapped] = result.stats.scores[rawOwner] ?? 0;
    }
  }

  const reason =
    result.endCause === 'hq_destroyed'
      ? won
        ? mode === '1v1'
          ? 'Das gegnerische HQ wurde zerstört.'
          : 'Alle gegnerischen HQs wurden zerstört.'
        : mode === '1v1'
          ? 'Dein HQ wurde zerstört.'
          : 'Alle HQs deines Teams wurden zerstört.'
      : result.reason;

  return {
    winner: won ? 'player' : 'opponent',
    winnerTeam: result.winnerTeam,
    endCause: result.endCause,
    reason,
    stats: {
      durationSec: result.stats.durationSec,
      unitsBuilt: makeTeamStat(result.stats.unitsBuilt),
      unitsLost: makeTeamStat(result.stats.unitsLost),
      buildingsDestroyed: makeTeamStat(result.stats.buildingsDestroyed),
      feHarvested: makeTeamStat(result.stats.feHarvested),
      scores: mappedScores
    }
  };
}

function buildOwnerScoresForViewer(
  sim: AuthoritativeSimulation,
  viewer: OwnerId
): Record<OwnerId, number> {
  const out = createOwnerRecord(() => 0);
  for (const rawOwner of ALL_OWNERS) {
    const mapped = mapOwnerToViewerPerspective(rawOwner, viewer);
    out[mapped] = Math.floor(sim.stats.scores[rawOwner] ?? 0);
  }
  return out;
}

function buildOwnerLowPowerForViewer(
  sim: AuthoritativeSimulation,
  viewer: OwnerId,
  planet: PlanetId
): Record<OwnerId, boolean> {
  const result = createOwnerRecord(() => false);
  for (const rawOwner of ALL_OWNERS) {
    const mapped = mapOwnerToViewerPerspective(rawOwner, viewer);
    result[mapped] = sim.economies[rawOwner].planets[planet].isLowPower;
  }
  return result;
}

/**
 * Erstellt einen vollständig nach geteiltem Team-Fog-of-War gefilterten und perspektivisch
 * auf den Empfänger (`viewer` -> `'player'`, Teamkollege -> `'ally'`, Gegner -> `'opponent'`/`'opponent2'`)
 * abgebildeten Match-Snapshot.
 */
export function buildFilteredSnapshot(
  sim: AuthoritativeSimulation,
  viewer: OwnerId,
  tick: number,
  serverNowMs: number,
  fogTracker: SnapshotFogTracker,
  forceFullFog: boolean
): FilteredMatchSnapshot {
  const viewerTeam = getTeamOfOwner(viewer);
  const revealedRaw = getRevealedEnemyMoonOwners(
    viewerTeam,
    sim.mode,
    sim.planets.earth.buildings,
    sim.activeSlots
  );
  const revealedMapped = Array.from(revealedRaw).map((o) =>
    mapOwnerToViewerPerspective(o, viewer)
  );

  const alliedMissions: OrbitalTransitMission[] = sim.orbitalMissions
    .filter((m) => areAllies(m.unit.owner, viewer))
    .map((m) => ({
      ...m,
      unit: cloneUnitForViewer(m.unit, viewer)
    }));

  const earthLow = buildOwnerLowPowerForViewer(sim, viewer, 'earth');
  const moonLow = buildOwnerLowPowerForViewer(sim, viewer, 'moon');
  const ownerScores = buildOwnerScoresForViewer(sim, viewer);
  const defeatedMapped = Array.from(sim.defeatedOwners).map((o) =>
    mapOwnerToViewerPerspective(o, viewer)
  );

  return {
    tick,
    serverNowMs,
    simTimeSec: sim.simTimeSec,
    playerEconomy: mapEconomyForViewer(sim.economies[viewer]),
    playerScore: ownerScores.player,
    ownerScores,
    opponentLowPower: {
      earth: earthLow.opponent || earthLow.opponent2 || earthLow.opponent3,
      moon: moonLow.opponent || moonLow.opponent2 || moonLow.opponent3
    },
    ownerLowPower: {
      earth: earthLow,
      moon: moonLow
    },
    orbitalMissions: alliedMissions,
    revealEnemyMoonHq: revealedMapped.length > 0,
    revealedEnemyMoonOwners: revealedMapped,
    defeatedOwners: defeatedMapped,
    delegatedTeammateActive: sim.hasDelegatedTeammate(viewer),
    matchResult: sim.matchResult
      ? mapMatchResultForViewer(sim.matchResult, viewer, sim.mode)
      : null,
    planets: {
      earth: buildPlanetSnapshot(
        sim.planets.earth,
        viewer,
        revealedRaw,
        fogTracker,
        forceFullFog
      ),
      moon: buildPlanetSnapshot(
        sim.planets.moon,
        viewer,
        revealedRaw,
        fogTracker,
        forceFullFog
      )
    }
  };
}
