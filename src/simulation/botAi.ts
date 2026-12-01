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
import { issueMoveOrder } from './units';

const BOT_TICK_INTERVAL_SEC = 1.5;
const BOT_MAX_COMBAT_UNITS = 14;
const BOT_WAVE_SIZE = 5;

interface BuildStep {
  type: BuildingTypeId;
  preferredTile: TileCoord;
  targetCount: number;
}

/**
 * Regelbasierter 1vComputer-Test-Bot (Finite State Machine mit fester Build-Order)
 * für den Gegner am HQ (169, 30) gemäß docs/01 und docs/07 Abschnitt 2.3.
 */
export class SkirmishBotAI {
  private tickAccumulator = 0.6;
  private waveCounter = 0;
  private unitCycleIndex = 0;

  // Feste Build-Order in der 41×41 HQ-Bauzone (x ∈ [149, 189], y ∈ [10, 50])
  private readonly coreBuildOrder: BuildStep[] = [
    // 1. Metall-Raffinerie am Südwest-Rand Richtung Startquelle (140, 40)
    { type: 'metal_refinery', preferredTile: { tx: 150, ty: 40 }, targetCount: 1 },
    // 2. Kaserne
    { type: 'barracks', preferredTile: { tx: 158, ty: 36 }, targetCount: 1 },
    // 3. Verteidigungstürme Richtung Mitte
    { type: 'turret_ground', preferredTile: { tx: 151, ty: 46 }, targetCount: 1 },
    { type: 'turret_aa', preferredTile: { tx: 155, ty: 48 }, targetCount: 1 },
    // 4. Fahrzeugfabrik
    { type: 'factory', preferredTile: { tx: 162, ty: 42 }, targetCount: 1 },
    // 5. Radar-Station innerhalb der HQ-Zone
    { type: 'radar', preferredTile: { tx: 175, ty: 34 }, targetCount: 1 },
    // 6. Luftwaffenstützpunkt (Flugfeld)
    { type: 'airfield', preferredTile: { tx: 172, ty: 42 }, targetCount: 1 },
    // 7. Zweite Metall-Raffinerie am Südwest-Rand
    { type: 'metal_refinery', preferredTile: { tx: 150, ty: 44 }, targetCount: 2 }
  ];

  update(
    dtSec: number,
    simTimeSec: number,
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
    const isConstructingAny = ownBuildings.some((b) => b.status === 'constructing');

    // Phase 1: Energie-Wächter (bei Energie < 20 automatisch Kraftwerk bauen)
    const reactorConstructing = ownBuildings.some(
      (b) => b.type === 'reactor' && b.status === 'constructing'
    );
    if (economy.energyBalance < 20 && !reactorConstructing) {
      const reactorCost = getBuildingDefinition('reactor').cost ?? 180;
      if (economy.metal >= reactorCost) {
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

    // Phase 2: Feste Build-Order in der 41×41 HQ-Zone abarbeiten
    let allCoreBuilt = true;
    if (!isConstructingAny) {
      for (const step of this.coreBuildOrder) {
        const currentCount = ownBuildings.filter((b) => b.type === step.type).length;
        if (currentCount >= step.targetCount) continue;

        allCoreBuilt = false;
        const tech = checkTechRequirements('opponent', step.type, buildings);
        if (!tech.unlocked) break;

        const cost = getBuildingDefinition(step.type).cost ?? 0;
        if (economy.metal < cost) break;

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

    // Phase 3: Optionaler Radar-Außenposten + Raffinerie an der eigenen Stufe-2-Quelle (124, 62)
    if (allCoreBuilt && simTimeSec >= 75 && !isConstructingAny) {
      this.tryOutpostExpansion(map, buildings, units, economy);
    }

    // Phase 4: Einheitenproduktion in Kaserne, Fabrik & Flugfeld
    this.manageUnitProduction(ownBuildings, units, economy, allCoreBuilt);

    // Phase 5: Sammelpunkte & Wellen-Bewegung (ab 5 Einheiten Richtung Mittelquelle / Zentrum)
    this.manageStagingAndWaves(ownBuildings, units, map, pathfinder);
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
      // Außenposten-Radar nahe eigener Stufe-2-Mittelquelle (124, 62) bauen, sofern eigene Einheit <= 12 Felder steht
      const radarCost = getBuildingDefinition('radar').cost ?? 350;
      if (economy.metal < radarCost) return;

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

    // Raffinerie in den fertigen Radar-Außenposten setzen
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
      if (economy.metal < refCost) return;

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

    // Solange Kerngebäude noch fehlen, Metall-Puffer für Basisbau bewahren
    const metalReserve = allCoreBuilt ? 120 : 280;
    if (economy.metal < metalReserve) return;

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
      if (economy.metal - cost < (allCoreBuilt ? 0 : 120)) continue;

      const res = enqueueUnitProduction(entry.building, entry.unit, economy);
      if (res.ok) {
        this.unitCycleIndex = (idx + 1) % rotation.length;
        return;
      }
    }
  }

  private manageStagingAndWaves(
    ownBuildings: BuildingEntity[],
    units: UnitEntity[],
    map: GameMapData,
    pathfinder: AStarPathfinder
  ): void {
    const ts = map.tileSize;
    const stagingWorld = { x: 146 * ts, y: 52 * ts };

    // Sammelpunkte für alle eigenen Produktionsgebäude am Südwest-Ausgang der Basis setzen
    for (const b of ownBuildings) {
      if (b.status !== 'completed') continue;
      if (b.type === 'barracks' || b.type === 'factory' || b.type === 'airfield') {
        b.rallyPoint = stagingWorld;
      }
    }

    // Freie Kampfeinheiten nahe Sammelpunkt gruppieren und ab 5 Stück losschicken
    const idleStaged = units.filter((u) => {
      if (u.owner !== 'opponent') return false;
      if (!getUnitDefinition(u.type).controllable) return false;
      if (u.path.length > 0) return false;
      const dist = Math.hypot(u.x - stagingWorld.x, u.y - stagingWorld.y) / ts;
      return dist <= 16;
    });

    if (idleStaged.length >= BOT_WAVE_SIZE) {
      const wave = idleStaged.slice(0, BOT_WAVE_SIZE);
      // Erste Welle sichert Stufe-2-Mittelquelle (ermöglicht Radar-Außenposten), danach Richtung Zentrum
      const destination =
        this.waveCounter % 2 === 0
          ? { x: 129 * ts, y: 57 * ts }
          : { x: 113 * ts, y: 74 * ts };
      this.waveCounter++;
      issueMoveOrder(wave, destination, map, pathfinder);
    }
  }
}
