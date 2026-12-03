import {
  resolveOwnerColor,
  TACTICAL_COLORS,
  type OwnerColorMap,
  type PlanetTheme,
  type TeamColorPreset
} from '../config/themes';
import type { MapZone } from '../types/game';

/**
 * Zeichnet HQ-Bauzonen (41×41), Radar-Außenposten (12×12) und die Zentrums-Sperrzone (20×20).
 */
export class ZoneRenderer {
  private noBuildPattern: CanvasPattern | null = null;

  drawZone(
    ctx: CanvasRenderingContext2D,
    zone: MapZone,
    ts: number,
    theme: PlanetTheme,
    playerColor: TeamColorPreset,
    opponentColor: TeamColorPreset,
    zoom: number,
    ownerColors?: OwnerColorMap
  ): void {
    this.ensureNoBuildPattern(ctx);

    const x = zone.bounds.minX * ts;
    const y = zone.bounds.minY * ts;
    const w = (zone.bounds.maxX - zone.bounds.minX + 1) * ts;
    const h = (zone.bounds.maxY - zone.bounds.minY + 1) * ts;

    ctx.save();
    if (zone.kind === 'hq_build') {
      const color = resolveOwnerColor(zone.owner, ownerColors, playerColor, opponentColor);
      const [r, g, b] = color.rgb;
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${theme.isLightTerrain ? 0.08 : 0.07})`;
      ctx.fillRect(x, y, w, h);

      ctx.strokeStyle = color.glow;
      ctx.lineWidth = Math.max(2.5, 3 / zoom);
      ctx.setLineDash([14, 9]);
      ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
      ctx.setLineDash([]);

      const isMoonOutpost = zone.id.startsWith('moon_outpost');
      const hqLabel = isMoonOutpost
        ? zone.owner === 'player'
          ? 'MOND-AUSSENPOSTEN 41×41'
          : zone.owner === 'ally'
            ? 'VERBÜNDETER MOND-AUSSENPOSTEN 41×41'
            : 'GEGNER MOND-AUSSENPOSTEN 41×41'
        : zone.owner === 'player'
          ? 'EIGENE HQ-ZONE 41×41'
          : zone.owner === 'ally'
            ? 'VERBÜNDETE HQ-ZONE 41×41'
            : 'GEGNER HQ-ZONE 41×41';
      this.drawZoneTag(ctx, x + 8, y + 8, hqLabel, color.primary, color.highlight);
    } else if (zone.kind === 'radar_outpost') {
      const color = resolveOwnerColor(zone.owner, ownerColors, playerColor, opponentColor);
      const [r, g, b] = color.rgb;
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${zone.pending ? 0.04 : 0.09})`;
      ctx.fillRect(x, y, w, h);

      ctx.strokeStyle = color.glow;
      ctx.globalAlpha = zone.pending ? 0.55 : 0.95;
      ctx.lineWidth = Math.max(2, 2.4 / zoom);
      ctx.setLineDash([8, 6]);
      ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;

      const isMoonOnly = zone.planets.includes('moon') && !zone.planets.includes('earth');
      const label = zone.pending
        ? 'AUSSENPOSTEN 12×12 (IM BAU)'
        : isMoonOnly
          ? 'AUSSENPOSTEN 12×12 · SCHÜRFER / MAUER / TÜRME'
          : 'AUSSENPOSTEN 12×12 · RAFF. / MAUER / TÜRME';
      this.drawZoneTag(ctx, x + 6, y + 6, label, color.primary, color.highlight);
    } else if (zone.kind === 'center_no_build') {
      ctx.fillStyle = this.noBuildPattern ?? theme.zoneNoBuildFill;
      ctx.fillRect(x, y, w, h);

      ctx.strokeStyle = theme.zoneNoBuildStroke;
      ctx.lineWidth = Math.max(2.5, 3 / zoom);
      ctx.setLineDash([10, 8]);
      ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
      ctx.setLineDash([]);

      this.drawZoneTag(ctx, x + 8, y + 8, 'SPERRZONE 20×20', TACTICAL_COLORS.blockedRed, '#FF5C6C');
    }
    ctx.restore();
  }

  private drawZoneTag(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    text: string,
    borderColor: string,
    textColor: string
  ): void {
    ctx.font = '700 11px ui-monospace, monospace';
    const boxW = Math.ceil(ctx.measureText(text).width + 14);
    ctx.fillStyle = 'rgba(11, 15, 23, 0.78)';
    ctx.fillRect(x, y, boxW, 20);
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1.4;
    ctx.strokeRect(x, y, boxW, 20);

    ctx.fillStyle = textColor;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 7, y + 10.5);
  }

  private ensureNoBuildPattern(ctx: CanvasRenderingContext2D): void {
    if (this.noBuildPattern) return;
    const nCanvas = document.createElement('canvas');
    nCanvas.width = 24;
    nCanvas.height = 24;
    const nCtx = nCanvas.getContext('2d')!;
    nCtx.fillStyle = 'rgba(230, 57, 70, 0.06)';
    nCtx.fillRect(0, 0, 24, 24);
    nCtx.strokeStyle = 'rgba(230, 57, 70, 0.24)';
    nCtx.lineWidth = 2;
    nCtx.beginPath();
    nCtx.moveTo(-4, 24);
    nCtx.lineTo(24, -4);
    nCtx.moveTo(8, 28);
    nCtx.lineTo(28, 8);
    nCtx.stroke();
    this.noBuildPattern = ctx.createPattern(nCanvas, 'repeat');
  }
}
