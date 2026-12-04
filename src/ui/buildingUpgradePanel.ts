import type { TechUpgradeId } from '../config';
import { describeBaseArtillery } from '../simulation/baseArtillery';
import {
  describeBuildingExtensions,
  describeBuildingUpgrade,
  isCommandBaseType,
  type BuildingExtensionSpec,
  type BuildingUpgradeSpec
} from '../simulation/buildingUpgrades';
import {
  describeBuildingWeaponModeSwitch,
  describeTechUpgradesForBuilding
} from '../simulation/combatSystems';
import { getPlanetMetal } from '../simulation/economy';
import {
  describeReactorOverclock,
  describeTurretModeSwitch,
  formatTimerMMSS,
  getTurretModeWeaponSpec,
  type ReactorOverclockSpec,
  type TurretModeSwitchSpec
} from '../simulation/reactorAndTurretMechanics';
import type { BuildingEntity, BuildingExtensionId, PlayerEconomy } from '../types/game';
import { renderBaseArtilleryMenuSection } from './artilleryHud';
import { applyAccordionExpanded, type BuildingMenuTabId } from './buildingContextActions';
import { renderTechUpgradesSection, renderTurretWeaponModeSection } from './techUpgradeSection';

export interface BuildingUpgradeCallbacks {
  onUpgradeBuilding: (buildingId: number) => void;
  onBuyBuildingExtension: (buildingId: number, extensionId: BuildingExtensionId) => void;
  onActivateReactorOverclock: (buildingId: number) => void;
  onSwitchTurretMode: (buildingId: number) => void;
  onSwitchBuildingWeaponMode: (buildingId: number) => void;
  onBuyTechUpgrade: (upgradeId: TechUpgradeId, buildingId?: number) => void;
  onToggleArtilleryTargetMode: (buildingId: number) => void;
}

/**
 * Steuert die zwei getrennten, aufklappbaren Gebäudemenü-Reiter direkt unter der Minimap:
 * 1. `GEBÄUDE-UPGRADES` (Stufe 1→2→3, Turm-Modus, Reaktor-Overclocking)
 * 2. `ERWEITERUNGEN` / `FORSCHUNG` (Gebäudeerweiterungen, Waffentyp-Umrüstung, Einheiten-Upgrades)
 */
export class BuildingUpgradePanelController {
  private readonly upgradePanel = document.getElementById('building-upgrade-panel') as HTMLElement;
  private readonly upgradeToggle = document.getElementById('building-upgrade-toggle') as HTMLButtonElement;
  private readonly upgradeTitle = document.getElementById('building-upgrade-title') as HTMLSpanElement;
  private readonly upgradeLevel = document.getElementById('building-upgrade-level') as HTMLSpanElement;
  private readonly upgradeBody = document.getElementById('building-upgrade-body') as HTMLDivElement;

  private readonly extPanel = document.getElementById('building-extensions-panel') as HTMLElement;
  private readonly extToggle = document.getElementById('building-extensions-toggle') as HTMLButtonElement;
  private readonly extTitle = document.getElementById('building-extensions-title') as HTMLSpanElement;
  private readonly extBadge = document.getElementById('building-extensions-badge') as HTMLSpanElement;
  private readonly extBody = document.getElementById('building-extensions-body') as HTMLDivElement;

  private readonly callbacks: BuildingUpgradeCallbacks;
  private readonly onToggleTab: (tab: BuildingMenuTabId) => void;
  private lastKey = '';

  constructor(
    callbacks: BuildingUpgradeCallbacks,
    onToggleTab: (tab: BuildingMenuTabId) => void
  ) {
    this.callbacks = callbacks;
    this.onToggleTab = onToggleTab;
    this.upgradeToggle.addEventListener('click', () => this.onToggleTab('upgrade'));
    this.extToggle.addEventListener('click', () => this.onToggleTab('extensions'));
  }

  clear(): void {
    if (this.lastKey === '') return;
    this.upgradePanel.classList.add('hidden');
    this.upgradeBody.innerHTML = '';
    this.extPanel.classList.add('hidden');
    this.extBody.innerHTML = '';
    this.lastKey = '';
  }

