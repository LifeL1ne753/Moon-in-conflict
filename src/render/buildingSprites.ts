import { TACTICAL_COLORS, type TeamColorPreset } from '../config/themes';
import type { BuildingTypeId } from '../config';
import { drawSpecialBuildingSprite } from './specialBuildingSprites';

/**
 * Zeichnet alle Erd-Gebäude (außer HQ) in strikter 90°-Top-Down-Draufsicht
 * gemäß docs/03 Abschnitt 3 & docs/05.
 */
export function drawEarthBuildingSprite(
  ctx: CanvasRenderingContext2D,
  type: BuildingTypeId,
  x: number,
  y: number,
  w: number,
  h: number,
  color: TeamColorPreset,
  hazardPattern: CanvasPattern | null,
  timeSec: number,
  isLowPower: boolean,
  turretAngle = -Math.PI * 0.25
): void {
  ctx.fillStyle = TACTICAL_COLORS.hullDark;
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2.6;
  ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
  ctx.strokeRect(x + 2, y + 2, w - 4, h - 4);

  const cx = x + w * 0.5;
  const cy = y + h * 0.5;

  switch (type) {
    case 'reactor':
      drawReactor(ctx, x, y, w, h, cx, cy, color, hazardPattern, timeSec);
      break;
    case 'barracks':
      drawBarracks(ctx, x, y, w, h, color);
      break;
    case 'factory':
      drawFactory(ctx, x, y, w, h, color, hazardPattern);
      break;
    case 'airfield':
      drawAirfield(ctx, x, y, w, h, color, hazardPattern);
      break;
    default:
      drawSpecialBuildingSprite(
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
        isLowPower,
        turretAngle
      );
      break;
  }
}

/** Reaktor / Kraftwerk: Zentrales Reaktorbecken mit segmentiertem Teamfarben-Ring, Warnstreifen am Südrand */
function drawReactor(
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
    ctx.fillRect(x + 10, y + h - 13, w - 20, 8);
  }

  ctx.fillStyle = TACTICAL_COLORS.hullMid;
  ctx.fillRect(x + 8, y + 8, w - 16, h - 24);
  ctx.strokeRect(x + 8, y + 8, w - 16, h - 24);

  const basinY = cy - 4;
  const r = Math.min(w, h) * 0.28;
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.arc(cx, basinY, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.strokeStyle = color.glow;
  ctx.lineWidth = 3.2;
  ctx.setLineDash([10, 6]);
  ctx.beginPath();
  ctx.arc(cx, basinY, r * 0.72, timeSec * 0.7, timeSec * 0.7 + Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  const pulse = 0.78 + 0.22 * Math.sin(timeSec * 4.2);
  ctx.fillStyle = color.highlight;
  ctx.globalAlpha = pulse;
  ctx.beginPath();
  ctx.arc(cx, basinY, r * 0.36, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
}

/** Kaserne: Zweigeteilter Komplex (Mannschaftstrakt oben, Exerzier-/Sammelplatz unten) */
function drawBarracks(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: TeamColorPreset
): void {
  const topH = h * 0.48;
  ctx.fillStyle = TACTICAL_COLORS.hullLight;
  ctx.fillRect(x + 7, y + 7, w - 14, topH - 6);
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 7, y + 7, w - 14, topH - 6);

  ctx.fillStyle = color.highlight;
  ctx.fillRect(x + 13, y + 13, w * 0.32, 4);
  ctx.fillRect(x + w - 13 - w * 0.32, y + 13, w * 0.32, 4);
  ctx.fillStyle = color.primary;
  ctx.fillRect(x + 13, y + 22, w - 26, 3.5);

  const padY = y + topH + 5;
  const padH = h - topH - 12;
  ctx.fillStyle = '#1B2432';
  ctx.fillRect(x + 9, padY, w - 18, padH);
  ctx.strokeStyle = color.glow;
  ctx.lineWidth = 1.6;
  ctx.setLineDash([6, 4]);
  ctx.strokeRect(x + 12, padY + 3, w - 24, padH - 6);
  ctx.setLineDash([]);
}

/** Fahrzeugfabrik (3×2): Breite Produktionshalle, Warnstreifen Nord & Süd, zwei Montagestraßen */
function drawFactory(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: TeamColorPreset,
  hazardPattern: CanvasPattern | null
): void {
  if (hazardPattern) {
    ctx.fillStyle = hazardPattern;
    ctx.fillRect(x + 12, y + 5, w - 24, 8);
    ctx.fillRect(x + 12, y + h - 13, w - 24, 8);
  }

  ctx.fillStyle = TACTICAL_COLORS.hullMid;
  ctx.fillRect(x + 8, y + 15, w - 16, h - 30);
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 8, y + 15, w - 16, h - 30);

  const laneH = (h - 46) * 0.5;
  for (let i = 0; i < 2; i++) {
    const ly = y + 20 + i * (laneH + 6);
    ctx.fillStyle = '#151D29';
    ctx.fillRect(x + 15, ly, w - 30, laneH);
    ctx.strokeStyle = TACTICAL_COLORS.hullTrim;
    ctx.lineWidth = 1.4;
    ctx.strokeRect(x + 15, ly, w - 30, laneH);

    ctx.fillStyle = color.glow;
    ctx.fillRect(x + 20, ly + laneH * 0.5 - 1.5, w - 40, 3);
  }
}

/**
 * Luftwaffenstützpunkt (3×2, verbindliches Detail docs/03 & docs/05):
 * Markante, durchgehend leuchtende Neon-Begrenzungslinie in Teamfarbe entlang der Start- und Landebahn.
 */
function drawAirfield(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: TeamColorPreset,
  hazardPattern: CanvasPattern | null
): void {
  ctx.fillStyle = '#1A222E';
  ctx.fillRect(x + 6, y + 6, w - 12, h - 12);

  if (hazardPattern) {
    ctx.fillStyle = hazardPattern;
    ctx.fillRect(x + 8, y + 7, w - 16, 6);
    ctx.fillRect(x + 8, y + h - 13, w - 16, 6);
  }

  const rx = x + 10;
  const ry = y + 16;
  const rw = w - 20;
  const rh = h - 32;

  ctx.save();
  ctx.shadowColor = color.highlight;
  ctx.shadowBlur = 8;
  ctx.strokeStyle = color.highlight;
  ctx.lineWidth = 2.8;
  ctx.strokeRect(rx, ry, rw, rh);
  ctx.restore();

  const midY = y + h * 0.5;
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.setLineDash([9, 7]);
  ctx.beginPath();
  ctx.moveTo(rx + 10, midY);
  ctx.lineTo(rx + rw - 24, midY);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = color.glow;
  ctx.beginPath();
  ctx.moveTo(rx + rw - 10, midY);
  ctx.lineTo(rx + rw - 22, midY - 7);
  ctx.lineTo(rx + rw - 22, midY + 7);
  ctx.closePath();
  ctx.fill();
}
