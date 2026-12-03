import type { TechUpgradeId } from '../config';
import type {
  BuildingWeaponModeSwitchSpec,
  TechUpgradeSpec
} from '../simulation/combatSystems';

export interface TechAndWeaponSectionCallbacks {
  onSwitchBuildingWeaponMode: (buildingId: number) => void;
  onBuyTechUpgrade: (upgradeId: TechUpgradeId, buildingId?: number) => void;
}

/**
 * Rendert im Gebäude-Steuerungspanel:
 * 1. Kinetik-/Energiewaffen-Umschaltung für stationäre Verteidigungstürme (5s Umbau, Cooldown, +MW)
 * 2. Permanente Labor- & Einheiten-Upgrades (Energiewaffen, Fahrzeugtransport, Feuerkraft)
 */
export function renderTurretWeaponModeSection(
  container: HTMLElement,
  buildingId: number,
  ws: BuildingWeaponModeSwitchSpec,
  callbacks: TechAndWeaponSectionCallbacks
): void {
  if (!ws.extensionUnlocked) return;

  const header = document.createElement('div');
  header.className = 'upgrade-section-label';
  header.textContent = 'WAFFENTYP (KINETIK / ENERGIE)';
  container.appendChild(header);

  const isEnergy = ws.currentMode === 'energy';
  const pill = document.createElement('div');
  pill.className = `turret-mode-pill ${isEnergy ? 'mode-energy' : 'mode-kinetic'}`;
  pill.innerHTML = `
    <span class="turret-mode-badge">${isEnergy ? 'ENERGIE' : 'KINETIK'}</span>
    <span class="turret-mode-meta">${isEnergy ? `Stark vs. Schilde · +${ws.energyExtraMw} MW` : 'Stark vs. HP/Panzerung'}</span>
  `;
  container.appendChild(pill);

  if (ws.switchRemainingSec > 0 && ws.targetMode) {
    const pct = Math.max(
      0,
      Math.min(100, Math.round((1 - ws.switchRemainingSec / ws.switchTotalSec) * 100))
    );
    const label = ws.targetMode === 'energy' ? 'ENERGIE' : 'KINETIK';
    const box = document.createElement('div');
    box.className = `upgrade-progress-box ${ws.targetMode === 'energy' ? 'weapon-reconfig-energy' : ''}`;
    box.style.setProperty('--upgrade-progress', `${pct}%`);
    box.innerHTML = `
      <div class="upgrade-progress-top">
        <span>Umrüstung → ${label}</span>
        <span>${ws.switchRemainingSec.toFixed(1)}s</span>
      </div>
      <div class="upgrade-progress-track"><div class="upgrade-progress-fill"></div></div>
      <div class="upgrade-btn-sub"><span>Turm feuert während der Umrüstung nicht</span></div>
    `;
    container.appendChild(box);
    return;
  }

  if (ws.cooldownRemainingSec > 0) {
    const pct = Math.max(
      0,
      Math.min(100, Math.round((ws.cooldownRemainingSec / ws.cooldownTotalSec) * 100))
    );
    const box = document.createElement('div');
    box.className = 'upgrade-progress-box cooldown-box';
    box.style.setProperty('--upgrade-progress', `${pct}%`);
    box.innerHTML = `
      <div class="upgrade-progress-top">
        <span>Waffenwechsel-Cooldown</span>
        <span>${Math.ceil(ws.cooldownRemainingSec)}s</span>
      </div>
      <div class="upgrade-progress-track"><div class="upgrade-progress-fill cooldown-fill"></div></div>
    `;
    container.appendChild(box);
  }

  const nextLabel = ws.nextMode === 'energy' ? 'Energiewaffe' : 'Kinetikwaffe';
  const effectText =
    ws.nextMode === 'energy'
      ? `Stark vs. Schilde · +${ws.energyExtraMw} MW dauerhaft · ${ws.switchTotalSec}s Umbau · ${ws.cooldownTotalSec}s CD`
      : `Stark vs. HP/Panzerung · -${ws.energyExtraMw} MW · ${ws.switchTotalSec}s Umbau · ${ws.cooldownTotalSec}s CD`;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = [
    'upgrade-action-btn weapon-switch-btn',
    ws.nextMode === 'energy' ? 'switch-to-energy' : 'switch-to-kinetic',
    !ws.canSwitch ? 'locked' : '',
    ws.lockedReason === null && !ws.affordable ? 'unaffordable' : ''
  ]
    .filter(Boolean)
    .join(' ');
  btn.disabled = !ws.canSwitch;
  btn.innerHTML = `
    <div class="upgrade-btn-top">
      <span class="upgrade-btn-name">⚡ Auf ${nextLabel}</span>
      <span class="upgrade-btn-cost upgrade-cost-fe">${ws.switchCostFe} Fe</span>
    </div>
    <div class="upgrade-btn-sub">
      <span class="upgrade-btn-effect">${effectText}</span>
    </div>
    ${ws.lockedReason ? `<div class="upgrade-btn-lock">${ws.lockedReason}</div>` : ''}
  `;
  btn.addEventListener('click', () => callbacks.onSwitchBuildingWeaponMode(buildingId));
  container.appendChild(btn);
}

export function renderTechUpgradesSection(
  container: HTMLElement,
  buildingId: number,
  upgrades: TechUpgradeSpec[],
  sectionTitle: string,
  callbacks: TechAndWeaponSectionCallbacks
): void {
  if (upgrades.length === 0) return;

  const header = document.createElement('div');
  header.className = 'upgrade-section-label';
  header.textContent = sectionTitle;
  container.appendChild(header);

  for (const up of upgrades) {
    if (up.installed) {
      const activeEl = document.createElement('div');
      activeEl.className = 'extension-active-pill tech-active-pill';
      activeEl.innerHTML = `
        <div class="extension-active-title">✓ ${up.name}</div>
        <div class="extension-active-desc">${up.description}</div>
      `;
      container.appendChild(activeEl);
      continue;
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = [
      'upgrade-action-btn tech-upgrade-btn',
      !up.unlocked ? 'locked' : '',
      up.unlocked && !up.affordable ? 'unaffordable' : ''
    ]
      .filter(Boolean)
      .join(' ');
    btn.disabled = !up.canPurchase;
    btn.title = up.description;
    const costClass = up.costHe3 > 0 && up.costMetal <= 0 ? 'upgrade-cost-he3' : 'upgrade-cost-fe';
    const costText =
      up.costHe3 > 0 && up.costMetal > 0
        ? `${up.costMetal} Fe · ${up.costHe3} ³He`
        : up.costHe3 > 0
          ? `${up.costHe3} ³He`
          : `${up.costMetal} Fe`;
    btn.innerHTML = `
      <div class="upgrade-btn-top">
        <span class="upgrade-btn-name">${up.name}</span>
        <span class="upgrade-btn-cost ${costClass}">${costText}</span>
      </div>
      <div class="upgrade-btn-sub">
        <span class="upgrade-btn-effect">${up.description}</span>
      </div>
      ${up.lockedReason ? `<div class="upgrade-btn-lock">${up.lockedReason}</div>` : ''}
    `;
    btn.addEventListener('click', () => callbacks.onBuyTechUpgrade(up.id, buildingId));
    container.appendChild(btn);
  }
}
