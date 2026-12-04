import type { EarthContinentId } from '../config/themes';
import type { LobbyState, ServerCapacityStatus } from '../network/protocol';
import type { ServerStatusConnection } from '../network/serverStatusClient';
import {
  clearStoredReconnectInfo,
  getDefaultWsUrl,
  loadStoredReconnectInfo,
  type ConnectionState,
  type StoredReconnectInfo
} from '../network/wsClient';
import type {
  BotDifficulty,
  MatchSlotSetup,
  OwnerId,
  SlotKind,
  TeamColorId,
  TeamId
} from '../types/game';
import { LocalLobbyStateManager } from './localLobbyState';
import { LeaderboardView } from './leaderboardView';
import { renderRoomLobbyView, type RoomLobbyDomRefs } from './lobbyRoomView';
import { ServerCapacityView } from './serverCapacityView';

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
  onServerUrlChange?: (wsUrl: string) => void;
  onMainMenuVisibilityChange?: (visible: boolean, wsUrl: string) => void;
  onToast: (message: string, variant?: 'info' | 'danger') => void;
}

/**
 * Steuert das Startmenü (inkl. Live-Server-Kapazität) sowie die dynamische 2-/4-/6-Slot-Lobby
 * (lokal & online):
 * - Slot-Limit richtet sich automatisch nach dem gewählten Erdkontinent
 *   (Groß 300×300: 6 Slots / 3v3 · Mittel 250×200: 4 Slots / 2v2 · Klein 200×150: 2 Slots / 1v1).
 * - Exklusive 6-Farben-Wahl inkl. Smaragd-Grün & Polar-Weiß.
 */
export class LobbyController {
  private readonly callbacks: LobbyCallbacks;
  private readonly localLobby = new LocalLobbyStateManager();
  private readonly capacityView: ServerCapacityView;
  private readonly leaderboardView: LeaderboardView;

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
  private currentLobby: LobbyState | null = null;
  private selfSlot: OwnerId | null = null;
  private storedReconnect: StoredReconnectInfo | null = null;
  private serverInputDebounceTimer: number | null = null;

  constructor(callbacks: LobbyCallbacks) {
    this.callbacks = callbacks;
    this.capacityView = new ServerCapacityView({
      pill: document.getElementById('mp-server-capacity') as HTMLDivElement,
      text: document.getElementById('mp-server-capacity-text') as HTMLSpanElement,
      limitHint: document.getElementById('mp-capacity-limit-hint') as HTMLParagraphElement,
      btnCreateRoom: this.btnCreateRoom,
      btnJoinRoom: this.btnJoinRoom
    });
    this.leaderboardView = new LeaderboardView({
      list: document.getElementById('leaderboard-list') as HTMLOListElement,
      status: document.getElementById('leaderboard-status') as HTMLSpanElement
    });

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
    if (versionEl) versionEl.textContent = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '3.5';

    this.bindEvents();
    this.refreshReconnectBanner();
  }

  getServerUrl(): string {
    return this.mpServerInput.value.trim() || getDefaultWsUrl();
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
    const wsUrl = this.getServerUrl();
    this.callbacks.onMainMenuVisibilityChange?.(true, wsUrl);
    void this.leaderboardView.refreshFromRest(wsUrl);
  }

  showLocalLobby(): void {
    this.isLocalLobby = true;
    this.selfSlot = 'player';
    this.localLobby.pruneSlotsForContinent(this.localLobby.continent);
    this.currentLobby = this.localLobby.buildLobbyState();
    this.clearError();
    this.menuView.classList.add('hidden');
    this.roomView.classList.remove('hidden');
    this.overlay.classList.remove('hidden');
    this.callbacks.onMainMenuVisibilityChange?.(false, this.getServerUrl());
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
    this.callbacks.onMainMenuVisibilityChange?.(false, this.getServerUrl());
    this.renderRoom();
  }

  updateLobby(lobby: LobbyState): void {
    if (this.isLocalLobby) return;
    this.currentLobby = lobby;
    if (!this.roomView.classList.contains('hidden')) this.renderRoom();
  }

