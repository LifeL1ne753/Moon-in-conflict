import {
  BUILDING_DISPLAY_NAMES,
  BUILDINGS_CONFIG,
  getBuildingDefinition,
  getProducibleUnitsForBuilding,
  getUnitDefinition,
  type BuildingTypeId,
  type UnitTypeId
} from '../config';
import type { PlayerIntent } from '../network/protocol';
import {
  cancelQueuedUnit,
  enqueueUnitProduction,
  placeBuilding,
  startOrCancelSellBuilding
} from '../simulation/buildings';
import { getBuildingCenterPx, issueManualAttackOrder } from '../simulation/combat';
import { deliverHe3ToEarth } from '../simulation/economy';
import { isBuildingVisibleTo, isUnitVisibleTo } from '../simulation/fogOfWar';
import { hasNoEarthHq, type PlanetWorldState } from '../simulation/matchState';
import {
  launchOrbitalMission,
  loadHe3FromMoonExtractors,
  loadMoonHqKitOntoTransporter,
  startMoonHqDeployment
} from '../simulation/orbital';
import {
  issueBoardOrder,
  issueUnloadAtOrder,
  loadNearbyUnitsIntoTransport,
  unloadTransportNow
} from '../simulation/transport';
import { issueMoveOrder } from '../simulation/units';
import type {
  OrbitalTransitMission,
  OwnerId,
  PlanetId,
  PlayerEconomy
} from '../types/game';

const MAX_INTENT_UNIT_IDS = 120;

export interface IntentExecutionHost {
  planets: Record<PlanetId, PlanetWorldState>;
  economies: Record<OwnerId, PlayerEconomy>;
  orbitalMissions: OrbitalTransitMission[];
  notifyOwner: (owner: OwnerId, message: string, variant?: 'info' | 'danger') => void;
  refreshAllFog: () => void;
}

export interface IntentValidationOutcome {
  ok: boolean;
  reason?: string;
}

/**
 * Validiert und führt ein strukturiertes Spieler-Intent-Kommando autoritativ auf dem Server aus.
 */
