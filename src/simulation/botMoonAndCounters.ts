import { getBuildingDefinition, getUnitDefinition, type UnitTypeId } from '../config';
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
import { checkTechRequirements, findNearestValidPlacement } from './buildingPlacement';
import { enqueueUnitProduction, placeBuilding } from './buildings';
import { getEffectiveHqTechLevel, startBuildingUpgrade } from './buildingUpgrades';
import { getEffectiveUnitCost } from './combatSystems';
import { isUnitVisibleAndDetectedTo } from './stealth';
import {
  hasMoonOutpostOrDeploying,
  launchOrbitalMission,
  loadMoonHqKitOntoTransporter,
  startMoonHqDeployment,
  toggleAutoHe3Transport
} from './orbital';
import { areEnemies, getSlotHqCenter } from './teams';

export interface BotDifficultyProfile {
  difficulty: BotDifficulty;
  tickIntervalSec: number;
  waveMin: number;
  waveMax: number;
  maxCombatUnits: number;
  useOutpost: boolean;
  useMoon: boolean;
  moonStartSec: number;
  useCounterLogic: boolean;
  useFusionBoost: boolean;
  earlySecondRefinery: boolean;
  defenseRadiusTiles: number;
}

export const BOT_PROFILES: Record<BotDifficulty, BotDifficultyProfile> = {
  easy: {
    difficulty: 'easy',
    tickIntervalSec: 2.8,
    waveMin: 3,
    waveMax: 4,
    maxCombatUnits: 10,
    useOutpost: false,
    useMoon: false,
    moonStartSec: Infinity,
    useCounterLogic: false,
    useFusionBoost: false,
    earlySecondRefinery: false,
    defenseRadiusTiles: 36
  },
  medium: {
    difficulty: 'medium',
    tickIntervalSec: 1.5,
    waveMin: 5,
    waveMax: 7,
    maxCombatUnits: 18,
    useOutpost: true,
    useMoon: true,
    moonStartSec: 110,
    useCounterLogic: false,
    useFusionBoost: false,
    earlySecondRefinery: false,
    defenseRadiusTiles: 55
  },
  hard: {
    difficulty: 'hard',
    tickIntervalSec: 0.8,
    waveMin: 8,
    waveMax: 10,
    maxCombatUnits: 28,
    useOutpost: true,
    useMoon: true,
    moonStartSec: 65,
    useCounterLogic: true,
    useFusionBoost: true,
    earlySecondRefinery: true,
    defenseRadiusTiles: 75
  }
};

/**
 * Analysiert sichtbare gegnerische Einheiten (FoW-konform) und wählt auf Schwierigkeitsgrad
 * "Schwer" die optimale Schere-Stein-Papier-Kontereinheit für die verfügbaren Produktionsgebäude.
 */
export function pickCounterUnitForHardBot(
  owner: OwnerId,
  earthMap: GameMapData,
  earthFog: FogOfWarState,
  earthUnits: UnitEntity[],
  barracks: BuildingEntity | undefined,
  factory: BuildingEntity | undefined,
  airfield: BuildingEntity | undefined,
  economy: PlayerEconomy,
  metalFloor: number
): { building: BuildingEntity; unit: UnitTypeId } | null {
  let enemyAir = 0;
  let enemyHeavy = 0;
  let enemyInfAndBuggy = 0;

  for (const u of earthUnits) {
    if (!areEnemies(owner, u.owner) || u.hp <= 0) continue;
    if (!isUnitVisibleAndDetectedTo(u, earthFog, earthMap)) continue;
    const def = getUnitDefinition(u.type);
    if (def.domain === 'air') enemyAir++;
    else if (def.armor === 'heavy_armor') enemyHeavy++;
    else if (def.armor === 'light' || def.armor === 'light_armor') enemyInfAndBuggy++;
  }

  const priorityList: Array<{ building?: BuildingEntity; unit: UnitTypeId }> = [];

  if (enemyAir >= 2) {
    priorityList.push(
      { building: factory, unit: 'flak_tank' },
      { building: airfield, unit: 'interceptor' },
      { building: barracks, unit: 'rocket_squad' }
    );
  }
  if (enemyHeavy >= 2) {
    priorityList.push(
      { building: airfield, unit: 'gunship' },
      { building: barracks, unit: 'rocket_squad' },
      { building: factory, unit: 'battle_tank' }
    );
  }
  if (enemyInfAndBuggy >= 3) {
    priorityList.push(
      { building: factory, unit: 'battle_tank' },
      { building: factory, unit: 'recon_buggy' },
      { building: barracks, unit: 'storm_infantry' }
    );
  }

  for (const candidate of priorityList) {
    if (!candidate.building || candidate.building.productionQueue.length > 0) continue;
    const cost = getEffectiveUnitCost(candidate.unit, economy);
    if (economy.metalEarth - cost >= metalFloor) {
      return { building: candidate.building, unit: candidate.unit };
    }
  }
  return null;
}

