import { BUILDING_DISPLAY_NAMES } from '../config';
import type {
  CombatAlarmEvent,
  MatchMode,
  MatchResult,
  MatchStats,
  OrbitalTransitMission,
  OwnerId,
  PlanetAlert,
  PlanetId,
  PlayerEconomy
} from '../types/game';
import type { SkirmishBotAI } from './botAi';
import { cleanupDestroyedBuilding, updateBuildings } from './buildings';
import { getBuildingCenterPx, updatePlanetCombat } from './combat';
import { updateEconomy } from './economy';
import { cleanupHarvesterFromDeposits, spawnHarvesterForRefinery, updateHarvesters } from './harvester';
import {
  awardBuildingKillScore,
  awardUnitKillScore,
  eliminateDefeatedOwnerAssets,
  evaluateMatchResult,
  ownerHasHq,
  type PlanetWorldState
} from './matchState';
import { updateOrbitalAndHe3 } from './orbital';
import { updateStealthDetection } from './stealth';
import { areAllies, areEnemies, getActiveOwners, isLocalTeamOwner } from './teams';
import { formatSupplyCargoLabel, updateTeamSupplyTransporters } from './teamSupply';
import { updateTransports } from './transport';
import { rerouteUnitsForRevealedObstacles, updateUnits } from './units';

export interface SessionStepContext {
  matchMode?: MatchMode;
  activeSlots?: readonly OwnerId[];
  planets: Record<PlanetId, PlanetWorldState>;
  economies: Record<OwnerId, PlayerEconomy>;
  orbitalMissions: OrbitalTransitMission[];
  planetAlerts: Record<PlanetId, PlanetAlert | null>;
  stats: MatchStats;
  bots: SkirmishBotAI[];
  activePlanet: PlanetId;
  selectedBuildingId: number | null;
  unloadModeTransportId: number | null;
  artilleryTargetBuildingId?: number | null;
  defeatedOwners?: Set<OwnerId>;
  clearSelectedBuilding: () => void;
  clearUnloadMode: () => void;
  clearArtilleryTargetMode?: () => void;
  syncEconomy: (owner: OwnerId) => void;
  notify: (message: string, variant?: 'info' | 'danger') => void;
  notifyOwner?: (owner: OwnerId, message: string, variant?: 'info' | 'danger') => void;
  onOwnerDefeated?: (owner: OwnerId) => void;
  onPlanetAlert?: (owner: OwnerId, alert: PlanetAlert) => void;
  onCombatAlarm?: (event: CombatAlarmEvent) => void;
}

/**
 * Führt einen kompletten Simulations-Tick für beide Planeten (Erde & Mond) aus:
 * Wirtschaft, Gebäude, Sammler, Orbital-Logistik, Bot-KI, Pathfinding, Einheiten,
 * Transporte, Echtzeit-Kampf und Sieg-/Niederlage-Auswertung.
 */
