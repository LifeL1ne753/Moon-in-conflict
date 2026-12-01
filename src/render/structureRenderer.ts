import { TACTICAL_COLORS, type PlanetTheme, type TeamColorPreset } from '../config/themes';
import type { He3Vein, HqPlacement, OreDeposit } from '../types/game';

/**
 * Zeichnet 3-Stufen-Erzquellen (2×2), Mond-³He-Adern (2×2) und 3×3-Hauptquartiere
 * in strikter 90°-Top-Down-Draufsicht gemäß docs/03 & docs/05.
 */
export class StructureRenderer {
  private hazardPattern: CanvasPattern | null = null;

  drawOreDeposit(
    ctx: CanvasRenderingContext2D,
    dep: OreDeposit,
    ts: number,
    timeSec: number
  ): void {
    const x = dep.topLeft.tx * ts;
    const y = dep.topLeft.ty * ts;
    const size = ts * 2;
    const cx = x + size * 0.5;
    const cy = y + size * 0.5;

    ctx.save();
    ctx.fillStyle = TACTICAL_COLORS.outline;
    ctx.beginPath();
    ctx.roundRect(x + 3, y + 3, size - 6, size - 6, 12);
    ctx.fill();

    ctx.fillStyle = TACTICAL_COLORS.oreRock;
    ctx.beginPath();
    ctx.roundRect(x + 6, y + 6, size - 12, size - 12, 10);
    ctx.fill();

    const pulse = 0.85 + 0.15 * Math.sin(timeSec * 2.4 + dep.topLeft.tx);

    if (dep.tier === 'tier1_start') {
      this.drawOreCrystals(ctx, cx, cy, TACTICAL_COLORS.oreTier1, '#CBD5E1', 5, 16);
      this.drawDepositBadge(ctx, cx, y + size - 10, 'ERZ S1', '#CBD5E1');
    } else if (dep.tier === 'tier2_mid') {
      this.drawOreCrystals(
        ctx,
        cx,
        cy,
        TACTICAL_COLORS.oreTier2Bronze,
        TACTICAL_COLORS.oreTier2Silver,
        7,
        22
      );
      this.drawDepositBadge(ctx, cx, y + size - 10, 'ERZ S2', '#FBBF24');
    } else {
      ctx.save();
      ctx.globalAlpha = 0.25 * pulse;
      ctx.fillStyle = TACTICAL_COLORS.oreTier3Gold;
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.48, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      this.drawOreCrystals(
        ctx,
        cx,
        cy,
        TACTICAL_COLORS.oreTier3Gold,
        TACTICAL_COLORS.oreTier3Light,
        9,
        26
      );
      this.drawDepositBadge(ctx, cx, y + size - 10, 'ERZ S3', '#FDE68A');
    }

    ctx.restore();
  }

  drawHe3Vein(
    ctx: CanvasRenderingContext2D,
    vein: He3Vein,
    ts: number,
    timeSec: number
  ): void {
    const x = vein.topLeft.tx * ts;
    const y = vein.topLeft.ty * ts;
    const size = ts * 2;
    const cx = x + size * 0.5;
    const cy = y + size * 0.5;
    const pulse = 0.78 + 0.22 * Math.sin(timeSec * 3.0 + vein.topLeft.tx);

    ctx.save();
    ctx.fillStyle = TACTICAL_COLORS.he3Base;
    ctx.beginPath();
    ctx.roundRect(x + 5, y + 5, size - 10, size - 10, 14);
    ctx.fill();

    ctx.strokeStyle = TACTICAL_COLORS.he3Glow;
    ctx.globalAlpha = 0.65 * pulse;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.globalAlpha = 1;
    this.drawOreCrystals(ctx, cx, cy, '#06B6D4', TACTICAL_COLORS.he3Glow, 7, 22);
    this.drawDepositBadge(ctx, cx, y + size - 10, '³He', '#67E8F9');
    ctx.restore();
  }

