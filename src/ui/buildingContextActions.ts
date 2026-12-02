import {
  BUILDINGS_CONFIG,
  getBuildingDefinition,
  getProducibleUnitsForBuilding,
  getUnitDefinition,
  UNIT_SHORT_NAMES,
  type UnitTypeId
} from '../config';
import type { BuildingEntity, PlanetId, PlayerEconomy } from '../types/game';

/**
 * Formatiert die kompakte Detailzeile für das aktuell ausgewählte Gebäude im unteren HUD.
 */
export function formatBuildingSelectionMeta(
  building: BuildingEntity,
  economy: PlayerEconomy,
  activePlanet: PlanetId
): string {
  const def = getBuildingDefinition(building.type);
  const pEnergy = economy.planets[activePlanet];
  const energyEff =
    building.type === 'fusion_reactor'
      ? economy.he3BoostActive
        ? def.energy
        : (def.energyIdle ?? 20)
      : def.energy;
  const energyLabel = energyEff === 0 ? '0 E' : energyEff > 0 ? `+${energyEff} E` : `${energyEff} E`;
  const hpText = `HP ${Math.ceil(building.hp)}/${building.maxHp}`;

  if (building.status === 'constructing') {
    return `Bauzeit ${building.buildTimeSec}s${pEnergy.isLowPower ? ' (Energiemangel: -50%)' : ''} · ${hpText}`;
  }
  if (getProducibleUnitsForBuilding(building.type).length > 0) {
    return `${hpText} · ${energyLabel} · Kurzes Tippen auf Karte setzt Sammelpunkt`;
  }
  if (building.type === 'metal_refinery') {
    const harvStatus = building.harvesterId
      ? 'Erzsammler aktiv'
      : building.harvesterRespawnActive
        ? `Nachbau läuft (${Math.ceil(12 - building.harvesterRespawnTimer)}s)`
        : building.autoRespawnEnabled
          ? 'Wartet auf 100 Metall'
          : 'Auto-Respawn pausiert';
    return `${hpText} · ${energyLabel} · ${harvStatus}`;
  }
  if (building.type === 'he3_extractor') {
    const nextPodSec = Math.max(0, Math.ceil((def.catapultIntervalSec ?? 30) - building.catapultTimerSec));
    return `${hpText} · ${energyLabel} · Lager: ${Math.floor(building.storedHe3)} ³He · Katapult in ${nextPodSec}s`;
  }
  if (building.type === 'fusion_reactor') {
    const status = economy.he3BoostActive
      ? '³He-Fusionsboost AKTIV (+25% Reaktor-E · +30% Turm-Feuerrate · -25% Turm-Schaden)'
      : 'Kein ³He auf Erde (Grundbetrieb +20 E)';
    return `${hpText} · ${energyLabel} · ${status}`;
  }
  if (building.type === 'turret_ground' || building.type === 'turret_aa') {
    const spike = def.firingEnergySpike ?? 5;
    const fireEnergy = building.isFiring
      ? `${energyEff - spike} E (FEUERT +${spike} E)`
      : `${energyLabel} (+${spike} E im Feuer)`;
    const lowPowerNote = pEnergy.isLowPower ? ' · Energiemangel: -50 % Feuerrate' : '';
    return `${hpText} · ${fireEnergy} · RW ${def.range}F${lowPowerNote}`;
  }
  if (building.type === 'wall') {
    return `${hpText} · 0 E · Blockiert Bodentruppen & lenkt Bodenfeuer um`;
  }
  if (building.type === 'moon_outpost') {
    return `${hpText} · ${energyLabel} · +${def.passiveMetalPerSec ?? 5} M/s · 41×41 Mond-Bauzone (max. 1)`;
  }
  return `${hpText} · ${energyLabel} · Sicht ${def.sight}F`;
}

export interface BuildingContextCallbacks {
  onEnqueueUnit: (buildingId: number, unitType: UnitTypeId) => void;
  onCancelQueueItem: (buildingId: number, queueIndex: number) => void;
  onToggleHarvesterRespawn: (buildingId: number) => void;
  onToggleSellBuilding: (buildingId: number) => void;
}

/**
 * Schlüssel ausschließlich für die festen unteren Gebäude-Schaltflächen (ohne Warteschlangen-Fortschritt),
 * damit Rekrutierungsbuttons beim Hinzufügen oder Trainieren weder verrutschen noch neu gebaut werden.
 */
export function buildBuildingContextKey(building: BuildingEntity, economy: PlayerEconomy): string {
  const sellKey = building.sellingRemainingSec !== null ? building.sellingRemainingSec.toFixed(0) : '-';
  return `B|${building.id}|${building.status}|${building.autoRespawnEnabled}|${sellKey}|${Math.floor(economy.metal / 20)}`;
}

/**
 * Separater Schlüssel für das Warteschlangen-Band direkt über den Rekrutierungsbuttons.
 */
export function buildProductionQueueKey(building: BuildingEntity): string {
  if (building.status !== 'completed' || building.productionQueue.length === 0) {
    return '';
  }
  return building.productionQueue
    .map((q, idx) =>
      idx === 0
        ? `${q.id}:${Math.floor((q.elapsedSec / Math.max(0.1, q.totalTimeSec)) * 25)}`
        : `${q.id}`
    )
    .join(',');
}

/**
 * Erzeugt ausschließlich die fest positionierten unteren Kontext-Schaltflächen
 * (Rekrutierung für Kaserne / Fabrik / Luftwaffenstützpunkt / Raumhafen, Auto-Respawn, Abriss).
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

/**
 * Rendert das getrennte Produktions-Warteschlangen-Band direkt über den festen Rekrutierungsbuttons.
 */
export function renderProductionQueueBand(
  queueBar: HTMLElement,
  building: BuildingEntity,
  callbacks: BuildingContextCallbacks
): void {
  if (building.status !== 'completed' || building.productionQueue.length === 0) {
    queueBar.classList.add('hidden');
    queueBar.innerHTML = '';
    return;
  }

  queueBar.innerHTML = '';
  queueBar.classList.remove('hidden');

  const label = document.createElement('span');
  label.className = 'queue-band-label';
  label.textContent = `WARTESCHLANGE (${building.productionQueue.length}/6)`;
  queueBar.appendChild(label);

  const strip = document.createElement('div');
  strip.className = 'queue-strip';

  building.productionQueue.forEach((item, idx) => {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = idx === 0 ? 'queue-pill queue-active' : 'queue-pill';
    const pct = Math.min(100, Math.round((item.elapsedSec / Math.max(0.1, item.totalTimeSec)) * 100));
    if (idx === 0) {
      pill.style.setProperty('--queue-progress', `${pct}%`);
      pill.textContent = `${UNIT_SHORT_NAMES[item.unitType]} ${pct}% ✕`;
    } else {
      pill.textContent = `${UNIT_SHORT_NAMES[item.unitType]} ✕`;
    }
    pill.title = 'Klicken zum Abbrechen (100 % Metall erstattet)';
    pill.addEventListener('click', () => callbacks.onCancelQueueItem(building.id, idx));
    strip.appendChild(pill);
  });

  queueBar.appendChild(strip);
}
