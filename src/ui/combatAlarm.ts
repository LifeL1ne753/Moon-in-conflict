import type { Camera2D } from '../camera/camera';
import type { CombatAlarmEvent, PlanetId } from '../types/game';

const ALARM_ZONE_COOLDOWN_MS = 6000;
const ALARM_DISPLAY_DURATION_MS = 5500;
const ALARM_ZONE_SIZE_PX = 18 * 44; // ~18×18 Felder pro Gefechtszone

interface ActiveCombatAlarm {
  planet: PlanetId;
  x: number;
  y: number;
  triggeredAtMs: number;
}

/**
 * Steuert den Kampfalarm bei Beschuss eigener Einheiten/Gebäude außerhalb des Sichtfelds
 * (oder auf dem anderen Planeten):
 * - Rot aufleuchtender Bildschirmrand mit Wave-Effekt (`pointer-events: none`)
 * - Kompakter Sichtwechsel-Button am oberen Bildschirmrand mit automatischem Planetenwechsel
 * - ~6 s Alarm-Cooldown pro Gefechtszone
 */
export class CombatAlarmController {
  private readonly borderEl = document.getElementById('combat-alarm-border') as HTMLDivElement;
  private readonly jumpBtn = document.getElementById('btn-combat-jump') as HTMLButtonElement;
  private readonly jumpLabel = document.getElementById('combat-jump-label') as HTMLSpanElement;

  private readonly onJumpToCombat: (planet: PlanetId, x: number, y: number) => void;
  private readonly zoneCooldowns = new Map<string, number>();
  private activeAlarm: ActiveCombatAlarm | null = null;
  private visible = false;

  constructor(onJumpToCombat: (planet: PlanetId, x: number, y: number) => void) {
    this.onJumpToCombat = onJumpToCombat;
    this.jumpBtn.addEventListener('click', () => {
      if (!this.activeAlarm) return;
      const { planet, x, y } = this.activeAlarm;
      this.dismiss();
      this.onJumpToCombat(planet, x, y);
    });
  }

  isActive(): boolean {
    return this.visible;
  }

  reset(): void {
    this.zoneCooldowns.clear();
    this.dismiss();
  }

  dismiss(): void {
    this.activeAlarm = null;
    if (this.visible) {
      this.visible = false;
      this.borderEl.classList.add('hidden');
      this.jumpBtn.classList.add('hidden');
    }
  }

  sync(
    events: CombatAlarmEvent[],
    activePlanet: PlanetId,
    camera: Camera2D,
    nowMs: number
  ): void {
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      const outsideView =
        ev.planet !== activePlanet || !camera.isWorldPointVisible(ev.x, ev.y, 0);
      if (!outsideView) continue;

      const zx = Math.floor(ev.x / ALARM_ZONE_SIZE_PX);
      const zy = Math.floor(ev.y / ALARM_ZONE_SIZE_PX);
      const zoneKey = `${ev.planet}:${zx}:${zy}`;
      const lastTriggered = this.zoneCooldowns.get(zoneKey);

      if (lastTriggered !== undefined && nowMs - lastTriggered < ALARM_ZONE_COOLDOWN_MS) {
        continue;
      }

      this.zoneCooldowns.set(zoneKey, nowMs);
      this.activeAlarm = {
        planet: ev.planet,
        x: ev.x,
        y: ev.y,
        triggeredAtMs: nowMs
      };
      this.showAlarm(ev.planet);
    }

    if (!this.activeAlarm) return;

    const expired = nowMs - this.activeAlarm.triggeredAtMs >= ALARM_DISPLAY_DURATION_MS;
    const nowInView =
      this.activeAlarm.planet === activePlanet &&
      camera.isWorldPointVisible(this.activeAlarm.x, this.activeAlarm.y, -18);

    if (expired || nowInView) {
      this.dismiss();
    }

    // Abgelaufene Cooldown-Einträge gelegentlich bereinigen
    if (this.zoneCooldowns.size > 24) {
      for (const [k, t] of this.zoneCooldowns) {
        if (nowMs - t >= ALARM_ZONE_COOLDOWN_MS * 2) {
          this.zoneCooldowns.delete(k);
        }
      }
    }
  }

  private showAlarm(planet: PlanetId): void {
    this.jumpLabel.textContent = planet === 'moon' ? 'GEFECHT · MOND' : 'GEFECHT · ERDE';
    if (!this.visible) {
      this.visible = true;
      this.borderEl.classList.remove('hidden');
      this.jumpBtn.classList.remove('hidden');
    }
    // Wave-Animation beim neuen Treffer sauber anstoßen
    this.borderEl.classList.remove('wave-pulse');
    void this.borderEl.offsetWidth;
    this.borderEl.classList.add('wave-pulse');
  }
}
