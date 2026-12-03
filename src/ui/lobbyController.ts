import {
  DEFAULT_EARTH_CONTINENT,
  getMaxSlotsForContinent,
  TEAM_COLOR_LIST,
  type EarthContinentId
} from '../config/themes';
import type { LobbyPlayerInfo, LobbyState } from '../network/protocol';
import {
  clearStoredReconnectInfo,
  getDefaultWsUrl,
  loadStoredReconnectInfo,
  type ConnectionState,
  type StoredReconnectInfo
} from '../network/wsClient';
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
  TeamColorId,
  TeamId
} from '../types/game';
import { renderRoomLobbyView, type RoomLobbyDomRefs } from './lobbyRoomView';

export interface LobbyCallbacks {
  onStartLocalMatch: (slots: MatchSlotSetup[], continent: EarthContinentId) => void;
  onCreateOnlineRoom: (
    wsUrl: string,
    playerName: string,
    preferredColor: TeamColorId,
    continent: EarthContinentId
  ) => void;
  onJoinOnlineRoom: (wsUrl: string, roomCode: string, playerName: string) => void;
  onReconnectStored: (info: StoredReconnectInfo) => void;
  onSelectOnlineColor: (color: TeamColorId) => void;
  onSelectOnlineTeam: (team: TeamId) => void;
  onSelectOnlineSlot: (slot: OwnerId) => void;
  onConfigureOnlineSlot: (
    slot: OwnerId,
    kind: SlotKind,
    botDifficulty?: BotDifficulty,
    color?: TeamColorId
  ) => void;
  onSelectOnlineContinent: (continent: EarthContinentId) => void;
  onToggleReady: (ready: boolean) => void;
  onHostStartMatch: () => void;
  onLeaveLobby: () => void;
  onToast: (message: string, variant?: 'info' | 'danger') => void;
}

const BOT_LABELS: Record<BotDifficulty, string> = {
  easy: 'Leicht',
  medium: 'Mittel',
  hard: 'Schwer'
};

/**
 * Steuert das Startmenü sowie die dynamische 2-/4-/6-Slot-Lobby (lokal & online):
 * - Slot-Limit richtet sich automatisch nach dem gewählten Erdkontinent
 *   (Groß 300×300: 6 Slots / 3v3 · Mittel 250×200: 4 Slots / 2v2 · Klein 200×150: 2 Slots / 1v1).
 * - Exklusive 6-Farben-Wahl inkl. Smaragd-Grün & Polar-Weiß.
 */
export class LobbyController {
  private readonly callbacks: LobbyCallbacks;

  private readonly overlay = document.getElementById('lobby-overlay') as HTMLElement;
  private readonly menuView = document.getElementById('menu-view') as HTMLElement;
  private readonly roomView = document.getElementById('room-lobby-view') as HTMLElement;
  private readonly errorBox = document.getElementById('lobby-error-box') as HTMLDivElement;

  private readonly resumeBanner = document.getElementById('reconnect-resume-banner') as HTMLDivElement;
  private readonly resumeText = document.getElementById('reconnect-resume-text') as HTMLSpanElement;
  private readonly btnResumeMatch = document.getElementById('btn-resume-match') as HTMLButtonElement;
  private readonly btnDismissResume = document.getElementById('btn-dismiss-resume') as HTMLButtonElement;

  private readonly btnOpenLocalLobby = document.getElementById('btn-start-local') as HTMLButtonElement;
  private readonly mpNameInput = document.getElementById('mp-name-input') as HTMLInputElement;
  private readonly mpCodeInput = document.getElementById('mp-code-input') as HTMLInputElement;
  private readonly mpServerInput = document.getElementById('mp-server-input') as HTMLInputElement;
  private readonly btnCreateRoom = document.getElementById('btn-create-room') as HTMLButtonElement;
  private readonly btnJoinRoom = document.getElementById('btn-join-room') as HTMLButtonElement;

  private readonly btnCopyCode = document.getElementById('btn-copy-code') as HTMLButtonElement;
  private readonly btnCopyLink = document.getElementById('btn-copy-link') as HTMLButtonElement;
  private readonly roomDom: RoomLobbyDomRefs;

