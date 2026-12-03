import { TACTICAL_COLORS, type PlanetTheme, type TeamColorPreset } from '../config/themes';
import type { BuildingEntity, GameMapData, PlacementPreviewState } from '../types/game';
import { drawEarthBuildingSprite } from './buildingSprites';
import { drawPlacementPreview } from './placementPreviewRenderer';
import { drawHqDualTurret } from './specialBuildingSprites';

/**
 * Zeichnet alle Gebäude (HQs & platzierte Erd-Gebäude) inkl. Baugerüst,
 * Produktions-Fortschrittsbalken, Auswahlrahmen, Sammelpunkt & Platzierungsvorschau.
 */
export class StructureRenderer {
  private hazardPattern: CanvasPattern | null = null;

  drawBuilding(
    ctx: CanvasRenderingContext2D,
    building: BuildingEntity,
    ts: number,
    theme: PlanetTheme,
    color: TeamColorPreset,
    timeSec: number,
    isSelected: boolean,
    isLowPower: boolean
  ): void {
    this.ensureHazardPattern(ctx);

    const x = building.footprint.minX * ts;
    const y = building.footprint.minY * ts;
    const w = building.widthTiles * ts;
    const h = building.heightTiles * ts;

    ctx.save();
    ctx.fillStyle = theme.shadowColor;
    ctx.fillRect(x + 5, y + 6, w, h);

    if (building.status === 'constructing') {
      ctx.globalAlpha = 0.58;
    }

    if (building.type === 'hq') {
      this.drawHqSprite(ctx, x, y, w, color, timeSec, building.turretAngle);
    } else {
      drawEarthBuildingSprite(
        ctx,
        building.type,
        x,
        y,
        w,
        h,
        color,
        this.hazardPattern,
        timeSec,
        isLowPower,
        building.turretAngle
      );
    }

    ctx.globalAlpha = 1;

    // HP-Balken bei beschädigten oder ausgewählten Gebäuden (docs/05 Abschnitt 4)
    if (building.hp < building.maxHp || isSelected) {
      const hpRatio = Math.max(0, Math.min(1, building.hp / building.maxHp));
      const hpColor =
        hpRatio > 0.55 ? '#22C55E' : hpRatio > 0.25 ? '#F59E0B' : '#EF4444';
      this.drawProgressBar(ctx, x + 4, y - 9, w - 8, 5, hpRatio, hpColor);
    }

    // ³He-Extraktor: Katapult-Ladebalken
    if (building.type === 'he3_extractor' && building.status === 'completed') {
      const ratio = Math.min(1, building.catapultTimerSec / 30);
      this.drawProgressBar(ctx, x + 6, y + h + 3, w - 12, 5, ratio, '#22D3EE');
    }

    if (building.status === 'constructing') {
      const ratio =
        building.buildTimeSec > 0
          ? Math.min(1, building.buildProgressSec / building.buildTimeSec)
          : 1;

      ctx.strokeStyle = color.highlight;
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.strokeRect(x + 2, y + 2, w - 4, h - 4);
      ctx.setLineDash([]);

      this.drawProgressBar(
        ctx,
        x + 6,
        y + h * 0.5 - 5,
        w - 12,
        10,
        ratio,
        color.highlight,
        `${Math.round(ratio * 100)}%`
      );
    }

    if (building.status === 'completed' && building.productionQueue.length > 0) {
      const front = building.productionQueue[0];
      const ratio = Math.min(1, front.elapsedSec / Math.max(0.1, front.totalTimeSec));
      this.drawProgressBar(
        ctx,
        x + 6,
        y - 18,
        w - 12,
        7,
        ratio,
        color.highlight,
        building.productionQueue.length > 1 ? `×${building.productionQueue.length}` : undefined
      );
    }

    if (building.sellingRemainingSec !== null) {
      ctx.fillStyle = 'rgba(230, 57, 70, 0.88)';
      ctx.fillRect(x + 4, y + h * 0.5 - 9, w - 8, 18);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 10px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`ABRISS ${building.sellingRemainingSec.toFixed(1)}s`, x + w * 0.5, y + h * 0.5);
    }

    if (isSelected) {
      this.drawSelectionAndRally(ctx, building, x, y, w, h, color, timeSec);
    }