export function executeAuthoritativeIntent(
  host: IntentExecutionHost,
  owner: OwnerId,
  planet: PlanetId,
  intent: PlayerIntent,
  nowMs: number
): IntentValidationOutcome {
  const world = host.planets[planet];
  const economy = host.economies[owner];
  const enemy: OwnerId = owner === 'player' ? 'opponent' : 'player';

  switch (intent.type) {
    case 'MOVE': {
      if (!isFiniteVec(intent.target)) return { ok: false, reason: 'Ungültige Zielkoordinaten' };
      const owned = selectOwnedControllableUnits(world, owner, intent.unitIds);
      if (owned.length === 0) return { ok: false, reason: 'Keine eigenen Einheiten gewählt' };
      const res = issueMoveOrder(owned, intent.target, world.map, world.pathfinder);
      if (res.blockedGroundCount > 0 && res.movedCount === 0) {
        return { ok: false, reason: 'Blockiertes Feld (Berg / Gebäude)' };
      }
      return { ok: true };
    }

    case 'ATTACK': {
      const owned = selectOwnedControllableUnits(world, owner, intent.unitIds);
      if (owned.length === 0) return { ok: false, reason: 'Keine eigenen Einheiten gewählt' };

      if (intent.targetUnitId !== undefined) {
        const target = world.units.find(
          (u) => u.id === intent.targetUnitId && u.owner === enemy && u.hp > 0
        );
        if (!target) return { ok: false, reason: 'Ziel-Einheit nicht mehr vorhanden' };
        if (!isUnitVisibleTo(target, world.fog[owner], world.map)) {
          return { ok: false, reason: 'Ziel liegt im Nebel des Krieges' };
        }
        const res = issueManualAttackOrder(owned, { kind: 'unit', unit: target });
        return res.acceptedCount > 0
          ? { ok: true }
          : { ok: false, reason: 'Ausgewählte Einheiten können dieses Ziel nicht bekämpfen' };
      }

      if (intent.targetBuildingId !== undefined) {
        const target = world.buildings.find(
          (b) => b.id === intent.targetBuildingId && b.owner === enemy && b.hp > 0
        );
        if (!target) return { ok: false, reason: 'Ziel-Gebäude nicht mehr vorhanden' };
        const revealMoonHq = hasNoEarthHq(enemy, host.planets.earth.buildings);
        if (!isBuildingVisibleTo(target, world.fog[owner], world.map, revealMoonHq)) {
          return { ok: false, reason: 'Ziel-Gebäude liegt im Nebel des Krieges' };
        }
        const res = issueManualAttackOrder(owned, { kind: 'building', building: target });
        return res.acceptedCount > 0
          ? { ok: true }
          : { ok: false, reason: 'Ausgewählte Einheiten können keine Gebäude angreifen' };
      }

      return { ok: false, reason: 'Kein gültiges Angriffsziel angegeben' };
    }

    case 'BUILD': {
      if (!isValidBuildingType(intent.buildingType)) {
        return { ok: false, reason: 'Unbekannter Gebäudetyp' };
      }
      if (!Number.isInteger(intent.topLeft?.tx) || !Number.isInteger(intent.topLeft?.ty)) {
        return { ok: false, reason: 'Ungültige Bau-Koordinaten' };
      }
      const res = placeBuilding(
        owner,
        intent.buildingType,
        intent.topLeft,
        world.map,
        world.buildings,
        world.units,
        economy
      );
      if (!res.building) return { ok: false, reason: res.reason };
      host.notifyOwner(owner, `Bau gestartet: ${BUILDING_DISPLAY_NAMES[intent.buildingType]}`, 'info');
      host.refreshAllFog();
      return { ok: true };
    }

    case 'PRODUCE': {
      const b = world.buildings.find((item) => item.id === intent.buildingId && item.owner === owner);
      if (!b) return { ok: false, reason: 'Gebäude nicht gefunden' };
      const res = enqueueUnitProduction(b, intent.unitType as UnitTypeId, economy);
      return res.ok ? { ok: true } : { ok: false, reason: res.reason };
    }

    case 'CANCEL_PRODUCTION': {
      const b = world.buildings.find((item) => item.id === intent.buildingId && item.owner === owner);
      if (!b || !Number.isInteger(intent.queueIndex)) {
        return { ok: false, reason: 'Warteschlangen-Eintrag nicht gefunden' };
      }
      if (!cancelQueuedUnit(b, intent.queueIndex, economy)) {
        return { ok: false, reason: 'Abbruch nicht möglich' };
      }
      host.notifyOwner(owner, 'Produktion abgebrochen (100 % Metall erstattet)', 'info');
      return { ok: true };
    }

    case 'SELL_BUILDING': {
      const b = world.buildings.find((item) => item.id === intent.buildingId && item.owner === owner);
      if (!b) return { ok: false, reason: 'Gebäude nicht gefunden' };
      const state = startOrCancelSellBuilding(b);
      if (state === 'blocked') return { ok: false, reason: 'Dieses Gebäude kann nicht abgerissen werden' };
      host.notifyOwner(
        owner,
        state === 'started'
          ? 'Abriss gestartet (3 s zum Abbrechen · +50 % Metall)'
          : 'Gebäude-Abriss abgebrochen',
        'info'
      );
      return { ok: true };
    }

    case 'TOGGLE_RESPAWN': {
      const b = world.buildings.find(
        (item) => item.id === intent.buildingId && item.owner === owner && item.type === 'metal_refinery'
      );
      if (!b) return { ok: false, reason: 'Raffinerie nicht gefunden' };
      b.autoRespawnEnabled = !b.autoRespawnEnabled;
      host.notifyOwner(
        owner,
        b.autoRespawnEnabled
          ? 'Sammler Auto-Respawn aktiviert (100 Metall)'
          : 'Sammler Auto-Respawn pausiert',
        'info'
      );
      return { ok: true };
    }

    case 'SET_RALLY_POINT': {
      if (!isFiniteVec(intent.target)) return { ok: false, reason: 'Ungültige Zielkoordinaten' };
      const b = world.buildings.find(
        (item) => item.id === intent.buildingId && item.owner === owner && item.status === 'completed'
      );
      if (!b || getProducibleUnitsForBuilding(b.type).length === 0) {
        return { ok: false, reason: 'Kein fertiges Produktionsgebäude' };
      }
      const tile = world.pathfinder.worldToTile(intent.target.x, intent.target.y);
      if (
        b.type !== 'airfield' &&
        b.type !== 'spaceport' &&
        !world.pathfinder.isTilePassable(tile.tx, tile.ty, owner)
      ) {
        return { ok: false, reason: 'Sammelpunkt blockiert (Berg / Gebäude)' };
      }
      b.rallyPoint = { x: intent.target.x, y: intent.target.y };
      host.notifyOwner(owner, `Sammelpunkt für ${BUILDING_DISPLAY_NAMES[b.type]} gesetzt`, 'info');
      return { ok: true };
    }

    case 'BOARD_TRANSPORT': {
      const transport = world.units.find((u) => u.id === intent.transportId && u.owner === owner);
      if (!transport) return { ok: false, reason: 'Transporter nicht gefunden' };
      const owned = selectOwnedControllableUnits(world, owner, intent.unitIds).filter(
        (u) => u.id !== transport.id
      );
      if (owned.length === 0) return { ok: false, reason: 'Keine passenden Einheiten gewählt' };
      const res = issueBoardOrder(owned, transport, world.map, world.pathfinder);
      if (res.boardingCount <= 0) {
        return { ok: false, reason: 'Einheiten passen nicht in diesen Transporter' };
      }
      host.notifyOwner(owner, `${res.boardingCount} Einheit(en) steigen ein`, 'info');
      return { ok: true };
    }

    case 'LOAD_TRANSPORT': {
      const transport = world.units.find((u) => u.id === intent.transportId && u.owner === owner);
      if (!transport) return { ok: false, reason: 'Transporter nicht gefunden' };
      const count = loadNearbyUnitsIntoTransport(transport, world.units, world.map, world.pathfinder);
      if (count <= 0) {
        return { ok: false, reason: 'Keine passenden Bodentruppen in Nähe (≤ 7 F)' };
      }
      host.notifyOwner(owner, `${count} nahe Einheit(en) steigen ein`, 'info');
      return { ok: true };
    }

    case 'UNLOAD_TRANSPORT': {
      const transport = world.units.find((u) => u.id === intent.transportId && u.owner === owner);
      if (!transport || transport.cargo.length === 0) {
        return { ok: false, reason: 'Keine Fracht zum Ausladen' };
      }
      if (intent.destination) {
        if (!isFiniteVec(intent.destination)) return { ok: false, reason: 'Ungültiges Landefeld' };
        const ok = issueUnloadAtOrder(transport, intent.destination, world.map, world.pathfinder);
        if (!ok) return { ok: false, reason: 'Landefeld blockiert – begehbares Gelände wählen' };
        host.notifyOwner(owner, 'Transporter fliegt zum Landefeld und lädt aus', 'info');
        return { ok: true };
      }
      const res = unloadTransportNow(transport, world.units, world.map, world.pathfinder);
      if (res.unloadedCount > 0) {
        host.notifyOwner(owner, `${res.unloadedCount} Einheit(en) ausgeladen`, 'info');
        return { ok: true };
      }
      return { ok: false, reason: 'Über Gebirge – begehbares Feld zum Ausladen wählen' };
    }

    case 'LOAD_MOON_HQ_KIT': {
      const t = host.planets.earth.units.find((u) => u.id === intent.transportId && u.owner === owner);
      if (!t) return { ok: false, reason: 'Orbital-Transporter nicht auf der Erde gefunden' };
      const res = loadMoonHqKitOntoTransporter(
        t,
        economy,
        host.planets.earth.buildings,
        host.planets.moon.buildings,
        host.planets.moon.units
      );
      if (res.ok) host.notifyOwner(owner, res.reason, 'info');
      return res.ok ? { ok: true } : { ok: false, reason: res.reason };
    }

    case 'DEPLOY_MOON_HQ': {
      const t = host.planets.moon.units.find((u) => u.id === intent.transportId && u.owner === owner);
      if (!t) return { ok: false, reason: 'Orbital-Transporter nicht auf dem Mond gefunden' };
      const res = startMoonHqDeployment(
        t,
        host.planets.moon.map,
        host.planets.moon.buildings,
        host.planets.moon.units
      );
      if (res.ok) host.notifyOwner(owner, res.reason, 'info');
      return res.ok ? { ok: true } : { ok: false, reason: res.reason };
    }

    case 'LAUNCH_ORBITAL': {
      const t = world.units.find((u) => u.id === intent.transportId && u.owner === owner);
      if (!t) return { ok: false, reason: 'Orbital-Transporter nicht gefunden' };
      const res = launchOrbitalMission(t, world.units, host.orbitalMissions);
      if (res.ok) host.notifyOwner(owner, res.reason, 'info');
      return res.ok ? { ok: true } : { ok: false, reason: res.reason };
    }

    case 'SEND_HE3':
      return handleSendHe3Intent(host, owner, economy, intent, nowMs);

    default:
      return { ok: false, reason: 'Unbekanntes Kommando' };
  }
}