  private isLocalLobby = false;
  private isBusy = false;
  private localContinent: EarthContinentId = DEFAULT_EARTH_CONTINENT;
  private localSlots: Record<OwnerId, LobbyPlayerInfo | null> = this.createDefaultLocalSlots();
  private currentLobby: LobbyState | null = null;
  private selfSlot: OwnerId | null = null;
  private storedReconnect: StoredReconnectInfo | null = null;

  constructor(callbacks: LobbyCallbacks) {
    this.callbacks = callbacks;
    this.roomDom = {
      modeBadge: document.getElementById('lobby-mode-badge') as HTMLSpanElement,
      roomCodeBox: document.getElementById('lobby-room-code-box') as HTMLDivElement,
      roomCodeLabel: document.getElementById('lobby-room-code-label') as HTMLSpanElement,
      roomCodeValue: document.getElementById('lobby-room-code') as HTMLSpanElement,
      copyActions: document.getElementById('lobby-copy-actions') as HTMLDivElement,
      statusBanner: document.getElementById('lobby-status-banner') as HTMLDivElement,
      playersGrid: document.getElementById('lobby-players-grid') as HTMLDivElement,
      onlineColorGrid: document.getElementById('lobby-color-grid') as HTMLDivElement,
      onlineContinentGrid: document.getElementById('lobby-continent-grid') as HTMLDivElement,
      continentHint: document.getElementById('lobby-continent-hint') as HTMLSpanElement,
      btnLeave: document.getElementById('btn-lobby-leave') as HTMLButtonElement,
      btnReady: document.getElementById('btn-lobby-ready') as HTMLButtonElement,
      btnHostStart: document.getElementById('btn-lobby-start') as HTMLButtonElement
    };

    const defaultWsUrl = getDefaultWsUrl();
    this.mpServerInput.value = defaultWsUrl;
    this.mpServerInput.placeholder = defaultWsUrl;

    const urlRoom = new URLSearchParams(window.location.search).get('room');
    if (urlRoom) this.mpCodeInput.value = urlRoom.trim().toUpperCase().slice(0, 6);

    const versionEl = document.getElementById('lobby-app-version');
    if (versionEl) versionEl.textContent = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '3.2';

    this.bindEvents();
    this.refreshReconnectBanner();
  }

