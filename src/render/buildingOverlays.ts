import { BUILDINGS_CONFIG } from '../config';
import type { TeamColorPreset } from '../config/themes';
import {
  formatTimerMMSS,
  getEffectiveTurretMode,
  isSwitchableTurret
} from '../simulation/reactorAndTurretMechanics';
import type { BuildingEntity } from '../types/game';

/**
 * Zeichnet 90°-Top-Down Fortschrittsbalken über/an Gebäuden.
 */
export function drawBuildingProgressBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  ratio: number,
  fillColor: string,
  label?: string
): void {
  ctx.fillStyle = 'rgba(11, 15, 23, 0.88)';
  ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
  ctx.fillStyle = fillColor;
  ctx.fillRect(x, y, Math.max(0, Math.min(1, ratio)) * w, h);

  if (label) {
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '700 9px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w * 0.5, y + h * 0.5 + 0.5);
  }
}

/**
 * Zeichnet die 1–3 Rang-Balken oben links auf abgeschlossenen Gebäuden.
 */
export function drawLevelRankBars(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  level: number,
  color: TeamColorPreset
): void {
  const count = Math.max(1, Math.min(3, level));
  const compact = w <= 50;
  const pad = compact ? 4 : 5;
  const barW = compact ? 8 : Math.min(18, Math.max(10, Math.round(w * 0.11)));
  const barH = compact ? 2.4 : Math.min(4, Math.max(3, w * 0.022));
  const gap = compact ? 1.5 : 2;
  const plateW = barW + 4;
  const plateH = count * barH + (count - 1) * gap + 4;
  const px = x + pad;
  const py = y + pad;

  ctx.fillStyle = 'rgba(11, 15, 23, 0.86)';
  ctx.fillRect(px, py, plateW, plateH);
  ctx.strokeStyle =
    count === 3 ? '#FACC15' : count === 2 ? color.highlight : 'rgba(148, 163, 184, 0.55)';
  ctx.lineWidth = 1;
  ctx.strokeRect(px + 0.5, py + 0.5, plateW - 1, plateH - 1);

  ctx.fillStyle = count === 3 ? '#FACC15' : count === 2 ? color.highlight : '#CBD5E1';
  for (let i = 0; i < count; i++) {
    ctx.fillRect(px + 2, py + 2 + i * (barH + gap), barW, barH);
  }
}

/**
 * Zeichnet das Selbstreparatur-Symbol auf Schutzmauern.
 */
export function drawWallSelfRepairOverlay(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  timeSec: number,
  isDamaged: boolean,
  isLowPower: boolean
): void {
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;
  const pulse = isLowPower
    ? 0.35
    : isDamaged
      ? 0.65 + 0.35 * Math.sin(timeSec * 8)
      : 0.72 + 0.2 * Math.sin(timeSec * 2.5);
  ctx.save();
  ctx.globalAlpha = pulse;
  ctx.fillStyle = isLowPower ? '#94A3B8' : '#22C55E';
  ctx.fillRect(cx - 4, cy - 1.5, 8, 3);
  ctx.fillRect(cx - 1.5, cy - 4, 3, 8);
  ctx.restore();
}

/**
 * Zeichnet die HP-Regenerierungs-Aura (5 Felder) um ein ausgewähltes Rekrutierungsgebäude
 * sowie das kompakte grüne `+`-Abzeichen auf dem Gebäude.
 */
