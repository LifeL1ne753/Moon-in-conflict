import type { LeaderboardEntry } from '../network/protocol';
import {
  fetchServerLeaderboard,
  type ServerStatusConnection
} from '../network/serverStatusClient';

export interface LeaderboardDomRefs {
  list: HTMLOListElement;
  status: HTMLSpanElement;
}

/**
 * Steuert das kompakte Best-of-5-Dashboard im Hauptmenü (ausschließlich abgeschlossene
 * Online-Matches, strikt nur Spielername & Punktzahl).
 */
export class LeaderboardView {
  private readonly dom: LeaderboardDomRefs;
  private entries: LeaderboardEntry[] = [];
  private connection: ServerStatusConnection = 'offline';
  private hasLoadedOnce = false;
  private requestSeq = 0;

  constructor(dom: LeaderboardDomRefs) {
    this.dom = dom;
    this.render();
  }

  setFromServerStatus(
    leaderboard: LeaderboardEntry[] | undefined,
    connection: ServerStatusConnection
  ): void {
    this.connection = connection;
    if (Array.isArray(leaderboard)) {
      this.entries = leaderboard.slice(0, 5).map((e) => ({
        name: e.name.trim().slice(0, 16),
        score: Math.max(0, Math.floor(e.score))
      }));
      this.hasLoadedOnce = true;
    }
    this.render();
  }

  async refreshFromRest(wsUrl: string): Promise<void> {
    const seq = ++this.requestSeq;
    const fetched = await fetchServerLeaderboard(wsUrl);
    if (seq !== this.requestSeq) return;
    if (fetched !== null) {
      this.entries = fetched;
      this.hasLoadedOnce = true;
      if (this.connection === 'offline') this.connection = 'online';
      this.render();
    }
  }

  private render(): void {
    const { list, status } = this.dom;
    list.innerHTML = '';

    if (this.entries.length === 0) {
      status.textContent =
        this.connection === 'online'
          ? 'Noch keine abgeschlossenen Online-Matches'
          : this.connection === 'connecting'
            ? 'Verbinde mit Server...'
            : this.hasLoadedOnce
              ? 'Offline'
              : 'Server offline';
      const empty = document.createElement('li');
      empty.className = 'leaderboard-empty';
      empty.textContent =
        this.connection === 'online'
          ? 'Beende ein Online-Match, um dich in die Top 5 einzutragen.'
          : 'Verbinde mit dem Online-Server, um die Best-of-5-Liste zu laden.';
      list.appendChild(empty);
      return;
    }

    status.textContent = `Top ${this.entries.length} · Online`;

    this.entries.forEach((entry, index) => {
      const li = document.createElement('li');
      li.className = index === 0 ? 'leaderboard-row rank-1' : 'leaderboard-row';

      const rank = document.createElement('span');
      rank.className = 'leaderboard-rank';
      rank.textContent = `#${index + 1}`;

      const name = document.createElement('span');
      name.className = 'leaderboard-name';
      name.textContent = entry.name;

      const score = document.createElement('span');
      score.className = 'leaderboard-score';
      score.textContent = `${entry.score.toLocaleString('de-DE')} Pkt`;

      li.append(rank, name, score);
      list.appendChild(li);
    });
  }
}
