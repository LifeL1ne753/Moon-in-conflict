import { TACTICAL_COLORS, type TeamColorPreset } from '../config/themes';
import type { BuildingTypeId } from '../config';
import { drawHqDualTurret } from './specialBuildingSprites';

/**
 * Zeichnet Raumfahrt-, Fusions- und Mond-Spezialgebäude (Raumhafen, ³He-Extraktor,
 * Fusionsreaktor, Mond-Außenposten, Mond-Erzschürfer) in strikter 90°-Top-Down-Draufsicht.
 */
export function drawOrbitalBuildingSprite(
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
  turretAngle = -Math.PI * 0.25
): void {
  switch (type) {
    case 'spaceport':
      drawSpaceport(ctx, x, y, w, h, cx, cy, color, hazardPattern, timeSec);
      break;
    case 'he3_extractor':
      drawHe3Extractor(ctx, x, y, w, h, color, hazardPattern, timeSec);
      break;
    case 'fusion_reactor':
      drawFusionReactor(ctx, x, y, w, h, cx, cy, color, timeSec);
      break;
    case 'moon_outpost':
      drawMoonOutpost(ctx, x, y, w, h, cx, cy, color, hazardPattern, timeSec, turretAngle);
      break;
    case 'moon_miner':
      drawMoonMiner(ctx, x, y, w, h, color, hazardPattern, timeSec);
      break;
    default:
      break;
  }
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

/** ³He-Extraktor & Frachtkatapult (3×2): Bohrkopf links, EM-Katapultschiene + Kapsel rechts */
function drawHe3Extractor(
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
    ctx.fillRect(x + 8, y + h - 13, w - 16, 7);
  }

  const drillCx = x + w * 0.28;
  const drillCy = y + h * 0.45;
  const drillR = Math.min(w, h) * 0.28;
  ctx.fillStyle = '#083344';
  ctx.beginPath();
  ctx.arc(drillCx, drillCy, drillR, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.save();
  ctx.translate(drillCx, drillCy);
  ctx.rotate(timeSec * 2.5);
  ctx.strokeStyle = TACTICAL_COLORS.he3Glow;
  ctx.lineWidth = 2.4;
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * (drillR - 3), Math.sin(a) * (drillR - 3));
    ctx.stroke();
  }
  ctx.restore();

  const railX = x + w * 0.54;
  const railW = w * 0.38;
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(railX, y + 12, railW, h - 30);
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(railX, y + 12, railW, h - 30);

  ctx.strokeStyle = color.highlight;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(railX + 6, y + 22);
  ctx.lineTo(railX + railW - 6, y + 22);
  ctx.moveTo(railX + 6, y + h - 28);
  ctx.lineTo(railX + railW - 6, y + h - 28);
  ctx.stroke();

  const slide = (timeSec * 0.35) % 1;
  const podX = railX + 10 + slide * (railW - 22);
  ctx.fillStyle = TACTICAL_COLORS.he3Glow;
  ctx.beginPath();
  ctx.roundRect(podX - 6, y + h * 0.45 - 6, 12, 12, 3);
  ctx.fill();
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

