import {
  EARTH_CONTINENT_LIST,
  TEAM_COLOR_LIST,
  type EarthContinentId
} from '../config/themes';
import type { LobbyState } from '../network/protocol';
import {
  clearStoredReconnectInfo,
  getDefaultWsUrl,
  loadStoredReconnectInfo,
  type ConnectionState,
  type StoredReconnectInfo
} from '../network/wsClient';
import type { MatchMode, OwnerId, TeamColorId, TeamId } from '../types/game';
import { renderRoomLobbyView, type RoomLobbyDomRefs } from './lobbyRoomView';

export interface LobbyCallbacks {
  onStartLocalMatch: (color: TeamColorId, continent: EarthContinentId) => void;
  onCreateOnlineRoom: (
    mode: MatchMode,
    wsUrl: string,
    playerName: string,
    preferredColor: TeamColorId,
    continent: EarthContinentId
  ) => void;
  onJoinOnlineRoom: (wsUrl: string, roomCode: string, playerName: string) => void;
  onReconnectStored: (info: StoredReconnectInfo) => void;
  onSelectOnlineColor: (color: TeamColorId) => void;
  onSelectOnlineTeam: (team: TeamId) => void;
  onSelectOnlineContinent: (continent: EarthContinentId) => void;
  onToggleReady: (ready: boolean) => void;
  onHostStartMatch: () => void;
  onLeaveLobby: () => void;
  onToast: (message: string, variant?: 'info' | 'danger') => void;
}

