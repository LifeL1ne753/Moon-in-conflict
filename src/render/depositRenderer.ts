import { TACTICAL_COLORS } from '../config/themes';
import type { He3Vein, OreDeposit } from '../types/game';

/**
 * Zeichnet 3-Stufen-Metallquellen (2×2) und Mond-³He-Adern (2×2) gemäß docs/05 Abschnitt 4.
 */
export function drawOreDeposit(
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
    drawOreCrystals(ctx, cx, cy, TACTICAL_COLORS.oreTier1, '#CBD5E1', 5, 16);
    drawDepositBadge(ctx, cx, y + size - 10, `S1 · ${dep.payloadMetal}`, '#CBD5E1');
  } else if (dep.tier === 'tier2_mid') {
    drawOreCrystals(
      ctx,
      cx,
      cy,
      TACTICAL_COLORS.oreTier2Bronze,
      TACTICAL_COLORS.oreTier2Silver,
      7,
      22
    );
    drawDepositBadge(ctx, cx, y + size - 10, `S2 · ${dep.payloadMetal}`, '#FBBF24');
  } else {
    ctx.save();
    ctx.globalAlpha = 0.25 * pulse;
    ctx.fillStyle = TACTICAL_COLORS.oreTier3Gold;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.48, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    drawOreCrystals(
      ctx,
      cx,
      cy,
      TACTICAL_COLORS.oreTier3Gold,
      TACTICAL_COLORS.oreTier3Light,
      9,
      26
    );
    drawDepositBadge(ctx, cx, y + size - 10, `S3 · ${dep.payloadMetal}`, '#FDE68A');
  }

  ctx.restore();
}

export function drawHe3Vein(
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
  drawOreCrystals(ctx, cx, cy, '#06B6D4', TACTICAL_COLORS.he3Glow, 7, 22);
  drawDepositBadge(ctx, cx, y + size - 10, '³He', '#67E8F9');
  ctx.restore();
}

function drawOreCrystals(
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

function drawDepositBadge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  y: number,
  label: string,
  textColor: string
): void {
  ctx.fillStyle = 'rgba(11, 15, 23, 0.84)';
  ctx.fillRect(cx - 30, y - 8, 60, 14);
  ctx.fillStyle = textColor;
  ctx.font = '700 10px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, cx, y - 1);
}