/** Mond-Außenposten (3×3): Achteckiger Druckrumpf, 4 Landestützen, Leucht-Dom & integrierter 2× Dual-Turm */
function drawMoonOutpost(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cx: number,
  cy: number,
  color: TeamColorPreset,
  hazardPattern: CanvasPattern | null,
  timeSec: number,
  turretAngle: number
): void {
  const r = Math.min(w, h) * 0.36;

  // 4 diagonale Landestützen mit Warnstreifen-Landefüßen
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI * 0.5 + Math.PI * 0.25;
    const px = cx + Math.cos(a) * (w * 0.41);
    const py = cy + Math.sin(a) * (h * 0.41);
    ctx.strokeStyle = TACTICAL_COLORS.hullTrim;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(px, py);
    ctx.stroke();

    ctx.fillStyle = hazardPattern ?? TACTICAL_COLORS.hazardYellow;
    ctx.fillRect(px - 7, py - 7, 14, 14);
    ctx.strokeStyle = TACTICAL_COLORS.outline;
    ctx.lineWidth = 2;
    ctx.strokeRect(px - 7, py - 7, 14, 14);
  }

  // Seitliche Thermal-/Solar-Flügel links & rechts
  ctx.fillStyle = '#1E293B';
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 1.8;
  ctx.fillRect(x + 5, cy - 11, 14, 22);
  ctx.strokeRect(x + 5, cy - 11, 14, 22);
  ctx.fillRect(x + w - 19, cy - 11, 14, 22);
  ctx.strokeRect(x + w - 19, cy - 11, 14, 22);

  // Achteckiges Zentralmodul (Druckrumpf)
  ctx.fillStyle = TACTICAL_COLORS.hullMid;
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    const vx = cx + Math.cos(a) * r;
    const vy = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(vx, vy);
    else ctx.lineTo(vx, vy);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Innerer Leucht-Druckdom in Teamfarbe
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.66, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = color.glow;
  ctx.lineWidth = 2.8;
  ctx.stroke();

  const pulse = 0.78 + 0.22 * Math.sin(timeSec * 3.4);
  ctx.fillStyle = color.primary;
  ctx.globalAlpha = pulse * 0.65;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.56, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Integrierter Boden-/Luft-Geschützturm (2× Stärke) zentral auf dem Mond-Außenposten
  drawHqDualTurret(ctx, cx, cy, Math.min(w, h) * 0.2, color, turretAngle);

  ctx.fillStyle = '#E0F2FE';
  ctx.font = '800 9px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('M-AP', cx, y + h - 9);
}

/** Mond-Erzschürfer (2×2): Regolith-Bohrkopf mit rotierendem Fräsrad, Förderband & Metallsilo (+10 M/s) */
function drawMoonMiner(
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
    ctx.fillRect(x + 7, y + h - 13, w - 14, 7);
  }

  // Gepanzertes Rahmen-Chassis
  ctx.fillStyle = TACTICAL_COLORS.hullMid;
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2;
  ctx.fillRect(x + 7, y + 7, w - 14, h - 22);
  ctx.strokeRect(x + 7, y + 7, w - 14, h - 22);

  // Links: rotierender Regolith-Schürfbohrer
  const boreCx = x + w * 0.32;
  const boreCy = y + h * 0.43;
  const boreR = Math.min(w, h) * 0.23;
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.arc(boreCx, boreCy, boreR, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.save();
  ctx.translate(boreCx, boreCy);
  ctx.rotate(-timeSec * 3.1);
  ctx.strokeStyle = '#F59E0B';
  ctx.lineWidth = 2.6;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) * 0.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * (boreR - 3), Math.sin(a) * (boreR - 3));
    ctx.stroke();
  }
  ctx.restore();

  ctx.fillStyle = color.highlight;
  ctx.beginPath();
  ctx.arc(boreCx, boreCy, 3.6, 0, Math.PI * 2);
  ctx.fill();

  // Rechts: Erzsilo & Förderkanal
  const siloX = x + w * 0.58;
  const siloY = y + h * 0.22;
  const siloW = w * 0.3;
  const siloH = h * 0.44;
  ctx.fillStyle = '#1E293B';
  ctx.fillRect(siloX, siloY, siloW, siloH);
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(siloX, siloY, siloW, siloH);

  // Pulsierende Metall-Füllung im Silo
  const fillPulse = 0.65 + 0.35 * Math.sin(timeSec * 2.8);
  ctx.fillStyle = '#D99B26';
  ctx.fillRect(siloX + 3, siloY + 3, siloW - 6, (siloH - 6) * (0.6 + 0.35 * fillPulse));
  ctx.fillStyle = '#FDE68A';
  ctx.fillRect(siloX + 5, siloY + 5, (siloW - 10) * 0.45, 5);

  // Teamfarben-Energieleiste oben
  ctx.fillStyle = color.glow;
  ctx.fillRect(x + 12, y + 10, w - 24, 3.2);
}
