import {
  collectGlobalArtilleryWarnings,
  describeBaseArtillery,
  type GlobalArtilleryWarning
} from '../simulation/baseArtillery';
import { formatTimerMMSS } from '../simulation/reactorAndTurretMechanics';
import type { ArtilleryStrike, BuildingEntity, PlanetId } from '../types/game';

/**
 * Rendert den Abschuss-Bereich samt Lade-/Cooldown-Anzeige für die eigene Superwaffe
 * direkt im Gebäudemenü unter der Minimap.
 */
export function renderBaseArtilleryMenuSection(
  container: HTMLElement,
  building: BuildingEntity,
  isTargetModeActive: boolean,
  onToggleTargetMode: (buildingId: number) => void
): void {
  const spec = describeBaseArtillery(building);
  if (!spec) return;

  const header = document.createElement('div');
  header.className = 'upgrade-section-label';
  header.textContent = `SUPERWAFFE · ${spec.splashRadiusTiles}F FLÄCHENSCHADEN`;
  container.appendChild(header);

  if (spec.phase !== 'ready') {
    const pct = Math.round(spec.progressRatio * 100);
    const box = document.createElement('div');
    box.className =
      spec.phase === 'cooldown'
        ? 'upgrade-progress-box cooldown-box'
        : 'upgrade-progress-box artillery-charge-box';
    box.style.setProperty('--upgrade-progress', `${pct}%`);
    const label =
      spec.phase === 'constructing'
        ? 'Bauzeit'
        : spec.phase === 'cooldown'
          ? 'Abkühlung (4:00)'
          : 'Ladephase (2:00)';
    box.innerHTML = `
      <div class="upgrade-progress-top">
        <span>${label}</span>
        <span>${formatTimerMMSS(spec.remainingSec)}</span>
      </div>
      <div class="upgrade-progress-track"><div class="upgrade-progress-fill ${spec.phase === 'cooldown' ? 'cooldown-fill' : 'artillery-charge-fill'}"></div></div>
    `;
    container.appendChild(box);
  }

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = [
    'upgrade-action-btn artillery-fire-btn',
    isTargetModeActive ? 'target-active' : '',
    !spec.canFire ? 'locked' : ''
  ]
    .filter(Boolean)
    .join(' ');
  btn.disabled = !spec.canFire;

  const titleText = isTargetModeActive
    ? '✕ Zielmodus abbrechen'
    : spec.canFire
      ? '☢ Ziel wählen & Abfeuern'
      : `☢ Abschuss gesperrt (${spec.statusLabel})`;
  const subText = isTargetModeActive
    ? 'Tippe/Klicke Zielpunkt auf der Karte · Ziehen verschiebt Karte'
    : `Globale Reichweite · ${spec.splashRadiusTiles}F Radius · max. ${spec.hqCapPercent} % HQ-HP · danach 4:00 CD`;

  btn.innerHTML = `
    <div class="upgrade-btn-top">
      <span class="upgrade-btn-name">${titleText}</span>
    </div>
    <div class="upgrade-btn-sub">
      <span class="upgrade-btn-effect">${subText}</span>
    </div>
  `;
  btn.addEventListener('click', () => onToggleTargetMode(building.id));
  container.appendChild(btn);
}

/**
 * Steuert den globalen 30-Sekunden-Warn-Countdown gegnerischer Superwaffen im HUD
 * sowie die Zielmodus-Bestätigungsleiste am unteren Bildschirmrand.
 */
export class ArtilleryHudController {
  private readonly warningBanner = document.getElementById('artillery-warning-banner') as HTMLElement;
  private readonly targetBar = document.getElementById('artillery-target-bar') as HTMLElement;
  private readonly btnCancelTarget = document.getElementById(
    'btn-artillery-target-cancel'
  ) as HTMLButtonElement;
  private readonly canvas = document.getElementById('game-canvas') as HTMLCanvasElement;

  private readonly onJumpToWarning: (planet: PlanetId, x: number, y: number) => void;
  private lastWarningKey = '';
  private lastTargetActive = false;
  private activeWarningCount = 0;

  constructor(
    onJumpToWarning: (planet: PlanetId, x: number, y: number) => void,
    onCancelTargetMode: () => void
  ) {
    this.onJumpToWarning = onJumpToWarning;
    this.btnCancelTarget.addEventListener('click', () => onCancelTargetMode());
  }

  hasActiveWarning(): boolean {
    return this.activeWarningCount > 0;
  }

  sync(
    earthBuildings: readonly BuildingEntity[],
    moonBuildings: readonly BuildingEntity[],
    earthTileSize: number,
    moonTileSize: number,
    earthStrikes: readonly ArtilleryStrike[],
    moonStrikes: readonly ArtilleryStrike[],
    targetModeActive: boolean
  ): void {
    if (targetModeActive !== this.lastTargetActive) {
      this.lastTargetActive = targetModeActive;
      this.targetBar.classList.toggle('hidden', !targetModeActive);
      this.canvas.classList.toggle('artillery-target-cursor', targetModeActive);
    }

    const warnings = collectGlobalArtilleryWarnings(
      'player',
      earthBuildings,
      moonBuildings,
      earthTileSize,
      moonTileSize,
      earthStrikes,
      moonStrikes
    );
    this.activeWarningCount = warnings.length;

    const key = warnings
      .map((w) => `${w.buildingId}:${w.planet}:${w.phase}:${Math.ceil(w.remainingSec)}`)
      .join('|');
    if (key === this.lastWarningKey) return;
    this.lastWarningKey = key;

    if (warnings.length === 0) {
      this.warningBanner.classList.add('hidden');
      this.warningBanner.innerHTML = '';
      return;
    }

    this.warningBanner.innerHTML = '';
    for (const w of warnings) {
      this.warningBanner.appendChild(this.buildWarningChip(w));
    }
    this.warningBanner.classList.remove('hidden');
  }

  reset(): void {
    this.lastWarningKey = '';
    this.lastTargetActive = false;
    this.activeWarningCount = 0;
    this.warningBanner.classList.add('hidden');
    this.warningBanner.innerHTML = '';
    this.targetBar.classList.add('hidden');
    this.canvas.classList.remove('artillery-target-cursor');
  }

  private buildWarningChip(w: GlobalArtilleryWarning): HTMLButtonElement {
    const pLabel = w.planet === 'earth' ? 'ERDE' : 'MOND';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className =
      w.phase === 'incoming' || w.phase === 'ready'
        ? 'artillery-warning-chip urgent'
        : 'artillery-warning-chip';

    if (w.phase === 'incoming') {
      btn.textContent = `☢ SUPERWAFFE · EINSCHLAG (${pLabel}) IN ${Math.max(1, Math.ceil(w.remainingSec))}s!`;
    } else if (w.phase === 'ready') {
      btn.textContent = `☢ FEINDLICHE SUPERWAFFE (${pLabel}) FEUERBEREIT!`;
    } else {
      btn.textContent = `☢ FEINDLICHE SUPERWAFFE (${pLabel}) BEREIT IN ${Math.max(1, Math.ceil(w.remainingSec))}s`;
    }
    btn.title = 'Klicken, um zur Position zu springen';
    btn.addEventListener('click', () => this.onJumpToWarning(w.planet, w.x, w.y));
    return btn;
  }
}
