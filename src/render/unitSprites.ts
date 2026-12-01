import { TACTICAL_COLORS, type TeamColorPreset } from '../config/themes';
import type { UnitEntity } from '../types/game';

/**
 * Strikt 90°-Top-Down-Vektorsprites im Clean-Tactical-Sci-Fi-Stil (docs/02 & docs/05).
 */
export function drawUnitSprite(
  ctx: CanvasRenderingContext2D,
  unit: UnitEntity,
  radius: number,
  color: TeamColorPreset,
  timeSec: number
): void {
  switch (unit.type) {
    case 'storm_infantry':
      drawStormInfantry(ctx, unit.angle, color);
      break;
    case 'recon_buggy':
      drawReconBuggy(ctx, unit.angle, unit.turretAngle, color);
      break;
    case 'battle_tank':
      drawBattleTank(ctx, unit.angle, unit.turretAngle, color);
      break;
    case 'gunship':
      drawGunship(ctx, unit.angle, color, timeSec);
      break;
    default:
      drawGenericUnit(ctx, radius, color);
      break;
  }
}

/** Sturminfanterie: 3 kreisförmige Soldaten in Taktik-Formation (docs/02 Abschnitt 3.1) */
function drawStormInfantry(
  ctx: CanvasRenderingContext2D,
  angle: number,
  color: TeamColorPreset
): void {
  ctx.rotate(angle);
  const positions = [
    { x: 6, y: 0 },
    { x: -6, y: -6.5 },
    { x: -6, y: 6.5 }
  ];

  for (const p of positions) {
    ctx.strokeStyle = TACTICAL_COLORS.outline;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(p.x + 1, p.y + 2);
    ctx.lineTo(p.x + 11, p.y + 2);
    ctx.stroke();

    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(p.x + 2, p.y + 2);
    ctx.lineTo(p.x + 10.5, p.y + 2);
    ctx.stroke();

    ctx.fillStyle = TACTICAL_COLORS.hullMid;
    ctx.strokeStyle = TACTICAL_COLORS.outline;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = color.highlight;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.2, -0.7, 0.7);
    ctx.stroke();
  }
}

/**
 * Aufklärungs-Buggy / Rover (docs/02 & docs/05):
 * 4 Geländereifen, offenes Heck-Abteil, leuchtender Teamfarben-Ring rund um das Dach-Geschütz.
 */
function drawReconBuggy(
  ctx: CanvasRenderingContext2D,
  angle: number,
  turretAngle: number,
  color: TeamColorPreset
): void {
  ctx.save();
  ctx.rotate(angle);

  ctx.fillStyle = '#0F172A';
  const wheels = [
    [8, -11],
    [8, 7],
    [-11, -11],
    [-11, 7]
  ];
  for (const [wx, wy] of wheels) {
    ctx.fillRect(wx - 4, wy, 9, 4.5);
  }

  ctx.fillStyle = TACTICAL_COLORS.hullMid;
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.roundRect(-15, -9, 30, 18, 4);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = TACTICAL_COLORS.hullDark;
  ctx.fillRect(-12, -6, 10, 12);

  ctx.fillStyle = TACTICAL_COLORS.hazardYellow;
  ctx.fillRect(11, -5, 2.5, 10);
  ctx.restore();

  // Dach-Geschütz mit verbindlichem Teamfarben-Ring
  ctx.save();
  ctx.rotate(turretAngle);
  ctx.fillStyle = TACTICAL_COLORS.hullLight;
  ctx.strokeStyle = color.highlight;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(1, 0, 6.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(4, 0);
  ctx.lineTo(15, 0);
  ctx.stroke();

  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(4, 0);
  ctx.lineTo(14.5, 0);
  ctx.stroke();
  ctx.restore();
}

/**
 * Kampfpanzer (docs/02 Abschnitt 3.2):
 * Breite Ketten, abgeschrägter drehbarer Turm, langes Geschützrohr mit Teamfarben-Energieleiste.
 */
function drawBattleTank(
  ctx: CanvasRenderingContext2D,
  angle: number,
  turretAngle: number,
  color: TeamColorPreset
): void {
  ctx.save();
  ctx.rotate(angle);

  ctx.fillStyle = '#111827';
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2;
  ctx.fillRect(-19, -15, 38, 6.5);
  ctx.strokeRect(-19, -15, 38, 6.5);
  ctx.fillRect(-19, 8.5, 38, 6.5);
  ctx.strokeRect(-19, 8.5, 38, 6.5);

  ctx.fillStyle = TACTICAL_COLORS.hullDark;
  ctx.beginPath();
  ctx.roundRect(-16, -10.5, 33, 21, 3);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = TACTICAL_COLORS.hazardYellow;
  ctx.fillRect(-14.5, -7.5, 3, 15);
  ctx.restore();

  ctx.save();
  ctx.rotate(turretAngle);

  ctx.fillStyle = TACTICAL_COLORS.hullMid;
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-10, -8);
  ctx.lineTo(7, -6.5);
  ctx.lineTo(10, 0);
  ctx.lineTo(7, 6.5);
  ctx.lineTo(-10, 8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = TACTICAL_COLORS.hullLight;
  ctx.fillRect(6, -2.6, 18, 5.2);
  ctx.strokeRect(6, -2.6, 18, 5.2);

  ctx.fillStyle = color.highlight;
  ctx.fillRect(-6, -1.6, 11, 3.2);
  ctx.fillRect(9, -1.0, 11, 2.0);
  ctx.restore();
}

/**
 * Kampfdrohne / Gunship (docs/02 Abschnitt 3.3):
 * Quad-Rotor-Gondeln mit Teamfarben-Ringen und kompaktem Waffenrumpf.
 */
function drawGunship(
  ctx: CanvasRenderingContext2D,
  angle: number,
  color: TeamColorPreset,
  timeSec: number
): void {
  ctx.rotate(angle);

  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-11, -13);
  ctx.lineTo(11, 13);
  ctx.moveTo(-11, 13);
  ctx.lineTo(11, -13);
  ctx.stroke();

  ctx.strokeStyle = TACTICAL_COLORS.hullTrim;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  const rotors = [
    [11, -13],
    [11, 13],
    [-11, -13],
    [-11, 13]
  ];
  const bladeAngle = timeSec * 18;
  for (const [rx, ry] of rotors) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.beginPath();
    ctx.arc(rx, ry, 7, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = color.glow;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(rx - Math.cos(bladeAngle) * 5.5, ry - Math.sin(bladeAngle) * 5.5);
    ctx.lineTo(rx + Math.cos(bladeAngle) * 5.5, ry + Math.sin(bladeAngle) * 5.5);
    ctx.stroke();
  }

  ctx.fillStyle = TACTICAL_COLORS.hullMid;
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(16, 0);
  ctx.lineTo(6, -7);
  ctx.lineTo(-14, -5.5);
  ctx.lineTo(-16, 0);
  ctx.lineTo(-14, 5.5);
  ctx.lineTo(6, 7);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = color.highlight;
  ctx.beginPath();
  ctx.moveTo(11, 0);
  ctx.lineTo(4, -3.2);
  ctx.lineTo(-5, -2.5);
  ctx.lineTo(-5, 2.5);
  ctx.lineTo(4, 3.2);
  ctx.closePath();
  ctx.fill();
}

function drawGenericUnit(
  ctx: CanvasRenderingContext2D,
  radius: number,
  color: TeamColorPreset
): void {
  ctx.fillStyle = TACTICAL_COLORS.hullMid;
  ctx.strokeStyle = color.primary;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}