export function runSessionStep(
  ctx: SessionStepContext,
  dtSec: number,
  simTimeSec: number,
  nowMs: number
): MatchResult | null {
  const earth = ctx.planets.earth;
  const moon = ctx.planets.moon;
  const emitNotify = (owner: OwnerId, message: string, variant: 'info' | 'danger' = 'info') => {
    if (ctx.notifyOwner) {
      ctx.notifyOwner(owner, message, variant);
    } else if (owner === 'player') {
      ctx.notify(message, variant);
    }
  };
  const emitAlert = (owner: OwnerId, alert: PlanetAlert) => {
    if (ctx.onPlanetAlert) {
      ctx.onPlanetAlert(owner, alert);
    } else if (owner === 'player' && alert.planet !== ctx.activePlanet) {
      ctx.planetAlerts[alert.planet] = alert;
    }
  };

  const mode: MatchMode = ctx.matchMode ?? '1v1';
  const activeOwners = getActiveOwners(mode, ctx.activeSlots);
  for (const owner of activeOwners) {
    if (ctx.defeatedOwners?.has(owner)) continue;
    const econ = ctx.economies[owner];
    const passiveFeGain = (econ.passiveMetalEarthPerSec + econ.passiveMetalMoonPerSec) * dtSec;
    if (ctx.stats.feHarvested && passiveFeGain > 0) {
      ctx.stats.feHarvested[owner] += passiveFeGain;
    }
    updateEconomy(econ, earth.buildings, moon.buildings, dtSec, simTimeSec);
  }

  for (const world of [earth, moon]) {
    updateBuildings(dtSec, world.map, world.buildings, world.units, ctx.economies, world.pathfinder, {
      onBuildingCompleted: (b) => {
        if (b.type === 'metal_refinery') {
          spawnHarvesterForRefinery(b, world.map, world.units, ctx.economies[b.owner]);
        }
        emitNotify(b.owner, `Fertiggestellt: ${BUILDING_DISPLAY_NAMES[b.type]}`, 'info');
      },
      onBuildingUpgraded: (b, newLevel) => {
        if (b.type === 'hq' || b.type === 'moon_outpost') {
          const unlockHint =
            newLevel === 2
              ? ' · Raumhafen & Gebäude-Stufe 2 freigeschaltet'
              : ' · Superwaffe & Gebäude-Stufe 3 freigeschaltet';
          emitNotify(
            b.owner,
            `${BUILDING_DISPLAY_NAMES[b.type]} Stufe ${newLevel} erreicht!${unlockHint}`,
            'info'
          );
        } else {
          emitNotify(
            b.owner,
            `${BUILDING_DISPLAY_NAMES[b.type]} auf Stufe ${newLevel} ausgebaut (${b.maxHp} HP)`,
            'info'
          );
        }
      },
      onBuildingSold: (b, refund) => {
        if (ctx.selectedBuildingId === b.id) ctx.clearSelectedBuilding();
        if (ctx.artilleryTargetBuildingId === b.id) ctx.clearArtilleryTargetMode?.();
        emitNotify(b.owner, `${BUILDING_DISPLAY_NAMES[b.type]} abgerissen (+${refund} Fe)`, 'info');
      },
      onUnitSpawned: (unit) => {
        ctx.stats.unitsBuilt[unit.owner]++;
      },
      onEconomyDirty: (owner) => ctx.syncEconomy(owner),
      onReactorOverclockEnded: (b) => {
        emitNotify(b.owner, 'Reaktor-Overclocking beendet (3:00 Cooldown)', 'info');
      },
      onTurretModeSwitched: (b, newMode) => {
        const modeLabel = newMode === 'air' ? 'Luft (Flak)' : 'Boden (Kanone)';
        emitNotify(b.owner, `Geschützturm umgebaut → Modus ${modeLabel}`, 'info');
      },
      onBaseArtilleryReady: (b) => {
        emitNotify(b.owner, 'Superwaffe ist feuerbereit!', 'info');
        const pTag = b.planet === 'earth' ? 'Erde' : 'Mond';
        for (const o of activeOwners) {
          if (areEnemies(o, b.owner)) {
            emitNotify(o, `Warnung: Feindliche Superwaffe (${pTag}) ist feuerbereit!`, 'danger');
          }
        }
      }
    });
  }

  updateHarvesters(
    dtSec,
    simTimeSec,
    earth.map,
    earth.buildings,
    earth.units,
    ctx.economies,
    earth.pathfinder,
    (refinery, amount, owner) => {
      if (ctx.stats.feHarvested) ctx.stats.feHarvested[owner] += amount;
      const c = getBuildingCenterPx(refinery, earth.map.tileSize);
      earth.floatingTexts.push({
        x: c.x,
        y: refinery.footprint.minY * earth.map.tileSize - 6,
        text: `+${amount} Fe`,
        color: owner === 'player' ? '#FDE68A' : '#FCA5A5',
        createdAt: nowMs,
        durationMs: 1400,
        owner
      });
    }
  );

  updateOrbitalAndHe3(
    dtSec,
    earth.map,
    moon.map,
    earth.buildings,
    moon.buildings,
    earth.units,
    moon.units,
    moon.pathfinder,
    ctx.economies,
    ctx.orbitalMissions,
    {
      onTransitArrived: (unit, toPlanet, he3Delivered, metalDelivered) => {
        const extras: string[] = [];
        if (he3Delivered > 0) extras.push(`+${he3Delivered} ³He`);
        if (metalDelivered > 0) {
          extras.push(`+${metalDelivered} Mond-Fe`);
          moon.floatingTexts.push({
            x: unit.x,
            y: unit.y - 16,
            text: `+${metalDelivered} Fe`,
            color: unit.owner === 'player' ? '#FDE68A' : '#FCA5A5',
            createdAt: nowMs,
            durationMs: 1800,
            owner: unit.owner
          });
        }
        const suffix = extras.length > 0 ? ` (${extras.join(' · ')})` : '';
        emitNotify(
          unit.owner,
          `Orbital-Transporter auf ${toPlanet === 'moon' ? 'Mond' : 'Erde'} gelandet${suffix}`,
          'info'
        );
        emitAlert(unit.owner, {
          planet: toPlanet,
          x: unit.x,
          y: unit.y,
          kind: 'orbital',
          createdAtMs: nowMs
        });
      },
      onMoonHqDeployed: (outpost, _transporter, startMetalMoon) => {
        const c = getBuildingCenterPx(outpost, moon.map.tileSize);
        if (startMetalMoon > 0) {
          if (ctx.stats.feHarvested) ctx.stats.feHarvested[outpost.owner] += startMetalMoon;
          moon.floatingTexts.push({
            x: c.x,
            y: outpost.footprint.minY * moon.map.tileSize - 8,
            text: `+${startMetalMoon} Fe`,
            color: outpost.owner === 'player' ? '#FDE68A' : '#FCA5A5',
            createdAt: nowMs,
            durationMs: 2000,
            owner: outpost.owner
          });
        }
        emitNotify(
          outpost.owner,
          `Mond-Außenposten entfaltet! +${startMetalMoon} Mond-Fe · 41×41 Mond-Bauzone aktiv`,
          'info'
        );
      },
      onHe3CatapultLaunched: (ext, amount) => {
        const c = getBuildingCenterPx(ext, moon.map.tileSize);
        moon.floatingTexts.push({
          x: c.x,
          y: ext.footprint.minY * moon.map.tileSize - 8,
          text: `+${amount} ³He → Erde`,
          color: '#67E8F9',
          createdAt: nowMs,
          durationMs: 1800,
          owner: ext.owner
        });
        if (ctx.notifyOwner || ctx.activePlanet === 'earth') {
          emitNotify(ext.owner, `³He-Frachtkapsel eingetroffen (+${amount} ³He)`, 'info');
        }
      },
      onEconomyDirty: (owner) => ctx.syncEconomy(owner)
    }
  );

  for (const bot of ctx.bots) {
    if (ctx.defeatedOwners?.has(bot.owner)) continue;
    bot.update({
      dtSec,
      simTimeSec,
      nowMs,
      earthMap: earth.map,
      moonMap: moon.map,
      earthBuildings: earth.buildings,
      moonBuildings: moon.buildings,
      earthUnits: earth.units,
      moonUnits: moon.units,
      earthFog: earth.fog[bot.owner],
      economy: ctx.economies[bot.owner],
      earthPathfinder: earth.pathfinder,
      orbitalMissions: ctx.orbitalMissions
    });
  }

  for (const world of [earth, moon]) {
    world.pathfinder.processFrameBudget();
    updateUnits(world.units, dtSec, world.map.tileSize, world.map, (blockedUnit) => {
      world.fog[blockedUnit.owner].dirty = true;
      rerouteUnitsForRevealedObstacles([blockedUnit], blockedUnit.owner, world.map, world.pathfinder);
    });
    world.separator.separate(world.units, world.map, dtSec);
    updateTransports(world.units, world.map, world.pathfinder, ctx.economies);
    updateStealthDetection(dtSec, world.units, world.buildings, world.map);
    updateTeamSupplyTransporters(world, earth.buildings, moon.buildings, ctx.economies, nowMs, {
      onSupplyDelivered: (supply, planet, actualRecipient) => {
        const label = formatSupplyCargoLabel(supply.cargoKind, supply.amount);
        const pTag = planet === 'earth' ? 'Erde' : 'Mond';
        if (actualRecipient === supply.senderOwner) {
          emitNotify(supply.senderOwner, `Team-Lieferung zurückgekehrt (${label} · ${pTag})`, 'info');
        } else {
          emitNotify(actualRecipient, `Team-Lieferung eingetroffen: ${label} (${pTag})`, 'info');
          emitNotify(supply.senderOwner, `Team-Lieferung zugestellt: ${label} (${pTag})`, 'info');
        }
      },
      onEconomyDirty: (owner) => ctx.syncEconomy(owner)
    });

    updatePlanetCombat(
      dtSec,
      nowMs,
      world.planet,
      world.map,
      world.units,
      world.buildings,
      world.projectiles,
      world.explosions,
      ctx.economies,
      world.fog,
      world.pathfinder,
      {
        onUnitDestroyed: (u, killer) => {
          ctx.stats.unitsLost[u.owner]++;
          awardUnitKillScore(ctx.stats, killer, u.owner);
          if (u.id === ctx.unloadModeTransportId) ctx.clearUnloadMode();
          if (u.type === 'ore_harvester') {
            cleanupHarvesterFromDeposits(u.id, world.map);
            emitNotify(u.owner, 'Erzsammler zerstört – Raffinerie prüft Auto-Respawn', 'danger');
          } else if (u.type === 'team_supply_transporter' && u.supply) {
            const label = formatSupplyCargoLabel(u.supply.cargoKind, u.supply.amount);
            emitNotify(
              u.supply.senderOwner,
              `Team-Versorgungstransporter abgeschossen! (${label} verloren)`,
              'danger'
            );
            emitNotify(
              u.supply.recipientOwner,
              `Verbündeter Versorgungstransporter abgefangen! (${label} verloren)`,
              'danger'
            );
          }
        },
        onBuildingDestroyed: (b, killer) => {
          ctx.stats.buildingsDestroyed[killer]++;
          awardBuildingKillScore(ctx.stats, killer, b);
          if (ctx.selectedBuildingId === b.id) ctx.clearSelectedBuilding();
          if (ctx.artilleryTargetBuildingId === b.id) ctx.clearArtilleryTargetMode?.();
          cleanupDestroyedBuilding(b, world.map);
          ctx.syncEconomy(b.owner);
          const reactorExploded =
            b.type === 'reactor' &&
            b.status === 'completed' &&
            !ctx.economies[b.owner]?.reactorExplosionProtected;
          emitNotify(
            b.owner,
            reactorExploded
              ? 'Reaktor zerstört – Kernexplosion (3F Flächenschaden)!'
              : `${BUILDING_DISPLAY_NAMES[b.type]} zerstört!`,
            'danger'
          );
        },
        onPlanetUnderAttack: (planet, victimOwner, x, y) => {
          emitAlert(victimOwner, { planet, x, y, kind: 'attack', createdAtMs: nowMs });
          if (isLocalTeamOwner(victimOwner) && victimOwner === 'player') {
            ctx.onCombatAlarm?.({ planet, x, y, atMs: nowMs });
          }
        },
        onEconomyDirty: (owner) => ctx.syncEconomy(owner),
        onBuildingWeaponModeSwitched: (b, newMode) => {
          const label = newMode === 'energy' ? 'Energiewaffe (+MW)' : 'Kinetikwaffe';
          emitNotify(b.owner, `Geschützturm umgerüstet → ${label}`, 'info');
        }
      },
      world.artilleryStrikes
    );

    pruneTimedEffects(world, nowMs);
  }

  const matchResult = evaluateMatchResult(
    earth.buildings,
    moon.buildings,
    ctx.stats,
    mode,
    ctx.activeSlots
  );

  for (const owner of activeOwners) {
    if (ctx.defeatedOwners?.has(owner)) continue;
    if (ownerHasHq(owner, earth.buildings, moon.buildings, true)) continue;
    ctx.defeatedOwners?.add(owner);
    if (!matchResult) {
      eliminateDefeatedOwnerAssets(owner, ctx.planets, ctx.orbitalMissions, nowMs, ctx);
      emitNotify(owner, 'Dein HQ wurde zerstört – du wurdest besiegt!', 'danger');
      for (const other of activeOwners) {
        if (other === owner || ctx.defeatedOwners?.has(other)) continue;
        emitNotify(
          other,
          areAllies(other, owner)
            ? 'Ein Verbündeter wurde besiegt (HQ zerstört)!'
            : 'Ein Gegner wurde besiegt (HQ zerstört)!',
          areAllies(other, owner) ? 'danger' : 'info'
        );
      }
      ctx.onOwnerDefeated?.(owner);
    }
  }

  return matchResult;
}

function pruneTimedEffects(world: PlanetWorldState, nowMs: number): void {
  for (let i = world.feedbacks.length - 1; i >= 0; i--) {
    if (nowMs - world.feedbacks[i].createdAt > world.feedbacks[i].durationMs) {
      world.feedbacks.splice(i, 1);
    }
  }
  for (let i = world.floatingTexts.length - 1; i >= 0; i--) {
    if (nowMs - world.floatingTexts[i].createdAt > world.floatingTexts[i].durationMs) {
      world.floatingTexts.splice(i, 1);
    }
  }
}
