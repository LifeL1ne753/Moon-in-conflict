import {
  BUILDINGS_CONFIG,
  getBuildingDefinition,
  getDamageMultiplier,
  getUnitDefinition,
  MAP_ECONOMY_CONFIG
} from '../config';
import type { AStarPathfinder } from '../pathfinding/astar';
import type {
  BuildingEntity,
  CombatProjectile,
  ExplosionEffect,
  FogOfWarState,
  GameMapData,
  OwnerId,
  PlanetId,
  PlayerEconomy,
  UnitEntity,
  WeaponDamageMode
} from '../types/game';
import {
  getEffectiveWeaponMode,
  getUnitFirepowerMultiplier,
  regeneratePlanetShields,
  updateWeaponSwitchTimers
} from './combatSystems';
import {
  chaseTarget,
  collectDistressedAllies,
  evaluateActiveDefense,
  findBestAutoTarget,
  findBlockingEnemyWallOnLine,
  getBuildingCenterPx,
  repairAirUnitsNearAirfields,
  resolveManualTarget,
  type CombatTarget
} from './combatTargeting';
import {
  findBestBuildingTarget,
  fireWeapon,
  resolveDestroyedEntities,
  WEAPON_FIRE_INTERVAL
} from './combatWeapons';
import { getUnitEffectiveSight, revealUnitByCombat } from './stealth';
import { getTeamOfOwner } from './teams';
import { rotateToward } from './units';

export { getBuildingCenterPx } from './combatTargeting';

export interface CombatCallbacks {
  onUnitDestroyed: (unit: UnitEntity, killer: OwnerId) => void;
  onBuildingDestroyed: (building: BuildingEntity, killer: OwnerId) => void;
  onPlanetUnderAttack: (planet: PlanetId, victimOwner: OwnerId, x: number, y: number) => void;
  onEconomyDirty: (owner: OwnerId) => void;
  onBuildingWeaponModeSwitched?: (building: BuildingEntity, newMode: WeaponDamageMode) => void;
  onUnitWeaponModeSwitched?: (unit: UnitEntity, newMode: WeaponDamageMode) => void;
}

/**
 * Erteilt ausgewählten Einheiten einen manuellen Angriffsbefehl (übersteuert automatische Zielpriorität).
 */
export function issueManualAttackOrder(
  selectedUnits: UnitEntity[],
  target: { kind: 'unit'; unit: UnitEntity } | { kind: 'building'; building: BuildingEntity }
): { acceptedCount: number; incompatibleCount: number } {
  const targetArmor =
    target.kind === 'unit' ? getUnitDefinition(target.unit.type).armor : 'structure';

  let acceptedCount = 0;
  let incompatibleCount = 0;

  for (const unit of selectedUnits) {
    const def = getUnitDefinition(unit.type);
    if (!def.controllable || !def.weapon || def.dps <= 0) {
      incompatibleCount++;
      continue;
    }
    if (getDamageMultiplier(def.weapon, targetArmor) <= 0) {
      incompatibleCount++;
      continue;
    }
    unit.boardingTargetId = null;
    unit.unloadDestination = null;
    unit.aggroTargetUnitId = null;
    unit.returningToAnchor = false;
    unit.anchorPos = { x: unit.x, y: unit.y };
    unit.manualTargetUnitId = target.kind === 'unit' ? target.unit.id : null;
    unit.manualTargetBuildingId = target.kind === 'building' ? target.building.id : null;
    unit.chaseRepathCooldown = 0;
    acceptedCount++;
  }

  return { acceptedCount, incompatibleCount };
}

/**
 * Aktualisiert Echtzeit-Kampf für einen Planeten (Zielerfassung, Mauer-Schussumleitung für Bodentruppen,
 * Türme inkl. Energiemangel -50 % & Feuerspitze +5 Energie, ³He-Boost, Projektile und Zerstörung).
 */
