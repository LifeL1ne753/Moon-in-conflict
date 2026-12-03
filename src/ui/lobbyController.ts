import {
  EARTH_CONTINENT_LIST,
  TEAM_COLOR_LIST,
  TEAM_COLOR_PRESETS,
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
import type { OwnerId, TeamColorId } from '../types/game';

export interface LobbyCallbacks {
  onStartLocalMatch: (color: TeamColorId, continent: EarthContinentId) => void;
  onCreateOnlineRoom: (
    wsUrl: string,
    playerName: string,
    preferredColor: TeamColorId,
    continent: EarthContinentId
  ) => void;
  onJoinOnlineRoom: (wsUrl: string, roomCode: string, playerName: string) => void;
  onReconnectStored: (info: StoredReconnectInfo) => void;
  onSelectOnlineColor: (color: TeamColorId) => void;
  onSelectOnlineContinent: (continent: EarthContinentId) => void;
  onToggleReady: (ready: boolean) => void;
  onHostStartMatch: () => void;
  onLeaveLobby: () => void;
  onToast: (message: string, variant?: 'info' | 'danger') => void;
}

/**
 * Steuert das mobile-taugliche Startmenü (1vComputer Lokal & 1v1 Online-Multiplayer)
 * sowie die synchronisierte 1v1-Lobby (exklusive 4-Farben-Wahl, Erdkontinent, Ready-Check).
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

  private readonly mpNameInput = document.getElementById('mp-name-input') as HTMLInputElement;
  private readonly mpCodeInput = document.getElementById('mp-code-input') as HTMLInputElement;
  private readonly mpServerInput = document.getElementById('mp-server-input') as HTMLInputElement;
  private readonly btnCreateRoom = document.getElementById('btn-create-room') as HTMLButtonElement;
  private readonly btnJoinRoom = document.getElementById('btn-join-room') as HTMLButtonElement;

  private readonly roomCodeValue = document.getElementById('lobby-room-code') as HTMLSpanElement;
  private readonly btnCopyCode = document.getElementById('btn-copy-code') as HTMLButtonElement;
  private readonly btnCopyLink = document.getElementById('btn-copy-link') as HTMLButtonElement;
  private readonly statusBanner = document.getElementById('lobby-status-banner') as HTMLDivElement;
  private readonly playersGrid = document.getElementById('lobby-players-grid') as HTMLDivElement;
  private readonly onlineColorGrid = document.getElementById('lobby-color-grid') as HTMLDivElement;
  private readonly onlineContinentGrid = document.getElementById('lobby-continent-grid') as HTMLDivElement;
  private readonly continentHint = document.getElementById('lobby-continent-hint') as HTMLSpanElement;
  private readonly btnReady = document.getElementById('btn-lobby-ready') as HTMLButtonElement;
  private readonly btnHostStart = document.getElementById('btn-lobby-start') as HTMLButtonElement;
  private readonly btnLeaveLobby = document.getElementById('btn-lobby-leave') as HTMLButtonElement;

  private localColor: TeamColorId = 'cyan';
  private localContinent: EarthContinentId = 'europa';
  private currentLobby: LobbyState | null = null;
  private selfSlot: OwnerId | null = null;
  private storedReconnect: StoredReconnectInfo | null = null;

  constructor(callbacks: LobbyCallbacks) {
    this.callbacks = callbacks;
    const defaultWsUrl = getDefaultWsUrl();
    this.mpServerInput.value = defaultWsUrl;
    this.mpServerInput.placeholder = defaultWsUrl;

    // Einladungslink ?room=XXXXX automatisch übernehmen
    const urlRoom = new URLSearchParams(window.location.search).get('room');
    if (urlRoom) this.mpCodeInput.value = urlRoom.trim().toUpperCase().slice(0, 6);

    this.bindEvents();
    this.renderLocalPickers();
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
    this.renderRoomLobby();
  }

  updateLobby(lobby: LobbyState): void {
    this.currentLobby = lobby;
    if (!this.roomView.classList.contains('hidden')) {
      this.renderRoomLobby();
    }
  }

  hide(): void {
    this.overlay.classList.add('hidden');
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
    const busy = state === 'connecting';
    this.btnCreateRoom.disabled = busy;
    this.btnJoinRoom.disabled = busy;
    this.btnCreateRoom.textContent = busy ? 'Verbinde...' : '1v1-Raum erstellen';
  }

  private bindEvents(): void {
    this.btnStartLocal.addEventListener('click', () => {
      this.clearError();
      this.callbacks.onStartLocalMatch(this.localColor, this.localContinent);
    });

    this.btnCreateRoom.addEventListener('click', () => {
      this.clearError();
      const wsUrl = this.mpServerInput.value.trim() || getDefaultWsUrl();
      const name = this.mpNameInput.value.trim() || 'Host';
      this.callbacks.onCreateOnlineRoom(wsUrl, name, this.localColor, this.localContinent);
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
      if (wsVal && wsVal !== getDefaultWsUrl()) {
        url.searchParams.set('ws', wsVal);
      }
      void navigator.clipboard?.writeText(url.toString());
      this.callbacks.onToast('Einladungslink in Zwischenablage kopiert', 'info');
    });

    this.btnReady.addEventListener('click', () => {
      const self = this.getSelfPlayer();
      if (!self) return;
      this.callbacks.onToggleReady(!self.ready);
    });

    this.btnHostStart.addEventListener('click', () => {
      this.callbacks.onHostStartMatch();
    });

    this.btnLeaveLobby.addEventListener('click', () => {
      this.callbacks.onLeaveLobby();
    });
  }

  private refreshReconnectBanner(): void {
    this.storedReconnect = loadStoredReconnectInfo();
    if (!this.storedReconnect) {
      this.resumeBanner.classList.add('hidden');
      return;
    }
    this.resumeText.textContent = `Aktive 1v1-Sitzung gefunden (Raum ${this.storedReconnect.roomCode}) – innerhalb der 30s-Kulanzzeit wieder beitreten.`;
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
      btn.innerHTML = `
        <span class="continent-swatch"></span>
        <span>
          <div class="continent-name">${cont.name}</div>
          <div class="continent-sub">${cont.subtitle}</div>
        </span>
      `;
      btn.addEventListener('click', () => {
        this.localContinent = cont.id;
        this.renderLocalPickers();
      });
      this.localContinentGrid.appendChild(btn);
    }
  }

  private renderRoomLobby(): void {
    const lobby = this.currentLobby;
    if (!lobby) return;

    this.roomCodeValue.textContent = lobby.roomCode;

    const self = this.getSelfPlayer();
    const other = lobby.players.find((p) => p.slot !== this.selfSlot) ?? null;
    const isHost = Boolean(self?.isHost);
    const bothConnected = lobby.players.length === 2 && lobby.players.every((p) => p.connected);
    const bothReady = bothConnected && lobby.players.every((p) => p.ready);

    // Status-Banner
    this.statusBanner.classList.toggle('countdown', lobby.status === 'countdown');
    if (lobby.status === 'countdown' && lobby.countdownSec !== null) {
      this.statusBanner.textContent = `Beide Spieler bereit – Synchronisierter Match-Start in ${lobby.countdownSec} s...`;
    } else if (!bothConnected) {
      this.statusBanner.textContent =
        'Warte auf zweiten Spieler... Teile den Raum-Code oder Einladungslink.';
    } else if (!bothReady) {
      this.statusBanner.textContent =
        'Beide Spieler im Raum – wählt eure Farbe und klickt auf "Bereit".';
    } else {
      this.statusBanner.textContent = 'Beide bereit – Match startet!';
    }

    // Spieler-Slots
    this.playersGrid.innerHTML = '';
    for (const slot of ['player', 'opponent'] as const) {
      const p = lobby.players.find((item) => item.slot === slot);
      const card = document.createElement('div');
      card.className = `player-slot-card${slot === this.selfSlot ? ' is-self' : ''}`;
      const cornerText = slot === 'player' ? 'Start: Südwest (Host)' : 'Start: Nordost (Gast)';

      if (!p) {
        card.innerHTML = `
          <div class="player-slot-meta">
            <span class="preset-dot" style="--preset-primary:#334155;--preset-highlight:#475569"></span>
            <div>
              <div class="player-slot-name">Offener 1v1-Platz</div>
              <div class="player-slot-sub">${cornerText}</div>
            </div>
          </div>
          <span class="ready-pill">Wartet...</span>
        `;
      } else {
        const col = TEAM_COLOR_PRESETS[p.color];
        const youTag = p.slot === this.selfSlot ? ' (Du)' : '';
        card.innerHTML = `
          <div class="player-slot-meta">
            <span class="preset-dot" style="--preset-primary:${col.primary};--preset-highlight:${col.highlight}"></span>
            <div>
              <div class="player-slot-name">${escapeHtml(p.name)}${youTag}</div>
              <div class="player-slot-sub">${cornerText} · ${col.name}</div>
            </div>
          </div>
          <span class="ready-pill${p.ready ? ' ready' : ''}">${p.ready ? 'Bereit ✓' : 'Nicht bereit'}</span>
        `;
      }
      this.playersGrid.appendChild(card);
    }

    // Exklusive 4-Farben-Wahl
    this.onlineColorGrid.innerHTML = '';
    for (const preset of TEAM_COLOR_LIST) {
      const takenByOther = other?.color === preset.id;
      const isMine = self?.color === preset.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `preset-color-btn${isMine ? ' selected' : ''}${takenByOther ? ' locked' : ''}`;
      btn.disabled = takenByOther;
      btn.style.setProperty('--preset-primary', preset.primary);
      btn.style.setProperty('--preset-highlight', preset.highlight);
      btn.innerHTML = `
        <span class="preset-dot"></span>
        <span>${preset.name}</span>
        ${takenByOther ? '<span class="preset-lock-tag">Vergeben</span>' : ''}
      `;
      if (!takenByOther && !isMine) {
        btn.addEventListener('click', () => this.callbacks.onSelectOnlineColor(preset.id));
      }
      this.onlineColorGrid.appendChild(btn);
    }

    // Erdkontinent-Auswahl (Host editierbar, Gast nur Ansicht)
    this.continentHint.textContent = isHost
      ? 'Host-Auswahl (identische Spielbalance)'
      : 'Wird vom Sitzungshost gewählt';
    this.onlineContinentGrid.innerHTML = '';
    for (const cont of EARTH_CONTINENT_LIST) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `continent-btn${cont.id === lobby.continent ? ' selected' : ''}`;
      btn.disabled = !isHost;
      btn.style.setProperty('--c-ground', cont.swatchGround);
      btn.style.setProperty('--c-mountain', cont.swatchMountain);
      btn.innerHTML = `
        <span class="continent-swatch"></span>
        <span>
          <div class="continent-name">${cont.name}</div>
          <div class="continent-sub">${cont.subtitle}</div>
        </span>
      `;
      if (isHost) {
        btn.addEventListener('click', () => this.callbacks.onSelectOnlineContinent(cont.id));
      }
      this.onlineContinentGrid.appendChild(btn);
    }

    // Ready & Start Buttons
    const selfReady = Boolean(self?.ready);
    this.btnReady.classList.toggle('btn-ready-active', selfReady);
    this.btnReady.textContent = selfReady ? 'Bereit ✓ (Klick zum Abbrechen)' : 'Bereit melden';

    this.btnHostStart.classList.toggle('hidden', !isHost);
    this.btnHostStart.disabled = !bothReady;
    this.btnHostStart.textContent =
      lobby.status === 'countdown' ? 'Sofort starten' : 'Match starten';
  }

  private getSelfPlayer() {
    if (!this.currentLobby || !this.selfSlot) return null;
    return this.currentLobby.players.find((p) => p.slot === this.selfSlot) ?? null;
  }
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
