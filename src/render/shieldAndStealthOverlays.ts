import { BUILDINGS_CONFIG, getUnitDefinition, UNITS_CONFIG } from '../config';
import { TACTICAL_COLORS, type TeamColorPreset } from '../config/themes';
import {
  canBuildingSwitchWeaponMode,
  canUnitSwitchWeaponMode,
  getEffectiveWeaponMode
} from '../simulation/combatSystems';
import { canUnitStealth } from '../simulation/stealth';
import type { BuildingEntity, UnitEntity } from '../types/game';
import { drawBuildingProgressBar } from './buildingOverlays';

/**
 * 90°-Top-Down-Sprite für die neue Aufklärer-Einheit (`recon_scout`):
 * Schneller, leicht bewaffneter Distanz-Aufklärer mit Tarn-Umhang, Zielfernrohr-Gewehr
 * und kompaktem Sensor-Beacon in Teamfarbe.
 */
export function drawReconScoutSprite(
  ctx: CanvasRenderingContext2D,
  color: TeamColorPreset
): void {
  // Gepanzerter Tarn-Umhang / Schulterprofil (schlanke Rauten-Silhouette)
  ctx.fillStyle = '#1E293B';
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-10, -7);
  ctx.lineTo(3, -8.5);
  ctx.lineTo(7, 0);
  ctx.lineTo(3, 8.5);
  ctx.lineTo(-10, 7);
  ctx.lineTo(-12.5, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Schulter-Tarnstreifen in dunklem Schiefer + Team-Akzent
  ctx.fillStyle = color.primary;
  ctx.fillRect(-7.5, -5.5, 4.5, 2.2);
  ctx.fillRect(-7.5, 3.3, 4.5, 2.2);

  // Langes, leichtes Präzisionsgewehr mit Optik
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(0, 2.5);
  ctx.lineTo(16.5, 2.5);
  ctx.stroke();

  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(1, 2.5);
  ctx.lineTo(16, 2.5);
  ctx.stroke();

  // Optisches Visier auf dem Lauf
  ctx.fillStyle = color.highlight;
  ctx.fillRect(5.5, 0.8, 4.5, 1.8);

  // Aufklärer-Helm mit breitem Sensor-Visier
  ctx.fillStyle = TACTICAL_COLORS.hullMid;
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(-1, 0, 5.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = color.highlight;
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  ctx.arc(-1, 0, 3.3, -0.85, 0.85);
  ctx.stroke();

  // Kleine Sensor-Antenne hinten links
  ctx.strokeStyle = color.glow;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(-6, -4.5);
  ctx.lineTo(-11.5, -9);
  ctx.stroke();
  ctx.fillStyle = color.highlight;
  ctx.beginPath();
  ctx.arc(-11.5, -9, 1.5, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Zeichnet Energieschild-Ring & Schildbalken, Tarnstatus-Ring (inkl. Früherkennungs-Radius bei Auswahl),
 * Enttarnungs-Warnzeichen sowie Kinetik/Energie-Waffenmodus & 5s-Umrüstbalken für eine Einheit.
 */
export function drawUnitShieldAndStatus(
  ctx: CanvasRenderingContext2D,
  unit: UnitEntity,
  radius: number,
  color: TeamColorPreset,
  timeSec: number,
  nowMs: number,
  tileSize: number
): void {
  const maxShield = unit.maxShield ?? 0;
  const shield = Math.max(0, unit.shield ?? 0);

  // 1. Sichtbarer Energieschild-Ring um die Einheit solange Schild > 0
  if (maxShield > 0 && shield > 0) {
    const recentlyHit = nowMs - unit.lastDamagedAtMs < 240;
    const shieldRatio = Math.min(1, shield / maxShield);
    ctx.save();
    ctx.strokeStyle = recentlyHit ? '#E0F2FE' : '#38BDF8';
    ctx.globalAlpha = recentlyHit ? 0.92 : 0.28 + 0.24 * shieldRatio;
    ctx.lineWidth = recentlyHit ? 2.6 : 1.5;
    ctx.beginPath();
    ctx.arc(unit.x, unit.y, radius + 2.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Tarnmodus-Visualisierung (gestrichelter Tarnring, Enttarnungs-Alert & Erkennungsradius bei Auswahl)
  if (unit.stealthed && canUnitStealth(unit)) {
    ctx.save();
    ctx.strokeStyle = unit.detectedByEnemy ? '#F59E0B' : '#38BDF8';
    ctx.globalAlpha = 0.78;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(unit.x, unit.y, radius + 5.2, timeSec * 1.4, timeSec * 1.4 + Math.PI * 2);
    ctx.stroke();

    if (unit.selected && unit.owner === 'player') {
      const detTiles =
        getUnitDefinition(unit.type).stealthDetectRange ?? UNITS_CONFIG.stealthRules.scoutDetectTiles;
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(unit.x, unit.y, detTiles * tileSize, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();

    if (unit.detectedByEnemy) {
      const ay = unit.y - radius - 22;
      ctx.fillStyle = 'rgba(120, 53, 15, 0.92)';
      ctx.fillRect(unit.x - 16, ay - 6, 32, 11);
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 1.1;
      ctx.strokeRect(unit.x - 16, ay - 6, 32, 11);
      ctx.fillStyle = '#FEF3C7';
      ctx.font = '800 8px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('SICHT!', unit.x, ay);
    }
  }

  // 3. Kompaktes Waffenmodus-Abzeichen (`E` für Energiewaffe) & 5s-Umrüstbalken
  if (canUnitSwitchWeaponMode(unit)) {
    const swRem = Math.max(0, unit.weaponSwitchRemainingSec ?? 0);
    const mode = getEffectiveWeaponMode(unit);
    if (swRem > 0) {
      const total = UNITS_CONFIG.weaponModeRules.switchTimeSec;
      const ratio = total > 0 ? 1 - swRem / total : 1;
      const targetIsEnergy = (unit.weaponTargetMode ?? 'energy') === 'energy';
      const barW = Math.max(30, radius * 2.0);
      const bx = unit.x - barW * 0.5;
      const by = unit.y + radius + 3;
      drawBuildingProgressBar(
        ctx,
        bx,
        by,
        barW,
        8,
        ratio,
        targetIsEnergy ? '#A855F7' : '#F59E0B',
        `→${targetIsEnergy ? 'E' : 'K'} ${Math.ceil(swRem)}s`
      );
    } else if (mode === 'energy') {
      const bx = unit.x + radius - 3;
      const by = unit.y - radius - 1;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.fillRect(bx - 5.5, by - 5.5, 11, 11);
      ctx.strokeStyle = '#A855F7';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(bx - 5.5, by - 5.5, 11, 11);
      ctx.fillStyle = '#E9D5FF';
      ctx.font = '800 8px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('E', bx, by + 0.5);
    }
  }

  // 4. Energieschild-Balken direkt über dem HP-Balken
  if (maxShield > 0 && (unit.selected || shield < maxShield || unit.hp < unit.maxHp)) {
    const barW = radius * 2.1;
    const barH = 3.5;
    const bx = unit.x - barW * 0.5;
    const by = unit.y - radius - 19;
    const ratio = Math.max(0, Math.min(1, shield / maxShield));

    ctx.fillStyle = 'rgba(11, 15, 23, 0.85)';
    ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
    ctx.fillStyle = ratio > 0 ? '#38BDF8' : 'rgba(56, 189, 248, 0.18)';
    ctx.fillRect(bx, by, barW * ratio, barH);
  }
  void color;
}

/**
 * Zeichnet Energieschild-Rahmen & Schildbalken für Verteidigungsanlagen sowie das
 * Kinetik-/Energiewaffen-Abzeichen & den 5s-Umrüstbalken für stationäre Türme.
 */
export function drawBuildingShieldAndWeaponMode(
  ctx: CanvasRenderingContext2D,
  building: BuildingEntity,
  x: number,
  y: number,
  w: number,
  h: number,
  timeSec: number,
  isSelected: boolean,
  weaponTypeUnlocked = false
): void {
  const maxShield = building.maxShield ?? 0;
  const shield = Math.max(0, building.shield ?? 0);

  if (building.status === 'completed' && maxShield > 0 && shield > 0) {
    const shieldRatio = Math.min(1, shield / maxShield);
    const pulse = 0.25 + 0.18 * Math.sin(timeSec * 3.5);
    ctx.save();
    ctx.strokeStyle = '#38BDF8';
    ctx.globalAlpha = Math.min(0.85, pulse + 0.35 * shieldRatio);
    ctx.lineWidth = 2.0;
    ctx.strokeRect(x - 1.5, y - 1.5, w + 3, h + 3);
    ctx.restore();
  }

  if (maxShield > 0 && (shield < maxShield || building.hp < building.maxHp || isSelected)) {
    const ratio = Math.max(0, Math.min(1, shield / maxShield));
    drawBuildingProgressBar(ctx, x + 4, y - 15, w - 8, 4, ratio, '#38BDF8');
  }

  if (building.status !== 'completed' || !canBuildingSwitchWeaponMode(building)) return;

  const mode = getEffectiveWeaponMode(building);
  const swRem = Math.max(0, building.weaponSwitchRemainingSec ?? 0);
  const swCd = Math.max(0, building.weaponSwitchCooldownSec ?? 0);
  const cfg = BUILDINGS_CONFIG.upgradeRules.turretWeaponModes;

  if (!weaponTypeUnlocked && mode !== 'energy' && swRem <= 0 && swCd <= 0) return;

  // Kompaktes Waffentyp-Abzeichen unten rechts: E (Violett/Cyan) vs. K (Stahl/Amber)
  const isEnergy = mode === 'energy';
  const badgeW = 13;
  const badgeH = 12;
  const bx = x + w - badgeW - 3;
  const by = y + h - badgeH - 3;
  ctx.fillStyle = 'rgba(11, 15, 23, 0.92)';
  ctx.fillRect(bx, by, badgeW, badgeH);
  ctx.strokeStyle = isEnergy ? '#A855F7' : '#94A3B8';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(bx + 0.5, by + 0.5, badgeW - 1, badgeH - 1);
  ctx.fillStyle = isEnergy ? '#E9D5FF' : '#E2E8F0';
  ctx.font = '800 8.5px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(isEnergy ? 'E' : 'K', bx + badgeW * 0.5, by + badgeH * 0.5 + 0.5);

  const barOffsetY =
    (building.turretSwitchRemainingSec ?? 0) > 0 || (building.turretSwitchCooldownSec ?? 0) > 0
      ? 12
      : 2;

  if (swRem > 0) {
    const target = building.weaponTargetMode ?? (isEnergy ? 'kinetic' : 'energy');
    const targetColor = target === 'energy' ? '#A855F7' : '#F59E0B';
    const ratio = cfg.switchTimeSec > 0 ? 1 - swRem / cfg.switchTimeSec : 1;
    drawBuildingProgressBar(
      ctx,
      x + 2,
      y + h + barOffsetY,
      w - 4,
      9,
      ratio,
      targetColor,
      `→${target === 'energy' ? 'E' : 'K'} ${Math.ceil(swRem)}s`
    );
  } else if (swCd > 0) {
    const ratio = cfg.switchCooldownSec > 0 ? swCd / cfg.switchCooldownSec : 0;
    drawBuildingProgressBar(
      ctx,
      x + 2,
      y + h + barOffsetY,
      w - 4,
      8,
      ratio,
      '#475569',
      `W-CD ${Math.ceil(swCd)}s`
    );
  }
}
