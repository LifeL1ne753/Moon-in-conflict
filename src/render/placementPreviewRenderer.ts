import {
  BUILDING_SHORT_NAMES,
  getBuildingDefinition,
  MAP_ECONOMY_CONFIG
} from '../config';
import type { TeamColorPreset } from '../config/themes';
import { isBuildingAllowedInRadarOutpost } from '../map/zones';
import type { GameMapData, PlacementPreviewState } from '../types/game';
import { drawEarthBuildingSprite } from './buildingSprites';
import { drawWallChainPreview } from './wallPreviewRenderer';

/**
 * Einheitliche Raster-Bauvorschau für ALLE baubaren Gebäude auf Erde und Mond:
 * - Zeigt gültige eigene Bauzonen (HQ / Mond-Außenposten / Radar-Außenposten) als Indikator
 * - Zeigt Reichweiten-Indikatoren (Turm-Feuerreichweite, Radar-Sicht/Einheitenradius, ³He-Adern, Erz-Linie)
 * - Zeichnet Einzelgebäude oder komplette Mauer-L-Winkel (Grün = gültig, Rot = blockiert)
 */
export function drawPlacementPreview(
  ctx: CanvasRenderingContext2D,
  preview: PlacementPreviewState,
  map: GameMapData,
  ts: number,
  playerColor: TeamColorPreset,
  hazardPattern: CanvasPattern | null,
  timeSec: number,
  zoom: number
): void {
  const { buildingType, validation } = preview;
  const def = getBuildingDefinition(buildingType);

  ctx.save();

  // 0. Einheitlicher Bauzonen-Indikator für alle Gebäude auf Erde & Mond
  drawEligibleBuildZoneHints(ctx, buildingType, map, ts, timeSec, zoom);

  // Sonderfall: Mauerlinie / L-Winkel-Kette
  if (buildingType === 'wall' && preview.wallChain) {
    drawWallChainPreview(ctx, preview.wallChain, ts, playerColor, hazardPattern, timeSec, zoom);
    ctx.restore();
    return;
  }

  const [wt, ht] = def.size;
  const x = validation.footprint.minX * ts;
  const y = validation.footprint.minY * ts;
  const w = wt * ts;
  const h = ht * ts;
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;

  const okStroke = '#22C55E';
  const okFill = 'rgba(34, 197, 94, 0.28)';
  const badStroke = '#EF4444';
  const badFill = 'rgba(239, 68, 68, 0.30)';

  // 1. Bei Radar außerhalb HQ-Zone: komplette 12×12 Außenposten-Zone + 12-Felder Einheitenradius
  if (validation.createsOutpostZone && validation.outpostZoneBounds) {
    const ob = validation.outpostZoneBounds;
    const ox = ob.minX * ts;
    const oy = ob.minY * ts;
    const ow = (ob.maxX - ob.minX + 1) * ts;
    const oh = (ob.maxY - ob.minY + 1) * ts;

    ctx.fillStyle = validation.valid ? 'rgba(34, 197, 94, 0.11)' : 'rgba(239, 68, 68, 0.13)';
    ctx.fillRect(ox, oy, ow, oh);

    ctx.strokeStyle = validation.valid ? okStroke : badStroke;
    ctx.lineWidth = Math.max(2.5, 3 / zoom);
    ctx.setLineDash([10, 6]);
    ctx.strokeRect(ox + 1, oy + 1, ow - 2, oh - 2);
    ctx.setLineDash([]);

    const outpostLabel =
      map.planet === 'moon'
        ? 'RADAR-AUSSENPOSTEN 12×12 (SCHÜRFER · MAUER · TÜRME)'
        : 'RADAR-AUSSENPOSTEN 12×12 (MAX. 10 TÜRME · 2 RAFF.)';
    ctx.font = '700 11px ui-monospace, monospace';
    const labelW = Math.ceil(ctx.measureText(outpostLabel).width + 14);
    ctx.fillStyle = 'rgba(11, 15, 23, 0.85)';
    ctx.fillRect(ox + 6, oy + 6, labelW, 20);
    ctx.fillStyle = validation.valid ? '#86EFAC' : '#FCA5A5';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(outpostLabel, ox + 12, oy + 16);

    const reqRadius =
      def.outsideHqRequiresFriendlyUnitRadius ??
      MAP_ECONOMY_CONFIG.map.zones.radarOutpostZone.requiresFriendlyUnitRadiusOutsideHq;
    drawRangeCircle(
      ctx,
      cx,
      cy,
      reqRadius * ts,
      validation.valid ? 'rgba(56, 189, 248, 0.55)' : 'rgba(251, 191, 36, 0.72)',
      'rgba(56, 189, 248, 0.04)',
      `EINHEIT ≤ ${reqRadius}F`,
      zoom
    );
  }

  // 2. Reichweiten-Indikatoren für Verteidigungstürme & Radar
  if ((buildingType === 'turret_ground' || buildingType === 'turret_aa') && def.range) {
    drawRangeCircle(
      ctx,
      cx,
      cy,
      def.range * ts,
      validation.valid ? 'rgba(34, 197, 94, 0.72)' : 'rgba(239, 68, 68, 0.65)',
      validation.valid ? 'rgba(34, 197, 94, 0.07)' : 'rgba(239, 68, 68, 0.06)',
      `RW ${def.range}F`,
      zoom
    );
  } else if (buildingType === 'radar' && def.sight) {
    drawRangeCircle(
      ctx,
      cx,
      cy,
      def.sight * ts,
      'rgba(56, 189, 248, 0.45)',
      'rgba(56, 189, 248, 0.03)',
      `RADAR ${def.sight}F`,
      zoom
    );
  }

  // 3. Bei Metall-Raffinerie: Vorschau-Linie zur nächsten gültigen Erzquelle im 35-Felder-Radius
  if (buildingType === 'metal_refinery' && validation.nearestOreInRadius) {
    const { deposit, distanceTiles, assignedCount, maxAssigned, redirectedFromFull } =
      validation.nearestOreInRadius;
    const isFull = assignedCount >= maxAssigned;
    const isBusy = assignedCount > 0 && !isFull;
    const ox = (deposit.topLeft.tx + 1) * ts;
    const oy = (deposit.topLeft.ty + 1) * ts;

    ctx.strokeStyle = isFull ? '#EF4444' : isBusy ? '#FBBF24' : '#86EFAC';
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

  // 4. Auf dem Mond beim ³He-Extraktor: alle 2×2 ³He-Adern als Zielrahmen hervorheben
  if (buildingType === 'he3_extractor' && map.planet === 'moon') {
    const pulse = 0.65 + 0.35 * Math.sin(timeSec * 5);
    ctx.strokeStyle = `rgba(34, 211, 238, ${pulse})`;
    ctx.lineWidth = Math.max(2, 2.5 / zoom);
    ctx.setLineDash([6, 4]);
    for (const vein of map.he3Veins) {
      ctx.strokeRect(vein.topLeft.tx * ts - 2, vein.topLeft.ty * ts - 2, ts * 2 + 4, ts * 2 + 4);
    }
    ctx.setLineDash([]);
  }

  // 5. Gebäude-Geist & Raster-Vorschau (Grün = gültig, Rot = blockiert)
  ctx.globalAlpha = 0.58;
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

  const cost = def.cost ?? 0;
  const label = `${BUILDING_SHORT_NAMES[buildingType]} (${wt}×${ht}) · ${cost} Fe`;
  ctx.font = '700 11px ui-monospace, monospace';
  const boxW = Math.max(w, Math.ceil(ctx.measureText(label).width + 14));
  ctx.fillStyle = 'rgba(11, 15, 23, 0.90)';
  ctx.fillRect(x, y - 22, boxW, 18);
  ctx.fillStyle = validation.valid ? '#86EFAC' : '#FCA5A5';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + 6, y - 13);

  ctx.restore();
}

