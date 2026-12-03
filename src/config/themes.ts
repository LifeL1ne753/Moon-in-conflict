import { MAP_ECONOMY_CONFIG } from './index';
import type { MapSizePresetId, OwnerId, PlanetId, TeamColorId } from '../types/game';

export type OwnerColorMap = Record<OwnerId, TeamColorPreset>;

export function createOwnerColorMap(
  playerColor: TeamColorPreset,
  opponentColor: TeamColorPreset,
  allyColor: TeamColorPreset = playerColor,
  opponent2Color: TeamColorPreset = opponentColor,
  ally2Color: TeamColorPreset = allyColor,
  opponent3Color: TeamColorPreset = opponent2Color
): OwnerColorMap {
  return {
    player: playerColor,
    ally: allyColor,
    ally2: ally2Color,
    opponent: opponentColor,
    opponent2: opponent2Color,
    opponent3: opponent3Color
  };
}

export function resolveOwnerColor(
  owner: OwnerId | undefined,
  ownerColors: OwnerColorMap | undefined,
  playerColor: TeamColorPreset,
  opponentColor: TeamColorPreset
): TeamColorPreset {
  if (owner && ownerColors?.[owner]) return ownerColors[owner];
  return owner === 'player' || owner === 'ally' || owner === 'ally2' ? playerColor : opponentColor;
}

export type EarthContinentId =
  | 'asia'
  | 'africa'
  | 'north_america'
  | 'south_america'
  | 'antarctica'
  | 'europa'
  | 'oceania';

export type BiomeSurfaceStyle =
  | 'steppe'
  | 'savanna'
  | 'prairie'
  | 'rainforest'
  | 'ice'
  | 'temperate'
  | 'outback'
  | 'lunar';

export interface MapSizeSpec {
  id: MapSizePresetId;
  cols: number;
  rows: number;
  maxSlots: number;
  label: string;
}

export const MAP_SIZE_SPECS: Record<MapSizePresetId, MapSizeSpec> = {
  large: { id: 'large', ...MAP_ECONOMY_CONFIG.map.sizePresets.large },
  medium: { id: 'medium', ...MAP_ECONOMY_CONFIG.map.sizePresets.medium },
  small: { id: 'small', ...MAP_ECONOMY_CONFIG.map.sizePresets.small }
};

export interface EarthContinentInfo {
  id: EarthContinentId;
  name: string;
  subtitle: string;
  sizePreset: MapSizePresetId;
  cols: number;
  rows: number;
  maxSlots: number;
  sizeTag: string;
  swatchGround: string;
  swatchMountain: string;
}

export interface TeamColorPreset {
  id: TeamColorId;
  name: string;
  primary: string;
  glow: string;
  highlight: string;
  rgb: [number, number, number];
}

export interface PlanetTheme {
  id: PlanetId;
  name: string;
  biomeStyle: BiomeSurfaceStyle;
  groundBase: string;
  groundAlt: string;
  groundPatch: string;
  biomeAccent: string;
  craterFill: string;
  craterRim: string;
  mountainBase: string;
  mountainMid: string;
  mountainPeak: string;
  gridFine: string;
  gridSector: string;
  zoneNoBuildFill: string;
  zoneNoBuildStroke: string;
  shadowColor: string;
  shadowBlur: number;
  minimapBg: string;
  minimapAlt: string;
  minimapMountain: string;
  isLightTerrain: boolean;
}

/**
 * 6 kontraststarke, exklusive Spielerfarben-Presets (4 Basis-Presets + Smaragd-Grün & Polar-Weiß)
 * mit klarer Erkennbarkeit auf allen 7 Erdkontinent-Biomen und dem Mond.
 */
export const TEAM_COLOR_PRESETS: Record<TeamColorId, TeamColorPreset> = {
  cyan: {
    id: 'cyan',
    name: 'Taktik-Cyan',
    primary: '#00B4D8',
    glow: '#48CAE4',
    highlight: '#00F0FF',
    rgb: [0, 180, 216]
  },
  crimson: {
    id: 'crimson',
    name: 'Signal-Karmesin',
    primary: '#E63946',
    glow: '#FF5C6C',
    highlight: '#FF2A54',
    rgb: [230, 57, 70]
  },
  amber: {
    id: 'amber',
    name: 'Solar-Amber',
    primary: '#F77F00',
    glow: '#FFB703',
    highlight: '#FFB800',
    rgb: [247, 127, 0]
  },
  violet: {
    id: 'violet',
    name: 'Plasma-Violett',
    primary: '#9D4EDD',
    glow: '#C77DFF',
    highlight: '#B042FF',
    rgb: [157, 78, 221]
  },
  green: {
    id: 'green',
    name: 'Smaragd-Grün',
    primary: '#22C55E',
    glow: '#4ADE80',
    highlight: '#00FF7B',
    rgb: [34, 197, 94]
  },
  white: {
    id: 'white',
    name: 'Polar-Weiß',
    primary: '#F1F5F9',
    glow: '#E2E8F0',
    highlight: '#FFFFFF',
    rgb: [241, 245, 249]
  }
};

