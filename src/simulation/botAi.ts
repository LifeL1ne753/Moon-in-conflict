import {
  getBuildingDefinition,
  getUnitDefinition,
  type BuildingTypeId,
  type UnitTypeId
} from '../config';
import type { AStarPathfinder } from '../pathfinding/astar';
import type {
  BotDifficulty,
  BuildingEntity,
  FogOfWarState,
  GameMapData,
  OrbitalTransitMission,
  OwnerId,
  PlayerEconomy,
  TileCoord,
  UnitEntity
} from '../types/game';
import { runBotDefenseReaction, runBotStagingAndWaves } from './botCombatAndWaves';
import {
  BOT_PROFILES,
  pickCounterUnitForHardBot,
  runBotMoonAndFusionStep,
  type BotDifficultyProfile
} from './botMoonAndCounters';
import { checkTechRequirements, findNearestValidPlacement } from './buildingPlacement';
import { enqueueUnitProduction, placeBuilding } from './buildings';
import { getSlotHqCenter } from './teams';

interface BuildStep {
  type: BuildingTypeId;
  preferredTile: TileCoord;
  targetCount: number;
}

export interface BotUpdateContext {
  dtSec: number;
  simTimeSec: number;
  nowMs: number;
  earthMap: GameMapData;
  moonMap: GameMapData;
  earthBuildings: BuildingEntity[];
  moonBuildings: BuildingEntity[];
  earthUnits: UnitEntity[];
  moonUnits: UnitEntity[];
  earthFog: FogOfWarState;
  economy: PlayerEconomy;
  earthPathfinder: AStarPathfinder;
  orbitalMissions: OrbitalTransitMission[];
}

/**
 * Mehrslot-fähige Skirmish-Bot-KI (bis zu 3 Bots gleichzeitig in beliebigen Slots)
 * mit 3 Schwierigkeitsgraden (`easy`, `medium`, `hard`):
 * - Leicht (~2,8 s): kleine 3–4er-Wellen, einfache Truppenmischung, keine Mond-Expansion
 * - Mittel (~1,5 s): gemischte Boden-/Lufttruppen, Radar-Außenposten, 5–7er-Wellen, Mond-Besiedlung
 * - Schwer (~0,8 s): Schere-Stein-Papier-Konterproduktion, zügige 2. Raffinerie, Mond-³He-Fusionsboost,
 *   koordinierte 8–10er-Wellen und aktive Basisverteidigung.
 */
export class SkirmishBotAI {
  readonly owner: OwnerId;
  readonly difficulty: BotDifficulty;
  private readonly profile: BotDifficultyProfile;
  private readonly coreBuildOrder: BuildStep[];
  private readonly hqCenter: TileCoord;
  private readonly mapCols: number;
  private readonly mapRows: number;
  private readonly dxSign: number;
  private readonly dySign: number;

  private tickAccumulator: number;
  private waveCounter = 0;
  private unitCycleIndex = 0;

  constructor(
    owner: OwnerId = 'opponent',
    difficulty: BotDifficulty = 'medium',
    mapCols = 200,
    mapRows = 150
  ) {
    this.owner = owner;
    this.difficulty = difficulty;
    this.profile = BOT_PROFILES[difficulty];
    this.mapCols = mapCols;
    this.mapRows = mapRows;
    this.hqCenter = getSlotHqCenter(owner, mapCols, mapRows);
    this.dxSign = this.hqCenter.tx < mapCols * 0.5 ? 1 : -1;
    this.dySign = this.hqCenter.ty < mapRows * 0.5 ? 1 : -1;
    const slotOffsets: Record<OwnerId, number> = {
      player: 0.1,
      ally: 0.25,
      ally2: 0.4,
      opponent: 0.55,
      opponent2: 0.7,
      opponent3: 0.85
    };
    this.tickAccumulator = slotOffsets[owner];
    this.coreBuildOrder = this.buildCoreOrder();
  }

  private relTile(dx: number, dy: number): TileCoord {
    return {
      tx: Math.max(4, Math.min(this.mapCols - 6, this.hqCenter.tx + dx * this.dxSign)),
      ty: Math.max(4, Math.min(this.mapRows - 6, this.hqCenter.ty + dy * this.dySign))
    };
  }

