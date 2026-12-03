import { TACTICAL_COLORS, type TeamColorPreset } from '../config/themes';
import type { BuildingTypeId } from '../config';
import { drawOrbitalBuildingSprite } from './orbitalBuildingSprites';

/**
 * Zeichnet Verteidigungs-, Radar-, Raffinerie- und Orbitalgebäude in 90°-Top-Down-Draufsicht.
 */
export function drawSpecialBuildingSprite(
  ctx: CanvasRenderingContext2D,
  type: BuildingTypeId,
  x: number,
  y: number,
  w: number,
  h: number,
  cx: number,
  cy: number,
  color: TeamColorPreset,
  hazardPattern: CanvasPattern | null,
  timeSec: number,
  isLowPower: boolean,
  turretAngle = -Math.PI * 0.25
): void {
  switch (type) {
    case 'turret_ground':
      drawTurretGround(ctx, x, y, w, h, cx, cy, color, hazardPattern, turretAngle);
      break;
    case 'turret_aa':
      drawTurretAA(ctx, w, cx, cy, color, turretAngle);
      break;
    case 'radar':
      drawRadar(ctx, w, h, cx, cy, color, timeSec, isLowPower);
      break;
    case 'metal_refinery':
      drawMetalRefinery(ctx, x, y, w, h, color, hazardPattern, timeSec);
      break;
    default:
      drawOrbitalBuildingSprite(
        ctx,
        type,
        x,
        y,
        w,
        h,
        cx,
        cy,
        color,
        hazardPattern,
        timeSec,
        turretAngle
      );
      break;
  }
}

/**
 * Integrierter schwerer Boden-/Luft-Geschützturm (2× Stärke) für Erd-HQ und Mond-Außenposten:
 * Gepanzerter Drehkranz mit schwerer Hauptkanone (Boden) und Zwillings-Flak-Läufen (Luft).
 */
