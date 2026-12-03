import type {
  BuildingEntity,
  MatchMode,
  OwnerId,
  PlanetId,
  PlayerEconomy,
  SupplyCargoKind,
  TeamSupplyData,
  UnitEntity
} from '../types/game';
import { getBuildingCenterPx } from './combat';
import {
  addMetal,
  applyEnergyCapacitorBoost,
  deliverHe3ToEarth,
  getPlanetMetal,
  recalculateEconomyStats,
  spendMetal,
  syncMoonHe3Stock
} from './economy';
import type { PlanetWorldState } from './matchState';
import { getTeammatesInActiveSlots } from './teams';
import { hasEnergyShieldsUnlocked } from './combatSystems';
import { createUnit } from './units';

export const TEAM_SUPPLY_METAL_AMOUNTS = [200, 500] as const;
export const TEAM_SUPPLY_HE3_AMOUNTS = [50, 100] as const;
export const TEAM_SUPPLY_CAPACITOR_COST = 150;
export const TEAM_SUPPLY_CAPACITOR_ENERGY = 40;
export const TEAM_SUPPLY_CAPACITOR_DURATION_SEC = 30;

export interface TeamSupplyDispatchResult {
  ok: boolean;
  unit?: UnitEntity;
  reason: string;
}

export interface TeamSupplyCallbacks {
  onSupplyDelivered: (
    supply: TeamSupplyData,
    planet: PlanetId,
    actualRecipient: OwnerId
  ) => void;
  onEconomyDirty: (owner: OwnerId) => void;
}

export function findCommandHqOnPlanet(
  owner: OwnerId,
  planet: PlanetId,
  buildings: BuildingEntity[]
): BuildingEntity | null {
  const hqType = planet === 'earth' ? 'hq' : 'moon_outpost';
  return (
    buildings.find(
      (b) => b.owner === owner && b.type === hqType && b.status === 'completed' && b.hp > 0
    ) ?? null
  );
}

export function formatSupplyCargoLabel(cargoKind: SupplyCargoKind, amount: number): string {
  if (cargoKind === 'metal') return `${amount} Fe`;
  if (cargoKind === 'he3') return `${amount} ³He`;
  return `+${amount} MW (${TEAM_SUPPLY_CAPACITOR_DURATION_SEC}s)`;
}

/**
 * Validiert und startet einen unsteuerbaren 2v2 Team-Versorgungstransporter vom eigenen HQ
 * (`hq` bzw. `moon_outpost`) direkt zum HQ des Teamkollegen auf demselben Planeten.
 * Ressourcen werden sofort beim Sender abgezogen; bei Abschuss geht die Ladung verloren.
 */
export function dispatchTeamSupply(
  sender: OwnerId,
  planet: PlanetId,
  cargoKind: SupplyCargoKind,
  requestedAmount: number,
  mode: MatchMode,
  earthWorld: PlanetWorldState,
  moonWorld: PlanetWorldState,
  economies: Record<OwnerId, PlayerEconomy>,
  activeSlots?: readonly OwnerId[]
): TeamSupplyDispatchResult {
  const teammates = activeSlots
    ? getTeammatesInActiveSlots(sender, activeSlots)
    : mode !== '1v1'
      ? getTeammatesInActiveSlots(sender)
      : [];
  if (teammates.length === 0) {
    return { ok: false, reason: 'Kein Verbündeter im eigenen Team vorhanden' };
  }

  const world = planet === 'earth' ? earthWorld : moonWorld;
  const senderHq = findCommandHqOnPlanet(sender, planet, world.buildings);
  if (!senderHq) {
    return {
      ok: false,
      reason:
        planet === 'earth'
          ? 'Eigenes Erd-HQ erforderlich'
          : 'Eigener Mond-Außenposten erforderlich'
    };
  }
  let recipient: OwnerId | null = null;
  let recipientHq: BuildingEntity | null = null;
  for (const mate of teammates) {
    const hq = findCommandHqOnPlanet(mate, planet, world.buildings);
    if (hq) {
      recipient = mate;
      recipientHq = hq;
      break;
    }
  }
  if (!recipient || !recipientHq) {
    return {
      ok: false,
      reason:
        planet === 'earth'
          ? 'Teamkollege besitzt kein intaktes Erd-HQ'
          : 'Teamkollege besitzt noch keinen Mond-Außenposten'
    };
  }

  const senderEcon = economies[sender];
  let amount = requestedAmount;
  let energyDuration: number | undefined;

  if (cargoKind === 'metal') {
    if (!TEAM_SUPPLY_METAL_AMOUNTS.includes(requestedAmount as 200 | 500)) {
      return { ok: false, reason: 'Ungültige Fe-Menge für Team-Lieferung' };
    }
    if (getPlanetMetal(senderEcon, planet) < amount || !spendMetal(senderEcon, amount, planet)) {
      const label = planet === 'moon' ? 'Mond-Fe' : 'Fe';
      return { ok: false, reason: `Nicht genug ${label} (${amount} Fe benötigt)` };
    }
  } else if (cargoKind === 'he3') {
    if (!TEAM_SUPPLY_HE3_AMOUNTS.includes(requestedAmount as 50 | 100)) {
      return { ok: false, reason: 'Ungültige ³He-Menge für Team-Lieferung' };
    }
    if (planet === 'earth') {
      if (senderEcon.he3Earth < amount) {
        return { ok: false, reason: `Nicht genug Erd-³He (${amount} benötigt)` };
      }
      senderEcon.he3Earth = Math.max(0, senderEcon.he3Earth - amount);
      recalculateEconomyStats(senderEcon, earthWorld.buildings, moonWorld.buildings);
    } else {
      syncMoonHe3Stock(senderEcon, moonWorld.buildings);
      if (senderEcon.he3Moon < amount) {
        return { ok: false, reason: `Nicht genug Mond-³He (${amount} benötigt)` };
      }
      let remaining = amount;
      for (const b of moonWorld.buildings) {
        if (
          b.owner === sender &&
          (b.type === 'he3_extractor' || b.type === 'moon_outpost') &&
          b.status === 'completed' &&
          b.storedHe3 > 0
        ) {
          const take = Math.min(remaining, b.storedHe3);
          b.storedHe3 -= take;
          remaining -= take;
          if (remaining <= 0) break;
        }
      }
      syncMoonHe3Stock(senderEcon, moonWorld.buildings);
    }
  } else if (cargoKind === 'energy_capacitor') {
    amount = TEAM_SUPPLY_CAPACITOR_ENERGY;
    energyDuration = TEAM_SUPPLY_CAPACITOR_DURATION_SEC;
    if (
      getPlanetMetal(senderEcon, planet) < TEAM_SUPPLY_CAPACITOR_COST ||
      !spendMetal(senderEcon, TEAM_SUPPLY_CAPACITOR_COST, planet)
    ) {
      const label = planet === 'moon' ? 'Mond-Fe' : 'Fe';
      return {
        ok: false,
        reason: `Nicht genug ${label} für Kondensator-Schub (${TEAM_SUPPLY_CAPACITOR_COST} Fe)`
      };
    }
  } else {
    return { ok: false, reason: 'Unbekannter Fracht-Typ' };
  }

  const fromPos = getBuildingCenterPx(senderHq, world.map.tileSize);
  const toPos = getBuildingCenterPx(recipientHq, world.map.tileSize);
  const angle = Math.atan2(toPos.y - fromPos.y, toPos.x - fromPos.x);

  const unit = createUnit(
    'team_supply_transporter',
    sender,
    planet,
    fromPos.x,
    fromPos.y,
    angle,
    hasEnergyShieldsUnlocked(senderEcon)
  );
  unit.supply = {
    senderOwner: sender,
    recipientOwner: recipient,
    targetBuildingId: recipientHq.id,
    cargoKind,
    amount,
    energyBoostDurationSec: energyDuration
  };
  unit.path = [{ x: toPos.x, y: toPos.y }];
  unit.anchorPos = { x: toPos.x, y: toPos.y };
  world.units.push(unit);

  return {
    ok: true,
    unit,
    reason: `Versorgungstransporter gestartet (${formatSupplyCargoLabel(cargoKind, amount)})`
  };
}