  /**
   * 3×3 Hauptquartier nach docs/03 Abschnitt 3.1:
   * 4 kreisförmige Eck-Kühlturbinen mit Teamfarben-Ringen, Warnstreifen oben & unten,
   * zentraler quadratischer Leuchtkern.
   */
  drawHq(
    ctx: CanvasRenderingContext2D,
    hq: HqPlacement,
    ts: number,
    theme: PlanetTheme,
    color: TeamColorPreset,
    timeSec: number
  ): void {
    this.ensureHazardPattern(ctx);

    const x = hq.footprint.minX * ts;
    const y = hq.footprint.minY * ts;
    const size = ts * 3;
    const cx = x + size * 0.5;
    const cy = y + size * 0.5;

    ctx.save();
    // Weicher Bodenschatten
    ctx.fillStyle = theme.shadowColor;
    ctx.fillRect(x + 6, y + 7, size, size);

    // Dunkle Kontur & Grundkörper
    ctx.fillStyle = TACTICAL_COLORS.hullDark;
    ctx.strokeStyle = TACTICAL_COLORS.outline;
    ctx.lineWidth = 3;
    ctx.fillRect(x + 2, y + 2, size - 4, size - 4);
    ctx.strokeRect(x + 2, y + 2, size - 4, size - 4);

    // Diagonale gelb-schwarze Warnstreifen oben & unten
    if (this.hazardPattern) {
      ctx.fillStyle = this.hazardPattern;
      ctx.fillRect(x + 18, y + 5, size - 36, 10);
      ctx.fillRect(x + 18, y + size - 15, size - 36, 10);
    }

    // Erhöhtes Dach-Chassis
    ctx.fillStyle = TACTICAL_COLORS.hullMid;
    ctx.fillRect(x + 14, y + 18, size - 28, size - 36);
    ctx.strokeStyle = TACTICAL_COLORS.outline;
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 14, y + 18, size - 28, size - 36);

    // 4 kreisförmige Eck-Kühlturbinen mit Teamfarben-Ringen
    const turbineOffsets = [
      [x + 24, y + 24],
      [x + size - 24, y + 24],
      [x + 24, y + size - 24],
      [x + size - 24, y + size - 24]
    ];
    for (const [tx, ty] of turbineOffsets) {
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

    // Zentraler quadratischer Leuchtkern
    const pulse = 0.8 + 0.2 * Math.sin(timeSec * 3.5);
    ctx.fillStyle = TACTICAL_COLORS.outline;
    ctx.fillRect(cx - 20, cy - 20, 40, 40);

    ctx.fillStyle = color.primary;
    ctx.globalAlpha = pulse;
    ctx.fillRect(cx - 15, cy - 15, 30, 30);

    ctx.fillStyle = color.highlight;
    ctx.fillRect(cx - 8, cy - 8, 16, 16);
    ctx.globalAlpha = 1;

    ctx.fillStyle = '#0B0F17';
    ctx.font = '800 11px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('HQ', cx, cy + 0.5);

    ctx.restore();
  }

  private drawOreCrystals(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    primary: string,
    highlight: string,
    count: number,
    spread: number
  ): void {
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + 0.4;
      const dist = i === 0 ? 0 : spread * (0.45 + (i % 3) * 0.22);
      const px = cx + Math.cos(angle) * dist;
      const py = cy + Math.sin(angle) * dist;
      const r = i === 0 ? 11 : 6 + (i % 3) * 2;

      ctx.fillStyle = primary;
      ctx.beginPath();
      ctx.moveTo(px, py - r);
      ctx.lineTo(px + r * 0.85, py);
      ctx.lineTo(px, py + r);
      ctx.lineTo(px - r * 0.85, py);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = highlight;
      ctx.beginPath();
      ctx.arc(px - r * 0.18, py - r * 0.2, r * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawDepositBadge(
    ctx: CanvasRenderingContext2D,
    cx: number,
    y: number,
    label: string,
    textColor: string
  ): void {
    ctx.fillStyle = 'rgba(11, 15, 23, 0.82)';
    ctx.fillRect(cx - 26, y - 8, 52, 14);
    ctx.fillStyle = textColor;
    ctx.font = '700 10px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, y - 1);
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
