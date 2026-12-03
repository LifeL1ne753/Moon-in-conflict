import { UNIT_DISPLAY_NAMES, UNIT_SHORT_NAMES, type UnitTypeId } from '../config';
import { TEAM_COLOR_PRESETS, type TeamColorPreset } from '../config/themes';
import { renderUnitMenuIconUrl } from '../render/unitIconCache';
import type { UnitEntity } from '../types/game';

/**
 * Zeigt unter der Minimap (rechts unter den Schnellsprung-Buttons) kompakt alle aktuell
 * ausgewählten Einheiten gruppiert nach Einheitentyp mit gecachtem Top-Down-Sprite und `×N`.
 * Teilt sich den Platz kontextabhängig mit dem Rekrutierungsmenü (kein Überlappen auf Smartphones).
 */
export class SelectedUnitsPanelController {
  private readonly panel = document.getElementById('selected-units-panel') as HTMLElement;
  private readonly totalEl = document.getElementById('selected-units-total') as HTMLSpanElement;
  private readonly gridEl = document.getElementById('selected-units-grid') as HTMLDivElement;

  private readonly onSelectTypeGroup?: (type: UnitTypeId) => void;
  private playerColor: TeamColorPreset = TEAM_COLOR_PRESETS.cyan;
  private lastRenderKey = '';

  constructor(onSelectTypeGroup?: (type: UnitTypeId) => void) {
    this.onSelectTypeGroup = onSelectTypeGroup;
  }

  setTeamColor(color: TeamColorPreset): void {
    if (this.playerColor.id === color.id) return;
    this.playerColor = color;
    this.lastRenderKey = '';
  }

  clear(): void {
    if (this.lastRenderKey === '') return;
    this.panel.classList.add('hidden');
    this.gridEl.innerHTML = '';
    this.lastRenderKey = '';
  }

  sync(selectedUnits: UnitEntity[]): void {
    if (selectedUnits.length === 0) {
      this.clear();
      return;
    }

    const counts = new Map<UnitTypeId, number>();
    for (let i = 0; i < selectedUnits.length; i++) {
      const t = selectedUnits[i].type;
      counts.set(t, (counts.get(t) ?? 0) + 1);
    }

    const entries = Array.from(counts.entries());
    const key =
      `${this.playerColor.id}|${selectedUnits.length}|` +
      entries.map(([type, count]) => `${type}:${count}`).join(',');
    if (key === this.lastRenderKey) return;
    this.lastRenderKey = key;

    this.totalEl.textContent =
      selectedUnits.length === 1 ? '1 Einheit' : `${selectedUnits.length} Einheiten`;
    this.gridEl.innerHTML = '';
    this.panel.classList.remove('hidden');

    const canFilter = entries.length > 1 && Boolean(this.onSelectTypeGroup);
    for (const [type, count] of entries) {
      const iconUrl = renderUnitMenuIconUrl(type, this.playerColor, 32);
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'selected-unit-chip';
      chip.disabled = !canFilter;
      chip.title = canFilter
        ? `${count}× ${UNIT_DISPLAY_NAMES[type]} · Klicken filtert diesen Einheitentyp`
        : `${count}× ${UNIT_DISPLAY_NAMES[type]}`;

      chip.innerHTML = `
        <div class="selected-unit-icon-wrap">
          <img class="selected-unit-img" src="${iconUrl}" width="32" height="32" alt="" draggable="false" />
          <span class="selected-unit-count">×${count}</span>
        </div>
        <span class="selected-unit-name">${UNIT_SHORT_NAMES[type]}</span>
      `;

      if (canFilter && this.onSelectTypeGroup) {
        chip.addEventListener('click', () => this.onSelectTypeGroup?.(type));
      }
      this.gridEl.appendChild(chip);
    }
  }
}
