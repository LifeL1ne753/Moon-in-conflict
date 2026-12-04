import { PRODUCTION_BUILDINGS } from '../config';
import type { TeamColorPreset } from '../config/themes';
import { getPlanetHe3, getPlanetMetal } from '../simulation/economy';
import {
  findCommandHqOnPlanet,
  TEAM_SUPPLY_CAPACITOR_COST,
  TEAM_SUPPLY_CAPACITOR_ENERGY
} from '../simulation/teamSupply';
import type {
  BuildingEntity,
  OwnerId,
  PlanetId,
  PlayerEconomy,
  SupplyCargoKind,
  UnitEntity
} from '../types/game';

export interface TeamSupplyAllyInfo {
  /** Viewer-Perspektiv-OwnerId (`'ally'` oder `'ally2'`) */
  playerId: OwnerId;
  name: string;
  color: TeamColorPreset;
}

interface AllyAvailability {
  ally: TeamSupplyAllyInfo;
  hasValidHq: boolean;
}

/**
 * Steuert das Team-Logistik-Menü im HUD (2v2 / 3v3 mit Empfänger-Auswahl):
 * Ermöglicht das Absenden von Fe, ³He oder einem Energie-Kondensator-Schub (+40 MW / 30 s)
 * per unsteuerbarem HQ-zu-HQ-Versorgungstransporter gezielt an einen ausgewählten Verbündeten.
 */
export class TeamMenuController {
  private readonly panel = document.getElementById('team-menu-panel') as HTMLElement;
  private readonly btnClose = document.getElementById('btn-team-menu-close') as HTMLButtonElement;
  private readonly mateEl = document.getElementById('team-menu-mate') as HTMLDivElement;
  private readonly recipientsEl = document.getElementById('team-menu-recipients') as HTMLDivElement;
  private readonly statusEl = document.getElementById('team-menu-status') as HTMLDivElement;
  private readonly metalLabel = document.getElementById('team-menu-metal-label') as HTMLDivElement;
  private readonly he3Label = document.getElementById('team-menu-he3-label') as HTMLDivElement;
  private readonly btnMetal200 = document.getElementById('btn-supply-metal-200') as HTMLButtonElement;
  private readonly btnMetal500 = document.getElementById('btn-supply-metal-500') as HTMLButtonElement;
  private readonly btnHe350 = document.getElementById('btn-supply-he3-50') as HTMLButtonElement;
  private readonly btnHe3100 = document.getElementById('btn-supply-he3-100') as HTMLButtonElement;
  private readonly btnCapacitor = document.getElementById('btn-supply-capacitor') as HTMLButtonElement;
  private readonly inflightEl = document.getElementById('team-menu-inflight') as HTMLDivElement;

  private triggerButton: HTMLButtonElement | null = null;
  private hasAlly = false;
  private isOpen = false;
  private allies: TeamSupplyAllyInfo[] = [];
  private selectedRecipientId: OwnerId | null = null;
  private lastKey = '';

  constructor(
    onSendSupply: (targetPlayerId: OwnerId, cargoKind: SupplyCargoKind, amount: number) => void,
    triggerButton?: HTMLButtonElement
  ) {
    this.triggerButton = triggerButton ?? null;
    this.btnClose.addEventListener('click', () => this.close());

    this.recipientsEl.addEventListener('click', (event) => {
      const target = event.target as HTMLElement | null;
      const btn = target?.closest<HTMLButtonElement>('button[data-recipient-id]');
      if (!btn || btn.disabled) return;
      const recipientId = btn.dataset.recipientId as OwnerId | undefined;
      if (!recipientId) return;
      this.selectedRecipientId = recipientId;
      this.lastKey = '';
    });

    const dispatch = (cargoKind: SupplyCargoKind, amount: number) => {
      if (!this.selectedRecipientId) return;
      onSendSupply(this.selectedRecipientId, cargoKind, amount);
    };

    this.btnMetal200.addEventListener('click', () => dispatch('metal', 200));
    this.btnMetal500.addEventListener('click', () => dispatch('metal', 500));
    this.btnHe350.addEventListener('click', () => dispatch('he3', 50));
    this.btnHe3100.addEventListener('click', () => dispatch('he3', 100));
    this.btnCapacitor.addEventListener('click', () =>
      dispatch('energy_capacitor', TEAM_SUPPLY_CAPACITOR_ENERGY)
    );
  }

  setModeContext(hasAlly: boolean, allies: TeamSupplyAllyInfo[] = []): void {
    this.allies = allies.filter((a) => a.playerId !== 'player');
    this.hasAlly = hasAlly && this.allies.length > 0;
    this.selectedRecipientId = this.allies.length === 1 ? this.allies[0].playerId : null;
    if (!this.hasAlly) this.close();
    this.lastKey = '';
  }