  hide(): void {
    this.overlay.classList.add('hidden');
    this.callbacks.onMainMenuVisibilityChange?.(false, this.getServerUrl());
  }

  isVisible(): boolean {
    return !this.overlay.classList.contains('hidden');
  }

  showError(message: string): void {
    this.errorBox.textContent = message;
    this.errorBox.classList.remove('hidden');
  }

  clearError(): void {
    this.errorBox.textContent = '';
    this.errorBox.classList.add('hidden');
  }

  setConnectionBusy(state: ConnectionState): void {
    this.capacityView.setBusy(state === 'connecting');
  }

  setServerStatus(
    status: ServerCapacityStatus | null,
    connection: ServerStatusConnection
  ): void {
    this.capacityView.setServerStatus(status, connection);
    this.leaderboardView.setFromServerStatus(status?.leaderboard, connection);
  }

  private renderRoom(): void {
    if (!this.currentLobby) return;
    renderRoomLobbyView(this.roomDom, this.currentLobby, this.selfSlot, this.isLocalLobby, {
      onSelectColor: (color) => {
        if (this.isLocalLobby) {
          if (!this.localLobby.selectPlayerColor(color)) return;
          this.currentLobby = this.localLobby.buildLobbyState();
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
          this.localLobby.configureSlot(slot, kind, botDifficulty ?? 'medium', color);
          this.currentLobby = this.localLobby.buildLobbyState();
          this.renderRoom();
        } else {
          this.callbacks.onConfigureOnlineSlot(slot, kind, botDifficulty, color);
        }
      },
      onSelectContinent: (continent) => {
        if (this.isLocalLobby) {
          this.localLobby.selectContinent(continent);
          this.currentLobby = this.localLobby.buildLobbyState();
          this.renderRoom();
        } else {
          this.callbacks.onSelectOnlineContinent(continent);
        }
      }
    });
  }

  private startLocalConfiguredMatch(): void {
    const config = this.localLobby.buildMatchStartConfig();
    if (!config.ok) {
      this.showError(config.error);
      return;
    }
    this.callbacks.onStartLocalMatch(config.setups, this.localLobby.continent);
  }

  private bindEvents(): void {
    this.btnOpenLocalLobby.addEventListener('click', () => {
      this.clearError();
      this.showLocalLobby();
    });

    this.btnCreateRoom.addEventListener('click', () => {
      if (this.capacityView.isAtCapacity()) return;
      this.clearError();
      const wsUrl = this.getServerUrl();
      const name = this.mpNameInput.value.trim() || 'Host';
      this.callbacks.onCreateOnlineRoom(
        wsUrl,
        name,
        this.localLobby.getPlayerPreferredColor(),
        this.localLobby.continent
      );
    });

    this.btnJoinRoom.addEventListener('click', () => {
      this.clearError();
      const code = this.mpCodeInput.value.trim().toUpperCase();
      if (code.length < 4) {
        this.showError('Bitte einen gültigen Raum-Code eingeben (z. B. A7K9M).');
        return;
      }
      const wsUrl = this.getServerUrl();
      const name = this.mpNameInput.value.trim() || 'Gast';
      this.callbacks.onJoinOnlineRoom(wsUrl, code, name);
    });

    this.mpCodeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.btnJoinRoom.click();
    });

    this.mpServerInput.addEventListener('change', () => {
      const wsUrl = this.getServerUrl();
      this.callbacks.onServerUrlChange?.(wsUrl);
      void this.leaderboardView.refreshFromRest(wsUrl);
    });

    this.mpServerInput.addEventListener('input', () => {
      if (this.serverInputDebounceTimer !== null) {
        window.clearTimeout(this.serverInputDebounceTimer);
      }
      this.serverInputDebounceTimer = window.setTimeout(() => {
        this.serverInputDebounceTimer = null;
        const wsUrl = this.getServerUrl();
        this.callbacks.onServerUrlChange?.(wsUrl);
        void this.leaderboardView.refreshFromRest(wsUrl);
      }, 450);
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
