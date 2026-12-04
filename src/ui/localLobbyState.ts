import {
  DEFAULT_EARTH_CONTINENT,
  getMaxSlotsForContinent,
  TEAM_COLOR_LIST,
  type EarthContinentId
} from '../config/themes';
import type { LobbyPlayerInfo, LobbyState } from '../network/protocol';
import {
  ALL_OWNERS,
  createOwnerRecord,
  deriveMatchModeFromSlots,
  getAllowedSlotsForContinent,
  getTeamOfOwner
} from '../simulation/teams';
import type {
  BotDifficulty,
  MatchSlotSetup,
  OwnerId,
  SlotKind,
  TeamColorId
} from '../types/game';

const BOT_LABELS: Record<BotDifficulty, string> = {
  easy: 'Leicht',
  medium: 'Mittel',
  hard: 'Schwer'
};

/**
 * Verwaltet die Slot-, Bot-, Farb- und Kontinent-Konfiguration für den lokalen Modus
 * (komplett unabhängig vom Online-Server-Limit).
 */
export class LocalLobbyStateManager {
  continent: EarthContinentId = DEFAULT_EARTH_CONTINENT;
  readonly slots: Record<OwnerId, LobbyPlayerInfo | null> = this.createDefaultSlots();

  getPlayerPreferredColor(): TeamColorId {
    return this.slots.player?.color ?? 'cyan';
  }

  buildLobbyState(): LobbyState {
    const allowed = getAllowedSlotsForContinent(this.continent);
    const players = allowed
      .map((s) => this.slots[s])
      .filter((p): p is LobbyPlayerInfo => p !== null);
    return {
      roomCode: 'LOCAL',
      mode: deriveMatchModeFromSlots(players.map((p) => p.slot)),
      continent: this.continent,
      maxSlots: getMaxSlotsForContinent(this.continent),
      status: 'waiting',
      countdownSec: null,
      players
    };
  }

  selectContinent(continent: EarthContinentId): void {
    this.continent = continent;
    this.pruneSlotsForContinent(continent);
  }

  pruneSlotsForContinent(continent: EarthContinentId): void {
    const allowed = getAllowedSlotsForContinent(continent);
    for (const slot of ALL_OWNERS) {
      if (!allowed.includes(slot)) {
        this.slots[slot] = null;
      }
    }
  }

  selectPlayerColor(color: TeamColorId): boolean {
    const allowed = getAllowedSlotsForContinent(this.continent);
    const taken = allowed.some((s) => s !== 'player' && this.slots[s]?.color === color);
    if (taken) return false;
    if (this.slots.player) this.slots.player.color = color;
    return true;
  }

  configureSlot(
    slot: OwnerId,
    kind: SlotKind,
    difficulty: BotDifficulty,
    preferredColor?: TeamColorId
  ): void {
    if (slot === 'player') return;
    const allowed = getAllowedSlotsForContinent(this.continent);
    if (!allowed.includes(slot)) return;

    if (kind === 'empty') {
      this.slots[slot] = null;
      return;
    }

    if (kind === 'bot') {
      const taken = new Set<TeamColorId>();
      for (const s of allowed) {
        if (s !== slot && this.slots[s]) taken.add(this.slots[s]!.color);
      }
      const existing = this.slots[slot];
      const chosenColor =
        preferredColor && !taken.has(preferredColor)
          ? preferredColor
          : existing && !taken.has(existing.color)
            ? existing.color
            : TEAM_COLOR_LIST.find((c) => !taken.has(c.id))?.id ?? 'crimson';

      this.slots[slot] = {
        slot,
        team: getTeamOfOwner(slot),
        kind: 'bot',
        botDifficulty: difficulty,
        name: `Bot (${BOT_LABELS[difficulty]})`,
        color: chosenColor,
        ready: true,
        connected: true,
        isHost: false
      };
    }
  }

  buildMatchStartConfig(): { ok: true; setups: MatchSlotSetup[] } | { ok: false; error: string } {
    const lobby = this.buildLobbyState();
    const leftCount = lobby.players.filter((p) => p.team === 'teamLeft').length;
    const rightCount = lobby.players.filter((p) => p.team === 'teamRight').length;
    if (lobby.players.length < 2 || leftCount === 0 || rightCount === 0) {
      return {
        ok: false,
        error: 'Beide Teams benötigen mindestens 1 besetzten Slot (mind. 2 Slots gesamt).'
      };
    }
    const setups: MatchSlotSetup[] = lobby.players.map((p) => ({
      slot: p.slot,
      kind: p.kind,
      name: p.name,
      color: p.color,
      botDifficulty: p.botDifficulty
    }));
    return { ok: true, setups };
  }

  private createDefaultSlots(): Record<OwnerId, LobbyPlayerInfo | null> {
    const slots = createOwnerRecord<LobbyPlayerInfo | null>(() => null);
    slots.player = {
      slot: 'player',
      team: 'teamLeft',
      kind: 'human',
      name: 'Du',
      color: 'cyan',
      ready: true,
      connected: true,
      isHost: true
    };
    slots.opponent = {
      slot: 'opponent',
      team: 'teamRight',
      kind: 'bot',
      botDifficulty: 'medium',
      name: 'Bot (Mittel)',
      color: 'crimson',
      ready: true,
      connected: true,
      isHost: false
    };
    return slots;
  }
}
