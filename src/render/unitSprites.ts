import { TACTICAL_COLORS, type TeamColorPreset } from '../config/themes';
import type { UnitEntity } from '../types/game';
import {
  drawDropship,
  drawGunship,
  drawInterceptor,
  drawOrbitalTransporter,
  drawOreHarvester
} from './airAndHarvesterSprites';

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
    case 'rocket_squad':
      drawRocketSquad(ctx, unit.angle, color);
      break;
    case 'recon_buggy':
      drawReconBuggy(ctx, unit.angle, unit.turretAngle, color);
      break;
    case 'battle_tank':
      drawBattleTank(ctx, unit.angle, unit.turretAngle, color);
      break;
    case 'flak_tank':
      drawFlakTank(ctx, unit.angle, unit.turretAngle, color, timeSec);
      break;
    case 'gunship':
      drawGunship(ctx, unit.angle, color, timeSec);
      break;
    case 'interceptor':
      drawInterceptor(ctx, unit.angle, color, timeSec);
      break;
    case 'tactical_dropship':
      drawDropship(ctx, unit.angle, color, timeSec);
      break;
    case 'orbital_transporter':
      drawOrbitalTransporter(
        ctx,
        unit.angle,
        color,
        timeSec,
        unit.orbital?.hasMoonHqKit ?? false
      );
      break;
    case 'ore_harvester':
      drawOreHarvester(ctx, unit.angle, color, unit.harvester?.cargoRatio ?? 0);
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
  for (const p of [
    { x: 6, y: 0 },
    { x: -6, y: -6.5 },
    { x: -6, y: 6.5 }
  ]) {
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

    drawSoldierHelmet(ctx, p.x, p.y, color);
  }
}

/**
 * Raketentrupp (verbindliche Detail-Vorgabe docs/02 & docs/05 Abschnitt 4):
 * Linker Soldat mit Gewehr KOMPLETT OHNE Neonstreifen; nur die beiden rechten Soldaten
 * mit Raketenwerfern tragen einen dezenten, schmalen Neonstreifen in Teamfarbe oben drauf.
 */
function drawRocketSquad(
  ctx: CanvasRenderingContext2D,
  angle: number,
  color: TeamColorPreset
): void {
  ctx.rotate(angle);
  const leftRifle = { x: -4, y: -7.5 };

  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 3.0;
  ctx.beginPath();
  ctx.moveTo(leftRifle.x + 1, leftRifle.y + 2);
  ctx.lineTo(leftRifle.x + 10.5, leftRifle.y + 2);
  ctx.stroke();
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(leftRifle.x + 2, leftRifle.y + 2);
  ctx.lineTo(leftRifle.x + 10, leftRifle.y + 2);
  ctx.stroke();
  drawSoldierHelmet(ctx, leftRifle.x, leftRifle.y, color);

  for (const p of [
    { x: 5.5, y: 1.5 },
    { x: -5.5, y: 7.5 }
  ]) {
    ctx.fillStyle = TACTICAL_COLORS.hullDark;
    ctx.strokeStyle = TACTICAL_COLORS.outline;
    ctx.lineWidth = 1.8;
    ctx.fillRect(p.x - 5, p.y + 1.2, 16, 3.8);
    ctx.strokeRect(p.x - 5, p.y + 1.2, 16, 3.8);

    ctx.fillStyle = color.highlight;
    ctx.fillRect(p.x - 1.5, p.y + 2.5, 9, 1.2);
    drawSoldierHelmet(ctx, p.x, p.y, color);
  }
}

function drawSoldierHelmet(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: TeamColorPreset
): void {
  ctx.fillStyle = TACTICAL_COLORS.hullMid;
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, 5.0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = color.highlight;
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  ctx.arc(x, y, 3.0, -0.7, 0.7);
  ctx.stroke();
}

/** Aufklärungs-Buggy: 4 Reifen, offenes Heck, leuchtender Teamfarben-Ring rund um Dach-Geschütz */
function drawReconBuggy(
  ctx: CanvasRenderingContext2D,
  angle: number,
  turretAngle: number,
  color: TeamColorPreset
): void {
  ctx.save();
  ctx.rotate(angle);
  ctx.fillStyle = '#0F172A';
  for (const [wx, wy] of [
    [8, -11],
    [8, 7],
    [-11, -11],
    [-11, 7]
  ]) {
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

/** Kampfpanzer: Breite Ketten, abgeschrägter Turm, langes Geschützrohr mit Teamfarben-Leiste */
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

/** Flak-Panzer (docs/02 Abschnitt 3.2): Kettenwanne, Zwillings-Flak & Zielradar */
function drawFlakTank(
  ctx: CanvasRenderingContext2D,
  angle: number,
  turretAngle: number,
  color: TeamColorPreset,
  timeSec: number
): void {
  ctx.save();
  ctx.rotate(angle);
  ctx.fillStyle = '#111827';
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2;
  ctx.fillRect(-16, -13, 32, 5.5);
  ctx.strokeRect(-16, -13, 32, 5.5);
  ctx.fillRect(-16, 7.5, 32, 5.5);
  ctx.strokeRect(-16, 7.5, 32, 5.5);

  ctx.fillStyle = TACTICAL_COLORS.hullMid;
  ctx.beginPath();
  ctx.roundRect(-14, -9, 28, 18, 3);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.rotate(turretAngle);
  ctx.fillStyle = TACTICAL_COLORS.hullLight;
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(3, -5.2, 15, 3);
  ctx.strokeRect(3, -5.2, 15, 3);
  ctx.fillRect(3, 2.2, 15, 3);
  ctx.strokeRect(3, 2.2, 15, 3);
  ctx.fillStyle = color.highlight;
  ctx.fillRect(4, -4.4, 9, 1.3);
  ctx.fillRect(4, 3.0, 9, 1.3);

  ctx.save();
  ctx.translate(-5.5, 0);
  ctx.rotate(timeSec * 4.5);
  ctx.strokeStyle = color.highlight;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 4, -1.1, 1.1);
  ctx.stroke();
  ctx.restore();
  ctx.restore();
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
