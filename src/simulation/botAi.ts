import {
  getBuildingDefinition,
  getUnitDefinition,
  type BuildingTypeId,
  type UnitTypeId
} from '../config';
import type { AStarPathfinder } from '../pathfinding/astar';
import type {
  BuildingEntity,
  GameMapData,
  PlayerEconomy,
  TileCoord,
  UnitEntity
} from '../types/game';
import {
  checkTechRequirements,
  findNearestValidPlacement
} from './buildingPlacement';
import { enqueueUnitProduction, placeBuilding } from './buildings';
import { getBuildingCenterPx, issueManualAttackOrder } from './combat';
import { issueMoveOrder } from './units';

const BOT_TICK_INTERVAL_SEC = 1.5;
const BOT_MAX_COMBAT_UNITS = 16;
const BOT_WAVE_SIZE = 5;

interface BuildStep {
  type: BuildingTypeId;
  preferredTile: TileCoord;
  targetCount: number;
}

/**
 * Regelbasierter 1vComputer-Skirmish-Bot (Meilenstein 3):
 * - Feste Build-Order in der 41×41 HQ-Zone (Rechts oben bei 169, 30)
 * - Automatische Verteidigungsreaktion bei Angriffen auf eigene Gebäude / Sammler
 * - Gemischte Angriffswellen (Infanterie, Raketentrupp, Buggy, Panzer, Flak, Gunship, Jäger)
 *   Richtung Mittelquelle, Spieler-Außenposten und Spieler-HQ.
 */
export class SkirmishBotAI {
  private tickAccumulator = 0.6;
  private waveCounter = 0;
  private unitCycleIndex = 0;

  private readonly coreBuildOrder: BuildStep[] = [
    { type: 'metal_refinery', preferredTile: { tx: 150, ty: 40 }, targetCount: 1 },
    { type: 'barracks', preferredTile: { tx: 158, ty: 36 }, targetCount: 1 },
    { type: 'turret_ground', preferredTile: { tx: 151, ty: 46 }, targetCount: 1 },
    { type: 'turret_aa', preferredTile: { tx: 155, ty: 48 }, targetCount: 1 },
    { type: 'factory', preferredTile: { tx: 162, ty: 42 }, targetCount: 1 },
    { type: 'radar', preferredTile: { tx: 175, ty: 34 }, targetCount: 1 },
    { type: 'airfield', preferredTile: { tx: 172, ty: 42 }, targetCount: 1 },
    { type: 'metal_refinery', preferredTile: { tx: 150, ty: 44 }, targetCount: 2 },
    { type: 'turret_ground', preferredTile: { tx: 149, ty: 36 }, targetCount: 2 }
  ];

  update(
    dtSec: number,
    simTimeSec: number,
    nowMs: number,
    map: GameMapData,
    buildings: BuildingEntity[],
    units: UnitEntity[],
    economy: PlayerEconomy,
    pathfinder: AStarPathfinder
  ): void {
    this.tickAccumulator += dtSec;
    if (this.tickAccumulator < BOT_TICK_INTERVAL_SEC) return;
    this.tickAccumulator = 0;

    const ownBuildings = buildings.filter((b) => b.owner === 'opponent');
    if (ownBuildings.length === 0) return;

    const isConstructingAny = ownBuildings.some((b) => b.status === 'constructing');
    const earthEnergy = economy.planets.earth;

    // Phase 1: Energie-Wächter (bei Energie < 20 automatisch Kraftwerk bauen)
    const reactorConstructing = ownBuildings.some(
      (b) => b.type === 'reactor' && b.status === 'constructing'
    );
    if (earthEnergy.energyBalance < 20 && !reactorConstructing) {
      const reactorCost = getBuildingDefinition('reactor').cost ?? 180;
      if (economy.metalEarth >= reactorCost) {
        const spot = findNearestValidPlacement(
          'opponent',
          'reactor',
          { tx: 174, ty: 24 },
          14,
          map,
          buildings,
          units,
          economy,
          true
        );
        if (spot) {
          placeBuilding('opponent', 'reactor', spot, map, buildings, units, economy);
          return;
        }
      }
    }

    // Phase 2: Feste Build-Order in der 41×41 HQ-Zone
    let allCoreBuilt = true;
    if (!isConstructingAny) {
      for (const step of this.coreBuildOrder) {
        const currentCount = ownBuildings.filter((b) => b.type === step.type).length;
        if (currentCount >= step.targetCount) continue;

        allCoreBuilt = false;
        const tech = checkTechRequirements('opponent', step.type, buildings);
        if (!tech.unlocked) break;

        const cost = getBuildingDefinition(step.type).cost ?? 0;
        if (economy.metalEarth < cost) break;

        const spot = findNearestValidPlacement(
          'opponent',
          step.type,
          step.preferredTile,
          12,
          map,
          buildings,
          units,
          economy,
          true
        );
        if (spot) {
          placeBuilding('opponent', step.type, spot, map, buildings, units, economy);
          return;
        }
        break;
      }
    } else {
      allCoreBuilt = false;
    }

    // Phase 3: Radar-Außenposten + Raffinerie an Stufe-2-Mittelquelle
    if (allCoreBuilt && simTimeSec >= 75 && !isConstructingAny) {
      this.tryOutpostExpansion(map, buildings, units, economy);
    }

    // Phase 4: Einheitenproduktion
    this.manageUnitProduction(ownBuildings, units, economy, allCoreBuilt);

    // Phase 5: Verteidigungsreaktion auf Angriffe (höchste Priorität)
    const defended = this.reactToAttacks(nowMs, ownBuildings, buildings, units, map, pathfinder);

    // Phase 6: Sammelpunkte & Angriffswellen Richtung Spieler
    if (!defended) {
      this.manageStagingAndWaves(ownBuildings, buildings, units, map, pathfinder);
    }
  }

