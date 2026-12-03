import {
  EARTH_CONTINENT_LIST,
  getContinentInfo,
  TEAM_COLOR_LIST,
  TEAM_COLOR_PRESETS,
  type EarthContinentId
} from '../config/themes';
import type { LobbyPlayerInfo, LobbyState } from '../network/protocol';
import {
  formatMatchupLabel,
  getAllowedTeamSlotsForContinent,
  getSlotCornerLabel,
  getSlotHqCenter
} from '../simulation/teams';
import type { BotDifficulty, OwnerId, SlotKind, TeamColorId, TeamId } from '../types/game';

export interface RoomLobbyDomRefs {
  modeBadge: HTMLSpanElement;
  roomCodeBox: HTMLDivElement;
  roomCodeLabel: HTMLSpanElement;
  roomCodeValue: HTMLSpanElement;
  copyActions: HTMLDivElement;
  statusBanner: HTMLDivElement;
  playersGrid: HTMLDivElement;
  onlineColorGrid: HTMLDivElement;
  onlineContinentGrid: HTMLDivElement;
  continentHint: HTMLSpanElement;
  btnLeave: HTMLButtonElement;
  btnReady: HTMLButtonElement;
  btnHostStart: HTMLButtonElement;
}

export interface RoomLobbyRenderCallbacks {
  onSelectColor: (color: TeamColorId) => void;
  onSelectTeam: (team: TeamId) => void;
  onSelectSlot: (slot: OwnerId) => void;
  onConfigureSlot: (
    slot: OwnerId,
    kind: SlotKind,
    botDifficulty?: BotDifficulty,
    color?: TeamColorId
  ) => void;
  onSelectContinent: (continent: EarthContinentId) => void;
}

/**
 * Rendert die dynamische 2-/4-/6-Slot-Lobby (lokal wie online):
 * - 6 Slots (3v3) auf großen Karten (300×300: Asien, Afrika, Nordamerika)
 * - 4 Slots (2v2) auf mittleren Karten (250×200: Südamerika, Antarktika)
 * - 2 Slots (1v1) auf kleinen Karten (200×150: Europa, Australien / Ozeanien)
 * - 6 exklusive Teamfarben inkl. Smaragd-Grün & Polar-Weiß
 */
