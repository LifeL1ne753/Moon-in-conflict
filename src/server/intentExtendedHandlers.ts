import { getBuildingDefinition } from '../config';
import type { PlayerIntent } from '../network/protocol';
import {
  ALL_BUILDING_EXTENSION_IDS,
  purchaseBuildingExtension,
  startBuildingUpgrade
} from '../simulation/buildingUpgrades';
import { getBuildingCenterPx } from '../simulation/combat';
import { deliverHe3ToEarth, syncMoonHe3Stock } from '../simulation/economy';
import {
  loadHe3FromMoonExtractors,
  loadMetalOntoOrbitalTransporter,
  toggleAutoHe3Transport,
  unloadMetalFromOrbitalTransporter
} from '../simulation/orbital';
import {
  activateReactorOverclock,
  startTurretModeSwitch
} from '../simulation/reactorAndTurretMechanics';
import { areAllies, isValidOwnerId } from '../simulation/teams';
import { dispatchTeamSupply, formatSupplyCargoLabel } from '../simulation/teamSupply';
import { placeWallChain } from '../simulation/wallChainPlacement';
import type { OwnerId, PlanetId, PlayerEconomy } from '../types/game';
import type { IntentExecutionHost, IntentValidationOutcome } from './intentHandlers';

/**
 * Autoritative Server-Ausführung für L-Winkel-Mauerbau (`BUILD_WALL_CHAIN`),
 * Auto-³He-Transport (`TOGGLE_AUTO_HE3`) und ³He-Verladung/Katapult (`SEND_HE3`).
 */
export function handleBuildWallChainIntent(
  host: IntentExecutionHost,
  owner: OwnerId,
  planet: PlanetId,
  economy: PlayerEconomy,
  intent: Extract<PlayerIntent, { type: 'BUILD_WALL_CHAIN' }>
): IntentValidationOutcome {
  if (
    !Number.isInteger(intent.start?.tx) ||
    !Number.isInteger(intent.start?.ty) ||
    !Number.isInteger(intent.end?.tx) ||
    !Number.isInteger(intent.end?.ty)
  ) {
    return { ok: false, reason: 'Ungültige Mauer-Koordinaten' };
  }
  if (intent.bendMode !== 'hv' && intent.bendMode !== 'vh') {
    return { ok: false, reason: 'Ungültige Mauer-Knickrichtung' };
  }

  const world = host.planets[planet];
  const res = placeWallChain(
    owner,
    intent.start,
    intent.end,
    intent.bendMode,
    world.map,
    world.buildings,
    world.units,
    economy
  );
  if (res.placed.length === 0) {
    return { ok: false, reason: res.reason };
  }
  host.notifyOwner(owner, res.reason, 'info');
  host.refreshAllFog();
  return { ok: true };
}

export function handleToggleAutoHe3Intent(
  host: IntentExecutionHost,
  owner: OwnerId,
  planet: PlanetId,
  intent: Extract<PlayerIntent, { type: 'TOGGLE_AUTO_HE3' }>
): IntentValidationOutcome {
  const world = host.planets[planet];
  const t = world.units.find((u) => u.id === intent.transportId && u.owner === owner);
  if (!t) return { ok: false, reason: 'Orbital-Transporter nicht gefunden' };
  const res = toggleAutoHe3Transport(t);
  if (res.ok) host.notifyOwner(owner, res.reason, 'info');
  return res.ok ? { ok: true } : { ok: false, reason: res.reason };
}

export function handleLoadMetalOrbitalIntent(
  host: IntentExecutionHost,
  owner: OwnerId,
  economy: PlayerEconomy,
  intent: Extract<PlayerIntent, { type: 'LOAD_METAL_ORBITAL' }>
): IntentValidationOutcome {
  const t = host.planets.earth.units.find((u) => u.id === intent.transportId && u.owner === owner);
  if (!t) return { ok: false, reason: 'Orbital-Transporter nicht auf der Erde gefunden' };
  const res = loadMetalOntoOrbitalTransporter(t, economy);
  if (res.ok) host.notifyOwner(owner, res.reason, 'info');
  return res.ok ? { ok: true } : { ok: false, reason: res.reason };
}

export function handleUnloadMetalOrbitalIntent(
  host: IntentExecutionHost,
  owner: OwnerId,
  economy: PlayerEconomy,
  intent: Extract<PlayerIntent, { type: 'UNLOAD_METAL_ORBITAL' }>
): IntentValidationOutcome {
  const t = host.planets.earth.units.find((u) => u.id === intent.transportId && u.owner === owner);
  if (!t) {
    return {
      ok: false,
      reason: 'Fe kann nur entladen werden, solange der Transporter auf der Erde gelandet ist'
    };
  }
  const res = unloadMetalFromOrbitalTransporter(t, economy);
  if (res.ok) host.notifyOwner(owner, res.reason, 'info');
  return res.ok ? { ok: true } : { ok: false, reason: res.reason };
}