/**
 * Steuert die komplette Mond-Expansion (Mittel & Schwer) sowie den ³He-Fusionsboost (Schwer):
 * - Raumhafen & Orbital-Transporter auf der Erde
 * - Mond-Außenposten-Kit laden, Transit zum Mond, Entfaltung
 * - Mond-Infrastruktur (Reaktor, Erzschürfer, ³He-Extraktor) & Auto-³He-Rücktransport
 * - Fusionsreaktor auf der Erde (Schwer)
 */
export function runBotMoonAndFusionStep(
  owner: OwnerId,
  profile: BotDifficultyProfile,
  simTimeSec: number,
  earthMap: GameMapData,
  moonMap: GameMapData,
  earthBuildings: BuildingEntity[],
  moonBuildings: BuildingEntity[],
  earthUnits: UnitEntity[],
  moonUnits: UnitEntity[],
  economy: PlayerEconomy,
  orbitalMissions: OrbitalTransitMission[]
): void {
  if (!profile.useMoon || simTimeSec < profile.moonStartSec) return;

  const hqCenter = getSlotHqCenter(owner, earthMap.cols, earthMap.rows);
  const dxSign = hqCenter.tx < earthMap.cols * 0.5 ? 1 : -1;
  const dySign = hqCenter.ty < earthMap.rows * 0.5 ? 1 : -1;

  const ownEarthBuildings = earthBuildings.filter((b) => b.owner === owner && b.hp > 0);
  const earthConstructing = ownEarthBuildings.some((b) => b.status === 'constructing');
  const spaceport = ownEarthBuildings.find((b) => b.type === 'spaceport' && b.status === 'completed');
  const hasAnySpaceport = ownEarthBuildings.some((b) => b.type === 'spaceport');

  // 0. HQ Stufe 2 ausbauen (Voraussetzung für Raumhafen)
  const hqLevel = getEffectiveHqTechLevel(owner, economy, [...earthBuildings, ...moonBuildings]);
  if (hqLevel < 2) {
    const ownHq = ownEarthBuildings.find(
      (b) => b.type === 'hq' && b.status === 'completed' && b.upgradingToLevel === null
    );
    if (ownHq) {
      startBuildingUpgrade(ownHq, economy, earthBuildings, moonBuildings);
    }
  }

  // 1. Raumhafen (6×6) auf der Erde errichten
  if (!hasAnySpaceport && !earthConstructing) {
    const spTech = checkTechRequirements(
      owner,
      'spaceport',
      earthBuildings,
      'earth',
      economy.hqTechLevel
    );
    const spCost = getBuildingDefinition('spaceport').cost ?? 900;
    if (spTech.unlocked && economy.metalEarth >= spCost) {
      const pref: TileCoord = {
        tx: hqCenter.tx - dxSign * 13,
        ty: hqCenter.ty - dySign * 12
      };
      const spot = findNearestValidPlacement(
        owner,
        'spaceport',
        pref,
        14,
        earthMap,
        earthBuildings,
        earthUnits,
        economy,
        true
      );
      if (spot) {
        placeBuilding(owner, 'spaceport', spot, earthMap, earthBuildings, earthUnits, economy);
        return;
      }
    }
  }

  // 2. Auf Schwer: Fusionsreaktor errichten, sobald Raumhafen steht und ³He-Förderung anläuft
  if (profile.useFusionBoost && spaceport && !earthConstructing) {
    const hasFusion = ownEarthBuildings.some((b) => b.type === 'fusion_reactor');
    const hasMoonExtractor = moonBuildings.some(
      (b) => b.owner === owner && b.type === 'he3_extractor' && b.hp > 0
    );
    const fusionCost = getBuildingDefinition('fusion_reactor').cost ?? 750;
    if (!hasFusion && (hasMoonExtractor || economy.he3Earth > 0) && economy.metalEarth >= fusionCost) {
      const pref: TileCoord = { tx: hqCenter.tx - dxSign * 10, ty: hqCenter.ty + dySign * 4 };
      const spot = findNearestValidPlacement(
        owner,
        'fusion_reactor',
        pref,
        12,
        earthMap,
        earthBuildings,
        earthUnits,
        economy,
        true
      );
      if (spot) {
        placeBuilding(owner, 'fusion_reactor', spot, earthMap, earthBuildings, earthUnits, economy);
      }
    }
  }

  // 3. Orbital-Transporter bauen, falls noch keiner existiert (Erde, Mond oder Transit)
  const ownEarthOrbital = earthUnits.find(
    (u) => u.owner === owner && u.type === 'orbital_transporter' && u.hp > 0
  );
  const ownMoonOrbital = moonUnits.find(
    (u) => u.owner === owner && u.type === 'orbital_transporter' && u.hp > 0
  );
  const inTransit = orbitalMissions.some((m) => m.unit.owner === owner);

  if (spaceport && !ownEarthOrbital && !ownMoonOrbital && !inTransit && spaceport.productionQueue.length === 0) {
    const orbCost = getUnitDefinition('orbital_transporter').cost ?? 750;
    if (economy.metalEarth >= orbCost) {
      enqueueUnitProduction(spaceport, 'orbital_transporter', economy);
    }
  }

  // 4. Orbital-Transporter auf der Erde: Mond-Außenposten-Kit laden & starten
  const hasOutpost = hasMoonOutpostOrDeploying(owner, moonBuildings, moonUnits);
  if (ownEarthOrbital?.orbital) {
    if (!hasOutpost) {
      if (!ownEarthOrbital.orbital.hasMoonHqKit) {
        const kitCost = getBuildingDefinition('moon_outpost').moonKitCost ?? 1000;
        if (economy.metalEarth >= kitCost) {
          loadMoonHqKitOntoTransporter(ownEarthOrbital, economy, earthBuildings, moonBuildings, moonUnits);
        }
      }
      if (ownEarthOrbital.orbital.hasMoonHqKit) {
        launchOrbitalMission(ownEarthOrbital, earthUnits, orbitalMissions);
      }
    } else if (profile.useFusionBoost && !ownEarthOrbital.orbital.autoHe3Transport) {
      toggleAutoHe3Transport(ownEarthOrbital);
    }
  }

  // 5. Orbital-Transporter auf dem Mond: Außenposten entfalten oder Auto-³He aktivieren
  if (ownMoonOrbital?.orbital) {
    if (ownMoonOrbital.orbital.hasMoonHqKit && ownMoonOrbital.orbital.deployingHqSec === null && !hasOutpost) {
      startMoonHqDeployment(ownMoonOrbital, moonMap, moonBuildings, moonUnits);
    } else if (
      hasOutpost &&
      profile.useFusionBoost &&
      !ownMoonOrbital.orbital.hasMoonHqKit &&
      !ownMoonOrbital.orbital.autoHe3Transport
    ) {
      toggleAutoHe3Transport(ownMoonOrbital);
    }
  }

  // 6. Mond-Basis ausbauen (Reaktor -> Erzschürfer -> ³He-Extraktor auf nahen Adern)
  const ownMoonBuildings = moonBuildings.filter((b) => b.owner === owner && b.hp > 0);
  const outpost = ownMoonBuildings.find((b) => b.type === 'moon_outpost' && b.status === 'completed');
  if (!outpost || ownMoonBuildings.some((b) => b.status === 'constructing')) return;

  const moonCenter: TileCoord = { tx: outpost.topLeft.tx + 1, ty: outpost.topLeft.ty + 1 };
  const moonEnergy = economy.planets.moon;

  if (moonEnergy.energyBalance < 25) {
    const rCost = getBuildingDefinition('reactor').cost ?? 180;
    if (economy.metalMoon >= rCost) {
      const spot = findNearestValidPlacement(
        owner,
        'reactor',
        { tx: moonCenter.tx + 4, ty: moonCenter.ty - 3 },
        12,
        moonMap,
        moonBuildings,
        moonUnits,
        economy,
        true
      );
      if (spot) {
        placeBuilding(owner, 'reactor', spot, moonMap, moonBuildings, moonUnits, economy);
        return;
      }
    }
  }

  const targetMiners = profile.useFusionBoost ? 2 : 1;
  const minerCount = ownMoonBuildings.filter((b) => b.type === 'moon_miner').length;
  if (minerCount < targetMiners) {
    const mCost = getBuildingDefinition('moon_miner').cost ?? 400;
    if (economy.metalMoon >= mCost) {
      const spot = findNearestValidPlacement(
        owner,
        'moon_miner',
        { tx: moonCenter.tx - 4, ty: moonCenter.ty + 4 },
        12,
        moonMap,
        moonBuildings,
        moonUnits,
        economy,
        true
      );
      if (spot) {
        placeBuilding(owner, 'moon_miner', spot, moonMap, moonBuildings, moonUnits, economy);
        return;
      }
    }
  }

  const extCost = getBuildingDefinition('he3_extractor').cost ?? 550;
  if (economy.metalMoon >= extCost) {
    for (const vein of moonMap.he3Veins) {
      const cand: TileCoord = { tx: vein.topLeft.tx, ty: vein.topLeft.ty };
      const spot = findNearestValidPlacement(
        owner,
        'he3_extractor',
        cand,
        2,
        moonMap,
        moonBuildings,
        moonUnits,
        economy,
        true
      );
      if (spot) {
        placeBuilding(owner, 'he3_extractor', spot, moonMap, moonBuildings, moonUnits, economy);
        return;
      }
    }
  }
}
