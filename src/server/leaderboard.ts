import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { LeaderboardEntry } from '../network/protocol';

export const LEADERBOARD_MAX_ENTRIES = 5;
export const LEADERBOARD_MAX_NAME_LEN = 16;

export function sanitizeLeaderboardName(raw: unknown): string {
  const str = typeof raw === 'string' ? raw : '';
  const cleaned = str.trim().replace(/\s+/g, ' ').slice(0, LEADERBOARD_MAX_NAME_LEN);
  return cleaned.length > 0 ? cleaned : 'Kommandant';
}

function sanitizeScore(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  const intVal = Math.floor(raw);
  return intVal >= 0 ? intVal : null;
}

export function resolveDefaultLeaderboardPath(): string {
  const dataDir = process.env.DATA_DIR
    ? resolve(process.env.DATA_DIR)
    : resolve(process.cwd(), 'data');
  return resolve(dataDir, 'leaderboard.json');
}

/**
 * Serverseitiger, dauerhafter Best-of-5-Speicher ausschließlich für abgeschlossene Online-Matches.
 * Speichert strikt nur `{ name, score }` ohne IPs, Zeitstempel oder weitere Metadaten.
 */
export class LeaderboardStore {
  private readonly filePath: string;
  private entries: LeaderboardEntry[] = [];

  constructor(filePath: string = resolveDefaultLeaderboardPath()) {
    this.filePath = filePath;
    this.loadFromDisk();
  }

  getTop5(): LeaderboardEntry[] {
    return this.entries.map((e) => ({ name: e.name, score: e.score }));
  }

  /**
   * Übernimmt Ergebnisse eines regulär abgeschlossenen Online-Matches in die Best-of-5-Liste.
   * Gibt `true` zurück, wenn sich die gespeicherte Top-5-Liste geändert hat.
   */
  recordCompletedMatchScores(
    candidates: ReadonlyArray<{ name: string; score: number }>
  ): boolean {
    const valid: LeaderboardEntry[] = [];
    for (const item of candidates) {
      const score = sanitizeScore(item.score);
      if (score === null || score <= 0) continue;
      valid.push({
        name: sanitizeLeaderboardName(item.name),
        score
      });
    }
    if (valid.length === 0) return false;

    const prevSig = JSON.stringify(this.entries);
    const merged: LeaderboardEntry[] = [...this.entries, ...valid];
    merged.sort((a, b) => b.score - a.score);
    this.entries = merged.slice(0, LEADERBOARD_MAX_ENTRIES).map((e) => ({
      name: e.name,
      score: e.score
    }));

    const nextSig = JSON.stringify(this.entries);
    if (nextSig !== prevSig) {
      this.saveToDisk();
      return true;
    }
    return false;
  }

  private loadFromDisk(): void {
    try {
      if (!existsSync(this.filePath)) {
        this.entries = [];
        return;
      }
      const raw = readFileSync(this.filePath, 'utf-8');
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        this.entries = [];
        return;
      }
      const cleaned: LeaderboardEntry[] = [];
      for (const row of parsed) {
        if (!row || typeof row !== 'object') continue;
        const rec = row as Record<string, unknown>;
        const score = sanitizeScore(rec.score);
        if (score === null || score <= 0) continue;
        cleaned.push({
          name: sanitizeLeaderboardName(rec.name),
          score
        });
      }
      cleaned.sort((a, b) => b.score - a.score);
      this.entries = cleaned.slice(0, LEADERBOARD_MAX_ENTRIES);
    } catch {
      this.entries = [];
    }
  }

  private saveToDisk(): void {
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      const payload = this.entries.map((e) => ({ name: e.name, score: e.score }));
      writeFileSync(this.filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf-8');
    } catch {
      // Speicherfehler darf den laufenden Spielserver nicht abstürzen lassen
    }
  }
}
