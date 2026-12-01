import {
  BUILDINGS_CONFIG,
  getBuildingDefinition,
  getProducibleUnitsForBuilding,
  getUnitDefinition,
  UNIT_SHORT_NAMES,
  type UnitTypeId
} from '../config';
import type { BuildingEntity, PlayerEconomy } from '../types/game';

export interface BuildingContextCallbacks {
  onEnqueueUnit: (buildingId: number, unitType: UnitTypeId) => void;
  onCancelQueueItem: (buildingId: number, queueIndex: number) => void;
  onToggleHarvesterRespawn: (buildingId: number) => void;
  onToggleSellBuilding: (buildingId: number) => void;
}

export function buildBuildingContextKey(building: BuildingEntity, economy: PlayerEconomy): string {
  const queueKey = building.productionQueue
    .map((q) => `${q.id}:${Math.floor((q.elapsedSec / Math.max(0.1, q.totalTimeSec)) * 20)}`)
    .join(',');
  const sellKey = building.sellingRemainingSec !== null ? building.sellingRemainingSec.toFixed(0) : '-';
  return `B|${building.id}|${building.status}|${building.autoRespawnEnabled}|${sellKey}|${queueKey}|${Math.floor(economy.metal / 20)}`;
}

/**
 * Erzeugt die Kontext-Schaltflächen für ausgewählte Gebäude
 * (Einheitenproduktion & Warteschlange, Raffinerie Auto-Respawn-Toggle, Gebäude-Abriss).
 */
export function renderBuildingContextActions(
  container: HTMLElement,
  building: BuildingEntity,
  economy: PlayerEconomy,
  callbacks: BuildingContextCallbacks
): void {
  const def = getBuildingDefinition(building.type);
  const producibleUnits = getProducibleUnitsForBuilding(building.type);

  container.innerHTML = '';
  container.classList.remove('hidden');

  if (building.status === 'completed' && producibleUnits.length > 0) {
    const prodRow = document.createElement('div');
    prodRow.className = 'prod-buttons';

    for (const unitType of producibleUnits) {
      const uDef = getUnitDefinition(unitType);
      const cost = uDef.cost ?? 0;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hud-btn prod-btn';
      btn.disabled = economy.metal < cost;
      btn.innerHTML = `<span class="prod-name">${UNIT_SHORT_NAMES[unitType]}</span><span class="prod-cost">${cost} M · ${uDef.buildTime ?? 0}s</span>`;
      btn.addEventListener('click', () => callbacks.onEnqueueUnit(building.id, unitType));
      prodRow.appendChild(btn);
    }
    container.appendChild(prodRow);

    if (building.productionQueue.length > 0) {
      const qRow = document.createElement('div');
      qRow.className = 'queue-strip';
      building.productionQueue.forEach((item, idx) => {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = idx === 0 ? 'queue-pill queue-active' : 'queue-pill';
        const pct = Math.round((item.elapsedSec / Math.max(0.1, item.totalTimeSec)) * 100);
        pill.textContent =
          idx === 0
            ? `${UNIT_SHORT_NAMES[item.unitType]} ${pct}% ✕`
            : `${UNIT_SHORT_NAMES[item.unitType]} ✕`;
        pill.addEventListener('click', () => callbacks.onCancelQueueItem(building.id, idx));
        qRow.appendChild(pill);
      });
      container.appendChild(qRow);
    }
  }

  if (building.type === 'metal_refinery' && building.status === 'completed') {
    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = building.autoRespawnEnabled
      ? 'hud-btn btn-respawn-on'
      : 'hud-btn btn-respawn-off';
    toggleBtn.textContent = building.autoRespawnEnabled
      ? 'Auto-Respawn: AN (100 M)'
      : 'Auto-Respawn: AUS';
    toggleBtn.addEventListener('click', () => callbacks.onToggleHarvesterRespawn(building.id));
    container.appendChild(toggleBtn);
  }

  if (def.sellable) {
    const refund = Math.round((def.cost ?? 0) * BUILDINGS_CONFIG.buildingRules.sellRefundRatio);
    const sellBtn = document.createElement('button');
    sellBtn.type = 'button';
    sellBtn.className =
      building.sellingRemainingSec !== null ? 'hud-btn btn-sell-active' : 'hud-btn btn-sell';
    sellBtn.textContent =
      building.sellingRemainingSec !== null
        ? `Abriss abbrechen (${Math.ceil(building.sellingRemainingSec)}s)`
        : `Abreißen (+${refund} M)`;
    sellBtn.addEventListener('click', () => callbacks.onToggleSellBuilding(building.id));
    container.appendChild(sellBtn);
  }
}
