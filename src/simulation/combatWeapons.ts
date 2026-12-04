import {
  BUILDINGS_CONFIG,
  getBuildingDefinition,
  getDamageMultiplier,
  getUnitDefinition,
  type BuildingDefinition
} from '../config';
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
  WeaponDamageMode,
  WeaponTypeId
} from '../types/game';
import { applyShieldAndHpDamage } from './combatSystems';
import {
  findBestAutoTarget,
  getBuildingCenterPx,
  type CombatTarget
} from './combatTargeting';
import {
  getEffectiveTurretMode,
  getTurretModeWeaponSpec,
  isSwitchableTurret
} from './reactorAndTurretMechanics';
import { removeUnitsFromMoveGroups } from './groupMovement';
import { getTeamOfOwner } from './teams';

export interface BuildingWeaponEngagement {
  target: CombatTarget;
  weapon: WeaponTypeId;
  dps: number;
}

/**
 * Wählt für Verteidigungstürme (inkl. Boden-/Luft-Modusumschaltung & Umbau-Sperre)
 * sowie die integrierten Boden-/Luft-Geschütztürme der HQs (`hq`, `moon_outpost`)
 * das beste Ziel samt passender Waffe & DPS aus.
 */
export function findBestBuildingTarget(
  building: BuildingEntity,
  def: BuildingDefinition,
  fromX: number,
  fromY: number,
  attackerOwner: OwnerId,
  units: UnitEntity[],
  buildings: BuildingEntity[],
  ts: number,
  ownerFog: FogOfWarState,
  map: GameMapData
): BuildingWeaponEngagement | null {
  if (isSwitchableTurret(building.type)) {
    if (
      (building.turretSwitchRemainingSec ?? 0) > 0 ||
      (building.weaponSwitchRemainingSec ?? 0) > 0
    ) {
      return null;
    }
    const mode = getEffectiveTurretMode(building);
    const spec = getTurretModeWeaponSpec(mode);
    const t = findBestAutoTarget(
      fromX,
      fromY,
      spec.range * ts,
      spec.weapon,
      attackerOwner,
      units,
      buildings,
      ts,
      ownerFog,
      map,
      mode === 'air'
    );
    return t ? { target: t, weapon: spec.weapon, dps: spec.dps } : null;
  }

  let primary: BuildingWeaponEngagement | null = null;
  if (def.weapon && def.dps && def.range) {
    const t = findBestAutoTarget(
      fromX,
      fromY,
      def.range * ts,
      def.weapon,
      attackerOwner,
      units,
      buildings,
      ts,
      ownerFog,
      map,
      false
    );
    if (t) primary = { target: t, weapon: def.weapon, dps: def.dps };
  }

  let antiAir: BuildingWeaponEngagement | null = null;
  if (def.aaWeapon && def.aaDps && def.aaRange) {
    const t = findBestAutoTarget(
      fromX,
      fromY,
      def.aaRange * ts,
      def.aaWeapon,
      attackerOwner,
      units,
      buildings,
      ts,
      ownerFog,
      map,
      true
    );
    if (t) antiAir = { target: t, weapon: def.aaWeapon, dps: def.aaDps };
  }

  if (primary && antiAir) {
    if (
      antiAir.target.priority < primary.target.priority ||
      (antiAir.target.priority === primary.target.priority &&
        antiAir.target.distPx < primary.target.distPx)
    ) {
      return antiAir;
    }
    return primary;
  }
  return primary ?? antiAir;
}

let nextProjectileId = 1;

/** Schussintervalle pro Waffentyp (Schaden pro Schuss = DPS × Intervall × Multiplikator) */
export const WEAPON_FIRE_INTERVAL: Record<WeaponTypeId, number> = {
  rifle_mg: 0.28,
  rocket: 1.05,
  cannon: 1.35,
  flak: 0.36,
  air_ground: 0.85,
  air_air: 0.72
};

const WEAPON_PROJECTILE_SPEED: Record<WeaponTypeId, number> = {
  rifle_mg: 760,
  rocket: 440,
  cannon: 620,
  flak: 860,
  air_ground: 520,
  air_air: 680
};

export interface WeaponImpactCallback {
  onPlanetUnderAttack: (planet: PlanetId, victimOwner: OwnerId, x: number, y: number) => void;
}

/**
 * Feuert ein Projektil, wendet die Schere-Stein-Papier-Schadensmatrix an
 * (inkl. Erd-³He-Turmschutz) und erzeugt den Treffer-Effekt.
 */
