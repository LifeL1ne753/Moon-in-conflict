import { getBuildingDefinition, getUnitDefinition } from '../config';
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
import { deliverHe3ToEarth, spendMetal } from './economy';
import {
  hasMoonOutpostOrDeploying,
  pickOrbitalLandingPoint,
  validateMoonHqDeployTile
} from './moonOutpostRules';
import {
  getEarthTurnaroundSec,
  updateAutoHe3Transporters
} from './orbitalAutoHe3';

export { hasMoonOutpostOrDeploying, validateMoonHqDeployTile } from './moonOutpostRules';
export { toggleAutoHe3Transport } from './orbitalAutoHe3';

let nextMissionId = 1;

export interface OrbitalUpdateCallbacks {
  onTransitArrived: (unit: UnitEntity, toPlanet: PlanetId, he3Delivered: number) => void;
  onMoonHqDeployed: (outpost: BuildingEntity, transporter: UnitEntity) => void;
  onHe3CatapultLaunched: (extractor: BuildingEntity, amount: number) => void;
  onEconomyDirty: (owner: OwnerId) => void;
}

export function loadMoonHqKitOntoTransporter(
  transporter: UnitEntity,
  economy: PlayerEconomy,
  earthBuildings: BuildingEntity[],
  moonBuildings: BuildingEntity[],
  moonUnits: UnitEntity[]
): { ok: boolean; reason: string } {
  if (transporter.type !== 'orbital_transporter' || !transporter.orbital) {
    return { ok: false, reason: 'Kein Orbital-Transporter' };
  }
  if (transporter.planet !== 'earth') {
    return { ok: false, reason: 'Mond-Außenposten-Kit kann nur auf der Erde geladen werden' };
  }
  if (transporter.orbital.hasMoonHqKit) {
    return { ok: false, reason: 'Mond-Außenposten-Kit ist bereits geladen' };
  }
  if (hasMoonOutpostOrDeploying(transporter.owner, moonBuildings, moonUnits)) {
    return {
      ok: false,
      reason: 'Maximal 1 Mond-Außenposten gleichzeitig erlaubt (bereits aktiv oder in Entfaltung)'
    };
  }
  if (transporter.cargo.length > 0 || transporter.orbital.he3Cargo > 0) {
    return { ok: false, reason: 'Frachtraum erst entladen, bevor Außenposten-Kit geladen wird' };
  }
  const hasSpaceport = earthBuildings.some(
    (b) => b.owner === transporter.owner && b.type === 'spaceport' && b.status === 'completed'
  );
  if (!hasSpaceport) {
    return { ok: false, reason: 'Fertiger Raumhafen auf der Erde erforderlich' };
  }

  const outpostDef = getBuildingDefinition('moon_outpost');
  const unitDef = getUnitDefinition('orbital_transporter');
  const kitCost = outpostDef.moonKitCost ?? unitDef.moonHqKitCost ?? 1000;
  if (!spendMetal(economy, kitCost)) {
    return { ok: false, reason: `Nicht genug Metall (${kitCost} M benötigt)` };
  }

  transporter.orbital.autoHe3Transport = false;
  transporter.orbital.hasMoonHqKit = true;
  return { ok: true, reason: `Mond-Außenposten-Kit geladen (-${kitCost} M)` };
}

export function loadHe3FromMoonExtractors(
  transporter: UnitEntity,
  moonBuildings: BuildingEntity[]
): { ok: boolean; loaded: number; reason: string } {
  if (transporter.type !== 'orbital_transporter' || !transporter.orbital) {
    return { ok: false, loaded: 0, reason: 'Kein Orbital-Transporter' };
  }
  if (transporter.planet !== 'moon') {
    return { ok: false, loaded: 0, reason: '³He-Aufnahme ist nur auf dem Mond möglich' };
  }
  if (transporter.orbital.hasMoonHqKit || transporter.cargo.length > 0) {
    return { ok: false, loaded: 0, reason: 'Frachtraum ist bereits belegt' };
  }

  const maxCargo = getUnitDefinition('orbital_transporter').cargoHe3 ?? 150;
  const freeSpace = maxCargo - transporter.orbital.he3Cargo;
  if (freeSpace <= 0) {
    return { ok: false, loaded: 0, reason: `³He-Tank voll (${maxCargo} ³He)` };
  }

  let gathered = 0;
  for (const b of moonBuildings) {
    if (b.owner !== transporter.owner || b.type !== 'he3_extractor' || b.status !== 'completed') {
      continue;
    }
    if (b.storedHe3 <= 0) continue;
    const take = Math.min(freeSpace - gathered, b.storedHe3);
    b.storedHe3 -= take;
    gathered += take;
    if (gathered >= freeSpace) break;
  }

  const rounded = Math.floor(gathered);
  if (rounded <= 0) {
    return { ok: false, loaded: 0, reason: 'Noch kein gespeichertes ³He in Mond-Extraktoren' };
  }

  transporter.orbital.he3Cargo += rounded;
  return {
    ok: true,
    loaded: rounded,
    reason: `${rounded} ³He in Orbital-Transporter geladen`
  };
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
 * sowie laufende Mond-Außenposten-Entfaltungen (max. 1 gleichzeitig pro Spieler).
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
    const moonSpeed = econ.planets.moon.speedMultiplier;

    b.storedHe3 = Math.min(180, b.storedHe3 + he3PerSec * dtSec * moonSpeed);
    b.catapultTimerSec += dtSec * moonSpeed;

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
    if (m.toPlanet === 'earth' && m.unit.orbital && m.unit.orbital.he3Cargo > 0) {
      he3Delivered = m.unit.orbital.he3Cargo;
      m.unit.orbital.he3Cargo = 0;
      deliverHe3ToEarth(economies[m.unit.owner], he3Delivered, earthBuildings, moonBuildings);
    }
    if (m.toPlanet === 'earth' && m.unit.orbital?.autoHe3Transport) {
      m.unit.orbital.autoHe3WaitSec = getEarthTurnaroundSec();
    }

    callbacks.onTransitArrived(m.unit, m.toPlanet, he3Delivered);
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
        moonPathfinder
      );
      unit.x = (target.tx + 4.5) * moonMap.tileSize;
      unit.y = (target.ty + 1.5) * moonMap.tileSize;
      callbacks.onEconomyDirty(unit.owner);
      callbacks.onMoonHqDeployed(outpost, unit);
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
}
