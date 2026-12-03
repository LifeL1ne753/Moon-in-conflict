import {
  EARTH_CONTINENT_LIST,
  TEAM_COLOR_LIST,
  TEAM_COLOR_PRESETS,
  type EarthContinentId
} from '../config/themes';
import type { LobbyState } from '../network/protocol';
import { getSlotCornerLabel, TEAM_SLOTS_2V2 } from '../simulation/teams';
import type { OwnerId, TeamColorId, TeamId } from '../types/game';

export interface RoomLobbyDomRefs {
  modeBadge: HTMLSpanElement;
  roomCodeValue: HTMLSpanElement;
  statusBanner: HTMLDivElement;
  playersGrid: HTMLDivElement;
  onlineColorGrid: HTMLDivElement;
  onlineContinentGrid: HTMLDivElement;
  continentHint: HTMLSpanElement;
  btnReady: HTMLButtonElement;
  btnHostStart: HTMLButtonElement;
}

export interface RoomLobbyRenderCallbacks {
  onSelectOnlineColor: (color: TeamColorId) => void;
  onSelectOnlineTeam: (team: TeamId) => void;
  onSelectOnlineContinent: (continent: EarthContinentId) => void;
}

/**
 * Rendert die synchronisierte 1v1- oder 2v2-Raum-Lobby (Team Links vs. Team Rechts,
 * exklusive 4-Farben-Wahl, Erdkontinent & Ready-Status).
 */
export function renderRoomLobbyView(
  dom: RoomLobbyDomRefs,
  lobby: LobbyState,
  selfSlot: OwnerId | null,
  callbacks: RoomLobbyRenderCallbacks
): void {
  const is2v2 = lobby.mode === '2v2';
  const required = is2v2 ? 4 : 2;
  dom.roomCodeValue.textContent = lobby.roomCode;
  dom.modeBadge.textContent = is2v2 ? '2v2' : '1v1';

  const self = selfSlot ? lobby.players.find((p) => p.slot === selfSlot) ?? null : null;
  const isHost = Boolean(self?.isHost);
  const connectedCount = lobby.players.filter((p) => p.connected).length;
  const allConnected = connectedCount === required;
  const allReady = allConnected && lobby.players.every((p) => p.ready);

  dom.statusBanner.classList.toggle('countdown', lobby.status === 'countdown');
  if (lobby.status === 'countdown' && lobby.countdownSec !== null) {
    dom.statusBanner.textContent = `Alle ${required} Spieler bereit – Match-Start in ${lobby.countdownSec} s...`;
  } else if (!allConnected) {
    dom.statusBanner.textContent = is2v2
      ? `${connectedCount}/4 Spieler im Raum – wählt euer Team (max. 2 pro Seite) & teilt den Raum-Code.`
      : 'Warte auf zweiten Spieler... Teile den Raum-Code oder Einladungslink.';
  } else if (!allReady) {
    dom.statusBanner.textContent = is2v2
      ? '4/4 Spieler im Raum – prüft Teams & exklusive Farben und klickt auf "Bereit".'
      : 'Beide Spieler im Raum – wählt eure Farbe und klickt auf "Bereit".';
  } else {
    dom.statusBanner.textContent = 'Alle bereit – Match startet!';
  }

  dom.playersGrid.innerHTML = '';
  if (is2v2) {
    dom.playersGrid.className = 'team-columns-grid';
    dom.playersGrid.appendChild(
      buildTeamColumn(lobby, 'teamLeft', 'Team Links', 'HQs: (30, 119) & (30, 30)', selfSlot, self?.team, callbacks)
    );
    dom.playersGrid.appendChild(
      buildTeamColumn(lobby, 'teamRight', 'Team Rechts', 'HQs: (169, 30) & (169, 119)', selfSlot, self?.team, callbacks)
    );
  } else {
    dom.playersGrid.className = 'players-grid';
    for (const slot of ['player', 'opponent'] as const) {
      dom.playersGrid.appendChild(buildSlotCard(lobby, slot, selfSlot));
    }
  }

  dom.onlineColorGrid.innerHTML = '';
  for (const preset of TEAM_COLOR_LIST) {
    const takenBy = lobby.players.find((p) => p.slot !== selfSlot && p.color === preset.id);
    const isMine = self?.color === preset.id;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `preset-color-btn${isMine ? ' selected' : ''}${takenBy ? ' locked' : ''}`;
    btn.disabled = Boolean(takenBy);
    btn.style.setProperty('--preset-primary', preset.primary);
    btn.style.setProperty('--preset-highlight', preset.highlight);
    btn.innerHTML = `
      <span class="preset-dot"></span>
      <span>${preset.name}</span>
      ${takenBy ? `<span class="preset-lock-tag">${escapeHtml(takenBy.name.slice(0, 10))}</span>` : ''}
    `;
    if (!takenBy && !isMine) {
      btn.addEventListener('click', () => callbacks.onSelectOnlineColor(preset.id));
    }
    dom.onlineColorGrid.appendChild(btn);
  }

  dom.continentHint.textContent = isHost
    ? 'Host-Auswahl (identische Spielbalance)'
    : 'Wird vom Sitzungshost gewählt';
  dom.onlineContinentGrid.innerHTML = '';
  for (const cont of EARTH_CONTINENT_LIST) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `continent-btn${cont.id === lobby.continent ? ' selected' : ''}`;
    btn.disabled = !isHost;
    btn.style.setProperty('--c-ground', cont.swatchGround);
    btn.style.setProperty('--c-mountain', cont.swatchMountain);
    btn.innerHTML = `<span class="continent-swatch"></span><span><div class="continent-name">${cont.name}</div><div class="continent-sub">${cont.subtitle}</div></span>`;
    if (isHost) {
      btn.addEventListener('click', () => callbacks.onSelectOnlineContinent(cont.id));
    }
    dom.onlineContinentGrid.appendChild(btn);
  }

  const selfReady = Boolean(self?.ready);
  dom.btnReady.classList.toggle('btn-ready-active', selfReady);
  dom.btnReady.textContent = selfReady ? 'Bereit ✓ (Abbrechen)' : 'Bereit melden';

  dom.btnHostStart.classList.toggle('hidden', !isHost);
  dom.btnHostStart.disabled = !allReady;
  dom.btnHostStart.textContent = lobby.status === 'countdown' ? 'Sofort starten' : 'Match starten';
}

