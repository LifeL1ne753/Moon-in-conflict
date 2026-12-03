import {
  describeBuildingExtensions,
  describeBuildingUpgrade,
  isCommandBaseType
} from '../simulation/buildingUpgrades';
import { getPlanetMetal } from '../simulation/economy';
import type {
  BuildingEntity,
  BuildingExtensionId,
  PlayerEconomy
} from '../types/game';

export interface BuildingUpgradeCallbacks {
  onUpgradeBuilding: (buildingId: number) => void;
  onBuyBuildingExtension: (buildingId: number, extensionId: BuildingExtensionId) => void;
}

/**
 * Steuert das kompakte Gebäude-Ausbau- & Erweiterungs-Panel direkt unter der Minimap
 * (getrennt unterhalb des Kontext-Baumenüs bzw. Rekrutierungspanels).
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
    const metalBucket = Math.floor(getPlanetMetal(economy, building.planet) / 5);
    const he3EarthBucket = Math.floor(economy.he3Earth / 5);
    const he3MoonBucket = Math.floor(economy.he3Moon / 5);
    const progBucket =
      spec.upgradingToLevel !== null ? Math.floor(spec.upgradeProgressRatio * 25) : -1;
    const extKey = extensions
      .map((e) => `${e.id}:${e.installed ? 1 : 0}:${e.canPurchase ? 1 : 0}`)
      .join(',');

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
      metalBucket,
      he3EarthBucket,
      he3MoonBucket,
      extKey
    ].join('|');

    if (key === this.lastKey) return;
    this.lastKey = key;

    this.panel.classList.remove('hidden');
    this.titleEl.textContent = isCommandBaseType(building.type) ? 'HQ-AUSBAU' : 'GEBÄUDE-AUSBAU';
    this.levelEl.textContent = `Stufe ${spec.currentLevel}/${spec.maxLevel}`;
    this.levelEl.classList.toggle('level-max', spec.currentLevel >= spec.maxLevel);

    this.bodyEl.innerHTML = '';

    // 1. Gebäude-Stufe 1 -> 2 -> 3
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

    // 2. Gebäudeerweiterungen (z. B. Schutzmauer Lvl-3 Selbstreparatur)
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

        extBtn.innerHTML = `
          <div class="upgrade-btn-top">
            <span class="upgrade-btn-name">${ext.name}</span>
            <span class="upgrade-btn-cost upgrade-cost-fe">${ext.costMetal} Fe</span>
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
  }
}