export function fireWeapon(
  attackerOwner: OwnerId,
  attackerUnitId: number | null,
  planet: PlanetId,
  fromX: number,
  fromY: number,
  weapon: WeaponTypeId,
  baseDamage: number,
  target: CombatTarget,
  economies: Record<OwnerId, PlayerEconomy>,
  projectiles: CombatProjectile[],
  explosions: ExplosionEffect[],
  nowMs: number,
  turretDamageReduction: number,
  callbacks: WeaponImpactCallback,
  weaponMode: WeaponDamageMode = 'kinetic'
): void {
  const dist = Math.hypot(target.x - fromX, target.y - fromY);
  const speed = WEAPON_PROJECTILE_SPEED[weapon];
  const travelSec = Math.max(0.05, Math.min(0.45, dist / speed));

  projectiles.push({
    id: nextProjectileId++,
    owner: attackerOwner,
    weapon,
    weaponMode,
    startX: fromX,
    startY: fromY,
    x: fromX,
    y: fromY,
    targetX: target.x,
    targetY: target.y,
    speedPx: speed,
    createdAtMs: nowMs,
    lifeSec: 0,
    maxLifeSec: travelSec
  });

  let shieldHit = false;
  if (target.kind === 'unit' && target.unit) {
    const uDef = getUnitDefinition(target.unit.type);
    const rawDmg = baseDamage * getDamageMultiplier(weapon, uDef.armor);
    const res = applyShieldAndHpDamage(target.unit, rawDmg, weaponMode);
    shieldHit = res.shieldAbsorbed;
    target.unit.lastDamagedAtMs = nowMs;
    target.unit.lastAttackerUnitId = attackerUnitId;
    target.unit.lastAttackerOwner = attackerOwner;
    callbacks.onPlanetUnderAttack(planet, target.unit.owner, target.x, target.y);
  } else if (target.kind === 'building' && target.building) {
    let rawDmg = baseDamage * getDamageMultiplier(weapon, 'structure');
    const victimEcon = economies[target.building.owner];
    if (
      planet === 'earth' &&
      victimEcon.he3BoostActive &&
      (target.building.type === 'turret_ground' || target.building.type === 'turret_aa')
    ) {
      rawDmg *= 1 - turretDamageReduction;
    }
    const res = applyShieldAndHpDamage(target.building, rawDmg, weaponMode);
    shieldHit = res.shieldAbsorbed;
    target.building.lastDamagedAtMs = nowMs;
    target.building.lastAttackerUnitId = attackerUnitId;
    target.building.lastAttackerOwner = attackerOwner;
    callbacks.onPlanetUnderAttack(planet, target.building.owner, target.x, target.y);
  }

  const isEnergy = weaponMode === 'energy';
  explosions.push({
    x: target.x,
    y: target.y,
    radius: shieldHit
      ? 15
      : weapon === 'flak'
        ? 14
        : weapon === 'cannon' || weapon === 'rocket'
          ? 12
          : 7,
    color: shieldHit
      ? '#38BDF8'
      : isEnergy
        ? '#A855F7'
        : weapon === 'flak'
          ? '#38BDF8'
          : weapon === 'rifle_mg'
            ? '#FDE68A'
            : '#FB923C',
    createdAt: nowMs,
    durationMs: shieldHit ? 220 : weapon === 'flak' ? 210 : 160,
    kind: shieldHit ? 'shield_hit' : weapon === 'flak' ? 'flak' : 'hit'
  });
}

export interface DestructionResolveCallbacks {
  onUnitDestroyed: (unit: UnitEntity, killer: OwnerId) => void;
  onBuildingDestroyed: (building: BuildingEntity, killer: OwnerId) => void;
  onPlanetUnderAttack: (planet: PlanetId, victimOwner: OwnerId, x: number, y: number) => void;
}

/**
 * Entfernt zerstörte Einheiten und Gebäude iterativ (ohne Rekursion).
 * Zerstörte Reaktoren ohne Ex-Schutz lösen eine Explosion (3 Felder Radius, 75 % Grund-HP)
 * an umliegenden Einheiten und Gebäuden aus; Kettenexplosionen laufen kontrolliert iterativ ab.
 */