function drawEligibleBuildZoneHints(
  ctx: CanvasRenderingContext2D,
  buildingType: PlacementPreviewState['buildingType'],
  map: GameMapData,
  ts: number,
  timeSec: number,
  zoom: number
): void {
  const allowOutpost =
    buildingType !== 'radar' &&
    isBuildingAllowedInRadarOutpost(buildingType, map.planet);
  const pulse = 0.55 + 0.35 * Math.sin(timeSec * 4.5);

  ctx.save();
  ctx.lineWidth = Math.max(2.2, 2.8 / zoom);
  ctx.setLineDash([10, 6]);
  ctx.lineDashOffset = -timeSec * 20;

  for (const z of map.zones) {
    if (z.owner !== 'player' || !z.planets.includes(map.planet)) continue;
    const isEligible =
      z.kind === 'hq_build' || (allowOutpost && z.kind === 'radar_outpost' && !z.pending);
    if (!isEligible) continue;

    const zx = z.bounds.minX * ts;
    const zy = z.bounds.minY * ts;
    const zw = (z.bounds.maxX - z.bounds.minX + 1) * ts;
    const zh = (z.bounds.maxY - z.bounds.minY + 1) * ts;

    ctx.strokeStyle = `rgba(74, 222, 128, ${pulse})`;
    ctx.strokeRect(zx + 2, zy + 2, zw - 4, zh - 4);
  }
  ctx.restore();
}

function drawRangeCircle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radiusPx: number,
  stroke: string,
  fill: string,
  label: string,
  zoom: number
): void {
  ctx.save();
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(cx, cy, radiusPx, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = stroke;
  ctx.lineWidth = Math.max(1.8, 2 / zoom);
  ctx.setLineDash([8, 6]);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.font = '700 10px ui-monospace, monospace';
  const tw = Math.ceil(ctx.measureText(label).width + 12);
  const lx = cx - tw * 0.5;
  const ly = cy - radiusPx - 10;
  ctx.fillStyle = 'rgba(11, 15, 23, 0.84)';
  ctx.fillRect(lx, ly - 8, tw, 16);
  ctx.fillStyle = stroke;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, cx, ly);
  ctx.restore();
}
