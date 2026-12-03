import type { TechUpgradeId } from '../config';
import {
  describeBuildingExtensions,
  describeBuildingUpgrade,
  isCommandBaseType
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
import type {
  BuildingEntity,
  BuildingExtensionId,
  PlayerEconomy
} from '../types/game';
import {
  renderTechUpgradesSection,
  renderTurretWeaponModeSection
} from './techUpgradeSection';

export interface BuildingUpgradeCallbacks {
  onUpgradeBuilding: (buildingId: number) => void;
  onBuyBuildingExtension: (buildingId: number, extensionId: BuildingExtensionId) => void;
  onActivateReactorOverclock: (buildingId: number) => void;
  onSwitchTurretMode: (buildingId: number) => void;
  onSwitchBuildingWeaponMode: (buildingId: number) => void;
  onBuyTechUpgrade: (upgradeId: TechUpgradeId, buildingId?: number) => void;
}

/**
 * Steuert das kompakte Gebäude-Ausbau-, Erweiterungs-, Overclocking- & Turmmodus-Panel
 * direkt unter der Minimap.
 */
export class BuildingUpgradePanelController {
  private readonly panel = document.getElementById('building-upgrade-panel') as HTMLElement;
  private readonly titleEl = document.getElementById('building-upgrade-title') as HTMLSpanElement;
  private readonly levelEl = document.getElementById('building-upgrade-level') as HTMLSpanElement;
  private readonly bodyEl = document.getElementById('building-upgrade-body') as HTMLDivElement;

  private readonly callbacks: BuildingUpgradeCallbacks;
  private lastKey = '';

  constructor(callbacks: BuildingUpgradeCallbacks) {
    this.callbacks = callbacks;
  }

  clear(): void {
    if (this.lastKey === '') return;
    this.panel.classList.add('hidden');
    this.bodyEl.innerHTML = '';
    this.lastKey = '';
  }

  sync(
    building: BuildingEntity | null,
    economy: PlayerEconomy,
    allBuildings: BuildingEntity[]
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
      weaponKey
    ].join('|');

    if (key === this.lastKey) return;
    this.lastKey = key;

    this.panel.classList.remove('hidden');
    this.titleEl.textContent = isCommandBaseType(building.type)
      ? 'HQ-AUSBAU'
      : building.type === 'fusion_reactor'
        ? 'LABOR-FORSCHUNG'
        : building.type === 'reactor'
          ? 'REAKTOR-STEUERUNG'
          : turretSwitch
            ? 'TURM-STEUERUNG'
            : 'GEBÄUDE-AUSBAU';
    this.levelEl.textContent = `Stufe ${spec.currentLevel}/${spec.maxLevel}`;
    this.levelEl.classList.toggle('level-max', spec.currentLevel >= spec.maxLevel);

    this.bodyEl.innerHTML = '';

    // 1. Multi-Turm Modus-Umschaltung (Boden <-> Luft) & Kinetik/Energie-Waffenart
    if (turretSwitch) {
      this.renderTurretModeSection(building.id, turretSwitch);
    }
    if (weaponSwitch) {
      renderTurretWeaponModeSection(this.bodyEl, building.id, weaponSwitch, this.callbacks);
    }

    // 1b. Labor-Forschung prominent oben beim Labor
    if (building.type === 'fusion_reactor' && techUpgrades.length > 0) {
      renderTechUpgradesSection(
        this.bodyEl,
        building.id,
        techUpgrades,
        'FORSCHUNG & EINHEITEN-UPGRADES',
        this.callbacks
      );
    }

    // 2. Gebäude-Stufe 1 -> 2 -> 3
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
      this.bodyEl.appendChild(progBox);
    } else if (spec.nextLevel !== null) {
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
      this.bodyEl.appendChild(btn);
    } else {
      const maxBadge = document.createElement('div');
      maxBadge.className = 'upgrade-max-badge';
      maxBadge.textContent = `★ Maximale Stufe ${spec.maxLevel} erreicht (${building.maxHp} HP)`;
      this.bodyEl.appendChild(maxBadge);
    }

    // 3. Gebäudeerweiterungen (Mauer-Selbstreparatur, Reaktor-Effizienz & globaler Ex-Schutz)
    if (extensions.length > 0) {
      const extHeader = document.createElement('div');
      extHeader.className = 'upgrade-section-label';
      extHeader.textContent = 'ERWEITERUNGEN';
      this.bodyEl.appendChild(extHeader);

      for (const ext of extensions) {
        if (ext.installed) {
          const activeEl = document.createElement('div');
          activeEl.className = 'extension-active-pill';
          activeEl.innerHTML = `
            <div class="extension-active-title">✓ ${ext.name} AKTIV</div>
            <div class="extension-active-desc">${ext.description}</div>
          `;
          this.bodyEl.appendChild(activeEl);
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
          this.callbacks.onBuyBuildingExtension(building.id, ext.id)
        );
        this.bodyEl.appendChild(extBtn);
      }
    }

    // 4. Reaktor-Overclocking (ab Stufe 3)
    if (overclock) {
      this.renderOverclockSection(building.id, overclock);
    }

    // 5. Permanente Einheiten-Upgrades in Kaserne, Fabrik, Flugfeld & Raumhafen
    if (building.type !== 'fusion_reactor' && techUpgrades.length > 0) {
      renderTechUpgradesSection(
        this.bodyEl,
        building.id,
        techUpgrades,
        'PERMANENTE EINHEITEN-UPGRADES',
        this.callbacks
      );
    }
  }

  private renderOverclockSection(buildingId: number, oc: ReactorOverclockSpec): void {
    const header = document.createElement('div');
    header.className = 'upgrade-section-label';
    header.textContent = 'OVERCLOCKING (ST. 3)';
    this.bodyEl.appendChild(header);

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
      this.bodyEl.appendChild(box);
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
      this.bodyEl.appendChild(box);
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
    this.bodyEl.appendChild(btn);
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
    this.bodyEl.appendChild(pill);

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
      this.bodyEl.appendChild(box);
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
      this.bodyEl.appendChild(box);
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
    this.bodyEl.appendChild(btn);
  }
}