  private reactToAttacks(
    nowMs: number,
    ownBuildings: BuildingEntity[],
    allBuildings: BuildingEntity[],
    units: UnitEntity[],
    map: GameMapData,
    pathfinder: AStarPathfinder
  ): boolean {
    const ts = map.tileSize;
    const recentWindowMs = 6000;

    // Prüfen, ob ein eigenes Gebäude oder eigener Erzsammler gerade angegriffen wird
    let distressPos: { x: number; y: number } | null = null;
    for (const b of ownBuildings) {
      if (nowMs - b.lastDamagedAtMs <= recentWindowMs) {
        distressPos = getBuildingCenterPx(b, ts);
        break;
      }
    }
    if (!distressPos) {
      const damagedHarv = units.find(
        (u) =>
          u.owner === 'opponent' &&
          u.type === 'ore_harvester' &&
          nowMs - u.lastDamagedAtMs <= recentWindowMs
      );
      if (damagedHarv) {
        distressPos = { x: damagedHarv.x, y: damagedHarv.y };
      }
    }
    if (!distressPos) return false;

    // Nächstgelegenen Angreifer des Spielers nahe dem Schadensort suchen
    const nearbyEnemy = units
      .filter(
        (u) =>
          u.owner === 'player' &&
          Math.hypot(u.x - distressPos!.x, u.y - distressPos!.y) <= 18 * ts
      )
      .sort(
        (a, b) =>
          Math.hypot(a.x - distressPos!.x, a.y - distressPos!.y) -
          Math.hypot(b.x - distressPos!.x, b.y - distressPos!.y)
      )[0];

    const defenders = units.filter((u) => {
      if (u.owner !== 'opponent') return false;
      const def = getUnitDefinition(u.type);
      if (!def.controllable || def.dps <= 0) return false;
      return Math.hypot(u.x - distressPos!.x, u.y - distressPos!.y) <= 55 * ts;
    });

    if (defenders.length === 0) return false;

    if (nearbyEnemy) {
      issueManualAttackOrder(defenders, { kind: 'unit', unit: nearbyEnemy });
    } else {
      const enemyBuilding = allBuildings.find(
        (b) =>
          b.owner === 'player' &&
          Math.hypot(
            getBuildingCenterPx(b, ts).x - distressPos!.x,
            getBuildingCenterPx(b, ts).y - distressPos!.y
          ) <= 20 * ts
      );
      if (enemyBuilding) {
        issueManualAttackOrder(defenders, { kind: 'building', building: enemyBuilding });
      } else {
        issueMoveOrder(defenders, distressPos, map, pathfinder);
      }
    }
    return true;
  }

  private tryOutpostExpansion(
    map: GameMapData,
    buildings: BuildingEntity[],
    units: UnitEntity[],
    economy: PlayerEconomy
  ): void {
    const outpostZone = map.zones.find(
      (z) => z.kind === 'radar_outpost' && z.owner === 'opponent'
    );

    if (!outpostZone) {
      const radarCost = getBuildingDefinition('radar').cost ?? 350;
      if (economy.metalEarth < radarCost) return;

      const spot = findNearestValidPlacement(
        'opponent',
        'radar',
        { tx: 130, ty: 56 },
        8,
        map,
        buildings,
        units,
        economy,
        true
      );
      if (spot) {
        placeBuilding('opponent', 'radar', spot, map, buildings, units, economy);
      }
      return;
    }

    if (outpostZone.pending) return;

    const hasOutpostRefinery = buildings.some(
      (b) =>
        b.owner === 'opponent' &&
        b.type === 'metal_refinery' &&
        b.topLeft.tx >= outpostZone.bounds.minX &&
        b.topLeft.tx <= outpostZone.bounds.maxX &&
        b.topLeft.ty >= outpostZone.bounds.minY &&
        b.topLeft.ty <= outpostZone.bounds.maxY
    );

    if (!hasOutpostRefinery) {
      const refCost = getBuildingDefinition('metal_refinery').cost ?? 300;
      if (economy.metalEarth < refCost) return;

      const spot = findNearestValidPlacement(
        'opponent',
        'metal_refinery',
        { tx: outpostZone.bounds.minX + 1, ty: outpostZone.bounds.maxY - 2 },
        5,
        map,
        buildings,
        units,
        economy,
        true
      );
      if (spot) {
        placeBuilding('opponent', 'metal_refinery', spot, map, buildings, units, economy);
      }
    }
  }