export function updatePlanetCombat(
  dtSec: number,
  nowMs: number,
  planet: PlanetId,
  map: GameMapData,
  units: UnitEntity[],
  buildings: BuildingEntity[],
  projectiles: CombatProjectile[],
  explosions: ExplosionEffect[],
  economies: Record<OwnerId, PlayerEconomy>,
  fogByOwner: Record<OwnerId, FogOfWarState>,
  pathfinder: AStarPathfinder,
  callbacks: CombatCallbacks
): void {
  const ts = map.tileSize;
  const he3Cfg = MAP_ECONOMY_CONFIG.economy.he3Boost;
  const lowPowerTurretMult = MAP_ECONOMY_CONFIG.economy.lowPowerTurretFireRateMult ?? 0.5;

  repairAirUnitsNearAirfields(dtSec, ts, units, buildings);
  repairSelfHealingWalls(dtSec, nowMs, planet, buildings, economies);
  regeneratePlanetShields(dtSec, nowMs, planet, units, buildings, economies);
  updateWeaponSwitchTimers(dtSec, units, buildings, {
    onEconomyDirty: callbacks.onEconomyDirty,
    onBuildingWeaponModeSwitched: callbacks.onBuildingWeaponModeSwitched,
    onUnitWeaponModeSwitched: callbacks.onUnitWeaponModeSwitched
  });

  const unitById = new Map<number, UnitEntity>();
  for (let i = 0; i < units.length; i++) unitById.set(units[i].id, units[i]);
  const distressedByTeam = {
    teamLeft: collectDistressedAllies('player', nowMs, units, buildings, ts),
    teamRight: collectDistressedAllies('opponent', nowMs, units, buildings, ts)
  };

  // 1. Einheiten-Kampf, aktive Verteidigung & Mauer-Schussumleitung für Bodentruppen
  for (const unit of units) {
    if (unit.hp <= 0) continue;
    const def = getUnitDefinition(unit.type);
    if (!def.weapon || def.dps <= 0) continue;

    if (unit.attackCooldownSec > 0) unit.attackCooldownSec = Math.max(0, unit.attackCooldownSec - dtSec);
    if (unit.chaseRepathCooldown > 0) unit.chaseRepathCooldown = Math.max(0, unit.chaseRepathCooldown - dtSec);
    if ((unit.weaponSwitchRemainingSec ?? 0) > 0) continue;

    const isAir = def.domain === 'air';
    const rangePx = def.range * ts;
    const sightPx = getUnitEffectiveSight(unit) * ts;
    const ownerFog = fogByOwner[unit.owner];
    const canHitStructure = getDamageMultiplier(def.weapon, 'structure') > 0;

    let chosen: CombatTarget | null = resolveManualTarget(
      unit,
      def.weapon,
      units,
      buildings,
      ts,
      ownerFog,
      map
    );

    if (chosen) {
      const blocker =
        !isAir && canHitStructure
          ? findBlockingEnemyWallOnLine(unit.x, unit.y, chosen, unit.owner, buildings, ts)
          : null;
      const targetRadiusPad = chosen.kind === 'building' ? ts * 0.85 : ts * 0.25;

      if (blocker && blocker.distPx <= rangePx + ts * 0.65) {
        chosen = blocker;
        if (unit.path.length > 0) unit.path = [];
      } else if (chosen.distPx > rangePx + targetRadiusPad) {
        chaseTarget(unit, chosen.x, chosen.y, isAir, map, pathfinder);
        chosen = null;
      } else if (unit.path.length > 0) {
        unit.path = [];
      }
    } else if (!unit.stealthed) {
      const isGuarding =
        def.controllable &&
        unit.boardingTargetId === null &&
        (unit.path.length === 0 || unit.aggroTargetUnitId !== null || unit.returningToAnchor);

      if (isGuarding) {
        chosen = evaluateActiveDefense(
          unit,
          def.weapon,
          rangePx,
          sightPx,
          isAir,
          unit.owner,
          distressedByTeam[getTeamOfOwner(unit.owner)],
          units,
          unitById,
          ts,
          ownerFog,
          map,
          pathfinder
        );
      }

      if (!chosen) {
        chosen = findBestAutoTarget(
          unit.x,
          unit.y,
          rangePx,
          def.weapon,
          unit.owner,
          units,
          buildings,
          ts,
          ownerFog,
          map
        );
      }

      if (chosen && !isAir && canHitStructure) {
        const blocker = findBlockingEnemyWallOnLine(unit.x, unit.y, chosen, unit.owner, buildings, ts);
        if (blocker) chosen = blocker;
      }
    }

    if (!chosen) continue;

    const aimAngle = Math.atan2(chosen.y - unit.y, chosen.x - unit.x);
    unit.turretAngle = rotateToward(unit.turretAngle, aimAngle, dtSec * 9.5);
    if (unit.path.length === 0) unit.angle = rotateToward(unit.angle, aimAngle, dtSec * 6.5);

    if (unit.attackCooldownSec <= 0) {
      const interval = WEAPON_FIRE_INTERVAL[def.weapon];
      unit.attackCooldownSec = interval;
      revealUnitByCombat(unit);
      const dmgMult = getUnitFirepowerMultiplier(unit.type, economies[unit.owner]);
      fireWeapon(
        unit.owner,
        unit.id,
        planet,
        unit.x,
        unit.y,
        def.weapon,
        def.dps * interval * dmgMult,
        chosen,
        economies,
        projectiles,
        explosions,
        nowMs,
        he3Cfg.turretDamageReduction,
        callbacks,
        getEffectiveWeaponMode(unit)
      );
    }
  }

  // 2. Verteidigungstürme & integrierte Boden-/Luft-HQ-Geschütztürme (2× Stärke)
  for (const b of buildings) {
    const def = getBuildingDefinition(b.type);
    const hasPrimaryWeapon = Boolean(def.weapon && def.dps && def.range);
    const hasAaWeapon = Boolean(def.aaWeapon && def.aaDps && def.aaRange);
    if (!hasPrimaryWeapon && !hasAaWeapon) continue;

    if (b.hp <= 0 || b.status !== 'completed') {
      if (b.isFiring) {
        b.isFiring = false;
        if (def.firingEnergySpike) callbacks.onEconomyDirty(b.owner);
      }
      continue;
    }

    if (b.attackCooldownSec > 0) b.attackCooldownSec = Math.max(0, b.attackCooldownSec - dtSec);

    const center = getBuildingCenterPx(b, ts);
    const engagement = findBestBuildingTarget(
      b,
      def,
      center.x,
      center.y,
      b.owner,
      units,
      buildings,
      ts,
      fogByOwner[b.owner],
      map
    );

    if (!engagement) {
      if (b.isFiring) {
        b.isFiring = false;
        if (def.firingEnergySpike) callbacks.onEconomyDirty(b.owner);
      }
      continue;
    }

    if (!b.isFiring) {
      b.isFiring = true;
      if (def.firingEnergySpike) callbacks.onEconomyDirty(b.owner);
    }

    const { target, weapon, dps } = engagement;
    b.turretAngle = rotateToward(
      b.turretAngle,
      Math.atan2(target.y - center.y, target.x - center.x),
      dtSec * 8.0
    );

    if (b.attackCooldownSec <= 0) {
      const econ = economies[b.owner];
      const planetEnergy = econ.planets[planet];
      let fireRateMult = planetEnergy.isLowPower
        ? (planetEnergy.turretFireRateMultiplier ?? lowPowerTurretMult)
        : 1.0;
      if (planet === 'earth' && econ.he3BoostActive) {
        fireRateMult *= def.boostTurretFireRateMult ?? he3Cfg.turretFireRateMult;
      }

      const baseInterval = WEAPON_FIRE_INTERVAL[weapon];
      b.attackCooldownSec = baseInterval / Math.max(0.1, fireRateMult);

      fireWeapon(
        b.owner,
        null,
        planet,
        center.x,
        center.y,
        weapon,
        dps * baseInterval,
        target,
        economies,
        projectiles,
        explosions,
        nowMs,
        he3Cfg.turretDamageReduction,
        callbacks,
        getEffectiveWeaponMode(b)
      );
    }
  }

  // 3. Zerstörte Einheiten & Gebäude entfernen (inkl. iterativer Reaktor-Explosion ohne Rekursion)
  resolveDestroyedEntities(planet, units, buildings, explosions, economies, ts, nowMs, callbacks);

  // 4. Projektile & Explosionen fortschreiben
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    p.lifeSec += dtSec;
    const ratio = Math.min(1, p.lifeSec / Math.max(0.02, p.maxLifeSec));
    p.x = p.startX + (p.targetX - p.startX) * ratio;
    p.y = p.startY + (p.targetY - p.startY) * ratio;
    if (p.lifeSec >= p.maxLifeSec) projectiles.splice(i, 1);
  }

  for (let i = explosions.length - 1; i >= 0; i--) {
    if (nowMs - explosions[i].createdAt > explosions[i].durationMs) explosions.splice(i, 1);
  }
}