function buildTeamColumn(
  lobby: LobbyState,
  team: TeamId,
  title: string,
  sub: string,
  selfSlot: OwnerId | null,
  selfTeam: TeamId | undefined,
  callbacks: RoomLobbyRenderCallbacks
): HTMLDivElement {
  const slots = TEAM_SLOTS_2V2[team];
  const teamPlayers = lobby.players.filter((p) => p.team === team);
  const isOwnTeam = selfTeam === team;
  const isFull = teamPlayers.length >= 2;

  const col = document.createElement('div');
  col.className = `team-column${isOwnTeam ? ' is-own-team' : ''}`;

  const header = document.createElement('div');
  header.className = 'team-column-header';
  header.innerHTML = `<div><div class="team-column-title">${title} (${teamPlayers.length}/2)</div><div class="team-column-sub">${sub}</div></div>`;

  const btnJoin = document.createElement('button');
  btnJoin.type = 'button';
  btnJoin.className = 'team-join-btn';
  btnJoin.disabled = isOwnTeam || isFull;
  btnJoin.textContent = isOwnTeam ? 'Dein Team' : isFull ? 'Voll' : 'Beitreten';
  if (!isOwnTeam && !isFull) {
    btnJoin.addEventListener('click', () => callbacks.onSelectOnlineTeam(team));
  }
  header.appendChild(btnJoin);
  col.appendChild(header);

  for (const slot of slots) col.appendChild(buildSlotCard(lobby, slot, selfSlot));
  return col;
}

function buildSlotCard(lobby: LobbyState, slot: OwnerId, selfSlot: OwnerId | null): HTMLDivElement {
  const p = lobby.players.find((item) => item.slot === slot);
  const card = document.createElement('div');
  card.className = `player-slot-card${slot === selfSlot ? ' is-self' : ''}`;
  const cornerText = getSlotCornerLabel(slot, lobby.mode);

  if (!p) {
    card.innerHTML = `
      <div class="player-slot-meta">
        <span class="preset-dot" style="--preset-primary:#334155;--preset-highlight:#475569"></span>
        <div>
          <div class="player-slot-name">Offener ${lobby.mode}-Platz</div>
          <div class="player-slot-sub">${cornerText}</div>
        </div>
      </div>
      <span class="ready-pill">Wartet...</span>
    `;
  } else {
    const col = TEAM_COLOR_PRESETS[p.color];
    const tags = [p.slot === selfSlot ? 'Du' : '', p.isHost ? 'Host' : ''].filter(Boolean);
    const suffix = tags.length > 0 ? ` (${tags.join(', ')})` : '';
    card.innerHTML = `
      <div class="player-slot-meta">
        <span class="preset-dot" style="--preset-primary:${col.primary};--preset-highlight:${col.highlight}"></span>
        <div>
          <div class="player-slot-name">${escapeHtml(p.name)}${suffix}</div>
          <div class="player-slot-sub">${cornerText} · ${col.name}</div>
        </div>
      </div>
      <span class="ready-pill${p.ready ? ' ready' : ''}">${p.ready ? 'Bereit ✓' : 'Nicht bereit'}</span>
    `;
  }
  return card;
}

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}
