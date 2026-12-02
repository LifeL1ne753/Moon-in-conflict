import { BUILDING_SHORT_NAMES, getBuildingDefinition } from '../config';
import type { TeamColorPreset } from '../config/themes';
import type { PlacementPreviewState } from '../types/game';
import { drawEarthBuildingSprite } from './buildingSprites';

/**
 * Zeichnet die Raster-Vorschau beim Platzieren (Grün = gültig, Rot = blockiert)
 * inkl. 12×12 Radar-Außenposten-Rahmen und Raffinerie-Erzader-Vorschaulinie (docs/04).
 */
export function drawPlacementPreview(
  ctx: CanvasRenderingContext2D,
  preview: PlacementPreviewState,
  ts: number,
  playerColor: TeamColorPreset,
  hazardPattern: CanvasPattern | null,
  timeSec: number,
  zoom: number
): void {
  const { buildingType, validation } = preview;
  const def = getBuildingDefinition(buildingType);
  const [wt, ht] = def.size;
  const x = validation.footprint.minX * ts;
  const y = validation.footprint.minY * ts;
  const w = wt * ts;
  const h = ht * ts;

  const okStroke = '#22C55E';
  const okFill = 'rgba(34, 197, 94, 0.28)';
  const badStroke = '#EF4444';
  const badFill = 'rgba(239, 68, 68, 0.30)';

  ctx.save();

  // 1. Bei Radar außerhalb HQ-Zone: komplette 12×12 Außenposten-Zone als Vorschau anzeigen
  if (validation.createsOutpostZone && validation.outpostZoneBounds) {
    const ob = validation.outpostZoneBounds;
    const ox = ob.minX * ts;
    const oy = ob.minY * ts;
    const ow = (ob.maxX - ob.minX + 1) * ts;
    const oh = (ob.maxY - ob.minY + 1) * ts;

    ctx.fillStyle = validation.valid
      ? 'rgba(34, 197, 94, 0.11)'
      : 'rgba(239, 68, 68, 0.13)';
    ctx.fillRect(ox, oy, ow, oh);

    ctx.strokeStyle = validation.valid ? okStroke : badStroke;
    ctx.lineWidth = Math.max(2.5, 3 / zoom);
    ctx.setLineDash([10, 6]);
    ctx.strokeRect(ox + 1, oy + 1, ow - 2, oh - 2);
    ctx.setLineDash([]);

    const outpostLabel = 'RADAR-AUSSENPOSTEN 12×12 (RAFF. · MAUER · TÜRME)';
    ctx.font = '700 11px ui-monospace, monospace';
    const labelW = Math.ceil(ctx.measureText(outpostLabel).width + 14);
    ctx.fillStyle = 'rgba(11, 15, 23, 0.85)';
    ctx.fillRect(ox + 6, oy + 6, labelW, 20);
    ctx.fillStyle = validation.valid ? '#86EFAC' : '#FCA5A5';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(outpostLabel, ox + 12, oy + 16);
  }

  // 2. Bei Metall-Raffinerie: dünne Vorschau-Linie zur nächsten gültigen Erzquelle im 35-Felder-Radius (0/3 .. 3/3)
  if (buildingType === 'metal_refinery' && validation.nearestOreInRadius) {
    const { deposit, distanceTiles, assignedCount, maxAssigned, redirectedFromFull } =
      validation.nearestOreInRadius;
    const isFull = assignedCount >= maxAssigned;
    const isBusy = assignedCount > 0 && !isFull;
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const ox = (deposit.topLeft.tx + 1) * ts;
    const oy = (deposit.topLeft.ty + 1) * ts;

    const lineColor = isFull ? '#EF4444' : isBusy ? '#FBBF24' : '#86EFAC';
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = Math.max(2, 2.2 / zoom);
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = -timeSec * 28;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(ox, oy);
    ctx.stroke();
    ctx.setLineDash([]);

    const mx = (cx + ox) * 0.5;
    const my = (cy + oy) * 0.5;
    const statusWord = isFull
      ? 'voll'
      : redirectedFromFull
        ? 'Umleitung'
        : assignedCount === 0
          ? 'frei'
          : 'belegt';
    const badge = `${assignedCount}/${maxAssigned} ${statusWord} · ${Math.round(distanceTiles)}F`;
    ctx.font = '700 10px ui-monospace, monospace';
    const badgeW = Math.max(118, Math.ceil(ctx.measureText(badge).width + 18));
    ctx.fillStyle = 'rgba(11, 15, 23, 0.88)';
    ctx.fillRect(mx - badgeW * 0.5, my - 10, badgeW, 20);
    ctx.strokeStyle = isFull ? '#EF4444' : isBusy ? '#FBBF24' : '#22C55E';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(mx - badgeW * 0.5, my - 10, badgeW, 20);
    ctx.fillStyle = isFull ? '#FCA5A5' : isBusy ? '#FDE68A' : '#BBF7D0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badge, mx, my);
  }

  // 3. Gebäude-Geist & Raster-Vorschau
  ctx.globalAlpha = 0.55;
  drawEarthBuildingSprite(
    ctx,
    buildingType,
    x,
    y,
    w,
    h,
    playerColor,
    hazardPattern,
    timeSec,
    false
  );
  ctx.globalAlpha = 1;

  ctx.fillStyle = validation.valid ? okFill : badFill;
  ctx.fillRect(x, y, w, h);

  ctx.strokeStyle = validation.valid ? okStroke : badStroke;
  ctx.lineWidth = 1.5;
  for (let dx = 0; dx < wt; dx++) {
    for (let dy = 0; dy < ht; dy++) {
      ctx.strokeRect(x + dx * ts + 1, y + dy * ts + 1, ts - 2, ts - 2);
    }
  }

  ctx.lineWidth = 3;
  ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);

  const label = `${BUILDING_SHORT_NAMES[buildingType]} (${wt}×${ht})`;
  ctx.fillStyle = 'rgba(11, 15, 23, 0.88)';
  ctx.fillRect(x, y - 22, Math.max(w, 120), 18);
  ctx.fillStyle = validation.valid ? '#86EFAC' : '#FCA5A5';
  ctx.font = '700 11px ui-monospace, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + 6, y - 13);

  ctx.restore();
}