/**
 * Selbstreparatur-Erweiterung für Schutzmauern auf Stufe 3:
 * Regeneriert langsam Max-HP/s (Standard 2 %/s) bei positiver Planeten-Energiebilanz,
 * pausiert für `combatDelaySec` (Standard 4 s) nach dem letzten Treffer.
 */
function repairSelfHealingWalls(
  dtSec: number,
  nowMs: number,
  planet: PlanetId,
  buildings: BuildingEntity[],
  economies: Record<OwnerId, PlayerEconomy>
): void {
  const cfg = BUILDINGS_CONFIG.upgradeRules.wall.selfRepairExtension;
  const delayMs = cfg.combatDelaySec * 1000;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (
      b.type !== 'wall' ||
      b.status !== 'completed' ||
      b.hp <= 0 ||
      b.hp >= b.maxHp ||
      (b.level ?? 1) < cfg.requiredLevel ||
      !b.extensions?.includes('wall_self_repair')
    ) {
      continue;
    }
    if (nowMs - b.lastDamagedAtMs < delayMs) continue;
    const pEnergy = economies[b.owner]?.planets[planet];
    if (cfg.requiresPositiveEnergy && (!pEnergy || pEnergy.isLowPower || pEnergy.energyBalance < 0)) {
      continue;
    }
    b.hp = Math.min(b.maxHp, b.hp + b.maxHp * cfg.healPercentMaxHpPerSec * dtSec);
  }
}