export function drawRecruitmentRegenOverlay(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tileSize: number,
  timeSec: number,
  isSelected: boolean
): void {
  const bx = x + w - 16;
  const by = y + 4;
  ctx.fillStyle = 'rgba(11, 15, 23, 0.88)';
  ctx.fillRect(bx, by, 12, 12);
  ctx.strokeStyle = '#22C55E';
  ctx.lineWidth = 1.1;
  ctx.strokeRect(bx + 0.5, by + 0.5, 11, 11);
  ctx.fillStyle = '#4ADE80';
  ctx.fillRect(bx + 3, by + 5, 6, 2);
  ctx.fillRect(bx + 5, by + 3, 2, 6);

  if (!isSelected) return;
  const radiusPx = BUILDINGS_CONFIG.upgradeRules.recruitmentRegen.radiusTiles * tileSize;
  const pulse = 0.52 + 0.18 * Math.sin(timeSec * 3.2);
  ctx.save();
  ctx.strokeStyle = `rgba(74, 222, 128, ${pulse})`;
  ctx.fillStyle = 'rgba(34, 197, 94, 0.06)';
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.roundRect(x - radiusPx, y - radiusPx, w + radiusPx * 2, h + radiusPx * 2, radiusPx);
  ctx.fill();
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

/**
 * Zeichnet ein pulsierendes grünes Reparatur-Abzeichen auf manuell reparierten Gebäuden.
 */
export function drawManualRepairOverlay(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  timeSec: number
): void {
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;
  const pulse = 0.65 + 0.35 * Math.sin(timeSec * 8);
  ctx.save();
  ctx.globalAlpha = pulse;
  ctx.fillStyle = 'rgba(11, 15, 23, 0.82)';
  ctx.beginPath();
  ctx.arc(cx, cy, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#4ADE80';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fillStyle = '#4ADE80';
  ctx.fillRect(cx - 5, cy - 1.6, 10, 3.2);
  ctx.fillRect(cx - 1.6, cy - 5, 3.2, 10);
  ctx.restore();
}

/**
 * Zeichnet Reaktor-Overlays in 90°-Top-Down-Draufsicht:
 * - Effizienzerweiterung (grün/goldene Kondensator-Module rechts),
 * - Globales Ex-Schutz-Upgrade (kompaktes Schutzschild-Abzeichen oben rechts),
 * - Aktives Overclocking (pulsierender goldener Energiering + Laufzeit-Balken),
 * - Overclocking-Cooldown (kompakter blaugrauer Abkühl-Balken).
 */
export function drawReactorStatusOverlay(
  ctx: CanvasRenderingContext2D,
  building: BuildingEntity,
  x: number,
  y: number,
  w: number,
  h: number,
  timeSec: number,
  reactorProtected: boolean
): void {
  const cx = x + w * 0.5;
  const basinY = y + h * 0.5 - 4;
  const hasEfficiency = building.extensions?.includes('reactor_efficiency') ?? false;
  const ocRem = Math.max(0, building.overclockRemainingSec ?? 0);
  const ocCd = Math.max(0, building.overclockCooldownSec ?? 0);
  const ocCfg = BUILDINGS_CONFIG.upgradeRules.reactor.overclock;

  // 1. Effizienz-Kondensator-Indikatoren am rechten Rand (1 Pip St. 2, 2 Pips St. 3)
  if (hasEfficiency) {
    const pips = (building.level ?? 1) >= 3 ? 2 : 1;
    const pipX = x + w - 11;
    for (let i = 0; i < 2; i++) {
      const pipY = y + h * 0.42 + i * 9;
      ctx.fillStyle = '#0B0F17';
      ctx.fillRect(pipX - 1, pipY - 1, 7, 7);
      ctx.fillStyle =
        i < pips ? ((building.level ?? 1) >= 3 ? '#FACC15' : '#4ADE80') : '#334155';
      ctx.fillRect(pipX, pipY, 5, 5);
    }
  }

  // 2. Ex-Schutz-Badge oben rechts
  if (reactorProtected) {
    const bx = x + w - 21;
    const by = y + 4;
    ctx.fillStyle = 'rgba(11, 15, 23, 0.88)';
    ctx.fillRect(bx, by, 17, 11);
    ctx.strokeStyle = '#34D399';
    ctx.lineWidth = 1.1;
    ctx.strokeRect(bx + 0.5, by + 0.5, 16, 10);
    ctx.fillStyle = '#6EE7B7';
    ctx.font = '800 7.5px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('EX', bx + 8.5, by + 6);
  }

  // 3. Aktives Overclocking: pulsierender gold-oranger Energiering + Laufzeitbalken
  if (ocRem > 0) {
    const pulse = 0.65 + 0.35 * Math.sin(timeSec * 8.5);
    const r = Math.min(w, h) * 0.33;
    ctx.save();
    ctx.strokeStyle = `rgba(250, 204, 21, ${0.45 + 0.45 * pulse})`;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(cx, basinY, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#F97316';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.arc(cx, basinY, r + 4, -timeSec * 2.4, -timeSec * 2.4 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    const ratio = ocCfg.durationSec > 0 ? ocRem / ocCfg.durationSec : 0;
    drawBuildingProgressBar(
      ctx,
      x + 4,
      y + h + 2,
      w - 8,
      10,
      ratio,
      '#F59E0B',
      `OC ${formatTimerMMSS(ocRem)}`
    );
  } else if (ocCd > 0) {
    // 4. Overclock-Cooldown: Abkühlbalken unter dem Reaktor
    const ratio = ocCfg.cooldownSec > 0 ? ocCd / ocCfg.cooldownSec : 0;
    drawBuildingProgressBar(
      ctx,
      x + 4,
      y + h + 2,
      w - 8,
      9,
      ratio,
      '#475569',
      `CD ${formatTimerMMSS(ocCd)}`
    );
  }
}

/**
 * Zeichnet Modus-Abzeichen (`B` Boden vs. `L` Luft), laufende Umbauzeit
 * sowie Umschalt-Cooldown klar auf dem Top-Down-Sprite von Verteidigungstürmen.
 */
export function drawTurretModeOverlay(
  ctx: CanvasRenderingContext2D,
  building: BuildingEntity,
  x: number,
  y: number,
  w: number,
  h: number,
  timeSec: number
): void {
  if (!isSwitchableTurret(building.type)) return;

  const mode = getEffectiveTurretMode(building);
  const switchRem = Math.max(0, building.turretSwitchRemainingSec ?? 0);
  const switchCd = Math.max(0, building.turretSwitchCooldownSec ?? 0);
  const cfg = BUILDINGS_CONFIG.upgradeRules.turretModes;

  // Kompaktes Modus-Abzeichen oben rechts: B (Amber) vs. L (Sky/Cyan)
  const isAir = mode === 'air';
  const badgeW = 13;
  const badgeH = 12;
  const bx = x + w - badgeW - 3;
  const by = y + 3;
  ctx.fillStyle = 'rgba(11, 15, 23, 0.92)';
  ctx.fillRect(bx, by, badgeW, badgeH);
  ctx.strokeStyle = isAir ? '#38BDF8' : '#F59E0B';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(bx + 0.5, by + 0.5, badgeW - 1, badgeH - 1);
  ctx.fillStyle = isAir ? '#7DD3FC' : '#FDE68A';
  ctx.font = '800 8.5px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(isAir ? 'L' : 'B', bx + badgeW * 0.5, by + badgeH * 0.5 + 0.5);

  if (switchRem > 0) {
    const target = building.turretTargetMode ?? (isAir ? 'ground' : 'air');
    const targetColor = target === 'air' ? '#38BDF8' : '#F59E0B';
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;

    ctx.save();
    ctx.strokeStyle = targetColor;
    ctx.lineWidth = 2.2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(cx, cy, w * 0.43, timeSec * 4, timeSec * 4 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    const ratio =
      cfg.reconfigureTimeSec > 0 ? 1 - switchRem / cfg.reconfigureTimeSec : 1;
    drawBuildingProgressBar(
      ctx,
      x + 2,
      y + h + 2,
      w - 4,
      9,
      ratio,
      targetColor,
      `→${target === 'air' ? 'L' : 'B'} ${Math.ceil(switchRem)}s`
    );
  } else if (switchCd > 0) {
    const ratio = cfg.switchCooldownSec > 0 ? switchCd / cfg.switchCooldownSec : 0;
    drawBuildingProgressBar(
      ctx,
      x + 2,
      y + h + 2,
      w - 4,
      8,
      ratio,
      '#475569',
      `CD ${Math.ceil(switchCd)}s`
    );
  }
}
