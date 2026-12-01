import { getBuildingDefinition, MAP_ECONOMY_CONFIG } from '../config';
import type { BuildingEntity, OwnerId, PlayerEconomy } from '../types/game';

interface OreDeliveryRecord {
  timeSec: number;
  amount: number;
}

const oreDeliveryLogs: Record<OwnerId, OreDeliveryRecord[]> = {
  player: [],
  opponent: []
};

const INCOME_WINDOW_SEC = 25;

export function createPlayerEconomy(owner: OwnerId): PlayerEconomy {
  oreDeliveryLogs[owner] = [];
  return {
    owner,
    metal: MAP_ECONOMY_CONFIG.economy.startMetal,
    passiveMetalPerSec: 0,
    energyProduced: 0,
    energyConsumed: 0,
    energyBalance: 0,
    isLowPower: false,
    speedMultiplier: 1.0,
    recentOreMetalPerSec: 0
  };
}

/**
 * Berechnet Energiebilanz, passives HQ-Grundeinkommen (+5 Metall/s) und
 * Low-Power-Multiplikator (0.5 bei Energiemangel < 0) aus allen fertigen Erd-Gebäuden.
 */
export function recalculateEconomyStats(
  economy: PlayerEconomy,
  buildings: BuildingEntity[]
): void {
  let produced = 0;
  let consumed = 0;
  let passiveMetal = 0;

  for (const b of buildings) {
    if (b.owner !== economy.owner || b.status !== 'completed') continue;
    const def = getBuildingDefinition(b.type);

    if (def.passiveMetalPerSec) {
      passiveMetal += def.passiveMetalPerSec;
    }

    // Fusionsreaktor liefert ohne ³He-Vorrat in Meilenstein 2 seine Grundenergie (energyIdle = +20)
    const effectiveEnergy = b.type === 'fusion_reactor' ? (def.energyIdle ?? 20) : def.energy;

    if (effectiveEnergy >= 0) {
      produced += effectiveEnergy;
    } else {
      consumed += Math.abs(effectiveEnergy);
    }
  }

  economy.passiveMetalPerSec = passiveMetal;
  economy.energyProduced = produced;
  economy.energyConsumed = consumed;
  economy.energyBalance = produced - consumed;
  economy.isLowPower = economy.energyBalance < 0;
  economy.speedMultiplier = economy.isLowPower
    ? MAP_ECONOMY_CONFIG.economy.lowPowerPenaltyMult
    : 1.0;
}

/**
 * Aktualisiert passives Metall-Einkommen und gleitende Erz-Einkommensrate.
 */
export function updateEconomy(
  economy: PlayerEconomy,
  dtSec: number,
  simTimeSec: number
): void {
  if (economy.passiveMetalPerSec > 0) {
    economy.metal += economy.passiveMetalPerSec * dtSec;
  }

  const log = oreDeliveryLogs[economy.owner];
  const cutoff = simTimeSec - INCOME_WINDOW_SEC;
  while (log.length > 0 && log[0].timeSec < cutoff) {
    log.shift();
  }

  let delivered = 0;
  for (let i = 0; i < log.length; i++) {
    delivered += log[i].amount;
  }
  const windowDuration = Math.max(1, Math.min(INCOME_WINDOW_SEC, simTimeSec));
  economy.recentOreMetalPerSec = delivered / windowDuration;
}

export function recordOreDelivery(
  economy: PlayerEconomy,
  amount: number,
  simTimeSec: number
): void {
  economy.metal += amount;
  oreDeliveryLogs[economy.owner].push({ timeSec: simTimeSec, amount });
}

export function canAfford(economy: PlayerEconomy, cost: number): boolean {
  return economy.metal >= cost;
}

export function spendMetal(economy: PlayerEconomy, cost: number): boolean {
  if (economy.metal < cost) return false;
  economy.metal -= cost;
  return true;
}

export function refundMetal(economy: PlayerEconomy, amount: number): void {
  economy.metal += amount;
}