function handleSendHe3Intent(
  host: IntentExecutionHost,
  owner: OwnerId,
  economy: PlayerEconomy,
  intent: Extract<PlayerIntent, { type: 'SEND_HE3' }>,
  nowMs: number
): IntentValidationOutcome {
  if (intent.transportId !== undefined) {
    const t = host.planets.moon.units.find((u) => u.id === intent.transportId && u.owner === owner);
    if (!t) return { ok: false, reason: 'Orbital-Transporter nicht auf dem Mond gefunden' };
    const res = loadHe3FromMoonExtractors(t, host.planets.moon.buildings);
    if (res.ok) host.notifyOwner(owner, res.reason, 'info');
    return res.ok ? { ok: true } : { ok: false, reason: res.reason };
  }
  if (intent.buildingId !== undefined) {
    const ext = host.planets.moon.buildings.find(
      (b) =>
        b.id === intent.buildingId &&
        b.owner === owner &&
        b.type === 'he3_extractor' &&
        b.status === 'completed'
    );
    if (!ext) return { ok: false, reason: '³He-Extraktor nicht gefunden' };
    const payload = getBuildingDefinition('he3_extractor').catapultPayload ?? 60;
    if (ext.storedHe3 < payload) {
      return { ok: false, reason: `Mindestens ${payload} ³He für Katapult-Start nötig` };
    }
    const amount = Math.round(Math.min(payload, ext.storedHe3));
    ext.storedHe3 -= amount;
    ext.catapultTimerSec = 0;
    deliverHe3ToEarth(economy, amount, host.planets.earth.buildings, host.planets.moon.buildings);
    const c = getBuildingCenterPx(ext, host.planets.moon.map.tileSize);
    host.planets.moon.floatingTexts.push({
      x: c.x,
      y: ext.footprint.minY * host.planets.moon.map.tileSize - 8,
      text: `+${amount} ³He → Erde`,
      color: '#67E8F9',
      createdAt: nowMs,
      durationMs: 1800,
      owner
    });
    host.notifyOwner(owner, `³He-Frachtkapsel gestartet (+${amount} ³He)`, 'info');
    return { ok: true };
  }
  return { ok: false, reason: 'Kein ³He-Transporter oder Extraktor angegeben' };
}

function selectOwnedControllableUnits(world: PlanetWorldState, owner: OwnerId, unitIds: number[]) {
  if (!Array.isArray(unitIds) || unitIds.length === 0) return [];
  const idSet = new Set(unitIds.slice(0, MAX_INTENT_UNIT_IDS));
  return world.units.filter(
    (u) => u.owner === owner && u.hp > 0 && idSet.has(u.id) && getUnitDefinition(u.type).controllable
  );
}

function isFiniteVec(v: { x: number; y: number } | undefined): boolean {
  return !!v && Number.isFinite(v.x) && Number.isFinite(v.y);
}

function isValidBuildingType(type: string): type is BuildingTypeId {
  return Object.prototype.hasOwnProperty.call(BUILDINGS_CONFIG.buildings, type);
}