    ctx.restore();
  }

  renderPlacementPreview(
    ctx: CanvasRenderingContext2D,
    preview: PlacementPreviewState,
    map: GameMapData,
    ts: number,
    playerColor: TeamColorPreset,
    timeSec: number,
    zoom: number
  ): void {
    this.ensureHazardPattern(ctx);
    drawPlacementPreview(ctx, preview, map, ts, playerColor, this.hazardPattern, timeSec, zoom);
  }

  private drawSelectionAndRally(
    ctx: CanvasRenderingContext2D,
    building: BuildingEntity,
    x: number,
    y: number,
    w: number,
    h: number,
    color: TeamColorPreset,
    timeSec: number
  ): void {
    const pulse = 0.75 + 0.25 * Math.sin(timeSec * 6);
    ctx.strokeStyle = TACTICAL_COLORS.outline;
    ctx.lineWidth = 5;
    ctx.strokeRect(x - 3, y - 3, w + 6, h + 6);

    ctx.strokeStyle = color.highlight;
    ctx.globalAlpha = pulse;
    ctx.lineWidth = 2.6;
    ctx.strokeRect(x - 3, y - 3, w + 6, h + 6);
    ctx.globalAlpha = 1;

    if (!building.rallyPoint) return;

    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const rx = building.rallyPoint.x;
    const ry = building.rallyPoint.y;

    ctx.strokeStyle = 'rgba(11, 15, 23, 0.65)';
    ctx.lineWidth = 4.2;
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = -timeSec * 24;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(rx, ry);
    ctx.stroke();

    ctx.strokeStyle = color.highlight;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = color.highlight;
    ctx.strokeStyle = TACTICAL_COLORS.outline;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(rx, ry - 9);
    ctx.lineTo(rx + 9, ry);
    ctx.lineTo(rx, ry + 9);
    ctx.lineTo(rx - 9, ry);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  private drawHqSprite(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    color: TeamColorPreset,
    timeSec: number,
    turretAngle: number
  ): void {
    const cx = x + size * 0.5;
    const cy = y + size * 0.5;

    ctx.fillStyle = TACTICAL_COLORS.hullDark;
    ctx.strokeStyle = TACTICAL_COLORS.outline;
    ctx.lineWidth = 3;
    ctx.fillRect(x + 2, y + 2, size - 4, size - 4);
    ctx.strokeRect(x + 2, y + 2, size - 4, size - 4);

    if (this.hazardPattern) {
      ctx.fillStyle = this.hazardPattern;
      ctx.fillRect(x + 18, y + 5, size - 36, 10);
      ctx.fillRect(x + 18, y + size - 15, size - 36, 10);
    }

    ctx.fillStyle = TACTICAL_COLORS.hullMid;
    ctx.fillRect(x + 14, y + 18, size - 28, size - 36);
    ctx.strokeStyle = TACTICAL_COLORS.outline;
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 14, y + 18, size - 28, size - 36);

    for (const [tx, ty] of [
      [x + 24, y + 24],
      [x + size - 24, y + 24],
      [x + 24, y + size - 24],
      [x + size - 24, y + size - 24]
    ]) {
      ctx.fillStyle = TACTICAL_COLORS.hullLight;
      ctx.beginPath();
      ctx.arc(tx, ty, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = TACTICAL_COLORS.outline;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.strokeStyle = color.glow;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(tx, ty, 9, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = TACTICAL_COLORS.outline;
      ctx.beginPath();
      ctx.arc(tx, ty, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    const pulse = 0.8 + 0.2 * Math.sin(timeSec * 3.5);
    ctx.fillStyle = TACTICAL_COLORS.outline;
    ctx.fillRect(cx - 22, cy - 22, 44, 44);
    ctx.fillStyle = color.primary;
    ctx.globalAlpha = pulse * 0.65;
    ctx.fillRect(cx - 18, cy - 18, 36, 36);
    ctx.globalAlpha = 1;

    // Integrierter Boden-/Luft-Geschützturm (2× Stärke) zentral auf dem HQ
    drawHqDualTurret(ctx, cx, cy, size * 0.2, color, turretAngle);

    ctx.fillStyle = color.highlight;
    ctx.font = '800 9px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('HQ', cx, y + size - 10);
  }

  private drawProgressBar(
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

  private ensureHazardPattern(ctx: CanvasRenderingContext2D): void {
    if (this.hazardPattern) return;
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
    this.hazardPattern = ctx.createPattern(pCanvas, 'repeat');
  }
}
