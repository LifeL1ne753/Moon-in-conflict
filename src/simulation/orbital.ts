import { getBuildingDefinition, getUnitDefinition, MAP_ECONOMY_CONFIG } from '../config';
import type { AStarPathfinder } from '../pathfinding/astar';
import type {
  BuildingEntity,
  GameMapData,
  OrbitalTransitMission,
  OwnerId,
  PlanetId,
  PlayerEconomy,
  TileCoord,
  UnitEntity
} from '../types/game';
import { createDeployedMoonOutpost } from './buildings';
import { hasEnergyShieldsUnlocked } from './combatSystems';
import { addMetal, deliverHe3ToEarth, syncMoonHe3Stock } from './economy';
import {
  hasMoonOutpostOrDeploying,
  pickOrbitalLandingPoint,
  validateMoonHqDeployTile
} from './moonOutpostRules';
import { getEarthTurnaroundSec, updateAutoHe3Transporters } from './orbitalAutoHe3';
import { ALL_OWNERS } from './teams';

export { hasMoonOutpostOrDeploying, validateMoonHqDeployTile } from './moonOutpostRules';
export { toggleAutoHe3Transport } from './orbitalAutoHe3';
export {
  loadHe3FromMoonExtractors,
  loadMetalOntoOrbitalTransporter,
  loadMoonHqKitOntoTransporter,
  unloadMetalFromOrbitalTransporter
} from './orbitalCargo';

let nextMissionId = 1;

export interface OrbitalUpdateCallbacks {
  onTransitArrived: (
    unit: UnitEntity,
    toPlanet: PlanetId,
    he3Delivered: number,
    metalDelivered: number
  ) => void;
  onMoonHqDeployed: (
    outpost: BuildingEntity,
    transporter: UnitEntity,
    startMetalMoon: number
  ) => void;
  onHe3CatapultLaunched: (extractor: BuildingEntity, amount: number) => void;
  onEconomyDirty: (owner: OwnerId) => void;
}

export function launchOrbitalMission(
  transporter: UnitEntity,
  sourceUnits: UnitEntity[],
  missions: OrbitalTransitMission[],
  preserveAuto = false
): { ok: boolean; reason: string } {
  if (transporter.type !== 'orbital_transporter' || !transporter.orbital) {
    return { ok: false, reason: 'Nur Orbital-Transporter können den Planeten wechseln' };
  }
  if (transporter.orbital.deployingHqSec !== null) {
    return { ok: false, reason: 'Mond-Außenposten-Entfaltung läuft bereits' };
  }

  const idx = sourceUnits.findIndex((u) => u.id === transporter.id);
  if (idx < 0) return { ok: false, reason: 'Transporter nicht gefunden' };

  if (!preserveAuto) {
    transporter.orbital.autoHe3Transport = false;
    transporter.orbital.autoHe3WaitSec = 0;
  }

  const transitSec = getUnitDefinition('orbital_transporter').orbitTransitSec ?? 15;
  const fromPlanet = transporter.planet;
  const toPlanet: PlanetId = fromPlanet === 'earth' ? 'moon' : 'earth';

  transporter.selected = false;
  transporter.path = [];
  sourceUnits.splice(idx, 1);

  missions.push({
    id: nextMissionId++,
    unit: transporter,
    fromPlanet,
    toPlanet,
    remainingSec: transitSec,
    totalSec: transitSec
  });

  return {
    ok: true,
    reason: `Orbital-Transporter gestartet → ${toPlanet === 'moon' ? 'Mond' : 'Erde'} (${transitSec}s)`
  };
}