  private createDefaultLocalSlots(): Record<OwnerId, LobbyPlayerInfo | null> {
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

  private buildLocalLobbyState(): LobbyState {
    const allowed = getAllowedSlotsForContinent(this.localContinent);
    const players = allowed
      .map((s) => this.localSlots[s])
      .filter((p): p is LobbyPlayerInfo => p !== null);
    return {
      roomCode: 'LOCAL',
      mode: deriveMatchModeFromSlots(players.map((p) => p.slot)),
      continent: this.localContinent,
      maxSlots: getMaxSlotsForContinent(this.localContinent),
      status: 'waiting',
      countdownSec: null,
      players
    };
  }

  private pruneLocalSlotsForContinent(continent: EarthContinentId): void {
    const allowed = getAllowedSlotsForContinent(continent);
    for (const slot of ALL_OWNERS) {
      if (!allowed.includes(slot)) {
        this.localSlots[slot] = null;
      }
    }
  }

  showMainMenu(): void {
    this.isLocalLobby = false;
    this.currentLobby = null;
    this.selfSlot = null;
    this.clearError();
    this.menuView.classList.remove('hidden');
    this.roomView.classList.add('hidden');
    this.overlay.classList.remove('hidden');
    this.refreshReconnectBanner();
  }

  showLocalLobby(): void {
    this.isLocalLobby = true;
    this.selfSlot = 'player';
    this.pruneLocalSlotsForContinent(this.localContinent);
    this.currentLobby = this.buildLocalLobbyState();
    this.clearError();
    this.menuView.classList.add('hidden');
    this.roomView.classList.remove('hidden');
    this.overlay.classList.remove('hidden');
    this.renderRoom();
  }

  showRoomLobby(slot: OwnerId, lobby: LobbyState): void {
    this.isLocalLobby = false;
    this.selfSlot = slot;
    this.currentLobby = lobby;
    this.clearError();
    this.menuView.classList.add('hidden');
    this.roomView.classList.remove('hidden');
    this.overlay.classList.remove('hidden');
    this.renderRoom();
  }

  updateLobby(lobby: LobbyState): void {
    if (this.isLocalLobby) return;
    this.currentLobby = lobby;
    if (!this.roomView.classList.contains('hidden')) this.renderRoom();
  }

  hide(): void { this.overlay.classList.add('hidden'); }
  isVisible(): boolean { return !this.overlay.classList.contains('hidden'); }

  showError(message: string): void {
    this.errorBox.textContent = message;
    this.errorBox.classList.remove('hidden');
  }

  clearError(): void {
    this.errorBox.textContent = '';
    this.errorBox.classList.add('hidden');
  }

  setConnectionBusy(state: ConnectionState): void {
    this.isBusy = state === 'connecting';
    this.btnCreateRoom.disabled = this.isBusy;
    this.btnJoinRoom.disabled = this.isBusy;
    this.btnCreateRoom.textContent = this.isBusy ? 'Verbinde...' : 'Online-Raum erstellen';
  }

  private renderRoom(): void {
    if (!this.currentLobby) return;
    renderRoomLobbyView(this.roomDom, this.currentLobby, this.selfSlot, this.isLocalLobby, {
      onSelectColor: (color) => {
        if (this.isLocalLobby) {
          const allowed = getAllowedSlotsForContinent(this.localContinent);
          const taken = allowed.some((s) => s !== 'player' && this.localSlots[s]?.color === color);
          if (taken) return;
          if (this.localSlots.player) this.localSlots.player.color = color;
          this.currentLobby = this.buildLocalLobbyState();
          this.renderRoom();
        } else {
          this.callbacks.onSelectOnlineColor(color);
        }
      },
      onSelectTeam: (team) => {
        if (!this.isLocalLobby) this.callbacks.onSelectOnlineTeam(team);
      },
      onSelectSlot: (slot) => {
        if (!this.isLocalLobby) this.callbacks.onSelectOnlineSlot(slot);
      },
      onConfigureSlot: (slot, kind, botDifficulty, color) => {
        if (this.isLocalLobby) {
          this.configureLocalSlot(slot, kind, botDifficulty ?? 'medium', color);
        } else {
          this.callbacks.onConfigureOnlineSlot(slot, kind, botDifficulty, color);
        }
      },
      onSelectContinent: (continent) => {
        if (this.isLocalLobby) {
          this.localContinent = continent;
          this.pruneLocalSlotsForContinent(continent);
          this.currentLobby = this.buildLocalLobbyState();
          this.renderRoom();
        } else {
          this.callbacks.onSelectOnlineContinent(continent);
        }
      }
    });
  }

  private configureLocalSlot(
    slot: OwnerId,
    kind: SlotKind,
    difficulty: BotDifficulty,
    preferredColor?: TeamColorId
  ): void {
    if (slot === 'player') return;
    const allowed = getAllowedSlotsForContinent(this.localContinent);
    if (!allowed.includes(slot)) return;

    if (kind === 'empty') {
      this.localSlots[slot] = null;
    } else if (kind === 'bot') {
      const taken = new Set<TeamColorId>();
      for (const s of allowed) {
        if (s !== slot && this.localSlots[s]) taken.add(this.localSlots[s]!.color);
      }
      const existing = this.localSlots[slot];
      const chosenColor =
        preferredColor && !taken.has(preferredColor)
          ? preferredColor
          : existing && !taken.has(existing.color)
            ? existing.color
            : TEAM_COLOR_LIST.find((c) => !taken.has(c.id))?.id ?? 'crimson';

      this.localSlots[slot] = {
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
    this.currentLobby = this.buildLocalLobbyState();
    this.renderRoom();
  }

  private startLocalConfiguredMatch(): void {
    const lobby = this.buildLocalLobbyState();
    const leftCount = lobby.players.filter((p) => p.team === 'teamLeft').length;
    const rightCount = lobby.players.filter((p) => p.team === 'teamRight').length;
    if (lobby.players.length < 2 || leftCount === 0 || rightCount === 0) {
      this.showError('Beide Teams benötigen mindestens 1 besetzten Slot (mind. 2 Slots gesamt).');
      return;
    }
    const setups: MatchSlotSetup[] = lobby.players.map((p) => ({
      slot: p.slot,
      kind: p.kind,
      name: p.name,
      color: p.color,
      botDifficulty: p.botDifficulty
    }));
    this.callbacks.onStartLocalMatch(setups, this.localContinent);
  }

  private bindEvents(): void {
    this.btnOpenLocalLobby.addEventListener('click', () => {
      this.clearError();
      this.showLocalLobby();
    });

    this.btnCreateRoom.addEventListener('click', () => {
      this.clearError();
      const wsUrl = this.mpServerInput.value.trim() || getDefaultWsUrl();
      const name = this.mpNameInput.value.trim() || 'Host';
      const preferredColor = this.localSlots.player?.color ?? 'cyan';
      this.callbacks.onCreateOnlineRoom(wsUrl, name, preferredColor, this.localContinent);
    });

    this.btnJoinRoom.addEventListener('click', () => {
      this.clearError();
      const code = this.mpCodeInput.value.trim().toUpperCase();
      if (code.length < 4) {
        this.showError('Bitte einen gültigen Raum-Code eingeben (z. B. A7K9M).');
        return;
      }
      const wsUrl = this.mpServerInput.value.trim() || getDefaultWsUrl();
      const name = this.mpNameInput.value.trim() || 'Gast';
      this.callbacks.onJoinOnlineRoom(wsUrl, code, name);
    });

    this.mpCodeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.btnJoinRoom.click();
    });

    this.btnResumeMatch.addEventListener('click', () => {
      if (!this.storedReconnect) return;
      this.clearError();
      this.callbacks.onReconnectStored(this.storedReconnect);
    });

    this.btnDismissResume.addEventListener('click', () => {
      clearStoredReconnectInfo();
      this.refreshReconnectBanner();
    });

    this.btnCopyCode.addEventListener('click', () => {
      if (!this.currentLobby || this.isLocalLobby) return;
      void navigator.clipboard?.writeText(this.currentLobby.roomCode);
      this.callbacks.onToast(`Raum-Code ${this.currentLobby.roomCode} kopiert`, 'info');
    });

    this.btnCopyLink.addEventListener('click', () => {
      if (!this.currentLobby || this.isLocalLobby) return;
      const url = new URL(window.location.href);
      url.searchParams.set('room', this.currentLobby.roomCode);
      const wsVal = this.mpServerInput.value.trim();
      if (wsVal && wsVal !== getDefaultWsUrl()) url.searchParams.set('ws', wsVal);
      void navigator.clipboard?.writeText(url.toString());
      this.callbacks.onToast('Einladungslink in Zwischenablage kopiert', 'info');
    });

    this.roomDom.btnReady.addEventListener('click', () => {
      if (this.isLocalLobby || !this.currentLobby || !this.selfSlot) return;
      const self = this.currentLobby.players.find((p) => p.slot === this.selfSlot);
      if (self) this.callbacks.onToggleReady(!self.ready);
    });

    this.roomDom.btnHostStart.addEventListener('click', () => {
      if (this.isLocalLobby) this.startLocalConfiguredMatch();
      else this.callbacks.onHostStartMatch();
    });

    this.roomDom.btnLeave.addEventListener('click', () => {
      if (this.isLocalLobby) this.showMainMenu();
      else this.callbacks.onLeaveLobby();
    });
  }

  private refreshReconnectBanner(): void {
    this.storedReconnect = loadStoredReconnectInfo();
    if (!this.storedReconnect) {
      this.resumeBanner.classList.add('hidden');
      return;
    }
    this.resumeText.textContent = `Aktive Online-Sitzung gefunden (Raum ${this.storedReconnect.roomCode}) – innerhalb der 30s-Kulanzzeit wieder beitreten.`;
    this.resumeBanner.classList.remove('hidden');
  }
}
