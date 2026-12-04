import type { OwnerId } from '../types/game';
import { DEFAULT_WS_PORT } from './protocol';

const STORAGE_KEY = 'moon_in_conflict_reconnect_v1';

export interface StoredReconnectInfo {
  wsUrl: string;
  roomCode: string;
  sessionToken: string;
  slot: OwnerId;
  savedAtMs: number;
}

export function getDefaultWsUrl(): string {
  const params = new URLSearchParams(window.location.search);
  const override = params.get('ws');
  if (override && (override.startsWith('ws://') || override.startsWith('wss://'))) {
    return override;
  }
  if (window.location.protocol === 'https:') {
    return `wss://${window.location.host}/ws`;
  }
  const host = window.location.hostname || 'localhost';
  return `ws://${host}:${DEFAULT_WS_PORT}`;
}

export function loadStoredReconnectInfo(): StoredReconnectInfo | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredReconnectInfo;
    if (!parsed.roomCode || !parsed.sessionToken || !parsed.wsUrl) return null;
    // Älter als 15 Minuten verwerfen
    if (Date.now() - parsed.savedAtMs > 15 * 60 * 1000) {
      sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveStoredReconnectInfo(info: StoredReconnectInfo): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(info));
  } catch {
    // ignore storage errors
  }
}

export function clearStoredReconnectInfo(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}