export function startMoonHqDeployment(
  transporter: UnitEntity,
  moonMap: GameMapData,
  moonBuildings: BuildingEntity[],
  moonUnits: UnitEntity[]
): { ok: boolean; reason: string } {
  if (transporter.type !== 'orbital_transporter' || !transporter.orbital) {
    return { ok: false, reason: 'Kein Orbital-Transporter' };
  }
  if (transporter.planet !== 'moon') {
    return { ok: false, reason: 'Mond-Außenposten kann nur auf dem Mond entfaltet werden' };
  }
  if (!transporter.orbital.hasMoonHqKit) {
    return { ok: false, reason: 'Kein Mond-Außenposten-Kit geladen' };
  }
  if (transporter.orbital.deployingHqSec !== null) {
    return { ok: false, reason: 'Entfaltung läuft bereits' };
  }
  if (hasMoonOutpostOrDeploying(transporter.owner, moonBuildings, moonUnits)) {
    return {
      ok: false,
      reason: 'Maximal 1 Mond-Außenposten gleichzeitig auf dem Mond erlaubt'
    };
  }

  const baseTx = Math.floor(transporter.x / moonMap.tileSize) - 1;
  const baseTy = Math.floor(transporter.y / moonMap.tileSize) - 1;

  let chosen: TileCoord | null = null;
  let bestDistSq = Infinity;

  for (let r = 0; r <= 10 && !chosen; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (r > 0 && Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const cand = { tx: baseTx + dx, ty: baseTy + dy };
        const check = validateMoonHqDeployTile(cand, moonMap, moonBuildings);
        if (check.valid) {
          const dSq = dx * dx + dy * dy;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            chosen = cand;
          }
        }
      }
    }
  }

  if (!chosen) {
    return {
      ok: false,
      reason: 'Kein freier 3×3 / 41×41 Platz nahe Transporter – fliege auf freies Mond-Plateau'
    };
  }

  const outpostDef = getBuildingDefinition('moon_outpost');
  const deploySec = outpostDef.moonDeploySec ?? getUnitDefinition('orbital_transporter').moonHqDeploySec ?? 10;
  transporter.path = [];
  transporter.x = (chosen.tx + 1.5) * moonMap.tileSize;
  transporter.y = (chosen.ty + 1.5) * moonMap.tileSize;
  transporter.orbital.autoHe3Transport = false;
  transporter.orbital.deployingHqSec = deploySec;
  transporter.orbital.deployTargetTopLeft = chosen;

  return { ok: true, reason: `Mond-Außenposten wird entfaltet (${deploySec}s)...` };
}

/**
 * Aktualisiert ³He-Extraktoren & Frachtkatapulte auf dem Mond, aktive Orbital-Transits
 * (inkl. ³He- & Metall-Fracht) sowie laufende Mond-Außenposten-Entfaltungen (+250 Mond-Metall).
 */