export const TEAM_COLOR_LIST: TeamColorPreset[] = [
  TEAM_COLOR_PRESETS.cyan,
  TEAM_COLOR_PRESETS.crimson,
  TEAM_COLOR_PRESETS.amber,
  TEAM_COLOR_PRESETS.violet,
  TEAM_COLOR_PRESETS.green,
  TEAM_COLOR_PRESETS.white
];

export function getOpponentColor(playerColor: TeamColorId): TeamColorPreset {
  if (playerColor === 'crimson') return TEAM_COLOR_PRESETS.cyan;
  return TEAM_COLOR_PRESETS.crimson;
}

/**
 * Die 7 Erdkontinente in absteigender Reihenfolge ihrer realen Größe mit biom-authentischen
 * Paletten (abgestimmt auf klaren Kontrast zu allen 6 Teamfarben inkl. Grün & Weiß).
 */
export const EARTH_CONTINENT_THEMES: Record<EarthContinentId, PlanetTheme> = {
  asia: {
    id: 'earth',
    name: 'Erde (Asien)',
    biomeStyle: 'steppe',
    groundBase: '#6E6953',
    groundAlt: '#5A5844',
    groundPatch: '#807157',
    biomeAccent: 'rgba(196, 178, 138, 0.14)',
    craterFill: '#5B5642',
    craterRim: '#847A62',
    mountainBase: '#4E555E',
    mountainMid: '#737D8A',
    mountainPeak: '#D8E1EC',
    gridFine: 'rgba(15, 23, 42, 0.22)',
    gridSector: 'rgba(15, 23, 42, 0.48)',
    zoneNoBuildFill: 'rgba(230, 57, 70, 0.11)',
    zoneNoBuildStroke: 'rgba(230, 57, 70, 0.68)',
    shadowColor: 'rgba(11, 15, 23, 0.46)',
    shadowBlur: 6,
    minimapBg: '#6E6953',
    minimapAlt: '#5A5844',
    minimapMountain: '#94A3B8',
    isLightTerrain: true
  },
  africa: {
    id: 'earth',
    name: 'Erde (Afrika)',
    biomeStyle: 'savanna',
    groundBase: '#8A7352',
    groundAlt: '#756042',
    groundPatch: '#9B805A',
    biomeAccent: 'rgba(222, 186, 126, 0.16)',
    craterFill: '#6D5A3E',
    craterRim: '#A58B65',
    mountainBase: '#57483D',
    mountainMid: '#7C6856',
    mountainPeak: '#C9B398',
    gridFine: 'rgba(15, 23, 42, 0.22)',
    gridSector: 'rgba(15, 23, 42, 0.48)',
    zoneNoBuildFill: 'rgba(230, 57, 70, 0.12)',
    zoneNoBuildStroke: 'rgba(230, 57, 70, 0.72)',
    shadowColor: 'rgba(11, 15, 23, 0.48)',
    shadowBlur: 6,
    minimapBg: '#8A7352',
    minimapAlt: '#756042',
    minimapMountain: '#7C6856',
    isLightTerrain: true
  },
  north_america: {
    id: 'earth',
    name: 'Erde (Nordamerika)',
    biomeStyle: 'prairie',
    groundBase: '#5C6850',
    groundAlt: '#495540',
    groundPatch: '#736552',
    biomeAccent: 'rgba(156, 176, 134, 0.12)',
    craterFill: '#4C5842',
    craterRim: '#6E7E60',
    mountainBase: '#525962',
    mountainMid: '#77808B',
    mountainPeak: '#CFD8E3',
    gridFine: 'rgba(15, 23, 42, 0.22)',
    gridSector: 'rgba(15, 23, 42, 0.48)',
    zoneNoBuildFill: 'rgba(230, 57, 70, 0.10)',
    zoneNoBuildStroke: 'rgba(230, 57, 70, 0.65)',
    shadowColor: 'rgba(11, 15, 23, 0.46)',
    shadowBlur: 6,
    minimapBg: '#5C6850',
    minimapAlt: '#495540',
    minimapMountain: '#808A96',
    isLightTerrain: true
  },
  south_america: {
    id: 'earth',
    name: 'Erde (Südamerika)',
    biomeStyle: 'rainforest',
    groundBase: '#3E5847',
    groundAlt: '#314739',
    groundPatch: '#4E5E48',
    biomeAccent: 'rgba(56, 142, 114, 0.16)',
    craterFill: '#2E4336',
    craterRim: '#4E6B58',
    mountainBase: '#455159',
    mountainMid: '#687680',
    mountainPeak: '#BFCBD6',
    gridFine: 'rgba(11, 15, 23, 0.26)',
    gridSector: 'rgba(11, 15, 23, 0.52)',
    zoneNoBuildFill: 'rgba(230, 57, 70, 0.11)',
    zoneNoBuildStroke: 'rgba(230, 57, 70, 0.68)',
    shadowColor: 'rgba(11, 15, 23, 0.50)',
    shadowBlur: 6,
    minimapBg: '#3E5847',
    minimapAlt: '#314739',
    minimapMountain: '#687680',
    isLightTerrain: true
  },
  antarctica: {
    id: 'earth',
    name: 'Erde (Antarktika)',
    biomeStyle: 'ice',
    groundBase: '#5D7387',
    groundAlt: '#4D6275',
    groundPatch: '#6E859A',
    biomeAccent: 'rgba(186, 220, 245, 0.16)',
    craterFill: '#45596B',
    craterRim: '#88A2B8',
    mountainBase: '#3A4A5C',
    mountainMid: '#6C849B',
    mountainPeak: '#C9DFEE',
    gridFine: 'rgba(15, 23, 42, 0.24)',
    gridSector: 'rgba(15, 23, 42, 0.50)',
    zoneNoBuildFill: 'rgba(230, 57, 70, 0.12)',
    zoneNoBuildStroke: 'rgba(230, 57, 70, 0.72)',
    shadowColor: 'rgba(11, 15, 23, 0.45)',
    shadowBlur: 6,
    minimapBg: '#5D7387',
    minimapAlt: '#4D6275',
    minimapMountain: '#B0C8DC',
    isLightTerrain: true
  },
  europa: {
    id: 'earth',
    name: 'Erde (Europa)',
    biomeStyle: 'temperate',
    groundBase: '#4E634D',
    groundAlt: '#3F523E',
    groundPatch: '#645B4B',
    biomeAccent: 'rgba(150, 172, 130, 0.12)',
    craterFill: '#425440',
    craterRim: '#62765F',
    mountainBase: '#545D66',
    mountainMid: '#76808A',
    mountainPeak: '#CBD5E1',
    gridFine: 'rgba(15, 23, 42, 0.22)',
    gridSector: 'rgba(15, 23, 42, 0.48)',
    zoneNoBuildFill: 'rgba(230, 57, 70, 0.10)',
    zoneNoBuildStroke: 'rgba(230, 57, 70, 0.65)',
    shadowColor: 'rgba(11, 15, 23, 0.46)',
    shadowBlur: 6,
    minimapBg: '#4E634D',
    minimapAlt: '#3F523E',
    minimapMountain: '#76808A',
    isLightTerrain: true
  },
  oceania: {
    id: 'earth',
    name: 'Erde (Australien / Ozeanien)',
    biomeStyle: 'outback',
    groundBase: '#855A44',
    groundAlt: '#704A37',
    groundPatch: '#6B6049',
    biomeAccent: 'rgba(218, 138, 96, 0.15)',
    craterFill: '#644232',
    craterRim: '#9C6D54',
    mountainBase: '#543A31',
    mountainMid: '#7D5446',
    mountainPeak: '#C79278',
    gridFine: 'rgba(15, 23, 42, 0.24)',
    gridSector: 'rgba(15, 23, 42, 0.50)',
    zoneNoBuildFill: 'rgba(230, 57, 70, 0.12)',
    zoneNoBuildStroke: 'rgba(230, 57, 70, 0.72)',
    shadowColor: 'rgba(11, 15, 23, 0.48)',
    shadowBlur: 6,
    minimapBg: '#855A44',
    minimapAlt: '#704A37',
    minimapMountain: '#9C6D54',
    isLightTerrain: true
  }
};

