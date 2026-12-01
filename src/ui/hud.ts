import {
  getUnitDefinition,
  UNIT_COUNTER_HINTS,
  UNIT_DISPLAY_NAMES,
  type UnitTypeId
} from '../config';
import { TEAM_COLOR_PRESETS } from '../config/themes';
import type { PlanetId, TeamColorId, UnitEntity } from '../types/game';

export interface HudCallbacks {
  onPlanetChange: (planet: PlanetId) => void;
  onColorChange: (color: TeamColorId) => void;
  onToggleGrid: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onJumpHq: () => void;
  onJumpCenter: () => void;
  onJumpEnemyHq: () => void;
  onSelectVisibleType: (type: UnitTypeId) => void;
  onDeselect: () => void;
}

export class HudController {
  private readonly btnEarth = document.getElementById('btn-planet-earth') as HTMLButtonElement;
  private readonly btnMoon = document.getElementById('btn-planet-moon') as HTMLButtonElement;
  private readonly btnGrid = document.getElementById('btn-grid-toggle') as HTMLButtonElement;
  private readonly btnZoomIn = document.getElementById('btn-zoom-in') as HTMLButtonElement;
  private readonly btnZoomOut = document.getElementById('btn-zoom-out') as HTMLButtonElement;
  private readonly zoomLabel = document.getElementById('zoom-label') as HTMLSpanElement;

  private readonly btnJumpHq = document.getElementById('btn-jump-hq') as HTMLButtonElement;
  private readonly btnJumpCenter = document.getElementById('btn-jump-center') as HTMLButtonElement;
  private readonly btnJumpEnemy = document.getElementById('btn-jump-enemy') as HTMLButtonElement;

  private readonly selectionTitle = document.getElementById('selection-title') as HTMLDivElement;
  private readonly selectionMeta = document.getElementById('selection-meta') as HTMLDivElement;
  private readonly btnSelectVisibleType = document.getElementById(
    'btn-select-visible-type'
  ) as HTMLButtonElement;
  private readonly btnDeselect = document.getElementById('btn-deselect') as HTMLButtonElement;
  private readonly toastContainer = document.getElementById('toast-container') as HTMLDivElement;

  private readonly colorButtons: HTMLButtonElement[];
  private activeSelectType: UnitTypeId | null = null;
  private lastZoomText = '';

  constructor(callbacks: HudCallbacks) {
    this.colorButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.color-swatch'));

    this.btnEarth.addEventListener('click', () => callbacks.onPlanetChange('earth'));
    this.btnMoon.addEventListener('click', () => callbacks.onPlanetChange('moon'));
    this.btnGrid.addEventListener('click', () => callbacks.onToggleGrid());
    this.btnZoomIn.addEventListener('click', () => callbacks.onZoomIn());
    this.btnZoomOut.addEventListener('click', () => callbacks.onZoomOut());

    this.btnJumpHq.addEventListener('click', () => callbacks.onJumpHq());
    this.btnJumpCenter.addEventListener('click', () => callbacks.onJumpCenter());
    this.btnJumpEnemy.addEventListener('click', () => callbacks.onJumpEnemyHq());

    this.btnSelectVisibleType.addEventListener('click', () => {
      if (this.activeSelectType) {
        callbacks.onSelectVisibleType(this.activeSelectType);
      }
    });

    this.btnDeselect.addEventListener('click', () => callbacks.onDeselect());

    for (const btn of this.colorButtons) {
      const colorId = btn.dataset.color as TeamColorId;
      const preset = TEAM_COLOR_PRESETS[colorId];
      if (preset) {
        btn.style.setProperty('--swatch-color', preset.primary);
        btn.style.setProperty('--swatch-glow', preset.highlight);
      }
      btn.addEventListener('click', () => {
        if (colorId) callbacks.onColorChange(colorId);
      });
    }
  }

  setPlanet(planet: PlanetId): void {
    this.btnEarth.classList.toggle('active', planet === 'earth');
    this.btnMoon.classList.toggle('active', planet === 'moon');
  }

  setTeamColor(colorId: TeamColorId): void {
    const preset = TEAM_COLOR_PRESETS[colorId];
    const root = document.documentElement;
    root.style.setProperty('--team-primary', preset.primary);
    root.style.setProperty('--team-glow', preset.glow);
    root.style.setProperty('--team-highlight', preset.highlight);

    for (const btn of this.colorButtons) {
      btn.classList.toggle('active', btn.dataset.color === colorId);
    }
  }

  setGridVisible(visible: boolean): void {
    this.btnGrid.classList.toggle('active', visible);
  }

  setZoomPercent(zoom: number): void {
    const text = `${Math.round(zoom * 100)}%`;
    if (text === this.lastZoomText) return;
    this.lastZoomText = text;
    this.zoomLabel.textContent = text;
  }

  updateSelection(selectedUnits: UnitEntity[]): void {
    const count = selectedUnits.length;
    this.btnDeselect.disabled = count === 0;

    if (count === 0) {
      this.activeSelectType = null;
      this.btnSelectVisibleType.disabled = true;
      this.selectionTitle.textContent = 'Keine Einheit ausgewählt';
      this.selectionMeta.textContent =
        'Halten & Ziehen: Karte verschieben · Kurzes Tippen: Auswählen / Bewegen · Doppeltipp: Alle sichtbaren desselben Typs';
      return;
    }

    const first = selectedUnits[0];
    const allSameType = selectedUnits.every((u) => u.type === first.type);
    this.activeSelectType = first.type;
    this.btnSelectVisibleType.disabled = false;

    if (allSameType) {
      const def = getUnitDefinition(first.type);
      const name = UNIT_DISPLAY_NAMES[first.type];
      const domainLabel = def.domain === 'air' ? 'Luft (VTOL)' : 'Boden (A*)';
      this.selectionTitle.textContent = count === 1 ? name : `${count}× ${name}`;
      this.selectionMeta.textContent =
        `HP ${first.hp}/${first.maxHp} · Tempo ${def.speed} Felder/s · ${domainLabel} · ${UNIT_COUNTER_HINTS[first.type]}`;
    } else {
      const typesCount = new Set(selectedUnits.map((u) => u.type)).size;
      this.selectionTitle.textContent = `${count} Einheiten ausgewählt (${typesCount} Typen)`;
      this.selectionMeta.textContent =
        'Kurzes Tippen auf freies Feld erteilt Bewegungsbefehl · Halten & Ziehen verschiebt die Karte.';
    }
  }

  showToast(message: string, variant: 'info' | 'danger' = 'info'): void {
    const el = document.createElement('div');
    el.className = `toast-item toast-${variant}`;
    el.textContent = message;
    this.toastContainer.appendChild(el);

    window.setTimeout(() => {
      el.classList.add('toast-fade');
      window.setTimeout(() => el.remove(), 260);
    }, 2000);
  }
}