/**
 * Steuert alle aktiven 2v2 Team-Versorgungstransporter auf einem Planeten und schreibt
 * bei Ankunft am verbündeten HQ die Fracht dem Empfänger gut.
 */
export function updateTeamSupplyTransporters(
  world: PlanetWorldState,
  earthBuildings: BuildingEntity[],
  moonBuildings: BuildingEntity[],
  economies: Record<OwnerId, PlayerEconomy>,
  nowMs: number,
  callbacks: TeamSupplyCallbacks
): void {
  const ts = world.map.tileSize;
  const arrivalDistPx = ts * 1.65;

  for (let i = world.units.length - 1; i >= 0; i--) {
    const unit = world.units[i];
    if (unit.type !== 'team_supply_transporter' || !unit.supply || unit.hp <= 0) continue;

    const supply = unit.supply;
    let targetHq =
      world.buildings.find((b) => b.id === supply.targetBuildingId && b.hp > 0) ??
      findCommandHqOnPlanet(supply.recipientOwner, world.planet, world.buildings) ??
      findCommandHqOnPlanet(supply.senderOwner, world.planet, world.buildings);

    if (!targetHq) continue;

    const targetCenter = getBuildingCenterPx(targetHq, ts);
    if (unit.path.length === 0) {
      unit.path = [{ x: targetCenter.x, y: targetCenter.y }];
    }

    const dist = Math.hypot(unit.x - targetCenter.x, unit.y - targetCenter.y);
    if (dist > arrivalDistPx) continue;

    const recipientOwner = targetHq.owner;
    const recipientEcon = economies[recipientOwner];
    let floatText = '';
    let floatColor = '#FDE68A';

    if (supply.cargoKind === 'metal') {
      addMetal(recipientEcon, supply.amount, world.planet);
      floatText = `+${supply.amount} Fe (Team)`;
      floatColor = '#FDE68A';
    } else if (supply.cargoKind === 'he3') {
      if (world.planet === 'earth') {
        deliverHe3ToEarth(recipientEcon, supply.amount, earthBuildings, moonBuildings);
      } else {
        targetHq.storedHe3 += supply.amount;
        syncMoonHe3Stock(recipientEcon, moonBuildings);
      }
      floatText = `+${supply.amount} ³He (Team)`;
      floatColor = '#67E8F9';
    } else if (supply.cargoKind === 'energy_capacitor') {
      const dur = supply.energyBoostDurationSec ?? TEAM_SUPPLY_CAPACITOR_DURATION_SEC;
      applyEnergyCapacitorBoost(
        recipientEcon,
        world.planet,
        supply.amount,
        dur,
        earthBuildings,
        moonBuildings
      );
      floatText = `+${supply.amount} MW (${dur}s)`;
      floatColor = '#4ADE80';
      callbacks.onEconomyDirty(recipientOwner);
    }

    world.floatingTexts.push({
      x: targetCenter.x,
      y: targetHq.footprint.minY * ts - 10,
      text: floatText,
      color: floatColor,
      createdAt: nowMs,
      durationMs: 2200,
      owner: recipientOwner
    });

    world.units.splice(i, 1);
    callbacks.onSupplyDelivered(supply, world.planet, recipientOwner);
  }
}