function makeContinentInfo(
  id: EarthContinentId,
  name: string,
  subtitle: string,
  sizePreset: MapSizePresetId,
  swatchGround: string,
  swatchMountain: string
): EarthContinentInfo {
  const spec = MAP_SIZE_SPECS[sizePreset];
  const sizeWord = sizePreset === 'large' ? 'Groß' : sizePreset === 'medium' ? 'Mittel' : 'Klein';
  return {
    id,
    name,
    subtitle,
    sizePreset,
    cols: spec.cols,
    rows: spec.rows,
    maxSlots: spec.maxSlots,
    sizeTag: `${sizeWord} · ${spec.cols}×${spec.rows} · ${spec.maxSlots} Slots`,
    swatchGround,
    swatchMountain
  };
}

/**
 * Die 7 Erdkontinente in verbindlicher absteigender Reihenfolge nach realer Fläche:
 * 1. Asien, 2. Afrika, 3. Nordamerika (Groß 300×300 · bis 6 Slots / 3v3)
 * 4. Südamerika, 5. Antarktika (Mittel 250×200 · bis 4 Slots / 2v2)
 * 6. Europa, 7. Australien / Ozeanien (Klein 200×150 · 2 Slots / 1v1)
 */
export const EARTH_CONTINENT_LIST: EarthContinentInfo[] = [
  makeContinentInfo('asia', 'Asien', 'Steppen-Hochland & Himalaya-Massiv', 'large', '#6E6953', '#94A3B8'),
  makeContinentInfo('africa', 'Afrika', 'Savanne, Sahara-Ocker & Basalt-Plateaus', 'large', '#8A7352', '#7C6856'),
  makeContinentInfo('north_america', 'Nordamerika', 'Prärie-Hochland & Rocky-Mountain-Pässe', 'large', '#5C6850', '#808A96'),
  makeContinentInfo('south_america', 'Südamerika', 'Regenwald-Becken & Anden-Grate', 'medium', '#3E5847', '#687680'),
  makeContinentInfo('antarctica', 'Antarktika', 'Eisschelf-Plateau & Gletscherkämme', 'medium', '#5D7387', '#B0C8DC'),
  makeContinentInfo('europa', 'Europa', 'Gemäßigte Wiesen & Alpen-Massiv', 'small', '#4E634D', '#76808A'),
  makeContinentInfo('oceania', 'Australien / Ozeanien', 'Rotes Outback & Fels-Monolithen', 'small', '#855A44', '#9C6D54')
];

