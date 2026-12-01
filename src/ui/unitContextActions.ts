import { getUnitDefinition } from '../config';
import { getTransportCapacityInfo } from '../simulation/transport';
import type { PlayerEconomy, UnitEntity } from '../types/game';

export interface UnitContextCallbacks {
  onLoadNearbyTransport: (unitId: number) => void;
  onUnloadTransport: (unitId: number) => void;
  onLoadMoonHqKit: (unitId: number) => void;
  onLoadHe3Orbital: (unitId: number) => void;
  onLaunchOrbital: (unitId: number) => void;
  onDeployMoonHq: (unitId: number) => void;
}

/**
 * Erzeugt die Kontext-Schaltflächen für ausgewählte Transporter
 * (Taktischer Transporter / Dropship, Aufklärungs-Buggy, Orbital-Transporter).
 */
export function buildUnitContextKey(unit: UnitEntity, economy: PlayerEconomy): string {
  const cap = getTransportCapacityInfo(unit);
  if (!cap.isTransport) return '';
  const orb = unit.orbital;
  return [
    unit.id,
    unit.type,
    unit.planet,
    cap.usedSlots,
    orb?.hasMoonHqKit ? 'kit' : '-',
    orb?.he3Cargo ?? 0,
    orb?.deployingHqSec !== null && orb?.deployingHqSec !== undefined
      ? Math.ceil(orb.deployingHqSec)
      : '-',
    Math.floor(economy.metal / 50)
  ].join('|');
}

export function renderUnitContextActions(
  container: HTMLElement,
  unit: UnitEntity,
  economy: PlayerEconomy,
  callbacks: UnitContextCallbacks
): void {
  const cap = getTransportCapacityInfo(unit);
  if (!cap.isTransport) {
    container.classList.add('hidden');
    container.innerHTML = '';
    return;
  }

  container.innerHTML = '';
  container.classList.remove('hidden');

  const addBtn = (label: string, className: string, disabled: boolean, onClick: () => void) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `hud-btn ${className}`;
    btn.disabled = disabled;
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    container.appendChild(btn);
  };

  if (unit.type === 'tactical_dropship' || unit.type === 'recon_buggy') {
    addBtn(
      `Einladen (${cap.usedSlots}/${cap.maxSlots})`,
      'btn-transport',
      cap.usedSlots >= cap.maxSlots,
      () => callbacks.onLoadNearbyTransport(unit.id)
    );
    addBtn(
      `Ausladen (${unit.cargo.length})`,
      'btn-transport',
      unit.cargo.length === 0,
      () => callbacks.onUnloadTransport(unit.id)
    );
    return;
  }

  if (unit.type === 'orbital_transporter' && unit.orbital) {
    const def = getUnitDefinition('orbital_transporter');
    const kitCost = def.moonHqKitCost ?? 1000;
    const isDeploying = unit.orbital.deployingHqSec !== null;

    if (unit.planet === 'earth') {
      addBtn(
        unit.orbital.hasMoonHqKit ? 'Mond-HQ-Bausatz geladen' : `Mond-HQ-Kit (${kitCost} M)`,
        'btn-orbital-action',
        unit.orbital.hasMoonHqKit || unit.cargo.length > 0 || economy.metal < kitCost,
        () => callbacks.onLoadMoonHqKit(unit.id)
      );
      addBtn(
        `Truppen laden (${cap.usedSlots}/${cap.maxSlots})`,
        'btn-transport',
        unit.orbital.hasMoonHqKit || cap.usedSlots >= cap.maxSlots,
        () => callbacks.onLoadNearbyTransport(unit.id)
      );
      if (unit.cargo.length > 0) {
        addBtn(`Ausladen (${unit.cargo.length})`, 'btn-transport', false, () =>
          callbacks.onUnloadTransport(unit.id)
        );
      }
      addBtn(
        `Zum Mond starten (${def.orbitTransitSec ?? 15}s)`,
        'btn-orbital-action',
        false,
        () => callbacks.onLaunchOrbital(unit.id)
      );
    } else {
      if (unit.orbital.hasMoonHqKit) {
        addBtn(
          isDeploying
            ? `Entfaltet Mond-HQ (${Math.ceil(unit.orbital.deployingHqSec!)}s)`
            : `Mond-HQ entfalten (${def.moonHqDeploySec ?? 10}s)`,
          'btn-orbital-action',
          isDeploying,
          () => callbacks.onDeployMoonHq(unit.id)
        );
      } else {
        addBtn(
          `³He laden (${unit.orbital.he3Cargo}/${def.cargoHe3 ?? 150})`,
          'btn-orbital-action',
          unit.cargo.length > 0 || unit.orbital.he3Cargo >= (def.cargoHe3 ?? 150),
          () => callbacks.onLoadHe3Orbital(unit.id)
        );
      }

      if (unit.cargo.length > 0) {
        addBtn(`Truppen ausladen (${unit.cargo.length})`, 'btn-transport', isDeploying, () =>
          callbacks.onUnloadTransport(unit.id)
        );
      }

      addBtn(
        `Zur Erde starten (${def.orbitTransitSec ?? 15}s)`,
        'btn-orbital-action',
        isDeploying,
        () => callbacks.onLaunchOrbital(unit.id)
      );
    }
  }
}
