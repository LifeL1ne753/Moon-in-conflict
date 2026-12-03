import type { TeamColorPreset } from '../config/themes';
import { getPlanetHe3, getPlanetMetal } from '../simulation/economy';
import {
  findCommandHqOnPlanet,
  TEAM_SUPPLY_CAPACITOR_COST,
  TEAM_SUPPLY_CAPACITOR_ENERGY
} from '../simulation/teamSupply';
import type {
  BuildingEntity,
  PlanetId,
  PlayerEconomy,
  SupplyCargoKind,
  UnitEntity
} from '../types/game';

/**
 * Steuert das 2v2 Team-Logistik-Menü im HUD:
 * Ermöglicht das Absenden von Metall, ³He oder einem Energie-Kondensator-Schub (+40 E / 30 s)
 * per unsteuerbarem HQ-zu-HQ-Versorgungstransporter an den Teamkollegen.
 */
export class TeamMenuController {
  private readonly btnToggle = document.getElementById('btn-team-menu') as HTMLButtonElement;
  private readonly panel = document.getElementById('team-menu-panel') as HTMLElement;
  private readonly btnClose = document.getElementById('btn-team-menu-close') as HTMLButtonElement;
  private readonly mateEl = document.getElementById('team-menu-mate') as HTMLDivElement;
  private readonly statusEl = document.getElementById('team-menu-status') as HTMLDivElement;
  private readonly metalLabel = document.getElementById('team-menu-metal-label') as HTMLDivElement;
  private readonly he3Label = document.getElementById('team-menu-he3-label') as HTMLDivElement;
  private readonly btnMetal200 = document.getElementById('btn-supply-metal-200') as HTMLButtonElement;
  private readonly btnMetal500 = document.getElementById('btn-supply-metal-500') as HTMLButtonElement;
  private readonly btnHe350 = document.getElementById('btn-supply-he3-50') as HTMLButtonElement;
  private readonly btnHe3100 = document.getElementById('btn-supply-he3-100') as HTMLButtonElement;
  private readonly btnCapacitor = document.getElementById('btn-supply-capacitor') as HTMLButtonElement;
  private readonly inflightEl = document.getElementById('team-menu-inflight') as HTMLDivElement;

  private is2v2 = false;
  private isOpen = false;
  private teammateName = 'Verbündeter';
  private teammateColorHex = '#48CAE4';
  private lastKey = '';

  constructor(onSendSupply: (cargoKind: SupplyCargoKind, amount: number) => void) {
    this.btnToggle.addEventListener('click', () => this.toggle());
    this.btnClose.addEventListener('click', () => this.close());
    this.btnMetal200.addEventListener('click', () => onSendSupply('metal', 200));
    this.btnMetal500.addEventListener('click', () => onSendSupply('metal', 500));
    this.btnHe350.addEventListener('click', () => onSendSupply('he3', 50));
    this.btnHe3100.addEventListener('click', () => onSendSupply('he3', 100));
    this.btnCapacitor.addEventListener('click', () =>
      onSendSupply('energy_capacitor', TEAM_SUPPLY_CAPACITOR_ENERGY)
    );
  }

  setModeContext(
    is2v2: boolean,
    teammateName: string | null,
    teammateColor: TeamColorPreset | null
  ): void {
    this.is2v2 = is2v2;
    this.teammateName = teammateName || 'Teamkollege';
    this.teammateColorHex = teammateColor?.highlight ?? '#48CAE4';
    this.btnToggle.classList.toggle('hidden', !is2v2);
    if (!is2v2) this.close();
    this.lastKey = '';
  }

  toggle(): void {
    if (!this.is2v2) return;
    this.isOpen = !this.isOpen;
    this.panel.classList.toggle('hidden', !this.isOpen);
    this.btnToggle.classList.toggle('active', this.isOpen);
    this.lastKey = '';
  }

  close(): void {
    this.isOpen = false;
    this.panel.classList.add('hidden');
    this.btnToggle.classList.remove('active');
  }

  sync(
    activePlanet: PlanetId,
    economy: PlayerEconomy,
    buildings: BuildingEntity[],
    units: UnitEntity[],
    delegatedTeammateActive: boolean
  ): void {
    if (!this.is2v2) return;

    const inflightOwn = units.filter(
      (u) => u.type === 'team_supply_transporter' && u.supply?.senderOwner === 'player'
    ).length;
    const inflightIncoming = units.filter(
      (u) => u.type === 'team_supply_transporter' && u.supply?.recipientOwner === 'player'
    ).length;

    const btnText =
      inflightOwn + inflightIncoming > 0 ? `Team (${inflightOwn + inflightIncoming})` : 'Team';
    if (this.btnToggle.textContent !== btnText) {
      this.btnToggle.textContent = btnText;
    }

    if (!this.isOpen) return;

    const ownHq = findCommandHqOnPlanet('player', activePlanet, buildings);
    const allyHq = findCommandHqOnPlanet('ally', activePlanet, buildings);
    const metal = Math.floor(getPlanetMetal(economy, activePlanet));
    const he3 = Math.floor(getPlanetHe3(economy, activePlanet));

    const key = `${activePlanet}|${metal}|${he3}|${ownHq ? 1 : 0}|${allyHq ? 1 : 0}|${inflightOwn}|${inflightIncoming}|${delegatedTeammateActive ? 1 : 0}|${this.teammateName}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    const planetTag = activePlanet === 'earth' ? 'Erde' : 'Mond';
    const hqName = activePlanet === 'earth' ? 'Erd-HQ' : 'Mond-Außenposten';

    this.mateEl.innerHTML = `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${this.teammateColorHex}"></span><span>${escapeHtml(this.teammateName)}</span>`;
    this.metalLabel.textContent = `Metall senden (${planetTag})`;
    this.he3Label.textContent = `³He senden (${planetTag})`;

    const canSend = Boolean(ownHq && allyHq && !delegatedTeammateActive);
    this.statusEl.classList.toggle('warn', !canSend);
    if (delegatedTeammateActive) {
      this.statusEl.textContent =
        'Teamkollege getrennt – du steuerst aktuell seine Basis & Ressourcen direkt.';
    } else if (!ownHq) {
      this.statusEl.textContent = `Eigenes ${hqName} erforderlich, um Versorger zu starten.`;
    } else if (!allyHq) {
      this.statusEl.textContent = `${this.teammateName} hat auf ${planetTag} kein intaktes ${hqName}.`;
    } else {
      this.statusEl.textContent = `Kurier fliegt direkt von deinem ${hqName} zum verbündeten ${hqName} (durch feindl. Luftabwehr angreifbar).`;
    }

    this.btnMetal200.disabled = !canSend || metal < 200;
    this.btnMetal500.disabled = !canSend || metal < 500;
    this.btnHe350.disabled = !canSend || he3 < 50;
    this.btnHe3100.disabled = !canSend || he3 < 100;
    this.btnCapacitor.disabled = !canSend || metal < TEAM_SUPPLY_CAPACITOR_COST;

    if (inflightOwn > 0 || inflightIncoming > 0) {
      const parts: string[] = [];
      if (inflightOwn > 0) parts.push(`${inflightOwn}× ausgehend`);
      if (inflightIncoming > 0) parts.push(`${inflightIncoming}× eingehend`);
      this.inflightEl.textContent = `Unterwegs (${planetTag}): ${parts.join(' · ')}`;
    } else {
      this.inflightEl.textContent = '';
    }
  }
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