export const DEFAULT_EARTH_CONTINENT: EarthContinentId = 'asia';

export function isEarthContinentId(value: unknown): value is EarthContinentId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(EARTH_CONTINENT_THEMES, value);
}

export function getContinentInfo(continent: EarthContinentId = DEFAULT_EARTH_CONTINENT): EarthContinentInfo {
  return EARTH_CONTINENT_LIST.find((c) => c.id === continent) ?? EARTH_CONTINENT_LIST[0];
}

export function getMapSizeForContinent(continent: EarthContinentId = DEFAULT_EARTH_CONTINENT): MapSizeSpec {
  return MAP_SIZE_SPECS[getContinentInfo(continent).sizePreset];
}

export function getMaxSlotsForContinent(continent: EarthContinentId = DEFAULT_EARTH_CONTINENT): number {
  return getContinentInfo(continent).maxSlots;
}

export const PLANET_THEMES: Record<PlanetId, PlanetTheme> = {
  earth: EARTH_CONTINENT_THEMES.asia,
  moon: {
    id: 'moon',
    name: 'Mond (Kraterbecken)',
    biomeStyle: 'lunar',
    groundBase: '#161B24',
    groundAlt: '#131820',
    groundPatch: '#1A202B',
    biomeAccent: 'rgba(148, 163, 184, 0.08)',
    craterFill: '#10141C',
    craterRim: '#222A38',
    mountainBase: '#0D1117',
    mountainMid: '#242C3A',
    mountainPeak: '#3B4759',
    gridFine: 'rgba(148, 163, 184, 0.14)',
    gridSector: 'rgba(148, 163, 184, 0.34)',
    zoneNoBuildFill: 'rgba(230, 57, 70, 0.08)',
    zoneNoBuildStroke: 'rgba(230, 57, 70, 0.45)',
    shadowColor: 'rgba(0, 0, 0, 0.55)',
    shadowBlur: 5,
    minimapBg: '#161B24',
    minimapAlt: '#10141C',
    minimapMountain: '#3B4759',
    isLightTerrain: false
  }
};

export function getPlanetTheme(
  planet: PlanetId,
  continent: EarthContinentId = DEFAULT_EARTH_CONTINENT
): PlanetTheme {
  if (planet === 'moon') return PLANET_THEMES.moon;
  return EARTH_CONTINENT_THEMES[continent] ?? EARTH_CONTINENT_THEMES[DEFAULT_EARTH_CONTINENT];
}

export const TACTICAL_COLORS = {
  hullDark: '#232D3B',
  hullMid: '#2B3544',
  hullLight: '#384457',
  hullTrim: '#475569',
  outline: '#0B0F17',
  hazardYellow: '#D97706',
  hazardDark: '#1A212B',
  blockedRed: '#E63946',
  oreRock: '#3B424C',
  oreTier1: '#94A3B8',
  oreTier2Silver: '#CBD5E1',
  oreTier2Bronze: '#D99B26',
  oreTier3Gold: '#F59E0B',
  oreTier3Light: '#FDE68A',
  he3Base: '#083344',
  he3Glow: '#22D3EE'
} as const;
