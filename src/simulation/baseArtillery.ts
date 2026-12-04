import { BUILDINGS_CONFIG, getBuildingDefinition } from '../config';
import type {
  ArtilleryStrike,
  BuildingEntity,
  ExplosionEffect,
  GameMapData,
  OwnerId,
  PlanetId,
  UnitEntity,
  Vec2
} from '../types/game';
import { applyShieldAndHpDamage } from './combatSystems';
import { getBuildingCenterPx } from './combatTargeting';
import { formatTimerMMSS } from './reactorAndTurretMechanics';
import { areEnemies } from './teams';

let nextArtilleryStrikeId = 1;

export function resetArtilleryStrikeIdCounter(): void {
  nextArtilleryStrikeId = 1;
}

export interface BaseArtillerySpec {
  phase: 'constructing' | 'charging' | 'cooldown' | 'ready';
  remainingSec: number;
  totalSec: number;
  progressRatio: number;
  canFire: boolean;
  splashRadiusTiles: number;
  baseDamage: number;
  hqCapPercent: number;
  statusLabel: string;
  lockedReason: string | null;
}

export interface GlobalArtilleryWarning {
  buildingId: number;
  owner: OwnerId;
  planet: PlanetId;
  x: number;
  y: number;
  phase: 'charging' | 'cooldown' | 'ready' | 'incoming';
  remainingSec: number;
}

export function getBaseArtilleryConfig() {
  const def = getBuildingDefinition('base_artillery');
  return {
    maxPerPlayer:
      def.maxPerPlayer ?? BUILDINGS_CONFIG.buildingRules.maxBaseArtilleryPerPlayer ?? 1,
    initialChargeSec: def.initialChargeSec ?? 120,
    fireCooldownSec: def.fireCooldownSec ?? 240,
    warningThresholdSec: def.warningThresholdSec ?? 30,
    flightTimeSec: def.flightTimeSec ?? 2.4,
    splashRadiusTiles: def.splashRadiusTiles ?? 5,
    baseDamage: def.baseDamage ?? 2500,
    hqMaxHpDamageRatio: def.hqMaxHpDamageRatio ?? 0.8
  };
}

/**
 * Zählt alle aktiven und im Bau befindlichen Basis-Artillerien eines Spielers (über alle Planeten).
 */
export function countBaseArtilleryForOwner(
  owner: OwnerId,
  allBuildings: readonly BuildingEntity[]
): number {
  let count = 0;
  for (let i = 0; i < allBuildings.length; i++) {
    const b = allBuildings[i];
    if (b.owner === owner && b.type === 'base_artillery' && b.hp > 0) {
      count++;
    }
  }
  return count;
}

export function initializeBaseArtilleryOnComplete(building: BuildingEntity): void {
  if (building.type !== 'base_artillery') return;
  const cfg = getBaseArtilleryConfig();
  building.artilleryPhase = 'charging';
  building.artilleryTimerSec = cfg.initialChargeSec;
  building.artilleryTotalSec = cfg.initialChargeSec;
}

export function updateBaseArtilleryTimers(
  dtSec: number,
  buildings: BuildingEntity[],
  onReady?: (building: BuildingEntity) => void
): void {
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b.type !== 'base_artillery' || b.status !== 'completed' || b.hp <= 0) continue;

    if (!b.artilleryPhase) {
      initializeBaseArtilleryOnComplete(b);
    }

    if (b.artilleryPhase === 'charging' || b.artilleryPhase === 'cooldown') {
      const prev = b.artilleryTimerSec ?? 0;
      const next = Math.max(0, prev - dtSec);
      b.artilleryTimerSec = next;
      if (next <= 0) {
        b.artilleryPhase = 'ready';
        b.artilleryTimerSec = 0;
        onReady?.(b);
      }
    }
  }
}

