import type { EarthContinentId } from '../config/themes';
import type { RidgeSeed } from './mountainStamping';

export interface ContinentMapLayout {
  seed: number;
  waveFreqA: [number, number];
  waveFreqB: [number, number];
  patchHighThreshold: number;
  patchLowThreshold: number;
  /**
   * 180°-punktsymmetrische Gebirgs-Seeds (werden durch `stampPointSymmetricRidges`
   * exakt punktsymmetrisch gespiegelt, wobei alle HQ-Zonen, Flankenkorridore,
   * Erz-Puffer und die Zentrums-Sperrzone automatisch frei bleiben).
   */
  ridgeSeeds: RidgeSeed[];
  craterPairCount: number;
}

/**
 * Verbindliche, biom-inspirierte und punktsymmetrische Kartenlayouts für alle 7 Erdkontinente:
 * - Groß (300×300): Asien, Afrika, Nordamerika
 * - Mittel (250×200): Südamerika, Antarktika
 * - Klein (200×150): Europa, Australien / Ozeanien
 */
export const CONTINENT_MAP_LAYOUTS: Record<EarthContinentId, ContinentMapLayout> = {
  // 1. Asien (300×300): Breite Steppenkorridore & mächtiges Himalaya-Zentralmassiv
  asia: {
    seed: 20263201,
    waveFreqA: [0.065, 0.04],
    waveFreqB: [0.13, 0.095],
    patchHighThreshold: 0.52,
    patchLowThreshold: -0.24,
    ridgeSeeds: [
      { cx: 74, cy: 102, rx: 14.0, ry: 7.5, angle: 0.28 },
      { cx: 74, cy: 198, rx: 13.5, ry: 7.0, angle: -0.25 },
      { cx: 122, cy: 62, rx: 18.0, ry: 8.5, angle: 0.14 },
      { cx: 146, cy: 108, rx: 16.5, ry: 7.0, angle: -0.18 },
      { cx: 102, cy: 148, rx: 11.0, ry: 8.5, angle: 0.1 },
      { cx: 138, cy: 232, rx: 17.0, ry: 8.0, angle: -0.15 },
      { cx: 186, cy: 86, rx: 13.0, ry: 7.5, angle: 0.32 }
    ],
    craterPairCount: 54
  },

  // 2. Afrika (300×300): Offene Savannen-Ebenen mit markanten Basalt-Tafelbergen
  africa: {
    seed: 20263202,
    waveFreqA: [0.052, 0.068],
    waveFreqB: [0.11, 0.14],
    patchHighThreshold: 0.46,
    patchLowThreshold: -0.28,
    ridgeSeeds: [
      { cx: 82, cy: 88, rx: 12.0, ry: 10.5, angle: -0.2 },
      { cx: 88, cy: 210, rx: 13.5, ry: 9.5, angle: 0.22 },
      { cx: 142, cy: 48, rx: 16.0, ry: 8.0, angle: 0.08 },
      { cx: 124, cy: 118, rx: 10.5, ry: 8.0, angle: 0.4 },
      { cx: 112, cy: 186, rx: 11.5, ry: 7.5, angle: -0.35 },
      { cx: 174, cy: 112, rx: 12.5, ry: 8.5, angle: 0.25 },
      { cx: 158, cy: 248, rx: 15.0, ry: 7.5, angle: -0.12 }
    ],
    craterPairCount: 60
  },

  // 3. Nordamerika (300×300): Doppelte Rocky-Mountain-Ketten mit Canyon-Pässen
  north_america: {
    seed: 20263203,
    waveFreqA: [0.075, 0.048],
    waveFreqB: [0.15, 0.11],
    patchHighThreshold: 0.54,
    patchLowThreshold: -0.26,
    ridgeSeeds: [
      { cx: 78, cy: 96, rx: 9.5, ry: 14.0, angle: 0.18 },
      { cx: 80, cy: 204, rx: 9.5, ry: 13.5, angle: -0.16 },
      { cx: 116, cy: 52, rx: 14.5, ry: 8.5, angle: -0.22 },
      { cx: 120, cy: 148, rx: 9.0, ry: 13.0, angle: 0.06 },
      { cx: 156, cy: 96, rx: 13.5, ry: 7.0, angle: 0.26 },
      { cx: 162, cy: 222, rx: 14.5, ry: 8.0, angle: -0.2 },
      { cx: 196, cy: 62, rx: 12.0, ry: 8.5, angle: 0.3 }
    ],
    craterPairCount: 52
  },

  // 4. Südamerika (250×200): Amazonas-Durchgänge & steile diagonale Anden-Grate
  south_america: {
    seed: 20263204,
    waveFreqA: [0.08, 0.055],
    waveFreqB: [0.16, 0.12],
    patchHighThreshold: 0.5,
    patchLowThreshold: -0.22,
    ridgeSeeds: [
      { cx: 66, cy: 84, rx: 11.5, ry: 7.5, angle: 0.42 },
      { cx: 74, cy: 126, rx: 10.5, ry: 7.0, angle: -0.35 },
      { cx: 108, cy: 44, rx: 14.5, ry: 6.5, angle: 0.24 },
      { cx: 144, cy: 58, rx: 12.0, ry: 6.5, angle: -0.28 },
      { cx: 118, cy: 156, rx: 14.0, ry: 6.5, angle: -0.22 },
      { cx: 86, cy: 170, rx: 9.5, ry: 6.0, angle: 0.18 }
    ],
    craterPairCount: 44
  },

  // 5. Antarktika (250×200): Breite Eisschelf-Korridore & scharfe Gletscherkämme
  antarctica: {
    seed: 20263205,
    waveFreqA: [0.06, 0.075],
    waveFreqB: [0.12, 0.15],
    patchHighThreshold: 0.44,
    patchLowThreshold: -0.3,
    ridgeSeeds: [
      { cx: 68, cy: 98, rx: 12.5, ry: 6.5, angle: -0.15 },
      { cx: 92, cy: 64, rx: 11.0, ry: 7.0, angle: 0.3 },
      { cx: 124, cy: 36, rx: 15.5, ry: 6.5, angle: 0.05 },
      { cx: 146, cy: 138, rx: 12.5, ry: 7.0, angle: -0.25 },
      { cx: 104, cy: 148, rx: 11.5, ry: 6.5, angle: 0.2 },
      { cx: 174, cy: 88, rx: 10.5, ry: 7.5, angle: 0.35 }
    ],
    craterPairCount: 42
  },

  // 6. Europa (200×150): Gemäßigte Hügelkorridore & Alpen-Massiv
  europa: {
    seed: 20263206,
    waveFreqA: [0.085, 0.045],
    waveFreqB: [0.16, 0.12],
    patchHighThreshold: 0.55,
    patchLowThreshold: -0.25,
    ridgeSeeds: [
      { cx: 59, cy: 126, rx: 6.5, ry: 8.5, angle: 0.35 },
      { cx: 42, cy: 74, rx: 11.5, ry: 8.0, angle: -0.45 },
      { cx: 30, cy: 64, rx: 8.0, ry: 7.0, angle: 0.25 },
      { cx: 88, cy: 38, rx: 14.0, ry: 7.0, angle: 0.2 },
      { cx: 103, cy: 42, rx: 8.5, ry: 5.5, angle: -0.15 },
      { cx: 92, cy: 116, rx: 12.5, ry: 6.5, angle: -0.18 },
      { cx: 18, cy: 36, rx: 7.5, ry: 9.0, angle: 0.4 }
    ],
    craterPairCount: 38
  },

  // 7. Australien / Ozeanien (200×150): Weites Outback & markante rote Fels-Monolithen
  oceania: {
    seed: 20263207,
    waveFreqA: [0.068, 0.062],
    waveFreqB: [0.14, 0.135],
    patchHighThreshold: 0.48,
    patchLowThreshold: -0.28,
    ridgeSeeds: [
      { cx: 44, cy: 64, rx: 10.0, ry: 8.5, angle: 0.2 },
      { cx: 68, cy: 42, rx: 9.0, ry: 6.5, angle: -0.25 },
      { cx: 98, cy: 34, rx: 12.5, ry: 6.0, angle: 0.1 },
      { cx: 56, cy: 132, rx: 8.0, ry: 6.5, angle: -0.3 },
      { cx: 116, cy: 114, rx: 10.5, ry: 6.5, angle: 0.28 },
      { cx: 24, cy: 30, rx: 8.5, ry: 7.5, angle: -0.15 }
    ],
    craterPairCount: 40
  }
};
