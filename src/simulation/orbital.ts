import { getBuildingDefinition, getUnitDefinition } from '../config';
import {
  createHqBuildZone,
  doZonesOverlap,
  isAABBInMapBounds,
  makeFootprintAABB
} from '../map/zones';
import type { AStarPathfinder } from '../pathfinding/astar';
import type {
  BuildingEntity,
  GameMapData,
  GridAABB,
  OrbitalTransitMission,
  OwnerId,
  PlanetId,
  PlayerEconomy,
  TileCoord,
  UnitEntity
} from '../types/game';
import { createDeployedMoonHq } from './buildings';
import { deliverHe3ToEarth, spendMetal } from './economy';

let nextMissionId = 1;

export interface OrbitalUpdateCallbacks {
  onTransitArrived: (unit: UnitEntity, toPlanet: PlanetId, he3Delivered: number) => void;
  onMoonHqDeployed: (hq: BuildingEntity, transporter: UnitEntity) => void;
  onHe3CatapultLaunched: (extractor: BuildingEntity, amount: number) => void;
  onEconomyDirty: (owner: OwnerId) => void;
}

export function loadMoonHqKitOntoTransporter(
  transporter: UnitEntity,
  economy: PlayerEconomy,
  earthBuildings: BuildingEntity[]
): { ok: boolean; reason: string } {
  if (transporter.type !== 'orbital_transporter' || !transporter.orbital) {
    return { ok: false, reason: 'Kein Orbital-Transporter' };
  }
  if (transporter.planet !== 'earth') {
    return { ok: false, reason: 'Mond-HQ-Bausatz kann nur auf der Erde geladen werden' };
  }
  if (transporter.orbital.hasMoonHqKit) {
    return { ok: false, reason: 'Mond-HQ-Bausatz ist bereits geladen' };
  }
  if (transporter.cargo.length > 0 || transporter.orbital.he3Cargo > 0) {
    return { ok: false, reason: 'Frachtraum erst entladen, bevor HQ-Bausatz geladen wird' };
  }
  const hasSpaceport = earthBuildings.some(
    (b) => b.owner === transporter.owner && b.type === 'spaceport' && b.status === 'completed'
  );
  if (!hasSpaceport) {
    return { ok: false, reason: 'Fertiger Raumhafen auf der Erde erforderlich' };
  }

  const def = getUnitDefinition('orbital_transporter');
  const kitCost = def.moonHqKitCost ?? 1000;
  if (!spendMetal(economy, kitCost)) {
    return { ok: false, reason: `Nicht genug Metall (${kitCost} M benötigt)` };
  }

  transporter.orbital.hasMoonHqKit = true;
  return { ok: true, reason: `Mond-HQ-Bausatz geladen (-${kitCost} M)` };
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
  missions: OrbitalTransitMission[]
): { ok: boolean; reason: string } {
  if (transporter.type !== 'orbital_transporter' || !transporter.orbital) {
    return { ok: false, reason: 'Nur Orbital-Transporter können den Planeten wechseln' };
  }
  if (transporter.orbital.deployingHqSec !== null) {
    return { ok: false, reason: 'Mond-HQ-Entfaltung läuft bereits' };
  }

  const idx = sourceUnits.findIndex((u) => u.id === transporter.id);
  if (idx < 0) return { ok: false, reason: 'Transporter nicht gefunden' };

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

export function validateMoonHqDeployTile(
  topLeft: TileCoord,
  moonMap: GameMapData,
  moonBuildings: BuildingEntity[]
): { valid: boolean; reason: string } {
  const footprint = makeFootprintAABB(topLeft, 3, 3);
  if (!isAABBInMapBounds(footprint, moonMap.cols, moonMap.rows)) {
    return { valid: false, reason: 'Außerhalb der Mondkarte' };
  }

  const zone = createHqBuildZone('check', 'player', topLeft.tx + 1, topLeft.ty + 1);
  if (!isAABBInMapBounds(zone.bounds, moonMap.cols, moonMap.rows)) {
    return { valid: false, reason: '41×41 Mond-HQ-Bauzone ragt über den Kartenrand' };
  }

  for (const existing of moonMap.zones) {
    if (doZonesOverlap(zone.bounds, existing.bounds)) {
      return { valid: false, reason: '41×41 Mond-HQ-Zone überschneidet bestehende Bauzone' };
    }
  }

  for (let ty = footprint.minY; ty <= footprint.maxY; ty++) {
    for (let tx = footprint.minX; tx <= footprint.maxX; tx++) {
      const idx = ty * moonMap.cols + tx;
      if (moonMap.mountainLevel[idx] > 0 || moonMap.blocked[idx] !== 0) {
        return { valid: false, reason: 'Landefläche durch Kraterwall oder Gebäude blockiert' };
      }
    }
  }

  for (const b of moonBuildings) {
    if (doZonesOverlap(footprint, b.footprint)) {
      return { valid: false, reason: 'Überschneidung mit bestehendem Mondgebäude' };
    }
  }

  for (const vein of moonMap.he3Veins) {
    const veinBox: GridAABB = {
      minX: vein.topLeft.tx,
      maxX: vein.topLeft.tx + 1,
      minY: vein.topLeft.ty,
      maxY: vein.topLeft.ty + 1
    };
    if (doZonesOverlap(footprint, veinBox)) {
      return { valid: false, reason: 'Mond-HQ nicht direkt auf einer ³He-Ader entfalten' };
    }
  }

  return { valid: true, reason: 'Gültiger Landeplatz für Mond-HQ' };
}

export function startMoonHqDeployment(
  transporter: UnitEntity,
  moonMap: GameMapData,
  moonBuildings: BuildingEntity[]
): { ok: boolean; reason: string } {
  if (transporter.type !== 'orbital_transporter' || !transporter.orbital) {
    return { ok: false, reason: 'Kein Orbital-Transporter' };
  }
  if (transporter.planet !== 'moon') {
    return { ok: false, reason: 'Mond-HQ kann nur auf dem Mond entfaltet werden' };
  }
  if (!transporter.orbital.hasMoonHqKit) {
    return { ok: false, reason: 'Kein Mond-HQ-Bausatz geladen' };
  }
  if (transporter.orbital.deployingHqSec !== null) {
    return { ok: false, reason: 'Entfaltung läuft bereits' };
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

  const deploySec = getUnitDefinition('orbital_transporter').moonHqDeploySec ?? 10;
  transporter.path = [];
  transporter.x = (chosen.tx + 1.5) * moonMap.tileSize;
  transporter.y = (chosen.ty + 1.5) * moonMap.tileSize;
  transporter.orbital.deployingHqSec = deploySec;
  transporter.orbital.deployTargetTopLeft = chosen;

  return { ok: true, reason: `Mond-HQ wird entfaltet (${deploySec}s)...` };
}

/**
 * Aktualisiert ³He-Extraktoren & Frachtkatapulte auf dem Mond, aktive Orbital-Transits
 * sowie laufende Mond-HQ-Entfaltungen.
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
  // 1. Mond ³He-Extraktoren (+2.0 ³He/s & automatisches Katapult alle 30s -> 60 ³He zur Erde)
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

  // 2. Laufende Orbital-Transits (15s Erde <-> Mond)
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

    callbacks.onTransitArrived(m.unit, m.toPlanet, he3Delivered);
  }

  // 3. Laufende Mond-HQ-Entfaltungen (10s, Transporter bleibt nutzbar!)
  for (const unit of moonUnits) {
    if (!unit.orbital || unit.orbital.deployingHqSec === null || !unit.orbital.deployTargetTopLeft) {
      continue;
    }
    unit.orbital.deployingHqSec -= dtSec;
    if (unit.orbital.deployingHqSec > 0) continue;

    const target = unit.orbital.deployTargetTopLeft;
    unit.orbital.deployingHqSec = null;
    unit.orbital.deployTargetTopLeft = null;

    const check = validateMoonHqDeployTile(target, moonMap, moonBuildings);
    if (check.valid) {
      unit.orbital.hasMoonHqKit = false;
      const hq = createDeployedMoonHq(
        unit.owner,
        target,
        moonMap,
        moonBuildings,
        moonUnits,
        moonPathfinder
      );
      // Transporter schwebt leicht neben dem entfalteten HQ und bleibt weiter nutzbar!
      unit.x = (target.tx + 4.5) * moonMap.tileSize;
      unit.y = (target.ty + 1.5) * moonMap.tileSize;
      callbacks.onEconomyDirty(unit.owner);
      callbacks.onMoonHqDeployed(hq, unit);
    }
  }
}

function pickOrbitalLandingPoint(
  owner: OwnerId,
  map: GameMapData,
  buildings: BuildingEntity[]
): { x: number; y: number } {
  const ts = map.tileSize;
  const anchor =
    buildings.find((b) => b.owner === owner && b.type === 'spaceport' && b.status === 'completed') ??
    buildings.find((b) => b.owner === owner && b.type === 'hq' && b.status === 'completed');

  if (anchor) {
    return {
      x: (anchor.footprint.maxX + 2.5) * ts,
      y: (anchor.footprint.minY + 1.5) * ts
    };
  }

  // Standard-Landeplateau auf dem Mond (nahe punktsymmetrischen ³He-Adern)
  if (owner === 'player') {
    return { x: 30.5 * ts, y: 119.5 * ts };
  }
  return { x: 169.5 * ts, y: 30.5 * ts };
}