export function handleSendHe3Intent(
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
    if (res.ok) {
      syncMoonHe3Stock(economy, host.planets.moon.buildings);
      host.notifyOwner(owner, res.reason, 'info');
    }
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

export function handleSendTeamSupplyIntent(
  host: IntentExecutionHost,
  owner: OwnerId,
  planet: PlanetId,
  intent: Extract<PlayerIntent, { type: 'SEND_TEAM_SUPPLY' }>
): IntentValidationOutcome {
  if (!isValidOwnerId(intent.targetPlayerId)) {
    return { ok: false, reason: 'Ungültiger Empfänger angegeben' };
  }
  if (intent.targetPlayerId === owner) {
    return { ok: false, reason: 'Ressourcen können nicht an dich selbst gesendet werden' };
  }
  if (!areAllies(owner, intent.targetPlayerId) || !host.activeSlots.includes(intent.targetPlayerId)) {
    return { ok: false, reason: 'Ausgewählter Empfänger ist kein gültiger Teamkollege' };
  }

  const res = dispatchTeamSupply(
    owner,
    intent.targetPlayerId,
    planet,
    intent.cargoKind,
    intent.amount,
    host.matchMode,
    host.planets.earth,
    host.planets.moon,
    host.economies,
    host.activeSlots
  );
  if (!res.ok) {
    return { ok: false, reason: res.reason };
  }
  host.notifyOwner(owner, res.reason, 'info');
  const recipient = res.unit?.supply?.recipientOwner ?? intent.targetPlayerId;
  const label = formatSupplyCargoLabel(intent.cargoKind, res.unit?.supply?.amount ?? intent.amount);
  const pTag = planet === 'earth' ? 'Erde' : 'Mond';
  host.notifyOwner(
    recipient,
    `Verbündeter Versorgungstransporter gestartet (${label} · ${pTag})`,
    'info'
  );
  host.refreshAllFog();
  return { ok: true };
}

export function handleUpgradeBuildingIntent(
  host: IntentExecutionHost,
  owner: OwnerId,
  planet: PlanetId,
  economy: PlayerEconomy,
  intent: Extract<PlayerIntent, { type: 'UPGRADE_BUILDING' }>
): IntentValidationOutcome {
  if (!Number.isInteger(intent.buildingId)) {
    return { ok: false, reason: 'Ungültige Gebäude-ID' };
  }
  const world = host.planets[planet];
  const building = world.buildings.find((b) => b.id === intent.buildingId && b.owner === owner);
  if (!building) return { ok: false, reason: 'Gebäude nicht gefunden' };

  const res = startBuildingUpgrade(
    building,
    economy,
    host.planets.earth.buildings,
    host.planets.moon.buildings
  );
  if (!res.ok) return { ok: false, reason: res.reason };
  host.syncEconomy(owner);
  host.notifyOwner(owner, res.reason, 'info');
  return { ok: true };
}

export function handleBuyBuildingExtensionIntent(
  host: IntentExecutionHost,
  owner: OwnerId,
  planet: PlanetId,
  economy: PlayerEconomy,
  intent: Extract<PlayerIntent, { type: 'BUY_BUILDING_EXTENSION' }>
): IntentValidationOutcome {
  if (!Number.isInteger(intent.buildingId)) {
    return { ok: false, reason: 'Ungültige Gebäude-ID' };
  }
  if (!ALL_BUILDING_EXTENSION_IDS.includes(intent.extensionId)) {
    return { ok: false, reason: 'Unbekannte Gebäudeerweiterung' };
  }
  const world = host.planets[planet];
  const building = world.buildings.find((b) => b.id === intent.buildingId && b.owner === owner);
  if (!building) return { ok: false, reason: 'Gebäude nicht gefunden' };

  const res = purchaseBuildingExtension(
    building,
    intent.extensionId,
    economy,
    host.planets.moon.buildings
  );
  if (!res.ok) return { ok: false, reason: res.reason };
  host.syncEconomy(owner);
  host.notifyOwner(owner, res.reason, 'info');
  return { ok: true };
}

export function handleActivateReactorOverclockIntent(
  host: IntentExecutionHost,
  owner: OwnerId,
  planet: PlanetId,
  economy: PlayerEconomy,
  intent: Extract<PlayerIntent, { type: 'ACTIVATE_REACTOR_OVERCLOCK' }>
): IntentValidationOutcome {
  if (!Number.isInteger(intent.buildingId)) {
    return { ok: false, reason: 'Ungültige Gebäude-ID' };
  }
  const world = host.planets[planet];
  const building = world.buildings.find((b) => b.id === intent.buildingId && b.owner === owner);
  if (!building) return { ok: false, reason: 'Gebäude nicht gefunden' };

  const res = activateReactorOverclock(building, economy);
  if (!res.ok) return { ok: false, reason: res.reason };
  host.syncEconomy(owner);
  host.notifyOwner(owner, res.reason, 'info');
  return { ok: true };
}

export function handleSwitchTurretModeIntent(
  host: IntentExecutionHost,
  owner: OwnerId,
  planet: PlanetId,
  intent: Extract<PlayerIntent, { type: 'SWITCH_TURRET_MODE' }>
): IntentValidationOutcome {
  if (!Number.isInteger(intent.buildingId)) {
    return { ok: false, reason: 'Ungültige Gebäude-ID' };
  }
  const world = host.planets[planet];
  const building = world.buildings.find((b) => b.id === intent.buildingId && b.owner === owner);
  if (!building) return { ok: false, reason: 'Geschützturm nicht gefunden' };

  const res = startTurretModeSwitch(building);
  if (!res.ok) return { ok: false, reason: res.reason };
  if (building.isFiring) {
    building.isFiring = false;
    host.syncEconomy(owner);
  }
  host.notifyOwner(owner, res.reason, 'info');
  return { ok: true };
}
