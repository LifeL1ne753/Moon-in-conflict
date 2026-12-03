import { TACTICAL_COLORS, type TeamColorPreset } from '../config/themes';
import type { UnitEntity } from '../types/game';
import {
  drawDropship,
  drawGunship,
  drawInterceptor,
  drawOrbitalTransporter,
  drawOreHarvester,
  drawTeamSupplyTransporter
} from './airAndHarvesterSprites';
import { drawReconScoutSprite } from './shieldAndStealthOverlays';

const SPRITE_WORLD_SIZE = 64;
const SPRITE_HALF = SPRITE_WORLD_SIZE * 0.5;
const SPRITE_DPR = 2;
const SPRITE_PX = SPRITE_WORLD_SIZE * SPRITE_DPR;

const UNIT_SPRITE_CACHE = new Map<string, HTMLCanvasElement>();

function getOrBakeSprite(
  cacheKey: string,
  drawFn: (offCtx: CanvasRenderingContext2D) => void
): HTMLCanvasElement {
  let cached = UNIT_SPRITE_CACHE.get(cacheKey);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = SPRITE_PX;
  canvas.height = SPRITE_PX;
  const offCtx = canvas.getContext('2d')!;
  offCtx.scale(SPRITE_DPR, SPRITE_DPR);
  offCtx.translate(SPRITE_HALF, SPRITE_HALF);
  drawFn(offCtx);

  UNIT_SPRITE_CACHE.set(cacheKey, canvas);
  return canvas;
}

function drawCachedRotated(
  ctx: CanvasRenderingContext2D,
  sprite: HTMLCanvasElement,
  angle: number
): void {
  ctx.save();
  ctx.rotate(angle);
  ctx.drawImage(sprite, -SPRITE_HALF, -SPRITE_HALF, SPRITE_WORLD_SIZE, SPRITE_WORLD_SIZE);
  ctx.restore();
}

/**
 * Strikt 90°-Top-Down-Einheiten-Sprites im Clean-Tactical-Sci-Fi-Stil (docs/02 & docs/05),
 * gecacht inklusive Teamfarbe auf kleinen Offscreen-Canvases (64×64 @ 2× Retina)
 * für konstante 60 FPS auch bei 12+ Drohnen und großen Armeen.
 */