  toggle(): void {
    if (!this.hasAlly) return;
    this.isOpen = !this.isOpen;
    this.panel.classList.toggle('hidden', !this.isOpen);
    this.triggerButton?.classList.toggle('active', this.isOpen);
    this.lastKey = '';
  }

  close(): void {
    this.isOpen = false;
    this.panel.classList.add('hidden');
    this.triggerButton?.classList.remove('active');
  }

  sync(
    activePlanet: PlanetId,
    economy: PlayerEconomy,
    earthBuildings: BuildingEntity[],
    moonBuildings: BuildingEntity[],
    earthUnits: UnitEntity[],
    moonUnits: UnitEntity[],
    delegatedTeammateActive: boolean
  ): void {
    if (!this.hasAlly) return;

    const activeUnits = activePlanet === 'earth' ? earthUnits : moonUnits;
    const activeBuildings = activePlanet === 'earth' ? earthBuildings : moonBuildings;

    const inflightOwn = activeUnits.filter(
      (u) => u.type === 'team_supply_transporter' && u.supply?.senderOwner === 'player'
    ).length;
    const inflightIncoming = activeUnits.filter(
      (u) => u.type === 'team_supply_transporter' && u.supply?.recipientOwner === 'player'
    ).length;

    const btnText =
      inflightOwn + inflightIncoming > 0 ? `Team (${inflightOwn + inflightIncoming})` : 'Team';
    if (this.triggerButton && this.triggerButton.textContent !== btnText) {
      this.triggerButton.textContent = btnText;
    }

    if (!this.isOpen) return;

    const activeAllies: AllyAvailability[] = this.allies
      .filter((ally) =>
        isAllyActiveInMatch(ally.playerId, earthBuildings, moonBuildings, earthUnits, moonUnits)
      )
      .map((ally) => ({
        ally,
        hasValidHq: Boolean(findCommandHqOnPlanet(ally.playerId, activePlanet, activeBuildings))
      }));

    this.reconcileSelectedRecipient(activeAllies);

    const ownHq = findCommandHqOnPlanet('player', activePlanet, activeBuildings);
    const metal = Math.floor(getPlanetMetal(economy, activePlanet));
    const he3 = Math.floor(getPlanetHe3(economy, activePlanet));

    const alliesKey = activeAllies
      .map((item) => `${item.ally.playerId}:${item.ally.name}:${item.ally.color.id}:${item.hasValidHq ? 1 : 0}`)
      .join(',');
    const key = `${activePlanet}|${metal}|${he3}|${ownHq ? 1 : 0}|${this.selectedRecipientId ?? ''}|${alliesKey}|${inflightOwn}|${inflightIncoming}|${delegatedTeammateActive ? 1 : 0}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    const planetTag = activePlanet === 'earth' ? 'Erde' : 'Mond';
    const planetLoc = activePlanet === 'earth' ? 'der Erde' : 'dem Mond';
    const hqName = activePlanet === 'earth' ? 'Erd-HQ' : 'Mond-Außenposten';
    const selectedEntry =
      activeAllies.find((item) => item.ally.playerId === this.selectedRecipientId && item.hasValidHq) ??
      null;
    const validAlliesCount = activeAllies.filter((item) => item.hasValidHq).length;

    this.renderHeaderSubtitle(activeAllies, selectedEntry);
    this.renderRecipients(activeAllies, activePlanet);

    this.metalLabel.textContent = `Fe senden (${planetTag})`;
    this.he3Label.textContent = `³He senden (${planetTag})`;

    const canSend = Boolean(ownHq && selectedEntry);
    this.statusEl.classList.toggle('warn', !canSend);
    if (activeAllies.length === 0 && delegatedTeammateActive) {
      this.statusEl.textContent =
        'Teamkollege getrennt – du steuerst aktuell seine Basis & Ressourcen direkt.';
    } else if (activeAllies.length === 0) {
      this.statusEl.textContent = 'Kein aktiver Verbündeter mehr im Match vorhanden.';
    } else if (!ownHq) {
      this.statusEl.textContent = `Eigenes ${hqName} erforderlich, um Versorger zu starten.`;
    } else if (validAlliesCount === 0) {
      this.statusEl.textContent =
        activeAllies.length === 1
          ? `${activeAllies[0].ally.name} besitzt auf ${planetLoc} kein intaktes ${hqName}.`
          : `Kein Verbündeter besitzt auf ${planetLoc} ein intaktes ${hqName}.`;
    } else if (!selectedEntry) {
      this.statusEl.textContent = 'Bitte oben einen verbündeten Empfänger auswählen.';
    } else {
      this.statusEl.textContent = `Kurier fliegt direkt von deinem ${hqName} zu ${selectedEntry.ally.name} (durch feindl. Luftabwehr angreifbar).`;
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

  private reconcileSelectedRecipient(activeAllies: AllyAvailability[]): void {
    if (activeAllies.length === 0) {
      this.selectedRecipientId = null;
      return;
    }

    // Ist nur 1 aktiver Verbündeter vorhanden (z. B. im 2v2 oder nach Ausscheiden), automatisch vorwählen
    if (activeAllies.length === 1) {
      this.selectedRecipientId = activeAllies[0].hasValidHq ? activeAllies[0].ally.playerId : null;
      return;
    }

    const currentStillValid = activeAllies.some(
      (item) => item.ally.playerId === this.selectedRecipientId && item.hasValidHq
    );
    if (!currentStillValid) {
      this.selectedRecipientId = null;
    }
  }

  private renderHeaderSubtitle(
    activeAllies: AllyAvailability[],
    selectedEntry: AllyAvailability | null
  ): void {
    if (selectedEntry) {
      const hex = selectedEntry.ally.color.highlight;
      this.mateEl.innerHTML = `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${hex}"></span><span>Ziel: ${escapeHtml(selectedEntry.ally.name)}</span>`;
      return;
    }
    if (activeAllies.length === 1) {
      const hex = activeAllies[0].ally.color.highlight;
      this.mateEl.innerHTML = `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${hex}"></span><span>${escapeHtml(activeAllies[0].ally.name)}</span>`;
      return;
    }
    if (activeAllies.length > 1) {
      this.mateEl.textContent = `${activeAllies.length} aktive Verbündete`;
      return;
    }
    this.mateEl.textContent = 'Kein aktiver Verbündeter';
  }

  private renderRecipients(activeAllies: AllyAvailability[], activePlanet: PlanetId): void {
    if (activeAllies.length === 0) {
      this.recipientsEl.innerHTML =
        '<div class="team-recipient-empty">Kein aktiver Verbündeter verfügbar</div>';
      return;
    }

    const missingHint = activePlanet === 'earth' ? 'Kein Erd-HQ' : 'Kein Mond-Außenposten';
    const readyTag = activePlanet === 'earth' ? 'Erd-HQ' : 'Mond-AP';

    this.recipientsEl.innerHTML = activeAllies
      .map(({ ally, hasValidHq }) => {
        const isSelected = hasValidHq && this.selectedRecipientId === ally.playerId;
        const classes = [
          'team-recipient-btn',
          isSelected ? 'selected' : '',
          !hasValidHq ? 'unavailable' : ''
        ]
          .filter(Boolean)
          .join(' ');
        const tag = !hasValidHq ? missingHint : isSelected ? '✓ Gewählt' : readyTag;
        const style = `--ally-color:${ally.color.primary};--ally-highlight:${ally.color.highlight};--ally-glow:${ally.color.glow}`;
        return `<button type="button" class="${classes}" data-recipient-id="${ally.playerId}" role="radio" aria-checked="${isSelected ? 'true' : 'false'}" ${!hasValidHq ? 'disabled' : ''} style="${style}"><span class="team-recipient-main"><span class="team-recipient-dot" aria-hidden="true"></span><span class="team-recipient-name">${escapeHtml(ally.name)}</span></span><span class="team-recipient-tag">${tag}</span></button>`;
      })
      .join('');
  }
}

function isAllyActiveInMatch(
  allyId: OwnerId,
  earthBuildings: BuildingEntity[],
  moonBuildings: BuildingEntity[],
  earthUnits: UnitEntity[],
  moonUnits: UnitEntity[]
): boolean {
  const hasVitalBuilding = (list: BuildingEntity[]) =>
    list.some(
      (b) =>
        b.owner === allyId &&
        b.hp > 0 &&
        (b.type === 'hq' || b.type === 'moon_outpost' || PRODUCTION_BUILDINGS.includes(b.type))
    );
  if (hasVitalBuilding(earthBuildings) || hasVitalBuilding(moonBuildings)) return true;

  const hasHqDeployer = (list: UnitEntity[]) =>
    list.some(
      (u) =>
        u.owner === allyId &&
        u.hp > 0 &&
        u.type === 'orbital_transporter' &&
        Boolean(u.orbital?.hasMoonHqKit || u.orbital?.deployingHqSec !== null)
    );
  return hasHqDeployer(earthUnits) || hasHqDeployer(moonUnits);
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