export function describeBaseArtillery(building: BuildingEntity): BaseArtillerySpec | null {
  if (building.type !== 'base_artillery') return null;
  const cfg = getBaseArtilleryConfig();

  if (building.status !== 'completed') {
    const rem = Math.max(0, building.buildTimeSec - building.buildProgressSec);
    const ratio =
      building.buildTimeSec > 0
        ? Math.max(0, Math.min(1, building.buildProgressSec / building.buildTimeSec))
        : 0;
    return {
      phase: 'constructing',
      remainingSec: rem,
      totalSec: building.buildTimeSec,
      progressRatio: ratio,
      canFire: false,
      splashRadiusTiles: cfg.splashRadiusTiles,
      baseDamage: cfg.baseDamage,
      hqCapPercent: Math.round(cfg.hqMaxHpDamageRatio * 100),
      statusLabel: `Bau läuft (${formatTimerMMSS(rem)})`,
      lockedReason: 'Gebäude befindet sich noch im Bau'
    };
  }

  const phase = building.artilleryPhase ?? 'charging';
  const totalSec =
    building.artilleryTotalSec ??
    (phase === 'cooldown' ? cfg.fireCooldownSec : cfg.initialChargeSec);
  const remainingSec = Math.max(0, building.artilleryTimerSec ?? 0);

  if (building.sellingRemainingSec !== null) {
    return {
      phase,
      remainingSec,
      totalSec,
      progressRatio: 0,
      canFire: false,
      splashRadiusTiles: cfg.splashRadiusTiles,
      baseDamage: cfg.baseDamage,
      hqCapPercent: Math.round(cfg.hqMaxHpDamageRatio * 100),
      statusLabel: 'Abriss aktiv',
      lockedReason: 'Abriss aktiv'
    };
  }

  if (phase === 'ready' && remainingSec <= 0) {
    return {
      phase: 'ready',
      remainingSec: 0,
      totalSec,
      progressRatio: 1,
      canFire: true,
      splashRadiusTiles: cfg.splashRadiusTiles,
      baseDamage: cfg.baseDamage,
      hqCapPercent: Math.round(cfg.hqMaxHpDamageRatio * 100),
      statusLabel: 'FEUERBEREIT',
      lockedReason: null
    };
  }

  const ratio = totalSec > 0 ? Math.max(0, Math.min(1, 1 - remainingSec / totalSec)) : 0;
  const phaseLabel = phase === 'cooldown' ? 'Cooldown' : 'Ladephase';
  return {
    phase,
    remainingSec,
    totalSec,
    progressRatio: ratio,
    canFire: false,
    splashRadiusTiles: cfg.splashRadiusTiles,
    baseDamage: cfg.baseDamage,
    hqCapPercent: Math.round(cfg.hqMaxHpDamageRatio * 100),
    statusLabel: `${phaseLabel}: ${formatTimerMMSS(remainingSec)}`,
    lockedReason: `${phaseLabel} aktiv (${formatTimerMMSS(remainingSec)})`
  };
}

export function fireBaseArtillery(
  building: BuildingEntity,
  targetWorld: Vec2,
  map: GameMapData,
  strikes: ArtilleryStrike[]
): { ok: boolean; reason: string; strike?: ArtilleryStrike } {
  if (building.type !== 'base_artillery') {
    return { ok: false, reason: 'Gebäude ist keine Basis-Artillerie' };
  }
  if (building.hp <= 0 || building.status !== 'completed') {
    return { ok: false, reason: 'Basis-Artillerie ist noch nicht fertiggestellt' };
  }
  if (building.sellingRemainingSec !== null) {
    return { ok: false, reason: 'Abriss der Basis-Artillerie ist aktiv' };
  }
  if (building.artilleryPhase !== 'ready' || (building.artilleryTimerSec ?? 0) > 0) {
    const rem = Math.ceil(building.artilleryTimerSec ?? 0);
    return { ok: false, reason: `Basis-Artillerie lädt noch (${formatTimerMMSS(rem)})` };
  }

  const cfg = getBaseArtilleryConfig();
  const clampedX = Math.max(0, Math.min(map.worldWidth, targetWorld.x));
  const clampedY = Math.max(0, Math.min(map.worldHeight, targetWorld.y));
  const origin = getBuildingCenterPx(building, map.tileSize);

  building.turretAngle = Math.atan2(clampedY - origin.y, clampedX - origin.x);
  building.artilleryPhase = 'cooldown';
  building.artilleryTimerSec = cfg.fireCooldownSec;
  building.artilleryTotalSec = cfg.fireCooldownSec;

  const strike: ArtilleryStrike = {
    id: nextArtilleryStrikeId++,
    owner: building.owner,
    planet: building.planet,
    startX: origin.x,
    startY: origin.y,
    targetX: clampedX,
    targetY: clampedY,
    elapsedSec: 0,
    flightTimeSec: cfg.flightTimeSec,
    splashRadiusTiles: cfg.splashRadiusTiles,
    baseDamage: cfg.baseDamage,
    hqMaxHpDamageRatio: cfg.hqMaxHpDamageRatio
  };
  strikes.push(strike);

  return {
    ok: true,
    reason: `Basis-Artillerie abgefeuert! Einschlag in ${cfg.flightTimeSec.toFixed(1)}s (4:00 Cooldown)`,
    strike
  };
}

/**
 * Aktualisiert fliegende Artillerie-Geschosse und löst beim Einschlag den globalen
 * 5-Felder-Flächenschaden inklusive striktem 80-%-HQ-Schadensdeckel aus.
 */