export function drawHqDualTurret(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: TeamColorPreset,
  turretAngle: number
): void {
  // Gepanzerter Drehring
  ctx.fillStyle = TACTICAL_COLORS.hullDark;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2.6;
  ctx.stroke();

  ctx.strokeStyle = color.highlight;
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.84, 0, Math.PI * 2);
  ctx.stroke();

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(turretAngle);

  // Zwillings-Flak-Läufe (Anti-Luft) außen
  ctx.fillStyle = '#CBD5E1';
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 1.5;
  const aaLen = radius * 1.32;
  const aaOff = radius * 0.44;
  ctx.fillRect(radius * 0.15, -aaOff - 2, aaLen, 3.4);
  ctx.strokeRect(radius * 0.15, -aaOff - 2, aaLen, 3.4);
  ctx.fillRect(radius * 0.15, aaOff - 1.4, aaLen, 3.4);
  ctx.strokeRect(radius * 0.15, aaOff - 1.4, aaLen, 3.4);

  // Schwere zentrale Hauptkanone (Boden)
  const mainLen = radius * 1.58;
  ctx.fillStyle = TACTICAL_COLORS.hullLight;
  ctx.lineWidth = 1.9;
  ctx.fillRect(radius * 0.1, -3.5, mainLen, 7);
  ctx.strokeRect(radius * 0.1, -3.5, mainLen, 7);
  // Mündungsbremse
  ctx.fillStyle = TACTICAL_COLORS.hullTrim;
  ctx.fillRect(radius * 0.1 + mainLen - 5, -4.5, 5, 9);
  ctx.strokeRect(radius * 0.1 + mainLen - 5, -4.5, 5, 9);

  // Geschützturm-Kuppel (abgeschrägt)
  const hr = radius * 0.66;
  ctx.fillStyle = TACTICAL_COLORS.hullMid;
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(hr, -hr * 0.45);
  ctx.lineTo(hr * 0.35, -hr);
  ctx.lineTo(-hr * 0.9, -hr * 0.82);
  ctx.lineTo(-hr, 0);
  ctx.lineTo(-hr * 0.9, hr * 0.82);
  ctx.lineTo(hr * 0.35, hr);
  ctx.lineTo(hr, hr * 0.45);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Leuchtender Teamfarben-Kern / Zieloptik
  ctx.fillStyle = color.primary;
  ctx.fillRect(-hr * 0.55, -hr * 0.32, hr * 0.95, hr * 0.64);
  ctx.fillStyle = color.highlight;
  ctx.beginPath();
  ctx.arc(hr * 0.25, 0, Math.max(2.6, radius * 0.14), 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/** Geschützturm Boden (1×1): Kompakter Sockel mit Warnstreifen, schwerer Einzelkanone & Statuspunkt */
function drawTurretGround(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cx: number,
  cy: number,
  color: TeamColorPreset,
  hazardPattern: CanvasPattern | null,
  turretAngle: number
): void {
  if (hazardPattern) {
    ctx.fillStyle = hazardPattern;
    ctx.fillRect(x + 5, y + 5, w - 10, h - 10);
  }

  ctx.fillStyle = TACTICAL_COLORS.hullMid;
  ctx.beginPath();
  ctx.arc(cx, cy, w * 0.34, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(turretAngle);
  ctx.fillStyle = TACTICAL_COLORS.hullLight;
  ctx.fillRect(2, -3, w * 0.42, 6);
  ctx.strokeRect(2, -3, w * 0.42, 6);

  ctx.fillStyle = color.highlight;
  ctx.beginPath();
  ctx.arc(0, 0, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Geschützturm Anti-Luft (1×1): Teamfarben-Drehring und Zwillings-Flak-Läufe */
function drawTurretAA(
  ctx: CanvasRenderingContext2D,
  w: number,
  cx: number,
  cy: number,
  color: TeamColorPreset,
  turretAngle: number
): void {
  ctx.fillStyle = TACTICAL_COLORS.hullLight;
  ctx.beginPath();
  ctx.arc(cx, cy, w * 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = color.highlight;
  ctx.lineWidth = 2.4;
  ctx.stroke();

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(turretAngle);
  ctx.fillStyle = '#CBD5E1';
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 1.6;
  ctx.fillRect(2, -5.5, w * 0.38, 3.2);
  ctx.strokeRect(2, -5.5, w * 0.38, 3.2);
  ctx.fillRect(2, 2.3, w * 0.38, 3.2);
  ctx.strokeRect(2, 2.3, w * 0.38, 3.2);
  ctx.restore();
}

/** Radar-Station (2×2): Sensor-Dom mit konzentrischen Teamfarben-Ringen & rotierendem Radar-Sweep */
function drawRadar(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  cx: number,
  cy: number,
  color: TeamColorPreset,
  timeSec: number,
  isLowPower: boolean
): void {
  const maxR = Math.min(w, h) * 0.4;
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.strokeStyle = isLowPower ? '#64748B' : color.primary;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(cx, cy, maxR * 0.72, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, maxR * 0.4, 0, Math.PI * 2);
  ctx.stroke();

  const sweepAngle = isLowPower ? 0.4 : timeSec * 2.2;
  if (!isLowPower) {
    const [r, g, b] = color.rgb;
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.28)`;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, maxR - 2, sweepAngle - 0.75, sweepAngle);
    ctx.closePath();
    ctx.fill();
  }

  ctx.strokeStyle = isLowPower ? '#94A3B8' : color.highlight;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(sweepAngle) * (maxR - 2), cy + Math.sin(sweepAngle) * (maxR - 2));
  ctx.stroke();

  ctx.fillStyle = isLowPower ? '#94A3B8' : color.highlight;
  ctx.beginPath();
  ctx.arc(cx, cy, 4, 0, Math.PI * 2);
  ctx.fill();
}

/** Metall-Raffinerie (2×2): Zwei Erz-Silos, Warnstreifen-Andockrampe & Teamfarben-Füllstandsleiste */
function drawMetalRefinery(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: TeamColorPreset,
  hazardPattern: CanvasPattern | null,
  timeSec: number
): void {
  if (hazardPattern) {
    ctx.fillStyle = hazardPattern;
    ctx.fillRect(x + 8, y + h - 16, w - 16, 10);
  }

  const siloR = w * 0.19;
  for (const [sx, sy] of [
    [x + w * 0.3, y + h * 0.35],
    [x + w * 0.7, y + h * 0.35]
  ]) {
    ctx.fillStyle = TACTICAL_COLORS.hullLight;
    ctx.beginPath();
    ctx.arc(sx, sy, siloR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = TACTICAL_COLORS.outline;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.fillStyle = '#D99B26';
    ctx.beginPath();
    ctx.arc(sx, sy, siloR * 0.48, 0, Math.PI * 2);
    ctx.fill();
  }

  const barW = w - 20;
  const pulse = 0.55 + 0.45 * Math.sin(timeSec * 2.5);
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(x + 10, y + h * 0.62, barW, 8);
  ctx.fillStyle = color.highlight;
  ctx.fillRect(x + 11, y + h * 0.62 + 1, (barW - 2) * (0.55 + 0.35 * pulse), 6);
}