export function drawUnitSprite(
  ctx: CanvasRenderingContext2D,
  unit: UnitEntity,
  radius: number,
  color: TeamColorPreset,
  timeSec: number
): void {
  switch (unit.type) {
    case 'storm_infantry': {
      const sprite = getOrBakeSprite(`storm|${color.id}`, (c) => drawStormInfantry(c, color));
      drawCachedRotated(ctx, sprite, unit.angle);
      break;
    }
    case 'rocket_squad': {
      const sprite = getOrBakeSprite(`rocket|${color.id}`, (c) => drawRocketSquad(c, color));
      drawCachedRotated(ctx, sprite, unit.angle);
      break;
    }
    case 'recon_scout': {
      const sprite = getOrBakeSprite(`scout|${color.id}`, (c) => drawReconScoutSprite(c, color));
      drawCachedRotated(ctx, sprite, unit.angle);
      break;
    }
    case 'recon_buggy': {
      const hull = getOrBakeSprite(`buggy_h|${color.id}`, (c) => drawReconBuggyHull(c));
      const turret = getOrBakeSprite(`buggy_t|${color.id}`, (c) => drawReconBuggyTurret(c, color));
      drawCachedRotated(ctx, hull, unit.angle);
      drawCachedRotated(ctx, turret, unit.turretAngle);
      break;
    }
    case 'battle_tank': {
      const hull = getOrBakeSprite(`tank_h|${color.id}`, (c) => drawBattleTankHull(c));
      const turret = getOrBakeSprite(`tank_t|${color.id}`, (c) => drawBattleTankTurret(c, color));
      drawCachedRotated(ctx, hull, unit.angle);
      drawCachedRotated(ctx, turret, unit.turretAngle);
      break;
    }
    case 'flak_tank': {
      const hull = getOrBakeSprite(`flak_h|${color.id}`, (c) => drawFlakTankHull(c));
      const frame = Math.floor(timeSec * 8) & 3;
      const turret = getOrBakeSprite(`flak_t|${color.id}|${frame}`, (c) =>
        drawFlakTankTurret(c, color, (frame * Math.PI) * 0.5)
      );
      drawCachedRotated(ctx, hull, unit.angle);
      drawCachedRotated(ctx, turret, unit.turretAngle);
      break;
    }
    case 'gunship': {
      const frame = Math.floor(timeSec * 16) & 3;
      const sprite = getOrBakeSprite(`gunship|${color.id}|${frame}`, (c) =>
        drawGunship(c, 0, color, (frame * Math.PI) / (4 * 18))
      );
      drawCachedRotated(ctx, sprite, unit.angle);
      break;
    }
    case 'interceptor': {
      const frame = Math.floor(timeSec * 10) & 1;
      const sprite = getOrBakeSprite(`interceptor|${color.id}|${frame}`, (c) =>
        drawInterceptor(c, 0, color, frame === 0 ? 0.04 : 0.14)
      );
      drawCachedRotated(ctx, sprite, unit.angle);
      break;
    }
    case 'tactical_dropship': {
      const frame = Math.floor(timeSec * 8) & 1;
      const sprite = getOrBakeSprite(`dropship|${color.id}|${frame}`, (c) =>
        drawDropship(c, 0, color, frame === 0 ? 0.05 : 0.2)
      );
      drawCachedRotated(ctx, sprite, unit.angle);
      break;
    }
    case 'orbital_transporter': {
      const hasGoldCargo = unit.orbital?.hasMoonHqKit || (unit.orbital?.metalCargo ?? 0) > 0 ? 1 : 0;
      const frame = Math.floor(timeSec * 8) & 1;
      const sprite = getOrBakeSprite(`orbital|${color.id}|${hasGoldCargo}|${frame}`, (c) =>
        drawOrbitalTransporter(c, 0, color, frame === 0 ? 0.04 : 0.16, hasGoldCargo === 1)
      );
      drawCachedRotated(ctx, sprite, unit.angle);
      break;
    }
    case 'ore_harvester': {
      const sprite = getOrBakeSprite(`harvester|${color.id}`, (c) =>
        drawOreHarvester(c, 0, color, 0)
      );
      ctx.save();
      ctx.rotate(unit.angle);
      ctx.drawImage(sprite, -SPRITE_HALF, -SPRITE_HALF, SPRITE_WORLD_SIZE, SPRITE_WORLD_SIZE);
      const cargoRatio = unit.harvester?.cargoRatio ?? 0;
      if (cargoRatio > 0.02) {
        const fillW = Math.max(2, 12.5 * Math.min(1, cargoRatio));
        ctx.fillStyle = '#D99B26';
        ctx.fillRect(-12.5, -6.5, fillW, 13);
        ctx.fillStyle = '#FDE68A';
        ctx.fillRect(-11.5, -4.5, fillW * 0.72, 4);
      }
      ctx.restore();
      break;
    }
    case 'team_supply_transporter': {
      const cargoKind = unit.supply?.cargoKind ?? 'metal';
      const frame = Math.floor(timeSec * 8) & 1;
      const sprite = getOrBakeSprite(`supply|${color.id}|${cargoKind}|${frame}`, (c) =>
        drawTeamSupplyTransporter(c, 0, color, frame === 0 ? 0.04 : 0.16, cargoKind)
      );
      drawCachedRotated(ctx, sprite, unit.angle);
      break;
    }
    default: {
      const sprite = getOrBakeSprite(`generic|${color.id}|${radius}`, (c) =>
        drawGenericUnit(c, radius, color)
      );
      ctx.drawImage(sprite, -SPRITE_HALF, -SPRITE_HALF, SPRITE_WORLD_SIZE, SPRITE_WORLD_SIZE);
      break;
    }
  }
}

/** Sturminfanterie: 3 kreisförmige Soldaten in Taktik-Formation (docs/02 Abschnitt 3.1) */
function drawStormInfantry(ctx: CanvasRenderingContext2D, color: TeamColorPreset): void {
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
function drawRocketSquad(ctx: CanvasRenderingContext2D, color: TeamColorPreset): void {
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

function drawReconBuggyHull(ctx: CanvasRenderingContext2D): void {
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
}

function drawReconBuggyTurret(ctx: CanvasRenderingContext2D, color: TeamColorPreset): void {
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
}

function drawBattleTankHull(ctx: CanvasRenderingContext2D): void {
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
}

function drawBattleTankTurret(ctx: CanvasRenderingContext2D, color: TeamColorPreset): void {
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
}

function drawFlakTankHull(ctx: CanvasRenderingContext2D): void {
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
}

function drawFlakTankTurret(
  ctx: CanvasRenderingContext2D,
  color: TeamColorPreset,
  radarAngle: number
): void {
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
  ctx.rotate(radarAngle);
  ctx.strokeStyle = color.highlight;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 4, -1.1, 1.1);
  ctx.stroke();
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