export function updateArtilleryStrikes(
  dtSec: number,
  nowMs: number,
  planet: PlanetId,
  map: GameMapData,
  strikes: ArtilleryStrike[],
  units: UnitEntity[],
  buildings: BuildingEntity[],
  explosions: ExplosionEffect[],
  onPlanetUnderAttack: (planet: PlanetId, victimOwner: OwnerId, x: number, y: number) => void
): void {
  const ts = map.tileSize;
  for (let i = strikes.length - 1; i >= 0; i--) {
    const s = strikes[i];
    s.elapsedSec += dtSec;
    if (s.elapsedSec < s.flightTimeSec) continue;

    strikes.splice(i, 1);
    const radiusPx = s.splashRadiusTiles * ts;

    explosions.push({
      x: s.targetX,
      y: s.targetY,
      radius: radiusPx,
      color: '#F97316',
      createdAt: nowMs,
      durationMs: 1200,
      kind: 'artillery_blast'
    });

    for (let uIdx = 0; uIdx < units.length; uIdx++) {
      const u = units[uIdx];
      if (u.hp <= 0) continue;
      if (Math.hypot(u.x - s.targetX, u.y - s.targetY) <= radiusPx) {
        applyShieldAndHpDamage(u, s.baseDamage, 'kinetic');
        u.lastDamagedAtMs = nowMs;
        u.lastAttackerUnitId = null;
        u.lastAttackerOwner = s.owner;
        onPlanetUnderAttack(planet, u.owner, u.x, u.y);
      }
    }

    for (let bIdx = 0; bIdx < buildings.length; bIdx++) {
      const b = buildings[bIdx];
      if (b.hp <= 0) continue;
      if (distancePointToBuildingPx(s.targetX, s.targetY, b, ts) > radiusPx) continue;

      const isHq = b.type === 'hq' || b.type === 'moon_outpost';
      if (isHq) {
        const maxHqHpDamage = Math.floor(b.maxHp * s.hqMaxHpDamageRatio);
        const hpBefore = b.hp;
        applyShieldAndHpDamage(b, Math.min(s.baseDamage, maxHqHpDamage), 'kinetic');
        const minHpAfter = hpBefore - maxHqHpDamage;
        if (b.hp < minHpAfter) {
          b.hp = minHpAfter;
        }
      } else {
        applyShieldAndHpDamage(b, s.baseDamage, 'kinetic');
      }

      b.lastDamagedAtMs = nowMs;
      b.lastAttackerUnitId = null;
      b.lastAttackerOwner = s.owner;
      const center = getBuildingCenterPx(b, ts);
      onPlanetUnderAttack(planet, b.owner, center.x, center.y);
    }
  }
}

/**
 * Liefert alle aktiven globalen 30-Sekunden-Countdowns und feuerbereite / anfliegende
 * gegnerische Basis-Artillerien über beide Planeten für die HUD-Warnanzeige.
 */
export function collectGlobalArtilleryWarnings(
  viewerOwner: OwnerId,
  earthBuildings: readonly BuildingEntity[],
  moonBuildings: readonly BuildingEntity[],
  earthTileSize: number,
  moonTileSize: number,
  earthStrikes: readonly ArtilleryStrike[] = [],
  moonStrikes: readonly ArtilleryStrike[] = []
): GlobalArtilleryWarning[] {
  const threshold = getBaseArtilleryConfig().warningThresholdSec;
  const out: GlobalArtilleryWarning[] = [];

  for (const s of [...earthStrikes, ...moonStrikes]) {
    if (!areEnemies(viewerOwner, s.owner)) continue;
    out.push({
      buildingId: -s.id,
      owner: s.owner,
      planet: s.planet,
      x: s.targetX,
      y: s.targetY,
      phase: 'incoming',
      remainingSec: Math.max(0, s.flightTimeSec - s.elapsedSec)
    });
  }

  const scan = (list: readonly BuildingEntity[], ts: number) => {
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (b.type !== 'base_artillery' || b.status !== 'completed' || b.hp <= 0) continue;
      if (!areEnemies(viewerOwner, b.owner)) continue;

      const c = getBuildingCenterPx(b, ts);
      if (b.artilleryPhase === 'ready') {
        out.push({
          buildingId: b.id,
          owner: b.owner,
          planet: b.planet,
          x: c.x,
          y: c.y,
          phase: 'ready',
          remainingSec: 0
        });
      } else if (
        (b.artilleryPhase === 'charging' || b.artilleryPhase === 'cooldown') &&
        typeof b.artilleryTimerSec === 'number' &&
        b.artilleryTimerSec > 0 &&
        b.artilleryTimerSec <= threshold
      ) {
        out.push({
          buildingId: b.id,
          owner: b.owner,
          planet: b.planet,
          x: c.x,
          y: c.y,
          phase: b.artilleryPhase,
          remainingSec: b.artilleryTimerSec
        });
      }
    }
  };

  scan(earthBuildings, earthTileSize);
  scan(moonBuildings, moonTileSize);
  out.sort((a, b) => a.remainingSec - b.remainingSec);
  return out;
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
