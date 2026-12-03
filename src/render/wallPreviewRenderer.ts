import type { TeamColorPreset } from '../config/themes';
import type { WallChainPreview } from '../types/game';
import { drawEarthBuildingSprite } from './buildingSprites';

/**
 * Zeichnet die Raster-Vorschau für geplante Mauerlinien und L-Winkel (`wall`):
 * - Jedes 1×1-Segment einzeln in Grün (gültig) oder Rot (blockiert / Durchgangspflicht verletzt)
 * - Klare Start- (`S`) und End-Markierung (`E`), Verbindungslinie und Gesamtkosten-Plakette
 */
export function drawWallChainPreview(
  ctx: CanvasRenderingContext2D,
  chain: WallChainPreview,
  ts: number,
  playerColor: TeamColorPreset,
  hazardPattern: CanvasPattern | null,
  timeSec: number,
  zoom: number
): void {
  const okStroke = '#22C55E';
  const okFill = 'rgba(34, 197, 94, 0.30)';
  const badStroke = '#EF4444';
  const badFill = 'rgba(239, 68, 68, 0.34)';

  ctx.save();

  // 1. Alle geplanten 1×1-Segmente zeichnen
  for (const seg of chain.segments) {
    const x = seg.tile.tx * ts;
    const y = seg.tile.ty * ts;
    const segOk = seg.valid && !chain.passageBlocked;

    ctx.globalAlpha = 0.56;
    drawEarthBuildingSprite(ctx, 'wall', x, y, ts, ts, playerColor, hazardPattern, timeSec, false);
    ctx.globalAlpha = 1;

    ctx.fillStyle = segOk ? okFill : badFill;
    ctx.fillRect(x, y, ts, ts);

    ctx.strokeStyle = segOk ? okStroke : badStroke;
    ctx.lineWidth = Math.max(1.8, 2 / zoom);
    ctx.strokeRect(x + 1, y + 1, ts - 2, ts - 2);
  }

  // 2. Verbindungslinie entlang des L-Winkels für klare Lesbarkeit auch bei Herauszoomen
  if (chain.segments.length > 1) {
    ctx.strokeStyle = chain.passageBlocked ? '#FCA5A5' : '#86EFAC';
    ctx.lineWidth = Math.max(2, 2.4 / zoom);
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    for (let i = 0; i < chain.segments.length; i++) {
      const cx = (chain.segments[i].tile.tx + 0.5) * ts;
      const cy = (chain.segments[i].tile.ty + 0.5) * ts;
      if (i === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 3. Start- (S) und End-Marker (E)
  const drawPin = (tx: number, ty: number, tag: string, border: string) => {
    const cx = (tx + 0.5) * ts;
    const cy = (ty + 0.5) * ts;
    const r = Math.max(9, ts * 0.24);
    ctx.fillStyle = 'rgba(11, 15, 23, 0.92)';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#F8FAFC';
    ctx.font = '800 10px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tag, cx, cy + 0.5);
  };

  if (chain.hasExplicitStart) {
    drawPin(chain.start.tx, chain.start.ty, 'S', '#38BDF8');
    if (chain.end.tx !== chain.start.tx || chain.end.ty !== chain.start.ty) {
      drawPin(chain.end.tx, chain.end.ty, 'E', chain.passageBlocked ? '#EF4444' : '#22C55E');
    }
  }

  // 4. Kosten- & Status-Plakette am Endpunkt
  const ex = chain.end.tx * ts;
  const ey = chain.end.ty * ts;
  const bendLabel = chain.segments.length > 1 ? ` · ${chain.bendMode === 'hv' ? 'H→V' : 'V→H'}` : '';
  const summaryText = chain.passageBlocked
    ? 'Mauer BLOCKIERT (Durchgangspflicht)'
    : `Mauer ${chain.validCount}× · ${chain.totalCost} Fe${bendLabel}`;

  ctx.font = '700 11px ui-monospace, monospace';
  const boxW = Math.max(132, Math.ceil(ctx.measureText(summaryText).width + 14));
  ctx.fillStyle = 'rgba(11, 15, 23, 0.90)';
  ctx.fillRect(ex, ey - 24, boxW, 20);
  ctx.strokeStyle = chain.passageBlocked || chain.validCount === 0 ? badStroke : okStroke;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(ex, ey - 24, boxW, 20);
  ctx.fillStyle = chain.passageBlocked || chain.validCount === 0 ? '#FCA5A5' : '#86EFAC';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(summaryText, ex + 7, ey - 14);

  ctx.restore();
}