/**
 * Steuert das mobile-taugliche Startmenü (1vComputer, 1v1 & 2v2 Online-Multiplayer)
 * und delegiert das Rendern der synchronisierten Raum-Lobby an `lobbyRoomView.ts`.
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

  private readonly localColorGrid = document.getElementById('local-color-grid') as HTMLDivElement;
  private readonly localContinentGrid = document.getElementById('local-continent-grid') as HTMLDivElement;
  private readonly btnStartLocal = document.getElementById('btn-start-local') as HTMLButtonElement;

  private readonly btnMode1v1 = document.getElementById('btn-mode-1v1') as HTMLButtonElement;
  private readonly btnMode2v2 = document.getElementById('btn-mode-2v2') as HTMLButtonElement;
  private readonly mpNameInput = document.getElementById('mp-name-input') as HTMLInputElement;
  private readonly mpCodeInput = document.getElementById('mp-code-input') as HTMLInputElement;
  private readonly mpServerInput = document.getElementById('mp-server-input') as HTMLInputElement;
  private readonly btnCreateRoom = document.getElementById('btn-create-room') as HTMLButtonElement;
  private readonly btnJoinRoom = document.getElementById('btn-join-room') as HTMLButtonElement;

  private readonly btnCopyCode = document.getElementById('btn-copy-code') as HTMLButtonElement;
  private readonly btnCopyLink = document.getElementById('btn-copy-link') as HTMLButtonElement;
  private readonly btnLeaveLobby = document.getElementById('btn-lobby-leave') as HTMLButtonElement;
  private readonly roomDom: RoomLobbyDomRefs;

  private localColor: TeamColorId = 'cyan';
  private localContinent: EarthContinentId = 'europa';
  private onlineMode: MatchMode = '1v1';
  private isBusy = false;
  private currentLobby: LobbyState | null = null;
  private selfSlot: OwnerId | null = null;
  private storedReconnect: StoredReconnectInfo | null = null;

  constructor(callbacks: LobbyCallbacks) {
    this.callbacks = callbacks;
    this.roomDom = {
      modeBadge: document.getElementById('lobby-mode-badge') as HTMLSpanElement,
      roomCodeValue: document.getElementById('lobby-room-code') as HTMLSpanElement,
      statusBanner: document.getElementById('lobby-status-banner') as HTMLDivElement,
      playersGrid: document.getElementById('lobby-players-grid') as HTMLDivElement,
      onlineColorGrid: document.getElementById('lobby-color-grid') as HTMLDivElement,
      onlineContinentGrid: document.getElementById('lobby-continent-grid') as HTMLDivElement,
      continentHint: document.getElementById('lobby-continent-hint') as HTMLSpanElement,
      btnReady: document.getElementById('btn-lobby-ready') as HTMLButtonElement,
      btnHostStart: document.getElementById('btn-lobby-start') as HTMLButtonElement
    };

    const defaultWsUrl = getDefaultWsUrl();
    this.mpServerInput.value = defaultWsUrl;
    this.mpServerInput.placeholder = defaultWsUrl;

    const urlRoom = new URLSearchParams(window.location.search).get('room');
    if (urlRoom) this.mpCodeInput.value = urlRoom.trim().toUpperCase().slice(0, 6);

    const versionEl = document.getElementById('lobby-app-version');
    if (versionEl) versionEl.textContent = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '2.0';

    this.bindEvents();
    this.renderLocalPickers();
    this.syncOnlineModeButtons();
    this.refreshReconnectBanner();
  }

  showMainMenu(): void {
    this.currentLobby = null;
    this.selfSlot = null;
    this.clearError();
    this.menuView.classList.remove('hidden');
    this.roomView.classList.add('hidden');
    this.overlay.classList.remove('hidden');
    this.refreshReconnectBanner();
  }

  showRoomLobby(slot: OwnerId, lobby: LobbyState): void {
    this.selfSlot = slot;
    this.currentLobby = lobby;
    this.clearError();
    this.menuView.classList.add('hidden');
    this.roomView.classList.remove('hidden');
    this.overlay.classList.remove('hidden');
    this.renderRoom();
  }

  updateLobby(lobby: LobbyState): void {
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
    this.syncOnlineModeButtons();
  }

  private renderRoom(): void {
    if (!this.currentLobby) return;
    renderRoomLobbyView(this.roomDom, this.currentLobby, this.selfSlot, this.callbacks);
  }

  private syncOnlineModeButtons(): void {
    this.btnMode1v1.classList.toggle('selected', this.onlineMode === '1v1');
    this.btnMode2v2.classList.toggle('selected', this.onlineMode === '2v2');
    this.btnCreateRoom.textContent = this.isBusy
      ? 'Verbinde...'
      : this.onlineMode === '2v2'
        ? '2v2-Raum erstellen'
        : '1v1-Raum erstellen';
  }

  private bindEvents(): void {
    this.btnStartLocal.addEventListener('click', () => {
      this.clearError();
      this.callbacks.onStartLocalMatch(this.localColor, this.localContinent);
    });

    this.btnMode1v1.addEventListener('click', () => {
      this.onlineMode = '1v1';
      this.syncOnlineModeButtons();
    });

    this.btnMode2v2.addEventListener('click', () => {
      this.onlineMode = '2v2';
      this.syncOnlineModeButtons();
    });

    this.btnCreateRoom.addEventListener('click', () => {
      this.clearError();
      const wsUrl = this.mpServerInput.value.trim() || getDefaultWsUrl();
      const name = this.mpNameInput.value.trim() || 'Host';
      this.callbacks.onCreateOnlineRoom(
        this.onlineMode,
        wsUrl,
        name,
        this.localColor,
        this.localContinent
      );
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
      if (!this.currentLobby) return;
      void navigator.clipboard?.writeText(this.currentLobby.roomCode);
      this.callbacks.onToast(`Raum-Code ${this.currentLobby.roomCode} kopiert`, 'info');
    });

    this.btnCopyLink.addEventListener('click', () => {
      if (!this.currentLobby) return;
      const url = new URL(window.location.href);
      url.searchParams.set('room', this.currentLobby.roomCode);
      const wsVal = this.mpServerInput.value.trim();
      if (wsVal && wsVal !== getDefaultWsUrl()) url.searchParams.set('ws', wsVal);
      void navigator.clipboard?.writeText(url.toString());
      this.callbacks.onToast('Einladungslink in Zwischenablage kopiert', 'info');
    });

    this.roomDom.btnReady.addEventListener('click', () => {
      if (!this.currentLobby || !this.selfSlot) return;
      const self = this.currentLobby.players.find((p) => p.slot === this.selfSlot);
      if (self) this.callbacks.onToggleReady(!self.ready);
    });

    this.roomDom.btnHostStart.addEventListener('click', () => this.callbacks.onHostStartMatch());
    this.btnLeaveLobby.addEventListener('click', () => this.callbacks.onLeaveLobby());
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

  private renderLocalPickers(): void {
    this.localColorGrid.innerHTML = '';
    for (const preset of TEAM_COLOR_LIST) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `preset-color-btn${preset.id === this.localColor ? ' selected' : ''}`;
      btn.style.setProperty('--preset-primary', preset.primary);
      btn.style.setProperty('--preset-highlight', preset.highlight);
      btn.innerHTML = `<span class="preset-dot"></span><span>${preset.name}</span>`;
      btn.addEventListener('click', () => {
        this.localColor = preset.id;
        this.renderLocalPickers();
      });
      this.localColorGrid.appendChild(btn);
    }

    this.localContinentGrid.innerHTML = '';
    for (const cont of EARTH_CONTINENT_LIST) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `continent-btn${cont.id === this.localContinent ? ' selected' : ''}`;
      btn.style.setProperty('--c-ground', cont.swatchGround);
      btn.style.setProperty('--c-mountain', cont.swatchMountain);
      btn.innerHTML = `<span class="continent-swatch"></span><span><div class="continent-name">${cont.name}</div><div class="continent-sub">${cont.subtitle}</div></span>`;
      btn.addEventListener('click', () => {
        this.localContinent = cont.id;
        this.renderLocalPickers();
      });
      this.localContinentGrid.appendChild(btn);
    }
  }
}