  private buildCoreOrder(): BuildStep[] {
    if (this.difficulty === 'easy') {
      return [
        { type: 'metal_refinery', preferredTile: this.relTile(14, 4), targetCount: 1 },
        { type: 'barracks', preferredTile: this.relTile(8, 3), targetCount: 1 },
        { type: 'turret_ground', preferredTile: this.relTile(15, 11), targetCount: 1 },
        { type: 'factory', preferredTile: this.relTile(6, 9), targetCount: 1 },
        { type: 'turret_aa', preferredTile: this.relTile(12, 13), targetCount: 1 }
      ];
    }

    if (this.difficulty === 'hard') {
      return [
        { type: 'metal_refinery', preferredTile: this.relTile(14, 4), targetCount: 1 },
        { type: 'barracks', preferredTile: this.relTile(8, 3), targetCount: 1 },
        { type: 'metal_refinery', preferredTile: this.relTile(14, 9), targetCount: 2 },
        { type: 'turret_ground', preferredTile: this.relTile(15, 13), targetCount: 1 },
        { type: 'factory', preferredTile: this.relTile(5, 9), targetCount: 1 },
        { type: 'turret_aa', preferredTile: this.relTile(11, 14), targetCount: 1 },
        { type: 'radar', preferredTile: this.relTile(-7, 5), targetCount: 1 },
        { type: 'airfield', preferredTile: this.relTile(-4, 11), targetCount: 1 },
        { type: 'turret_ground', preferredTile: this.relTile(15, -4), targetCount: 2 },
        { type: 'turret_aa', preferredTile: this.relTile(7, 15), targetCount: 2 }
      ];
    }

    return [
      { type: 'metal_refinery', preferredTile: this.relTile(14, 4), targetCount: 1 },
      { type: 'barracks', preferredTile: this.relTile(8, 3), targetCount: 1 },
      { type: 'turret_ground', preferredTile: this.relTile(15, 12), targetCount: 1 },
      { type: 'turret_aa', preferredTile: this.relTile(11, 14), targetCount: 1 },
      { type: 'factory', preferredTile: this.relTile(5, 9), targetCount: 1 },
      { type: 'radar', preferredTile: this.relTile(-7, 5), targetCount: 1 },
      { type: 'airfield', preferredTile: this.relTile(-4, 11), targetCount: 1 },
      { type: 'metal_refinery', preferredTile: this.relTile(14, 9), targetCount: 2 },
      { type: 'turret_ground', preferredTile: this.relTile(15, -3), targetCount: 2 }
    ];
  }

  update(ctx: BotUpdateContext): void {
    this.tickAccumulator += ctx.dtSec;
    if (this.tickAccumulator < this.profile.tickIntervalSec) return;
    this.tickAccumulator = 0;

    const {
      simTimeSec,
      nowMs,
      earthMap,
      moonMap,
      earthBuildings,
      moonBuildings,
      earthUnits,
      moonUnits,
      earthFog,
      economy,
      earthPathfinder,
      orbitalMissions
    } = ctx;

    const ownBuildings = earthBuildings.filter((b) => b.owner === this.owner && b.hp > 0);
    if (ownBuildings.length === 0) return;

    const isConstructingAny = ownBuildings.some((b) => b.status === 'constructing');
    const reactorConstructing = ownBuildings.some(
      (b) => b.type === 'reactor' && b.status === 'constructing'
    );
    const minEnergyBuffer = this.difficulty === 'hard' ? 25 : 20;

    if (economy.planets.earth.energyBalance < minEnergyBuffer && !reactorConstructing) {
      const reactorCost = getBuildingDefinition('reactor').cost ?? 180;
      if (economy.metalEarth >= reactorCost) {
        const spot = findNearestValidPlacement(
          this.owner,
          'reactor',
          this.relTile(-6, -6),
          14,
          earthMap,
          earthBuildings,
          earthUnits,
          economy,
          true
        );
        if (spot) {
          placeBuilding(this.owner, 'reactor', spot, earthMap, earthBuildings, earthUnits, economy);
          return;
        }
      }
    }

    let allCoreBuilt = true;
    if (!isConstructingAny) {
      for (const step of this.coreBuildOrder) {
        if (ownBuildings.filter((b) => b.type === step.type).length >= step.targetCount) continue;
        allCoreBuilt = false;
        if (!checkTechRequirements(this.owner, step.type, earthBuildings, 'earth').unlocked) break;
        if (economy.metalEarth < (getBuildingDefinition(step.type).cost ?? 0)) break;

        const spot = findNearestValidPlacement(
          this.owner,
          step.type,
          step.preferredTile,
          14,
          earthMap,
          earthBuildings,
          earthUnits,
          economy,
          true
        );
        if (spot) {
          placeBuilding(this.owner, step.type, spot, earthMap, earthBuildings, earthUnits, economy);
          return;
        }
        break;
      }
    } else {
      allCoreBuilt = false;
    }

    if (this.profile.useOutpost && allCoreBuilt && simTimeSec >= 75 && !isConstructingAny) {
      this.tryOutpostExpansion(earthMap, earthBuildings, earthUnits, economy);
    }

    if (this.profile.useMoon && allCoreBuilt) {
      runBotMoonAndFusionStep(
        this.owner,
        this.profile,
        simTimeSec,
        earthMap,
        moonMap,
        earthBuildings,
        moonBuildings,
        earthUnits,
        moonUnits,
        economy,
        orbitalMissions
      );
    }

    this.manageUnitProduction(ownBuildings, earthMap, earthFog, earthUnits, economy, allCoreBuilt);

    const defended = runBotDefenseReaction(
      this.owner,
      this.profile,
      nowMs,
      ownBuildings,
      earthBuildings,
      earthUnits,
      earthMap,
      earthPathfinder
    );

    if (!defended) {
      this.waveCounter = runBotStagingAndWaves(
        this.owner,
        this.profile,
        this.hqCenter,
        this.relTile(23, 20),
        this.waveCounter,
        ownBuildings,
        earthBuildings,
        earthUnits,
        earthMap,
        earthPathfinder
      );
    }
  }

