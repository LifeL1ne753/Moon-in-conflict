import { getUnitDefinition, type UnitTypeId } from '../config';
import type { TeamColorPreset } from '../config/themes';
import type { UnitEntity } from '../types/game';
import { drawUnitSprite } from './unitSprites';

const UNIT_ICON_CACHE = new Map<string, string>();

function makePreviewUnit(type: UnitTypeId): UnitEntity {
  const def = getUnitDefinition(type);
  return {
    id: 0,
    type,
    owner: 'player',
    planet: 'earth',
    x: 0,
    y: 0,
    angle: -Math.PI * 0.25,
    turretAngle: -Math.PI * 0.25,
    hp: def.hp,
    maxHp: def.hp,
    selected: false,
    path: [],
    hoverPhase: 0,
    attackCooldownSec: 0,
    manualTargetUnitId: null,
    manualTargetBuildingId: null,
    chaseRepathCooldown: 0,
    lastDamagedAtMs: -10000,
    lastAttackerUnitId: null,
    anchorPos: { x: 0, y: 0 },
    aggroTargetUnitId: null,
    returningToAnchor: false,
    boardingTargetId: null,
    unloadDestination: null,
    cargo: [],
    orbital:
      type === 'orbital_transporter'
        ? { hasMoonHqKit: false, he3Cargo: 0, metalCargo: 0, deployingHqSec: null, deployTargetTopLeft: null }
        : undefined
  };
}

function getPreviewScale(type: UnitTypeId): number {
  switch (type) {
    case 'orbital_transporter':
      return 0.85;
    case 'tactical_dropship':
    case 'gunship':
    case 'interceptor':
      return 1.05;
    case 'battle_tank':
    case 'flak_tank':
      return 1.15;
    case 'recon_buggy':
      return 1.25;
    case 'recon_scout':
      return 1.35;
    default:
      return 1.38;
  }
}

/**
 * Rendert eine gecachte 90°-Top-Down-Einheitengrafik in Spielerfarbe (2× Retina)
 * für das kompakte Rekrutierungsmenü unter der Minimap.
 */
export function renderUnitMenuIconUrl(
  type: UnitTypeId,
  color: TeamColorPreset,
  sizePx = 36
): string {
  const key = `${type}|${color.id}|${sizePx}`;
  const cached = UNIT_ICON_CACHE.get(key);
  if (cached) return cached;

  const dpr = 2;
  const px = sizePx * dpr;
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0B111D';
  ctx.fillRect(0, 0, px, px);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(px * 0.5, 0);
  ctx.lineTo(px * 0.5, px);
  ctx.moveTo(0, px * 0.5);
  ctx.lineTo(px, px * 0.5);
  ctx.stroke();

  const unit = makePreviewUnit(type);
  const scale = (px / 54) * getPreviewScale(type);

  ctx.save();
  ctx.translate(px * 0.5, px * 0.5);
  ctx.scale(scale, scale);
  drawUnitSprite(ctx, unit, 14, color, 0);
  ctx.restore();

  const url = canvas.toDataURL('image/png');
  UNIT_ICON_CACHE.set(key, url);
  return url;
}
