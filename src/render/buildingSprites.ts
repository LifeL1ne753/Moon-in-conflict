import { TACTICAL_COLORS, type TeamColorPreset } from '../config/themes';
import { getBuildingDefinition, type BuildingTypeId } from '../config';
import { drawSpecialBuildingSprite } from './specialBuildingSprites';

const BUILDING_ICON_CACHE = new Map<string, string>();
let sharedIconHazardPattern: CanvasPattern | null = null;

function getSharedIconHazardPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (sharedIconHazardPattern) return sharedIconHazardPattern;
  const pCanvas = document.createElement('canvas');
  pCanvas.width = 16;
  pCanvas.height = 16;
  const pCtx = pCanvas.getContext('2d')!;
  pCtx.fillStyle = TACTICAL_COLORS.hazardDark;
  pCtx.fillRect(0, 0, 16, 16);
  pCtx.strokeStyle = TACTICAL_COLORS.hazardYellow;
  pCtx.lineWidth = 5;
  pCtx.beginPath();
  pCtx.moveTo(-4, 16);
  pCtx.lineTo(16, -4);
  pCtx.moveTo(4, 20);
  pCtx.lineTo(20, 4);
  pCtx.stroke();
  sharedIconHazardPattern = ctx.createPattern(pCanvas, 'repeat');
  return sharedIconHazardPattern;
}

/**
 * Rendert eine klare 90°-Top-Down-Gebäudegrafik (standardmäßig 44×44 CSS-px @ 2× Retina)
 * in der aktuellen Spielerfarbe für das Baumenü und cacht sie pro Gebäudetyp & Farbe.
 */
export function renderBuildingMenuIconUrl(
  type: BuildingTypeId,
  color: TeamColorPreset,
  sizePx = 44
): string {
  const key = `${type}|${color.id}|${sizePx}`;
  const cached = BUILDING_ICON_CACHE.get(key);
  if (cached) return cached;

  const dpr = 2;
  const px = sizePx * dpr;
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d')!;

  // Dunkler taktischer Hintergrundsockel
  ctx.fillStyle = '#0B111D';
  ctx.fillRect(0, 0, px, px);

  // Dezentes 2×2 Raster im Icon-Hintergrund
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(px * 0.5, 0);
  ctx.lineTo(px * 0.5, px);
  ctx.moveTo(0, px * 0.5);
  ctx.lineTo(px, px * 0.5);
  ctx.stroke();

  const def = getBuildingDefinition(type);
  const tilePx = 40;
  const worldW = def.size[0] * tilePx;
  const worldH = def.size[1] * tilePx;
  const pad = 7 * dpr * 0.5;
  const scale = Math.min((px - pad * 2) / worldW, (px - pad * 2) / worldH);
  const drawW = worldW * scale;
  const drawH = worldH * scale;
  const offsetX = (px - drawW) * 0.5;
  const offsetY = (px - drawH) * 0.5;

  const hazard = getSharedIconHazardPattern(ctx);

  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);
  // Dezenter Bodenschatten
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.fillRect(4, 5, worldW, worldH);
  drawEarthBuildingSprite(ctx, type, 0, 0, worldW, worldH, color, hazard, 0.85, false, -Math.PI * 0.25);
  ctx.restore();

  const url = canvas.toDataURL('image/png');
  BUILDING_ICON_CACHE.set(key, url);
  return url;
}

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
    case 'wall':
      drawWall(ctx, x, y, w, h, cx, cy, color, hazardPattern);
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

  // Neon-Begrenzungslinie als performanter Doppel-Stroke (ohne teures ctx.shadowBlur)
  const [r, g, b] = color.rgb;
  ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.34)`;
  ctx.lineWidth = 6.5;
  ctx.strokeRect(rx, ry, rw, rh);

  ctx.strokeStyle = color.highlight;
  ctx.lineWidth = 2.6;
  ctx.strokeRect(rx, ry, rw, rh);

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

/** Schutzmauer (1×1): Gepanzertes Barrikaden-Segment mit Warnkanten, Eckbolzen & Teamfarben-Kernlinie */
function drawWall(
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
    ctx.fillRect(x + 4, y + 4, w - 8, 4);
    ctx.fillRect(x + 4, y + h - 8, w - 8, 4);
  }

  ctx.fillStyle = TACTICAL_COLORS.hullLight;
  ctx.fillRect(x + 6, y + 8, w - 12, h - 16);
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 6, y + 8, w - 12, h - 16);

  // Verstärkte Querstrebe + leuchtende Teamfarben-Energiefuge
  ctx.fillStyle = TACTICAL_COLORS.hullMid;
  ctx.fillRect(cx - 5, y + 5, 10, h - 10);
  ctx.strokeRect(cx - 5, y + 5, 10, h - 10);

  ctx.fillStyle = color.highlight;
  ctx.fillRect(x + 9, cy - 2, w - 18, 4);

  ctx.fillStyle = TACTICAL_COLORS.outline;
  for (const [bx, by] of [
    [x + 9, y + 11],
    [x + w - 9, y + 11],
    [x + 9, y + h - 11],
    [x + w - 9, y + h - 11]
  ]) {
    ctx.beginPath();
    ctx.arc(bx, by, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
}