  sync(
    building: BuildingEntity | null,
    economy: PlayerEconomy,
    allBuildings: BuildingEntity[],
    activeTab: BuildingMenuTabId | null,
    artilleryTargetBuildingId: number | null = null
  ): void {
    if (!building || building.owner !== 'player') {
      this.clear();
      return;
    }

    const spec = describeBuildingUpgrade(building, economy, allBuildings);
    const extensions = describeBuildingExtensions(building, economy);
    const overclock = describeReactorOverclock(building, economy);
    const turretSwitch = describeTurretModeSwitch(building);
    const weaponSwitch = describeBuildingWeaponModeSwitch(building, economy);
    const techUpgrades = describeTechUpgradesForBuilding(building, economy);
    const artillerySpec = describeBaseArtillery(building);
    const artilleryTargetActive =
      artillerySpec !== null && artilleryTargetBuildingId === building.id;

    const hasExtSection =
      extensions.length > 0 || techUpgrades.length > 0 || Boolean(weaponSwitch?.extensionUnlocked);

    applyAccordionExpanded(this.upgradePanel, this.upgradeToggle, activeTab === 'upgrade');
    applyAccordionExpanded(this.extPanel, this.extToggle, activeTab === 'extensions');

    const metalBucket = Math.floor(getPlanetMetal(economy, building.planet) / 5);
    const he3EarthBucket = Math.floor(economy.he3Earth / 5);
    const he3MoonBucket = Math.floor(economy.he3Moon / 5);
    const progBucket =
      spec.upgradingToLevel !== null ? Math.floor(spec.upgradeProgressRatio * 25) : -1;
    const extKey = extensions
      .map((e) => `${e.id}:${e.installed ? 1 : 0}:${e.canPurchase ? 1 : 0}`)
      .join(',');
    const techKey = techUpgrades
      .map((t) => `${t.id}:${t.installed ? 1 : 0}:${t.canPurchase ? 1 : 0}`)
      .join(',');
    const ocKey = overclock
      ? `${Math.ceil(overclock.activeRemainingSec)}:${Math.ceil(overclock.cooldownRemainingSec)}:${overclock.canActivate ? 1 : 0}`
      : '-';
    const turretKey = turretSwitch
      ? `${turretSwitch.currentMode}:${turretSwitch.targetMode ?? '-'}:${Math.ceil(turretSwitch.reconfigureRemainingSec * 5)}:${Math.ceil(turretSwitch.cooldownRemainingSec)}:${turretSwitch.canSwitch ? 1 : 0}`
      : '-';
    const weaponKey = weaponSwitch
      ? `${weaponSwitch.extensionUnlocked ? 1 : 0}:${weaponSwitch.currentMode}:${weaponSwitch.targetMode ?? '-'}:${Math.ceil(weaponSwitch.switchRemainingSec * 5)}:${Math.ceil(weaponSwitch.cooldownRemainingSec)}:${weaponSwitch.canSwitch ? 1 : 0}`
      : '-';
    const artKey = artillerySpec
      ? `${artillerySpec.phase}:${Math.ceil(artillerySpec.remainingSec)}:${artillerySpec.canFire ? 1 : 0}:${artilleryTargetActive ? 1 : 0}`
      : '-';

    const key = [
      building.id,
      building.type,
      building.status,
      spec.currentLevel,
      spec.upgradingToLevel ?? 0,
      progBucket,
      spec.unlocked ? 1 : 0,
      spec.canStart ? 1 : 0,
      spec.lockedReason ?? '',
      economy.hqTechLevel ?? 1,
      economy.reactorExplosionProtected ? 1 : 0,
      economy.wallSelfRepairUnlocked ? 1 : 0,
      (economy.globalExtensions ?? []).join(','),
      metalBucket,
      he3EarthBucket,
      he3MoonBucket,
      extKey,
      techKey,
      ocKey,
      turretKey,
      weaponKey,
      artKey
    ].join('|');

    if (key === this.lastKey) return;
    this.lastKey = key;

    // Reiter 1: Gebäude-Upgrades (Stufe 1–3, Basis-Artillerie-Abschuss, Turm-Modus, Reaktor-Overclocking)
    this.upgradePanel.classList.remove('hidden');
    this.upgradeTitle.textContent = isCommandBaseType(building.type)
      ? 'HQ-UPGRADES'
      : building.type === 'base_artillery'
        ? 'BASIS-ARTILLERIE'
        : building.type === 'reactor'
          ? 'REAKTOR-UPGRADES'
          : turretSwitch
            ? 'TURM-UPGRADES'
            : 'GEBÄUDE-UPGRADES';
    this.upgradeLevel.textContent =
      artillerySpec !== null
        ? artilleryTargetActive
          ? 'ZIELWAHL'
          : artillerySpec.statusLabel
        : spec.upgradingToLevel !== null
          ? `→ St.${spec.upgradingToLevel} (${Math.round(spec.upgradeProgressRatio * 100)}%)`
          : `Stufe ${spec.currentLevel}/${spec.maxLevel}`;
    this.upgradeLevel.classList.toggle(
      'level-max',
      artillerySpec ? artillerySpec.canFire : spec.currentLevel >= spec.maxLevel
    );

    this.upgradeBody.innerHTML = '';
    if (artillerySpec) {
      renderBaseArtilleryMenuSection(
        this.upgradeBody,
        building,
        artilleryTargetActive,
        (id) => this.callbacks.onToggleArtilleryTargetMode(id)
      );
    }
    if (turretSwitch) this.renderTurretModeSection(building.id, turretSwitch);
    this.renderLevelUpgradeSection(building, spec);
    if (overclock) this.renderOverclockSection(building.id, overclock);

    // Reiter 2: Gebäudeerweiterungen & permanente Einheiten-/Labor-Forschung
    this.extBody.innerHTML = '';
    if (!hasExtSection) {
      this.extPanel.classList.add('hidden');
      return;
    }

    this.extPanel.classList.remove('hidden');
    const totalCount = extensions.length + techUpgrades.length;
    const activeCount =
      extensions.filter((e) => e.installed).length + techUpgrades.filter((t) => t.installed).length;
    this.extTitle.textContent =
      building.type === 'fusion_reactor' ? 'LABOR-FORSCHUNG' : 'ERWEITERUNGEN';
    this.extBadge.textContent = totalCount > 0 ? `${activeCount}/${totalCount} aktiv` : 'Waffentyp';

    if (weaponSwitch) {
      renderTurretWeaponModeSection(this.extBody, building.id, weaponSwitch, this.callbacks);
    }
    if (extensions.length > 0) {
      this.renderExtensionsList(building.id, extensions);
    }
    if (techUpgrades.length > 0) {
      renderTechUpgradesSection(
        this.extBody,
        building.id,
        techUpgrades,
        building.type === 'fusion_reactor'
          ? 'FORSCHUNG & EINHEITEN-UPGRADES'
          : 'PERMANENTE EINHEITEN-UPGRADES',
        this.callbacks
      );
    }
  }

