import {
  BUILDING_DISPLAY_NAMES,
  BUILDINGS_CONFIG,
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
import { issueManualAttackOrder } from '../simulation/combat';
import { isBuildingVisibleTo } from '../simulation/fogOfWar';
import { removeUnitsFromMoveGroups } from '../simulation/groupMovement';
import { getRevealedEnemyMoonOwners, type PlanetWorldState } from '../simulation/matchState';
import {
  launchOrbitalMission,
  loadMoonHqKitOntoTransporter,
  startMoonHqDeployment
} from '../simulation/orbital';
import { isUnitVisibleAndDetectedTo } from '../simulation/stealth';
import { areEnemies, getTeamOfOwner } from '../simulation/teams';
import {
  issueBoardOrder,
  issueUnloadAtOrder,
  loadNearbyUnitsIntoTransport,
  unloadTransportNow
} from '../simulation/transport';
import { issueMoveOrder } from '../simulation/units';
import type {
  MatchMode,
  OrbitalTransitMission,
  OwnerId,
  PlanetId,
  PlayerEconomy
} from '../types/game';
import {
  handleActivateReactorOverclockIntent,
  handleBuildWallChainIntent,
  handleBuyBuildingExtensionIntent,
  handleLoadMetalOrbitalIntent,
  handleSendHe3Intent,
  handleSendTeamSupplyIntent,
  handleSwitchTurretModeIntent,
  handleToggleAutoHe3Intent,
  handleUnloadMetalOrbitalIntent,
  handleUpgradeBuildingIntent
} from './intentExtendedHandlers';
import {
  handleBuyTechUpgradeIntent,
  handleFireBaseArtilleryIntent,
  handleSwitchBuildingWeaponModeIntent,
  handleSwitchUnitWeaponModeIntent,
  handleToggleRepairBuildingIntent,
  handleToggleStealthIntent
} from './intentV3cHandlers';

const MAX_INTENT_UNIT_IDS = 120;

export interface IntentExecutionHost {
  matchMode: MatchMode;
  activeSlots: OwnerId[];
  planets: Record<PlanetId, PlanetWorldState>;
  economies: Record<OwnerId, PlayerEconomy>;
  orbitalMissions: OrbitalTransitMission[];
  notifyOwner: (owner: OwnerId, message: string, variant?: 'info' | 'danger') => void;
  refreshAllFog: () => void;
  syncEconomy: (owner: OwnerId) => void;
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

  switch (intent.type) {
    case 'MOVE': {
      if (!isFiniteVec(intent.target)) return { ok: false, reason: 'Ungültige Zielkoordinaten' };
      const owned = selectOwnedControllableUnits(world, owner, intent.unitIds);
      if (owned.length === 0) return { ok: false, reason: 'Keine eigenen Einheiten gewählt' };
      const res = issueMoveOrder(owned, intent.target, world.map, world.pathfinder, false, world.units);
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
          (u) => u.id === intent.targetUnitId && areEnemies(owner, u.owner) && u.hp > 0
        );
        if (!target) return { ok: false, reason: 'Ziel-Einheit nicht mehr vorhanden' };
        if (!isUnitVisibleAndDetectedTo(target, world.fog[owner], world.map)) {
          return { ok: false, reason: 'Ziel ist verborgen oder getarnt' };
        }
        const res = issueManualAttackOrder(owned, { kind: 'unit', unit: target }, world.units);
        return res.acceptedCount > 0
          ? { ok: true }
          : { ok: false, reason: 'Ausgewählte Einheiten können dieses Ziel nicht bekämpfen' };
      }

      if (intent.targetBuildingId !== undefined) {
        const target = world.buildings.find(
          (b) => b.id === intent.targetBuildingId && areEnemies(owner, b.owner) && b.hp > 0
        );
        if (!target) return { ok: false, reason: 'Ziel-Gebäude nicht mehr vorhanden' };
        const revealedMoonOwners = getRevealedEnemyMoonOwners(
          getTeamOfOwner(owner),
          host.matchMode,
          host.planets.earth.buildings,
          host.activeSlots
        );
        if (!isBuildingVisibleTo(target, world.fog[owner], world.map, revealedMoonOwners)) {
          return { ok: false, reason: 'Ziel-Gebäude liegt im Nebel des Krieges' };
        }
        const res = issueManualAttackOrder(owned, { kind: 'building', building: target }, world.units);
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
      const otherWorld = planet === 'earth' ? host.planets.moon : host.planets.earth;
      const res = placeBuilding(
        owner,
        intent.buildingType,
        intent.topLeft,
        world.map,
        world.buildings,
        world.units,
        economy,
        otherWorld.buildings
      );
      if (!res.building) return { ok: false, reason: res.reason };
      host.notifyOwner(owner, `Bau gestartet: ${BUILDING_DISPLAY_NAMES[intent.buildingType]}`, 'info');
      if (intent.buildingType === 'base_artillery') {
        const pTag = planet === 'earth' ? 'Erde' : 'Mond';
        for (const slot of host.activeSlots) {
          if (areEnemies(slot, owner)) {
            host.notifyOwner(
              slot,
              `Warnung: Gegner errichtet Basis-Artillerie (${pTag})!`,
              'danger'
            );
          }
        }
      }
      host.refreshAllFog();
      return { ok: true };
    }

    case 'BUILD_WALL_CHAIN':
      return handleBuildWallChainIntent(host, owner, planet, economy, intent);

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
      host.notifyOwner(owner, 'Produktion abgebrochen (100 % Fe erstattet)', 'info');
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
          ? 'Abriss gestartet (3 s zum Abbrechen · +50 % Fe)'
          : 'Gebäude-Abriss abgebrochen',
        'info'
      );
      return { ok: true };
    }

    case 'TOGGLE_REPAIR_BUILDING':
      return handleToggleRepairBuildingIntent(host, owner, planet, economy, intent, nowMs);

    case 'UPGRADE_BUILDING':
      return handleUpgradeBuildingIntent(host, owner, planet, economy, intent);

    case 'BUY_BUILDING_EXTENSION':
      return handleBuyBuildingExtensionIntent(host, owner, planet, economy, intent);

    case 'ACTIVATE_REACTOR_OVERCLOCK':
      return handleActivateReactorOverclockIntent(host, owner, planet, economy, intent);

    case 'SWITCH_TURRET_MODE':
      return handleSwitchTurretModeIntent(host, owner, planet, intent);

    case 'SWITCH_BUILDING_WEAPON_MODE':
      return handleSwitchBuildingWeaponModeIntent(host, owner, planet, economy, intent);

    case 'SWITCH_UNIT_WEAPON_MODE':
      return handleSwitchUnitWeaponModeIntent(host, owner, planet, economy, intent);

    case 'TOGGLE_STEALTH':
      return handleToggleStealthIntent(host, owner, planet, economy, intent);

    case 'BUY_TECH_UPGRADE':
      return handleBuyTechUpgradeIntent(host, owner, planet, economy, intent);

    case 'TOGGLE_RESPAWN': {
      const b = world.buildings.find(
        (item) => item.id === intent.buildingId && item.owner === owner && item.type === 'metal_refinery'
      );
      if (!b) return { ok: false, reason: 'Raffinerie nicht gefunden' };
      b.autoRespawnEnabled = !b.autoRespawnEnabled;
      host.notifyOwner(
        owner,
        b.autoRespawnEnabled
          ? 'Sammler Auto-Respawn aktiviert (100 Fe)'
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
      const res = issueBoardOrder(owned, transport, world.map, world.pathfinder, economy);
      if (res.boardingCount <= 0) {
        return { ok: false, reason: res.rejectionReason ?? 'Einheiten passen nicht in diesen Transporter' };
      }
      removeUnitsFromMoveGroups(owned, world.units);
      host.notifyOwner(owner, `${res.boardingCount} Einheit(en) steigen ein`, 'info');
      if (res.rejectedCount > 0 && res.rejectionReason) {
        host.notifyOwner(owner, res.rejectionReason, 'danger');
      }
      return { ok: true };
    }

    case 'LOAD_TRANSPORT': {
      const transport = world.units.find((u) => u.id === intent.transportId && u.owner === owner);
      if (!transport) return { ok: false, reason: 'Transporter nicht gefunden' };
      const res = loadNearbyUnitsIntoTransport(
        transport,
        world.units,
        world.map,
        world.pathfinder,
        economy
      );
      if (res.boardingCount <= 0) {
        return { ok: false, reason: res.blockedReason ?? 'Keine passenden Bodentruppen in Nähe (≤ 7 F)' };
      }
      host.notifyOwner(owner, `${res.boardingCount} nahe Einheit(en) steigen ein`, 'info');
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

    case 'LOAD_METAL_ORBITAL':
      return handleLoadMetalOrbitalIntent(host, owner, economy, intent);

    case 'UNLOAD_METAL_ORBITAL':
      return handleUnloadMetalOrbitalIntent(host, owner, economy, intent);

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

    case 'TOGGLE_AUTO_HE3':
      return handleToggleAutoHe3Intent(host, owner, planet, intent);

    case 'SEND_HE3':
      return handleSendHe3Intent(host, owner, economy, intent, nowMs);

    case 'SEND_TEAM_SUPPLY':
      return handleSendTeamSupplyIntent(host, owner, planet, intent);

    case 'FIRE_BASE_ARTILLERY':
      return handleFireBaseArtilleryIntent(host, owner, planet, intent);

    default:
      return { ok: false, reason: 'Unbekanntes Kommando' };
  }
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