export function renderRoomLobbyView(
  dom: RoomLobbyDomRefs,
  lobby: LobbyState,
  selfSlot: OwnerId | null,
  isLocal: boolean,
  callbacks: RoomLobbyRenderCallbacks
): void {
  const contInfo = getContinentInfo(lobby.continent);
  const maxSlots = contInfo.maxSlots;
  const occupied = lobby.players;
  const activeSlots = occupied.map((p) => p.slot);
  const matchup = formatMatchupLabel(activeSlots);
  const leftCount = occupied.filter((p) => p.team === 'teamLeft').length;
  const rightCount = occupied.filter((p) => p.team === 'teamRight').length;
  const humans = occupied.filter((p) => p.kind === 'human');

  dom.modeBadge.textContent = `${isLocal ? 'LOKAL' : 'ONLINE'} · ${matchup}`;
  dom.roomCodeLabel.textContent = isLocal ? 'Kartengröße' : 'Raum-Code';
  dom.roomCodeValue.textContent = isLocal
    ? `${contInfo.cols}×${contInfo.rows} (${maxSlots} Slots)`
    : lobby.roomCode;
  dom.copyActions.classList.toggle('hidden', isLocal);
  dom.btnLeave.textContent = isLocal ? 'Zurück ins Menü' : 'Raum verlassen';

  const self = selfSlot ? occupied.find((p) => p.slot === selfSlot) ?? null : null;
  const isHost = isLocal || Boolean(self?.isHost);
  const hasValidTeams = occupied.length >= 2 && leftCount >= 1 && rightCount >= 1;
  const allHumansConnected = humans.length > 0 && humans.every((h) => h.connected);
  const allHumansReady = humans.every((h) => h.ready);
  const canStart = hasValidTeams && allHumansConnected && (isLocal || humans.length <= 1 || allHumansReady);

  dom.statusBanner.classList.toggle('countdown', lobby.status === 'countdown');
  if (lobby.status === 'countdown' && lobby.countdownSec !== null) {
    dom.statusBanner.textContent = `Alle Spieler bereit (${matchup}) – Match-Start in ${lobby.countdownSec} s...`;
  } else if (occupied.length < 2) {
    dom.statusBanner.textContent =
      'Mindestens 2 besetzte Slots erforderlich – füge einen Bot hinzu oder lade Mitspieler ein.';
  } else if (leftCount === 0 || rightCount === 0) {
    dom.statusBanner.textContent =
      'Beide Teams (Links & Rechts) benötigen mindestens 1 besetzten Slot.';
  } else if (!isLocal && humans.length >= 2 && !allHumansReady) {
    dom.statusBanner.textContent = `${matchup} (${occupied.length}/${maxSlots} Slots · ${contInfo.name}) – alle Spieler klicken auf "Bereit", um zu starten.`;
  } else {
    dom.statusBanner.textContent = `${matchup} startklar (${occupied.length}/${maxSlots} Slots · ${contInfo.name} ${contInfo.cols}×${contInfo.rows} · Mond ${contInfo.cols}×${contInfo.rows})`;
  }

  const leftSlots = getAllowedTeamSlotsForContinent('teamLeft', lobby.continent);
  const rightSlots = getAllowedTeamSlotsForContinent('teamRight', lobby.continent);
  const formatTeamHqs = (slots: readonly OwnerId[]) =>
    `HQs: ${slots.map((s) => {
      const c = getSlotHqCenter(s, contInfo.cols, contInfo.rows);
      return `(${c.tx}, ${c.ty})`;
    }).join(' · ')}`;

  dom.playersGrid.innerHTML = '';
  dom.playersGrid.className = 'team-columns-grid';
  dom.playersGrid.appendChild(
    buildTeamColumn(
      lobby,
      'teamLeft',
      'Team Links',
      formatTeamHqs(leftSlots),
      leftSlots,
      contInfo.cols,
      contInfo.rows,
      selfSlot,
      self?.team,
      isHost,
      isLocal,
      callbacks
    )
  );
  dom.playersGrid.appendChild(
    buildTeamColumn(
      lobby,
      'teamRight',
      'Team Rechts',
      formatTeamHqs(rightSlots),
      rightSlots,
      contInfo.cols,
      contInfo.rows,
      selfSlot,
      self?.team,
      isHost,
      isLocal,
      callbacks
    )
  );

  dom.onlineColorGrid.innerHTML = '';
  for (const preset of TEAM_COLOR_LIST) {
    const takenBy = occupied.find((p) => p.slot !== selfSlot && p.color === preset.id);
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
      btn.addEventListener('click', () => callbacks.onSelectColor(preset.id));
    }
    dom.onlineColorGrid.appendChild(btn);
  }

  dom.continentHint.textContent = isHost
    ? `Sortiert nach Größe · bestimmt Kartengröße & Slots (${contInfo.cols}×${contInfo.rows})`
    : `Vom Host gewählt · ${contInfo.cols}×${contInfo.rows} (${maxSlots} Slots)`;
  dom.onlineContinentGrid.innerHTML = '';
  for (const cont of EARTH_CONTINENT_LIST) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `continent-btn${cont.id === lobby.continent ? ' selected' : ''}`;
    btn.disabled = !isHost;
    btn.style.setProperty('--c-ground', cont.swatchGround);
    btn.style.setProperty('--c-mountain', cont.swatchMountain);
    btn.innerHTML = `
      <span class="continent-swatch"></span>
      <span class="continent-meta">
        <span class="continent-top-row">
          <span class="continent-name">${cont.name}</span>
          <span class="continent-size-badge size-${cont.sizePreset}">${cont.sizeTag}</span>
        </span>
        <span class="continent-sub">${cont.subtitle}</span>
      </span>
    `;
    if (isHost) {
      btn.addEventListener('click', () => callbacks.onSelectContinent(cont.id));
    }
    dom.onlineContinentGrid.appendChild(btn);
  }

  const showReadyBtn = !isLocal && humans.length >= 2;
  dom.btnReady.classList.toggle('hidden', !showReadyBtn);
  const selfReady = Boolean(self?.ready);
  dom.btnReady.classList.toggle('btn-ready-active', selfReady);
  dom.btnReady.textContent = selfReady ? 'Bereit ✓ (Abbrechen)' : 'Bereit melden';

  dom.btnHostStart.classList.toggle('hidden', !isHost);
  dom.btnHostStart.disabled = !canStart;
  dom.btnHostStart.textContent =
    lobby.status === 'countdown' ? 'Sofort starten' : `Match starten (${matchup})`;
}