  private tryOutpostExpansion(
    map: GameMapData,
    buildings: BuildingEntity[],
    units: UnitEntity[],
    economy: PlayerEconomy
  ): void {
    const outpostZone = map.zones.find(
      (z) => z.kind === 'radar_outpost' && z.owner === this.owner
    );

    if (!outpostZone) {
      if (economy.metalEarth < (getBuildingDefinition('radar').cost ?? 350)) return;
      const ownMidDep =
        map.oreDeposits
          .filter((d) => d.tier === 'tier2_mid')
          .sort(
            (a, b) =>
              Math.hypot(a.topLeft.tx - this.hqCenter.tx, a.topLeft.ty - this.hqCenter.ty) -
              Math.hypot(b.topLeft.tx - this.hqCenter.tx, b.topLeft.ty - this.hqCenter.ty)
          )[0] ?? null;

      const pref: TileCoord = ownMidDep
        ? { tx: ownMidDep.topLeft.tx - this.dxSign * 4, ty: ownMidDep.topLeft.ty - this.dySign * 4 }
        : this.relTile(36, 26);

      const spot = findNearestValidPlacement(
        this.owner,
        'radar',
        pref,
        8,
        map,
        buildings,
        units,
        economy,
        true
      );
      if (spot) placeBuilding(this.owner, 'radar', spot, map, buildings, units, economy);
      return;
    }

    if (outpostZone.pending) return;

    const hasOutpostRefinery = buildings.some(
      (b) =>
        b.owner === this.owner &&
        b.type === 'metal_refinery' &&
        b.topLeft.tx >= outpostZone.bounds.minX &&
        b.topLeft.tx <= outpostZone.bounds.maxX &&
        b.topLeft.ty >= outpostZone.bounds.minY &&
        b.topLeft.ty <= outpostZone.bounds.maxY
    );

    if (!hasOutpostRefinery && economy.metalEarth >= (getBuildingDefinition('metal_refinery').cost ?? 300)) {
      const spot = findNearestValidPlacement(
        this.owner,
        'metal_refinery',
        { tx: outpostZone.bounds.minX + 1, ty: outpostZone.bounds.maxY - 2 },
        5,
        map,
        buildings,
        units,
        economy,
        true
      );
      if (spot) placeBuilding(this.owner, 'metal_refinery', spot, map, buildings, units, economy);
    }
  }

  private manageUnitProduction(
    ownBuildings: BuildingEntity[],
    earthMap: GameMapData,
    earthFog: FogOfWarState,
    units: UnitEntity[],
    economy: PlayerEconomy,
    allCoreBuilt: boolean
  ): void {
    const combatUnits = units.filter(
      (u) => u.owner === this.owner && getUnitDefinition(u.type).controllable
    );
    if (combatUnits.length >= this.profile.maxCombatUnits) return;

    const metalReserve = allCoreBuilt ? 100 : this.difficulty === 'hard' ? 180 : 260;
    if (economy.metalEarth < metalReserve) return;

    const barracks = ownBuildings.find((b) => b.type === 'barracks' && b.status === 'completed');
    const factory = ownBuildings.find((b) => b.type === 'factory' && b.status === 'completed');
    const airfield = ownBuildings.find((b) => b.type === 'airfield' && b.status === 'completed');
    const metalFloor = allCoreBuilt ? 0 : 120;

    if (this.profile.useCounterLogic) {
      const counter = pickCounterUnitForHardBot(
        this.owner,
        earthMap,
        earthFog,
        units,
        barracks,
        factory,
        airfield,
        economy,
        metalFloor
      );
      if (counter && enqueueUnitProduction(counter.building, counter.unit, economy).ok) return;
    }

    const rotation: Array<{ building?: BuildingEntity; unit: UnitTypeId }> =
      this.difficulty === 'easy'
        ? [
            { building: barracks, unit: 'storm_infantry' },
            { building: barracks, unit: 'storm_infantry' },
            { building: barracks, unit: 'rocket_squad' },
            { building: factory, unit: 'recon_buggy' },
            { building: factory, unit: 'battle_tank' }
          ]
        : [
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
      if (economy.metalEarth - cost < metalFloor) continue;

      if (enqueueUnitProduction(entry.building, entry.unit, economy).ok) {
        this.unitCycleIndex = (idx + 1) % rotation.length;
        return;
      }
    }
  }
}