  private renderLevelUpgradeSection(building: BuildingEntity, spec: BuildingUpgradeSpec): void {
    if (spec.upgradingToLevel !== null) {
      const pct = Math.round(spec.upgradeProgressRatio * 100);
      const progBox = document.createElement('div');
      progBox.className = 'upgrade-progress-box';
      progBox.style.setProperty('--upgrade-progress', `${pct}%`);
      progBox.innerHTML = `
        <div class="upgrade-progress-top">
          <span>Ausbau → Stufe ${spec.upgradingToLevel}</span>
          <span>${pct}%</span>
        </div>
        <div class="upgrade-progress-track"><div class="upgrade-progress-fill"></div></div>
      `;
      this.upgradeBody.appendChild(progBox);
      return;
    }

    if (spec.nextLevel === null) {
      const maxBadge = document.createElement('div');
      maxBadge.className = 'upgrade-max-badge';
      maxBadge.textContent = `★ Maximale Stufe ${spec.maxLevel} erreicht (${building.maxHp} HP)`;
      this.upgradeBody.appendChild(maxBadge);
      return;
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    const costClass = spec.costHe3 > 0 ? 'upgrade-cost-he3' : 'upgrade-cost-fe';
    const costText = spec.costHe3 > 0 ? `${spec.costHe3} ³He` : `${spec.costMetal} Fe`;
    btn.className = [
      'upgrade-action-btn',
      !spec.unlocked ? 'locked' : '',
      spec.unlocked && !spec.affordable ? 'unaffordable' : ''
    ]
      .filter(Boolean)
      .join(' ');
    btn.disabled = !spec.canStart;
    btn.title = spec.effectText;
    btn.innerHTML = `
      <div class="upgrade-btn-top">
        <span class="upgrade-btn-name">Stufe ${spec.nextLevel} ausbauen</span>
        <span class="upgrade-btn-cost ${costClass}">${costText}</span>
      </div>
      <div class="upgrade-btn-sub">
        <span class="upgrade-btn-effect">${spec.effectText}</span>
        <span class="upgrade-btn-time">${spec.upgradeTimeSec}s</span>
      </div>
      ${spec.lockedReason ? `<div class="upgrade-btn-lock">${spec.lockedReason}</div>` : ''}
    `;
    btn.addEventListener('click', () => this.callbacks.onUpgradeBuilding(building.id));
    this.upgradeBody.appendChild(btn);
  }

  private renderExtensionsList(buildingId: number, extensions: BuildingExtensionSpec[]): void {
    for (const ext of extensions) {
      if (ext.installed) {
        const activeEl = document.createElement('div');
        activeEl.className = 'extension-active-pill';
        activeEl.innerHTML = `
          <div class="extension-active-title">✓ ${ext.name} AKTIV</div>
          <div class="extension-active-desc">${ext.description}</div>
        `;
        this.extBody.appendChild(activeEl);
        continue;
      }

      const extBtn = document.createElement('button');
      extBtn.type = 'button';
      extBtn.className = [
        'upgrade-action-btn extension-btn',
        !ext.unlocked ? 'locked' : '',
        ext.unlocked && !ext.affordable ? 'unaffordable' : ''
      ]
        .filter(Boolean)
        .join(' ');
      extBtn.disabled = !ext.canPurchase;
      extBtn.title = ext.description;

      const extCostClass =
        ext.costHe3 > 0 && ext.costMetal <= 0 ? 'upgrade-cost-he3' : 'upgrade-cost-fe';
      const extCostText =
        ext.costHe3 > 0 && ext.costMetal > 0
          ? `${ext.costMetal} Fe · ${ext.costHe3} ³He`
          : ext.costHe3 > 0
            ? `${ext.costHe3} ³He`
            : `${ext.costMetal} Fe`;

      extBtn.innerHTML = `
        <div class="upgrade-btn-top">
          <span class="upgrade-btn-name">${ext.name}</span>
          <span class="upgrade-btn-cost ${extCostClass}">${extCostText}</span>
        </div>
        <div class="upgrade-btn-sub">
          <span class="upgrade-btn-effect">${ext.description}</span>
        </div>
        ${ext.lockedReason ? `<div class="upgrade-btn-lock">${ext.lockedReason}</div>` : ''}
      `;
      extBtn.addEventListener('click', () =>
        this.callbacks.onBuyBuildingExtension(buildingId, ext.id)
      );
      this.extBody.appendChild(extBtn);
    }
  }

  private renderOverclockSection(buildingId: number, oc: ReactorOverclockSpec): void {
    const header = document.createElement('div');
    header.className = 'upgrade-section-label';
    header.textContent = 'OVERCLOCKING (ST. 3)';
    this.upgradeBody.appendChild(header);

    if (oc.activeRemainingSec > 0) {
      const pct = Math.max(0, Math.min(100, Math.round((oc.activeRemainingSec / oc.durationSec) * 100)));
      const box = document.createElement('div');
      box.className = 'upgrade-progress-box overclock-active-box';
      box.style.setProperty('--upgrade-progress', `${pct}%`);
      box.innerHTML = `
        <div class="upgrade-progress-top">
          <span>⚡ Overclock AKTIV (+${oc.bonusPercent} % MW)</span>
          <span>${formatTimerMMSS(oc.activeRemainingSec)}</span>
        </div>
        <div class="upgrade-progress-track"><div class="upgrade-progress-fill"></div></div>
      `;
      this.upgradeBody.appendChild(box);
      return;
    }

    if (oc.cooldownRemainingSec > 0) {
      const pct = Math.max(0, Math.min(100, Math.round((oc.cooldownRemainingSec / oc.cooldownSec) * 100)));
      const box = document.createElement('div');
      box.className = 'upgrade-progress-box cooldown-box';
      box.style.setProperty('--upgrade-progress', `${pct}%`);
      box.innerHTML = `
        <div class="upgrade-progress-top">
          <span>Overclock-Cooldown</span>
          <span>${formatTimerMMSS(oc.cooldownRemainingSec)}</span>
        </div>
        <div class="upgrade-progress-track"><div class="upgrade-progress-fill cooldown-fill"></div></div>
      `;
      this.upgradeBody.appendChild(box);
      return;
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = [
      'upgrade-action-btn overclock-btn',
      !oc.unlocked ? 'locked' : '',
      oc.unlocked && !oc.affordable ? 'unaffordable' : ''
    ]
      .filter(Boolean)
      .join(' ');
    btn.disabled = !oc.canActivate;
    btn.innerHTML = `
      <div class="upgrade-btn-top">
        <span class="upgrade-btn-name">⚡ Overclocking starten</span>
        <span class="upgrade-btn-cost upgrade-cost-fe">${oc.costMetal} Fe</span>
      </div>
      <div class="upgrade-btn-sub">
        <span class="upgrade-btn-effect">+${oc.bonusPercent} % MW für ${formatTimerMMSS(oc.durationSec)} · danach ${formatTimerMMSS(oc.cooldownSec)} CD</span>
      </div>
      ${oc.lockedReason ? `<div class="upgrade-btn-lock">${oc.lockedReason}</div>` : ''}
    `;
    btn.addEventListener('click', () => this.callbacks.onActivateReactorOverclock(buildingId));
    this.upgradeBody.appendChild(btn);
  }

  private renderTurretModeSection(buildingId: number, ts: TurretModeSwitchSpec): void {
    const isAir = ts.currentMode === 'air';
    const curSpec = getTurretModeWeaponSpec(ts.currentMode);
    const nextSpec = getTurretModeWeaponSpec(ts.nextMode);

    const pill = document.createElement('div');
    pill.className = `turret-mode-pill ${isAir ? 'mode-air' : 'mode-ground'}`;
    pill.innerHTML = `
      <span class="turret-mode-badge">${isAir ? 'LUFT' : 'BODEN'}</span>
      <span class="turret-mode-meta">${isAir ? 'Flak' : 'Kanone'} · ${curSpec.dps} DPS · RW ${curSpec.range}F</span>
    `;
    this.upgradeBody.appendChild(pill);

    if (ts.reconfigureRemainingSec > 0 && ts.targetMode) {
      const pct = Math.max(
        0,
        Math.min(100, Math.round((1 - ts.reconfigureRemainingSec / ts.reconfigureTotalSec) * 100))
      );
      const targetLabel = ts.targetMode === 'air' ? 'LUFT (Flak)' : 'BODEN (Kanone)';
      const box = document.createElement('div');
      box.className = `upgrade-progress-box ${ts.targetMode === 'air' ? 'turret-reconfig-air' : ''}`;
      box.style.setProperty('--upgrade-progress', `${pct}%`);
      box.innerHTML = `
        <div class="upgrade-progress-top">
          <span>Umbau → ${targetLabel}</span>
          <span>${ts.reconfigureRemainingSec.toFixed(1)}s</span>
        </div>
        <div class="upgrade-progress-track"><div class="upgrade-progress-fill"></div></div>
        <div class="upgrade-btn-sub"><span>Turm feuert während des Umbaus nicht</span></div>
      `;
      this.upgradeBody.appendChild(box);
      return;
    }

    if (ts.cooldownRemainingSec > 0) {
      const pct = Math.max(
        0,
        Math.min(100, Math.round((ts.cooldownRemainingSec / ts.cooldownTotalSec) * 100))
      );
      const box = document.createElement('div');
      box.className = 'upgrade-progress-box cooldown-box';
      box.style.setProperty('--upgrade-progress', `${pct}%`);
      box.innerHTML = `
        <div class="upgrade-progress-top">
          <span>Umschalt-Cooldown</span>
          <span>${Math.ceil(ts.cooldownRemainingSec)}s</span>
        </div>
        <div class="upgrade-progress-track"><div class="upgrade-progress-fill cooldown-fill"></div></div>
      `;
      this.upgradeBody.appendChild(box);
    }

    const nextLabel = ts.nextMode === 'air' ? 'Luft-Modus (Flak)' : 'Boden-Modus (Kanone)';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = [
      'upgrade-action-btn turret-switch-btn',
      ts.nextMode === 'air' ? 'switch-to-air' : 'switch-to-ground',
      !ts.canSwitch ? 'locked' : ''
    ]
      .filter(Boolean)
      .join(' ');
    btn.disabled = !ts.canSwitch;
    btn.innerHTML = `
      <div class="upgrade-btn-top">
        <span class="upgrade-btn-name">⇄ Auf ${nextLabel}</span>
        <span class="upgrade-btn-time">${ts.reconfigureTotalSec}s</span>
      </div>
      <div class="upgrade-btn-sub">
        <span class="upgrade-btn-effect">${nextSpec.dps} DPS · RW ${nextSpec.range}F · ${ts.reconfigureTotalSec}s Umbau · ${ts.cooldownTotalSec}s CD</span>
      </div>
      ${ts.lockedReason ? `<div class="upgrade-btn-lock">${ts.lockedReason}</div>` : ''}
    `;
    btn.addEventListener('click', () => this.callbacks.onSwitchTurretMode(buildingId));
    this.upgradeBody.appendChild(btn);
  }
}