function buildTeamColumn(
  lobby: LobbyState,
  team: TeamId,
  title: string,
  sub: string,
  slots: readonly OwnerId[],
  cols: number,
  rows: number,
  selfSlot: OwnerId | null,
  selfTeam: TeamId | undefined,
  isHost: boolean,
  isLocal: boolean,
  callbacks: RoomLobbyRenderCallbacks
): HTMLDivElement {
  const teamPlayers = lobby.players.filter((p) => p.team === team);
  const isOwnTeam = selfTeam === team;
  const hasFreeSlot = slots.some((s) => !lobby.players.some((p) => p.slot === s));

  const col = document.createElement('div');
  col.className = `team-column${isOwnTeam ? ' is-own-team' : ''}`;

  const header = document.createElement('div');
  header.className = 'team-column-header';
  header.innerHTML = `<div><div class="team-column-title">${title} (${teamPlayers.length}/${slots.length})</div><div class="team-column-sub">${sub}</div></div>`;

  if (!isLocal) {
    const btnJoin = document.createElement('button');
    btnJoin.type = 'button';
    btnJoin.className = 'team-join-btn';
    btnJoin.disabled = isOwnTeam || !hasFreeSlot;
    btnJoin.textContent = isOwnTeam ? 'Dein Team' : !hasFreeSlot ? 'Voll' : 'Beitreten';
    if (!isOwnTeam && hasFreeSlot) {
      btnJoin.addEventListener('click', () => callbacks.onSelectTeam(team));
    }
    header.appendChild(btnJoin);
  }
  col.appendChild(header);

  for (const slot of slots) {
    col.appendChild(buildSlotCard(lobby, slot, cols, rows, selfSlot, isHost, isLocal, callbacks));
  }
  return col;
}