export function resolveDestroyedEntities(
  planet: PlanetId,
  units: UnitEntity[],
  buildings: BuildingEntity[],
  explosions: ExplosionEffect[],
  economies: Record<OwnerId, PlayerEconomy>,
  ts: number,
  nowMs: number,
  callbacks: DestructionResolveCallbacks
): void {
  const detonatedReactorIds = new Set<number>();
  const blastCfg = BUILDINGS_CONFIG.upgradeRules.reactor.explosion;
  const blastRadiusPx = blastCfg.radiusTiles * ts;
  const blastDamage = Math.round(
    getBuildingDefinition('reactor').hp * blastCfg.damageBaseHpRatio
  );

  let changed = true;
  while (changed) {
    changed = false;

    for (let i = units.length - 1; i >= 0; i--) {
      const u = units[i];
      if (u.hp > 0) continue;
      changed = true;
      u.selected = false;
      explosions.push({
        x: u.x,
        y: u.y,
        radius: getUnitDefinition(u.type).domain === 'air' ? 28 : 24,
        color: '#F97316',
        createdAt: nowMs,
        durationMs: 420,
        kind: 'unit'
      });
      units.splice(i, 1);
      removeUnitsFromMoveGroups([u], units);
      const fallbackKiller: OwnerId = getTeamOfOwner(u.owner) === 'teamLeft' ? 'opponent' : 'player';
      callbacks.onUnitDestroyed(u, u.lastAttackerOwner ?? fallbackKiller);
    }

    const pendingBlasts: Array<{ reactor: BuildingEntity; killer: OwnerId }> = [];
    for (let i = buildings.length - 1; i >= 0; i--) {
      const b = buildings[i];
      if (b.hp > 0) continue;
      changed = true;
      b.isFiring = false;
      const center = getBuildingCenterPx(b, ts);
      const fallbackKiller: OwnerId = getTeamOfOwner(b.owner) === 'teamLeft' ? 'opponent' : 'player';
      const killer = b.lastAttackerOwner ?? fallbackKiller;

      explosions.push({
        x: center.x,
        y: center.y,
        radius: Math.max(b.widthTiles, b.heightTiles) * ts * 0.58,
        color: '#EF4444',
        createdAt: nowMs,
        durationMs: 650,
        kind: 'building'
      });
      buildings.splice(i, 1);
      callbacks.onBuildingDestroyed(b, killer);

      if (
        b.type === 'reactor' &&
        b.status === 'completed' &&
        !economies[b.owner]?.reactorExplosionProtected &&
        !detonatedReactorIds.has(b.id)
      ) {
        detonatedReactorIds.add(b.id);
        pendingBlasts.push({ reactor: b, killer });
      }
    }

    for (const { reactor, killer } of pendingBlasts) {
      const center = getBuildingCenterPx(reactor, ts);
      explosions.push({
        x: center.x,
        y: center.y,
        radius: blastRadiusPx,
        color: '#F97316',
        createdAt: nowMs,
        durationMs: 900,
        kind: 'reactor_blast'
      });

      for (const u of units) {
        if (u.hp <= 0) continue;
        if (Math.hypot(u.x - center.x, u.y - center.y) <= blastRadiusPx) {
          applyShieldAndHpDamage(u, blastDamage, 'kinetic');
          u.lastDamagedAtMs = nowMs;
          u.lastAttackerUnitId = null;
          u.lastAttackerOwner = killer;
          callbacks.onPlanetUnderAttack(planet, u.owner, u.x, u.y);
        }
      }

      for (const other of buildings) {
        if (other.hp <= 0) continue;
        if (distancePointToBuildingPx(center.x, center.y, other, ts) <= blastRadiusPx) {
          applyShieldAndHpDamage(other, blastDamage, 'kinetic');
          other.lastDamagedAtMs = nowMs;
          other.lastAttackerUnitId = null;
          other.lastAttackerOwner = killer;
          const oc = getBuildingCenterPx(other, ts);
          callbacks.onPlanetUnderAttack(planet, other.owner, oc.x, oc.y);
        }
      }
    }
  }
}

function distancePointToBuildingPx(
  px: number,
  py: number,
  building: BuildingEntity,
  ts: number
): number {
  const minX = building.footprint.minX * ts;
  const maxX = (building.footprint.maxX + 1) * ts;
  const minY = building.footprint.minY * ts;
  const maxY = (building.footprint.maxY + 1) * ts;
  const clampedX = Math.max(minX, Math.min(maxX, px));
  const clampedY = Math.max(minY, Math.min(maxY, py));
  return Math.hypot(px - clampedX, py - clampedY);
}
