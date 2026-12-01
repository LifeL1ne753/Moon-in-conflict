import { TACTICAL_COLORS, type TeamColorPreset } from '../config/themes';
import type { BuildingTypeId } from '../config';

/**
 * Zeichnet Verteidigungs-, Radar-, Raffinerie- und Spezialgebäude in 90°-Top-Down-Draufsicht.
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
  isLowPower: boolean
): void {
  switch (type) {
    case 'turret_ground':
      drawTurretGround(ctx, x, y, w, h, cx, cy, color, hazardPattern);
      break;
    case 'turret_aa':
      drawTurretAA(ctx, w, cx, cy, color, timeSec);
      break;
    case 'radar':
      drawRadar(ctx, w, h, cx, cy, color, timeSec, isLowPower);
      break;
    case 'metal_refinery':
      drawMetalRefinery(ctx, x, y, w, h, color, hazardPattern, timeSec);
      break;
    case 'spaceport':
      drawSpaceport(ctx, x, y, w, h, cx, cy, color, hazardPattern, timeSec);
      break;
    case 'fusion_reactor':
      drawFusionReactor(ctx, x, y, w, h, cx, cy, color, timeSec);
      break;
    default:
      break;
  }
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
  hazardPattern: CanvasPattern | null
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
  ctx.rotate(-Math.PI * 0.25);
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
  timeSec: number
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
  ctx.rotate(Math.sin(timeSec * 0.9) * 0.8 - Math.PI * 0.25);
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

/** Raumhafen (3×3): Startpad mit leuchtender Startgrube und 4 symmetrischen Haltearmen */
function drawSpaceport(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cx: number,
  cy: number,
  color: TeamColorPreset,
  hazardPattern: CanvasPattern | null,
  timeSec: number
): void {
  if (hazardPattern) {
    ctx.fillStyle = hazardPattern;
    ctx.fillRect(x + 10, y + 6, w - 20, 8);
    ctx.fillRect(x + 10, y + h - 14, w - 20, 8);
  }

  const pitR = Math.min(w, h) * 0.3;
  ctx.fillStyle = '#0B1220';
  ctx.beginPath();
  ctx.arc(cx, cy, pitR, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = color.glow;
  ctx.lineWidth = 3;
  ctx.stroke();

  const pulse = 0.7 + 0.3 * Math.sin(timeSec * 3.0);
  ctx.fillStyle = color.primary;
  ctx.globalAlpha = 0.45 * pulse;
  ctx.beginPath();
  ctx.arc(cx, cy, pitR * 0.65, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.strokeStyle = TACTICAL_COLORS.hullTrim;
  ctx.lineWidth = 6;
  for (let i = 0; i < 4; i++) {
    const a = i * (Math.PI * 0.5) + Math.PI * 0.25;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (pitR + 14), cy + Math.sin(a) * (pitR + 14));
    ctx.lineTo(cx + Math.cos(a) * (pitR * 0.65), cy + Math.sin(a) * (pitR * 0.65));
    ctx.stroke();
  }
}

/** Fusionsreaktor (2×2): Schutzbunker mit doppeltem Plasmaring & Fusionskern */
function drawFusionReactor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cx: number,
  cy: number,
  color: TeamColorPreset,
  timeSec: number
): void {
  ctx.fillStyle = TACTICAL_COLORS.hullLight;
  ctx.fillRect(x + 8, y + 8, w - 16, h - 16);
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 8, y + 8, w - 16, h - 16);

  const r = Math.min(w, h) * 0.3;
  ctx.strokeStyle = color.primary;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = color.highlight;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2);
  ctx.stroke();

  const pulse = 0.65 + 0.35 * Math.sin(timeSec * 3.5);
  ctx.fillStyle = '#E0F2FE';
  ctx.globalAlpha = pulse;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
}
