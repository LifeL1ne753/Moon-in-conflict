import type { Camera2D } from '../camera/camera';
import {
  resolveOwnerColor,
  type OwnerColorMap,
  type TeamColorPreset
} from '../config/themes';
import type { CombatProjectile, ExplosionEffect } from '../types/game';

/**
 * Clean-Tactical-Sci-Fi Kampf-Effekte: Laser-/Tracer-Geschosse, Raketen,
 * Panzerkanonen-Impulse, Flak-Airbursts und Zerstörungsexplosionen.
 */
export class CombatRenderer {
  render(
    ctx: CanvasRenderingContext2D,
    projectiles: CombatProjectile[],
    explosions: ExplosionEffect[],
    camera: Camera2D,
    playerColor: TeamColorPreset,
    opponentColor: TeamColorPreset,
    nowMs: number,
    ownerColors?: OwnerColorMap
  ): void {
    const bounds = camera.getVisibleWorldBounds();
    const pad = 90;

    ctx.save();

    // 1. Projektile & Laser-Strahlen
    for (const p of projectiles) {
      if (
        (p.x < bounds.left - pad && p.startX < bounds.left - pad) ||
        (p.x > bounds.right + pad && p.startX > bounds.right + pad) ||
        (p.y < bounds.top - pad && p.startY < bounds.top - pad) ||
        (p.y > bounds.bottom + pad && p.startY > bounds.bottom + pad)
      ) {
        continue;
      }

      const color = resolveOwnerColor(p.owner, ownerColors, playerColor, opponentColor);
      const dx = p.targetX - p.startX;
      const dy = p.targetY - p.startY;
      const dist = Math.max(1, Math.hypot(dx, dy));
      const ux = dx / dist;
      const uy = dy / dist;

      if (p.weaponMode === 'energy') {
        const beamLen = p.weapon === 'cannon' || p.weapon === 'rocket' ? 26 : 19;
        ctx.strokeStyle = 'rgba(168, 85, 247, 0.65)';
        ctx.lineWidth = p.weapon === 'cannon' ? 5.6 : 4.0;
        ctx.beginPath();
        ctx.moveTo(p.x - ux * beamLen, p.y - uy * beamLen);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();

        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = p.weapon === 'cannon' ? 2.8 : 2.0;
        ctx.beginPath();
        ctx.moveTo(p.x - ux * beamLen, p.y - uy * beamLen);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();

        ctx.fillStyle = '#F0F9FF';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.weapon === 'cannon' ? 3.5 : 2.3, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }

      switch (p.weapon) {
        case 'rifle_mg': {
          const tailLen = 16;
          ctx.strokeStyle = color.highlight;
          ctx.lineWidth = 2.1;
          ctx.beginPath();
          ctx.moveTo(p.x - ux * tailLen, p.y - uy * tailLen);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          break;
        }
        case 'cannon': {
          const tailLen = 22;
          ctx.strokeStyle = 'rgba(11, 15, 23, 0.75)';
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(p.x - ux * tailLen, p.y - uy * tailLen);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();

          ctx.strokeStyle = '#FDE68A';
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(p.x - ux * tailLen, p.y - uy * tailLen);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();

          ctx.fillStyle = color.highlight;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 3.6, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case 'flak': {
          const tailLen = 18;
          ctx.strokeStyle = color.glow;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(p.x - ux * tailLen, p.y - uy * tailLen);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(p.x, p.y, 2.3, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case 'rocket':
        case 'air_ground':
        case 'air_air': {
          const smokeLen = 24;
          ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(p.x - ux * smokeLen, p.y - uy * smokeLen);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();

          ctx.strokeStyle = p.weapon === 'air_air' ? '#38BDF8' : '#FB923C';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(p.x - ux * 10, p.y - uy * 10);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();

          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(p.x, p.y, 2.6, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
      }
    }

    // 2. Treffer-Blitze, Flak-Wolken & Zerstörungs-Explosionen
    for (const ex of explosions) {
      const exPad = Math.max(pad, ex.radius + 24);
      if (
        ex.x < bounds.left - exPad ||
        ex.x > bounds.right + exPad ||
        ex.y < bounds.top - exPad ||
        ex.y > bounds.bottom + exPad
      ) {
        continue;
      }
      const age = nowMs - ex.createdAt;
      if (age < 0 || age > ex.durationMs) continue;
      const t = age / ex.durationMs;
      const alpha = 1 - t;

      if (ex.kind === 'hit') {
        ctx.globalAlpha = alpha * 0.9;
        ctx.fillStyle = ex.color;
        ctx.beginPath();
        ctx.arc(ex.x, ex.y, ex.radius * (0.4 + t * 0.9), 0, Math.PI * 2);
        ctx.fill();
      } else if (ex.kind === 'shield_hit') {
        ctx.globalAlpha = alpha * 0.92;
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(ex.x, ex.y, ex.radius * (0.45 + t * 0.95), 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = alpha * 0.35;
        ctx.fillStyle = '#7DD3FC';
        ctx.beginPath();
        ctx.arc(ex.x, ex.y, ex.radius * (0.35 + t * 0.5), 0, Math.PI * 2);
        ctx.fill();
      } else if (ex.kind === 'flak') {
        ctx.globalAlpha = alpha * 0.85;
        ctx.strokeStyle = ex.color;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(ex.x, ex.y, ex.radius * (0.3 + t * 1.1), 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(224, 242, 254, 0.5)';
        ctx.beginPath();
        ctx.arc(ex.x, ex.y, ex.radius * 0.45 * (1 - t), 0, Math.PI * 2);
        ctx.fill();
      } else if (ex.kind === 'reactor_blast' || ex.kind === 'artillery_blast') {
        // Reaktor-Kernexplosion (3F) oder Basis-Artillerie-Superwaffeneinschlag (5F)
        const isArtillery = ex.kind === 'artillery_blast';
        const waveR = ex.radius * Math.min(1, 0.2 + t * 0.92);
        ctx.globalAlpha = alpha * (isArtillery ? 0.32 : 0.24);
        ctx.fillStyle = isArtillery ? '#EF4444' : '#F97316';
        ctx.beginPath();
        ctx.arc(ex.x, ex.y, waveR, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = alpha * 0.9;
        ctx.strokeStyle = isArtillery ? '#FEF08A' : '#FDE047';
        ctx.lineWidth = isArtillery ? 6 : 4.5;
        ctx.beginPath();
        ctx.arc(ex.x, ex.y, waveR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.globalAlpha = alpha * 0.65;
        ctx.strokeStyle = isArtillery ? '#EF4444' : '#FB923C';
        ctx.lineWidth = isArtillery ? 3 : 2;
        ctx.setLineDash([10, 6]);
        ctx.beginPath();
        ctx.arc(ex.x, ex.y, ex.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.globalAlpha = alpha;
        ctx.fillStyle = '#FEF9C3';
        ctx.beginPath();
        ctx.arc(ex.x, ex.y, ex.radius * (isArtillery ? 0.42 : 0.32) * (1 - t * 0.65), 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Einheiten- oder Gebäude-Zerstörung (Tactical Shockwave + Core)
        const ringR = ex.radius * (0.25 + t * 1.35);
        ctx.globalAlpha = alpha * 0.9;
        ctx.strokeStyle = ex.kind === 'building' ? '#FDE68A' : ex.color;
        ctx.lineWidth = ex.kind === 'building' ? 4 : 2.6;
        ctx.beginPath();
        ctx.arc(ex.x, ex.y, ringR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.globalAlpha = alpha * 0.72;
        ctx.fillStyle = ex.color;
        ctx.beginPath();
        ctx.arc(ex.x, ex.y, ex.radius * (1 - t * 0.55) * 0.68, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = alpha;
        ctx.fillStyle = '#FEF9C3';
        ctx.beginPath();
        ctx.arc(ex.x, ex.y, ex.radius * (1 - t) * 0.34, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }
}
