import {
  resolveOwnerColor,
  TACTICAL_COLORS,
  type OwnerColorMap,
  type TeamColorPreset
} from '../config/themes';
import { getBaseArtilleryConfig } from '../simulation/baseArtillery';
import { formatTimerMMSS } from '../simulation/reactorAndTurretMechanics';
import type { ArtilleryStrike, BuildingEntity } from '../types/game';
import { drawBuildingProgressBar } from './buildingOverlays';

/**
 * Zeichnet die Basis-Artillerie (4×4 Superwaffe) in strikter 90°-Top-Down-Draufsicht:
 * Gepanzerte Bunkerbasis mit 4 Eck-Stabilisatoren, Warnstreifen-Rand, Kondensator-Drehring
 * und überschwerem Langstrecken-Geschützrohr.
 */
export function drawBaseArtillerySprite(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cx: number,
  cy: number,
  color: TeamColorPreset,
  hazardPattern: CanvasPattern | null,
  timeSec: number,
  turretAngle = -Math.PI * 0.25
): void {
  const s = Math.min(w, h);
  const stripH = Math.max(7, s * 0.06);

  if (hazardPattern) {
    ctx.fillStyle = hazardPattern;
    ctx.fillRect(x + s * 0.14, y + 4, w - s * 0.28, stripH);
    ctx.fillRect(x + s * 0.14, y + h - 4 - stripH, w - s * 0.28, stripH);
  }

  // Gepanzerte Mittelplattform
  const inset = s * 0.1;
  ctx.fillStyle = TACTICAL_COLORS.hullMid;
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2.4;
  ctx.fillRect(x + inset, y + inset, w - inset * 2, h - inset * 2);
  ctx.strokeRect(x + inset, y + inset, w - inset * 2, h - inset * 2);

  // 4 schwere hydraulische Eck-Stabilisatoren
  const legOff = s * 0.14;
  const legSize = s * 0.15;
  for (const [lx, ly] of [
    [x + legOff - legSize * 0.5, y + legOff - legSize * 0.5],
    [x + w - legOff - legSize * 0.5, y + legOff - legSize * 0.5],
    [x + legOff - legSize * 0.5, y + h - legOff - legSize * 0.5],
    [x + w - legOff - legSize * 0.5, y + h - legOff - legSize * 0.5]
  ]) {
    ctx.fillStyle = TACTICAL_COLORS.hullLight;
    ctx.fillRect(lx, ly, legSize, legSize);
    ctx.strokeStyle = TACTICAL_COLORS.outline;
    ctx.lineWidth = 2;
    ctx.strokeRect(lx, ly, legSize, legSize);

    ctx.fillStyle = color.highlight;
    ctx.fillRect(lx + legSize * 0.28, ly + legSize * 0.28, legSize * 0.44, legSize * 0.44);
  }

  // Äußerer Kondensator-Ring
  const ringR = s * 0.34;
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2.6;
  ctx.stroke();

  const pulse = 0.72 + 0.28 * Math.sin(timeSec * 3.8);
  ctx.strokeStyle = color.glow;
  ctx.globalAlpha = pulse;
  ctx.lineWidth = 3;
  ctx.setLineDash([s * 0.08, s * 0.05]);
  ctx.beginPath();
  ctx.arc(cx, cy, ringR * 0.84, timeSec * 0.4, timeSec * 0.4 + Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  // Drehbarer Artillerie-Verschluss & Langstrecken-Rohr
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(turretAngle);

  // Rückstoß-Schlitten
  const breechW = s * 0.32;
  const breechH = s * 0.22;
  ctx.fillStyle = TACTICAL_COLORS.hullLight;
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2.2;
  ctx.fillRect(-breechW * 0.65, -breechH * 0.5, breechW, breechH);
  ctx.strokeRect(-breechW * 0.65, -breechH * 0.5, breechW, breechH);

  // Überschweres Hauptrohr mit EM-Spulen
  const barrelLen = s * 0.5;
  const barrelH = s * 0.1;
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(0, -barrelH * 0.5, barrelLen, barrelH);
  ctx.strokeRect(0, -barrelH * 0.5, barrelLen, barrelH);

  // Teamfarben-Spulen entlang des Rohrs
  ctx.fillStyle = color.highlight;
  ctx.fillRect(barrelLen * 0.25, -barrelH * 0.7, barrelLen * 0.12, barrelH * 1.4);
  ctx.fillRect(barrelLen * 0.56, -barrelH * 0.7, barrelLen * 0.12, barrelH * 1.4);

  // Mündungsbremse
  ctx.fillStyle = TACTICAL_COLORS.hullTrim;
  ctx.fillRect(barrelLen - s * 0.07, -barrelH * 0.78, s * 0.08, barrelH * 1.56);
  ctx.strokeRect(barrelLen - s * 0.07, -barrelH * 0.78, s * 0.08, barrelH * 1.56);

  // Zentraler Reaktorkern
  ctx.fillStyle = color.primary;
  ctx.beginPath();
  ctx.arc(0, 0, s * 0.095, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.restore();
}

/**
 * Zeichnet Lade-/Cooldown-Fortschritt und Feuerbereit-Warnring direkt auf der Basis-Artillerie.
 */
export function drawBaseArtilleryOverlay(
  ctx: CanvasRenderingContext2D,
  building: BuildingEntity,
  x: number,
  y: number,
  w: number,
  h: number,
  timeSec: number
): void {
  if (building.type !== 'base_artillery' || building.status !== 'completed') return;
  const cfg = getBaseArtilleryConfig();
  const phase = building.artilleryPhase ?? 'charging';
  const rem = Math.max(0, building.artilleryTimerSec ?? 0);
  const total =
    building.artilleryTotalSec ??
    (phase === 'cooldown' ? cfg.fireCooldownSec : cfg.initialChargeSec);

  const cx = x + w * 0.5;
  const cy = y + h * 0.5;

  if (phase === 'ready') {
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 7.5);
    ctx.save();
    ctx.strokeStyle = `rgba(239, 68, 68, ${0.45 + 0.5 * pulse})`;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.min(w, h) * (0.44 + pulse * 0.06), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    drawBuildingProgressBar(ctx, x + 6, y + h + 3, w - 12, 11, 1, '#EF4444', 'FEUERBEREIT');
    return;
  }

  if (typeof building.artilleryTimerSec === 'number') {
    const ratio = total > 0 ? Math.max(0, Math.min(1, 1 - rem / total)) : 0;
    const barColor = rem <= cfg.warningThresholdSec ? '#EF4444' : '#F59E0B';
    const prefix = phase === 'cooldown' ? 'CD' : 'LÄDT';
    drawBuildingProgressBar(
      ctx,
      x + 6,
      y + h + 3,
      w - 12,
      10,
      ratio,
      barColor,
      `${prefix} ${formatTimerMMSS(rem)}`
    );
  }
}

/**
 * Zeichnet fliegende globale Basis-Artillerie-Geschosse samt ballistischer Flugbahn
 * und 5-Felder-Zielwarnkreis am Einschlagsort.
 */
export function drawArtilleryStrikes(
  ctx: CanvasRenderingContext2D,
  strikes: ArtilleryStrike[],
  tileSize: number,
  playerColor: TeamColorPreset,
  opponentColor: TeamColorPreset,
  timeSec: number,
  ownerColors?: OwnerColorMap
): void {
  if (strikes.length === 0) return;
  ctx.save();

  for (const s of strikes) {
    const t = Math.max(0, Math.min(1, s.elapsedSec / Math.max(0.1, s.flightTimeSec)));
    const color = resolveOwnerColor(s.owner, ownerColors, playerColor, opponentColor);
    const radiusPx = s.splashRadiusTiles * tileSize;

    // 5-Felder Zielwarnkreis am Einschlagsort
    const pulse = 0.55 + 0.45 * Math.sin(timeSec * 14);
    ctx.fillStyle = `rgba(239, 68, 68, ${0.08 + 0.08 * t})`;
    ctx.beginPath();
    ctx.arc(s.targetX, s.targetY, radiusPx, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = `rgba(249, 115, 22, ${0.55 + 0.4 * pulse})`;
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.arc(s.targetX, s.targetY, radiusPx, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Schrumpfender Einschlag-Indikator
    ctx.strokeStyle = '#FEF08A';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(s.targetX, s.targetY, Math.max(10, radiusPx * (1 - t)), 0, Math.PI * 2);
    ctx.stroke();

    // Fadenkreuz im Zielzentrum
    ctx.strokeStyle = '#EF4444';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(s.targetX - 14, s.targetY);
    ctx.lineTo(s.targetX + 14, s.targetY);
    ctx.moveTo(s.targetX, s.targetY - 14);
    ctx.lineTo(s.targetX, s.targetY + 14);
    ctx.stroke();

    // Ballistisches Geschoss (sichtbarer Flugbogen + Leuchtspur)
    const arcLift = Math.sin(t * Math.PI) * 140;
    const gx = s.startX + (s.targetX - s.startX) * t;
    const gy = s.startY + (s.targetY - s.startY) * t - arcLift;

    const prevT = Math.max(0, t - 0.08);
    const prevArc = Math.sin(prevT * Math.PI) * 140;
    const px = s.startX + (s.targetX - s.startX) * prevT;
    const py = s.startY + (s.targetY - s.startY) * prevT - prevArc;

    ctx.strokeStyle = 'rgba(251, 146, 60, 0.75)';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(gx, gy);
    ctx.stroke();

    ctx.strokeStyle = '#FEF9C3';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(gx, gy);
    ctx.stroke();

    ctx.fillStyle = color.highlight;
    ctx.beginPath();
    ctx.arc(gx, gy, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(gx, gy, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}