  private manageUnitProduction(
    ownBuildings: BuildingEntity[],
    units: UnitEntity[],
    economy: PlayerEconomy,
    allCoreBuilt: boolean
  ): void {
    const combatUnits = units.filter(
      (u) => u.owner === 'opponent' && getUnitDefinition(u.type).controllable
    );
    if (combatUnits.length >= BOT_MAX_COMBAT_UNITS) return;

    const metalReserve = allCoreBuilt ? 100 : 260;
    if (economy.metalEarth < metalReserve) return;

    const barracks = ownBuildings.find((b) => b.type === 'barracks' && b.status === 'completed');
    const factory = ownBuildings.find((b) => b.type === 'factory' && b.status === 'completed');
    const airfield = ownBuildings.find((b) => b.type === 'airfield' && b.status === 'completed');

    const rotation: Array<{ building?: BuildingEntity; unit: UnitTypeId }> = [
      { building: barracks, unit: 'storm_infantry' },
      { building: barracks, unit: 'rocket_squad' },
      { building: factory, unit: 'recon_buggy' },
      { building: factory, unit: 'battle_tank' },
      { building: airfield, unit: 'gunship' },
      { building: factory, unit: 'flak_tank' },
      { building: airfield, unit: 'interceptor' }
    ];

    for (let i = 0; i < rotation.length; i++) {
      const idx = (this.unitCycleIndex + i) % rotation.length;
      const entry = rotation[idx];
      if (!entry.building || entry.building.productionQueue.length > 0) continue;

      const cost = getUnitDefinition(entry.unit).cost ?? 0;
      if (economy.metalEarth - cost < (allCoreBuilt ? 0 : 120)) continue;

      const res = enqueueUnitProduction(entry.building, entry.unit, economy);
      if (res.ok) {
        this.unitCycleIndex = (idx + 1) % rotation.length;
        return;
      }
    }
  }

  private manageStagingAndWaves(
    ownBuildings: BuildingEntity[],
    allBuildings: BuildingEntity[],
    units: UnitEntity[],
    map: GameMapData,
    pathfinder: AStarPathfinder
  ): void {
    const ts = map.tileSize;
    const stagingWorld = { x: 146 * ts, y: 52 * ts };

    for (const b of ownBuildings) {
      if (b.status !== 'completed') continue;
      if (b.type === 'barracks' || b.type === 'factory' || b.type === 'airfield') {
        b.rallyPoint = stagingWorld;
      }
    }

    const idleStaged = units.filter((u) => {
      if (u.owner !== 'opponent') return false;
      const def = getUnitDefinition(u.type);
      if (!def.controllable || def.dps <= 0) return false;
      if (u.path.length > 0 || u.manualTargetUnitId !== null || u.manualTargetBuildingId !== null) {
        return false;
      }
      const dist = Math.hypot(u.x - stagingWorld.x, u.y - stagingWorld.y) / ts;
      return dist <= 18;
    });

    if (idleStaged.length >= BOT_WAVE_SIZE) {
      const wave = idleStaged.slice(0, BOT_WAVE_SIZE);
      const waveIdx = this.waveCounter++;

      // Welle 0: Stufe-2-Mittelquelle sichern, Welle 1: Kartenmitte, ab Welle 2+: direkter Druck auf Spielerbasis!
      if (waveIdx === 0) {
        issueMoveOrder(wave, { x: 129 * ts, y: 57 * ts }, map, pathfinder);
      } else if (waveIdx === 1) {
        issueMoveOrder(wave, { x: 100 * ts, y: 75 * ts }, map, pathfinder);
      } else {
        const playerTargetBuilding =
          allBuildings.find((b) => b.owner === 'player' && b.type === 'metal_refinery') ??
          allBuildings.find((b) => b.owner === 'player' && b.type === 'hq') ??
          allBuildings.find((b) => b.owner === 'player');

        if (playerTargetBuilding) {
          const targetCenter = getBuildingCenterPx(playerTargetBuilding, ts);
          issueMoveOrder(wave, targetCenter, map, pathfinder);
        } else {
          issueMoveOrder(wave, { x: 32 * ts, y: 118 * ts }, map, pathfinder);
        }
      }
    }
  }
}