function buildSlotCard(
  lobby: LobbyState,
  slot: OwnerId,
  cols: number,
  rows: number,
  selfSlot: OwnerId | null,
  isHost: boolean,
  isLocal: boolean,
  callbacks: RoomLobbyRenderCallbacks
): HTMLDivElement {
  const p = lobby.players.find((item) => item.slot === slot);
  const card = document.createElement('div');
  card.className = `player-slot-card${slot === selfSlot ? ' is-self' : ''}${p?.kind === 'bot' ? ' is-bot' : ''}`;
  const cornerText = getSlotCornerLabel(slot, cols, rows);

  const topRow = document.createElement('div');
  topRow.className = 'player-slot-top';

  const meta = document.createElement('div');
  meta.className = 'player-slot-meta';

  if (!p) {
    meta.innerHTML = `
      <span class="preset-dot" style="--preset-primary:#334155;--preset-highlight:#475569"></span>
      <div>
        <div class="player-slot-name">Leer (Offener Slot)</div>
        <div class="player-slot-sub">${cornerText}</div>
      </div>
    `;
  } else {
    const col = TEAM_COLOR_PRESETS[p.color];
    const tags = [
      p.slot === selfSlot ? 'Du' : '',
      p.isHost && !isLocal ? 'Host' : '',
      p.kind === 'bot' ? 'KI' : ''
    ].filter(Boolean);
    const suffix = tags.length > 0 ? ` (${tags.join(', ')})` : '';
    meta.innerHTML = `
      <span class="preset-dot" style="--preset-primary:${col.primary};--preset-highlight:${col.highlight}"></span>
      <div>
        <div class="player-slot-name">${escapeHtml(p.name)}${suffix}</div>
        <div class="player-slot-sub">${cornerText} · ${col.name}</div>
      </div>
    `;
  }
  topRow.appendChild(meta);

  if (p && p.kind === 'human' && !isLocal) {
    const pill = document.createElement('span');
    pill.className = `ready-pill${p.ready ? ' ready' : ''}`;
    pill.textContent = p.ready ? 'Bereit ✓' : 'Nicht bereit';
    topRow.appendChild(pill);
  } else if (!p && !isLocal) {
    const btnMove = document.createElement('button');
    btnMove.type = 'button';
    btnMove.className = 'slot-move-btn';
    btnMove.textContent = 'Wechseln';
    btnMove.addEventListener('click', () => callbacks.onSelectSlot(slot));
    topRow.appendChild(btnMove);
  }
  card.appendChild(topRow);

  const canHostConfigure = isHost && (!p || p.kind === 'bot');
  if (canHostConfigure) {
    card.appendChild(buildSlotControlsRow(lobby, slot, p, callbacks));
  }

  return card;
}

function buildSlotControlsRow(
  lobby: LobbyState,
  slot: OwnerId,
  existing: LobbyPlayerInfo | undefined,
  callbacks: RoomLobbyRenderCallbacks
): HTMLDivElement {
  const row = document.createElement('div');
  row.className = 'slot-controls-row';

  const select = document.createElement('select');
  select.className = 'slot-kind-select';
  select.setAttribute('aria-label', `Slot-Belegung ${slot}`);
  const currentValue = !existing ? 'empty' : `bot:${existing.botDifficulty ?? 'medium'}`;

  for (const [val, label] of [
    ['empty', 'Leer'],
    ['bot:easy', 'Bot · Leicht'],
    ['bot:medium', 'Bot · Mittel'],
    ['bot:hard', 'Bot · Schwer']
  ] as const) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = label;
    opt.selected = val === currentValue;
    select.appendChild(opt);
  }

  select.addEventListener('change', () => {
    const v = select.value;
    if (v === 'empty') {
      callbacks.onConfigureSlot(slot, 'empty');
    } else {
      const diff = v.split(':')[1] as BotDifficulty;
      callbacks.onConfigureSlot(slot, 'bot', diff, existing?.color);
    }
  });
  row.appendChild(select);

  if (existing && existing.kind === 'bot') {
    const colorStrip = document.createElement('div');
    colorStrip.className = 'slot-color-strip';
    for (const preset of TEAM_COLOR_LIST) {
      const taken = lobby.players.some((o) => o.slot !== slot && o.color === preset.id);
      const isSelected = existing.color === preset.id;
      const dotBtn = document.createElement('button');
      dotBtn.type = 'button';
      dotBtn.className = `slot-color-mini${isSelected ? ' selected' : ''}`;
      dotBtn.disabled = taken;
      dotBtn.title = taken ? `${preset.name} belegt` : `Bot-Farbe: ${preset.name}`;
      dotBtn.style.setProperty('--preset-primary', preset.primary);
      dotBtn.style.setProperty('--preset-highlight', preset.highlight);
      if (!taken && !isSelected) {
        dotBtn.addEventListener('click', () =>
          callbacks.onConfigureSlot(slot, 'bot', existing.botDifficulty ?? 'medium', preset.id)
        );
      }
      colorStrip.appendChild(dotBtn);
    }
    row.appendChild(colorStrip);
  }

  return row;
}

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}