export function updateOrbitalAndHe3(
  dtSec: number,
  earthMap: GameMapData,
  moonMap: GameMapData,
  earthBuildings: BuildingEntity[],
  moonBuildings: BuildingEntity[],
  earthUnits: UnitEntity[],
  moonUnits: UnitEntity[],
  moonPathfinder: AStarPathfinder,
  economies: Record<OwnerId, PlayerEconomy>,
  missions: OrbitalTransitMission[],
  callbacks: OrbitalUpdateCallbacks
): void {
  const extDef = getBuildingDefinition('he3_extractor');
  const he3PerSec = extDef.he3PerSec ?? 2.0;
  const catapultInterval = extDef.catapultIntervalSec ?? 30;
  const catapultPayload = extDef.catapultPayload ?? 60;

  for (const b of moonBuildings) {
    if (b.type !== 'he3_extractor' || b.status !== 'completed') continue;
    const econ = economies[b.owner];
    const moonHarvestMult =
      econ.planets.moon.harvestMultiplier ?? econ.planets.moon.speedMultiplier;

    b.storedHe3 = Math.min(180, b.storedHe3 + he3PerSec * dtSec * moonHarvestMult);
    b.catapultTimerSec += dtSec * moonHarvestMult;

    if (b.catapultTimerSec >= catapultInterval) {
      b.catapultTimerSec -= catapultInterval;
      const launchAmount = Math.round(Math.min(catapultPayload, b.storedHe3));
      if (launchAmount > 0) {
        b.storedHe3 -= launchAmount;
        deliverHe3ToEarth(econ, launchAmount, earthBuildings, moonBuildings);
        callbacks.onHe3CatapultLaunched(b, launchAmount);
      }
    }
  }

  for (let i = missions.length - 1; i >= 0; i--) {
    const m = missions[i];
    m.remainingSec -= dtSec;
    if (m.remainingSec > 0) continue;

    missions.splice(i, 1);
    const destMap = m.toPlanet === 'moon' ? moonMap : earthMap;
    const destBuildings = m.toPlanet === 'moon' ? moonBuildings : earthBuildings;
    const destUnits = m.toPlanet === 'moon' ? moonUnits : earthUnits;

    const landing = pickOrbitalLandingPoint(m.unit.owner, destMap, destBuildings);
    m.unit.planet = m.toPlanet;
    m.unit.x = landing.x;
    m.unit.y = landing.y;
    m.unit.anchorPos = { x: landing.x, y: landing.y };
    m.unit.aggroTargetUnitId = null;
    m.unit.returningToAnchor = false;
    m.unit.path = [];
    destUnits.push(m.unit);

    let he3Delivered = 0;
    let metalDelivered = 0;
    if (m.toPlanet === 'earth' && m.unit.orbital && m.unit.orbital.he3Cargo > 0) {
      he3Delivered = m.unit.orbital.he3Cargo;
      m.unit.orbital.he3Cargo = 0;
      deliverHe3ToEarth(economies[m.unit.owner], he3Delivered, earthBuildings, moonBuildings);
    }
    if (m.toPlanet === 'moon' && m.unit.orbital && (m.unit.orbital.metalCargo ?? 0) > 0) {
      metalDelivered = m.unit.orbital.metalCargo;
      m.unit.orbital.metalCargo = 0;
      addMetal(economies[m.unit.owner], metalDelivered, 'moon');
    }
    if (m.toPlanet === 'earth' && m.unit.orbital?.autoHe3Transport) {
      m.unit.orbital.autoHe3WaitSec = getEarthTurnaroundSec();
    }

    callbacks.onTransitArrived(m.unit, m.toPlanet, he3Delivered, metalDelivered);
  }

  for (const unit of moonUnits) {
    if (!unit.orbital || unit.orbital.deployingHqSec === null || !unit.orbital.deployTargetTopLeft) {
      continue;
    }
    unit.orbital.deployingHqSec -= dtSec;
    if (unit.orbital.deployingHqSec > 0) continue;

    const target = unit.orbital.deployTargetTopLeft;
    unit.orbital.deployingHqSec = null;
    unit.orbital.deployTargetTopLeft = null;

    const alreadyExists = moonBuildings.some(
      (b) => b.owner === unit.owner && b.type === 'moon_outpost' && b.hp > 0
    );
    const check = validateMoonHqDeployTile(target, moonMap, moonBuildings);
    if (!alreadyExists && check.valid) {
      unit.orbital.hasMoonHqKit = false;
      const outpost = createDeployedMoonOutpost(
        unit.owner,
        target,
        moonMap,
        moonBuildings,
        moonUnits,
        moonPathfinder,
        hasEnergyShieldsUnlocked(economies[unit.owner])
      );
      const startMetalMoon =
        getBuildingDefinition('moon_outpost').deployStartMetalMoon ??
        MAP_ECONOMY_CONFIG.economy.moonOutpostStartMetal ??
        250;
      addMetal(economies[unit.owner], startMetalMoon, 'moon');
      unit.x = (target.tx + 4.5) * moonMap.tileSize;
      unit.y = (target.ty + 1.5) * moonMap.tileSize;
      callbacks.onEconomyDirty(unit.owner);
      callbacks.onMoonHqDeployed(outpost, unit, startMetalMoon);
    }
  }

  updateAutoHe3Transporters(
    dtSec,
    moonMap,
    earthBuildings,
    moonBuildings,
    earthUnits,
    moonUnits,
    economies,
    missions,
    launchOrbitalMission
  );

  for (const owner of ALL_OWNERS) {
    syncMoonHe3Stock(economies[owner], moonBuildings);
  }
}
