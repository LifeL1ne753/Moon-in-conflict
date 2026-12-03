import type { OwnerId, PlanetId, TeamColorId } from '../types/game';

export type OwnerColorMap = Record<OwnerId, TeamColorPreset>;

export function createOwnerColorMap(
  playerColor: TeamColorPreset,
  opponentColor: TeamColorPreset,
  allyColor: TeamColorPreset = playerColor,
  opponent2Color: TeamColorPreset = opponentColor
): OwnerColorMap {
  return {
    player: playerColor,
    ally: allyColor,
    opponent: opponentColor,
    opponent2: opponent2Color
  };
}

export function resolveOwnerColor(
  owner: OwnerId | undefined,
  ownerColors: OwnerColorMap | undefined,
  playerColor: TeamColorPreset,
  opponentColor: TeamColorPreset
): TeamColorPreset {
  if (owner && ownerColors?.[owner]) return ownerColors[owner];
  return owner === 'player' || owner === 'ally' ? playerColor : opponentColor;
}

export type EarthContinentId = 'europa' | 'north_america' | 'arctic' | 'desert';

export interface EarthContinentInfo {
  id: EarthContinentId;
  name: string;
  subtitle: string;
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
  groundBase: string;
  groundAlt: string;
  groundPatch: string;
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
 * Die 4 verbindlichen Spielerfarben-Presets aus docs/05 Abschnitt 3.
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
  }
};

export const TEAM_COLOR_LIST: TeamColorPreset[] = [
  TEAM_COLOR_PRESETS.cyan,
  TEAM_COLOR_PRESETS.crimson,
  TEAM_COLOR_PRESETS.amber,
  TEAM_COLOR_PRESETS.violet
];

/**
 * Wählt automatisch eine eindeutige Gegnerfarbe aus den 4 Presets (keine Doppelung).
 */
export function getOpponentColor(playerColor: TeamColorId): TeamColorPreset {
  if (playerColor === 'crimson') {
    return TEAM_COLOR_PRESETS.cyan;
  }
  return TEAM_COLOR_PRESETS.crimson;
}

/**
 * Schauplatz-Themes exakt nach docs/05 Abschnitt 2.1 (Erde - Kontinente) & 2.2 (Mond).
 * Alle Kontinente teilen identische Kartenmaße und Spielbalance (rein visuelle Farbthemes).
 */
export const EARTH_CONTINENT_THEMES: Record<EarthContinentId, PlanetTheme> = {
  europa: {
    id: 'earth',
    name: 'Erde (Europa)',
    groundBase: '#5A7054',
    groundAlt: '#455940',
    groundPatch: '#6E6352',
    craterFill: '#4D5E47',
    craterRim: '#687C60',
    mountainBase: '#5B636B',
    mountainMid: '#7D868F',
    mountainPeak: '#CBD5E1',
    gridFine: 'rgba(15, 23, 42, 0.22)',
    gridSector: 'rgba(15, 23, 42, 0.48)',
    zoneNoBuildFill: 'rgba(230, 57, 70, 0.10)',
    zoneNoBuildStroke: 'rgba(230, 57, 70, 0.65)',
    shadowColor: 'rgba(11, 15, 23, 0.45)',
    shadowBlur: 6,
    minimapBg: '#5A7054',
    minimapAlt: '#455940',
    minimapMountain: '#7D868F',
    isLightTerrain: true
  },
  north_america: {
    id: 'earth',
    name: 'Erde (Nordamerika)',
    groundBase: '#636D52',
    groundAlt: '#4D5942',
    groundPatch: '#7A6852',
    craterFill: '#556147',
    craterRim: '#718061',
    mountainBase: '#5C6168',
    mountainMid: '#80858D',
    mountainPeak: '#D1D5DB',
    gridFine: 'rgba(15, 23, 42, 0.22)',
    gridSector: 'rgba(15, 23, 42, 0.48)',
    zoneNoBuildFill: 'rgba(230, 57, 70, 0.10)',
    zoneNoBuildStroke: 'rgba(230, 57, 70, 0.65)',
    shadowColor: 'rgba(11, 15, 23, 0.46)',
    shadowBlur: 6,
    minimapBg: '#636D52',
    minimapAlt: '#4D5942',
    minimapMountain: '#80858D',
    isLightTerrain: true
  },
  arctic: {
    id: 'earth',
    name: 'Erde (Arktis)',
    groundBase: '#6E7F8D',
    groundAlt: '#5B6D7C',
    groundPatch: '#606D78',
    craterFill: '#526373',
    craterRim: '#8396A6',
    mountainBase: '#475569',
    mountainMid: '#7C8EA1',
    mountainPeak: '#E2E8F0',
    gridFine: 'rgba(15, 23, 42, 0.22)',
    gridSector: 'rgba(15, 23, 42, 0.46)',
    zoneNoBuildFill: 'rgba(230, 57, 70, 0.12)',
    zoneNoBuildStroke: 'rgba(230, 57, 70, 0.72)',
    shadowColor: 'rgba(11, 15, 23, 0.42)',
    shadowBlur: 6,
    minimapBg: '#6E7F8D',
    minimapAlt: '#5B6D7C',
    minimapMountain: '#CBD5E1',
    isLightTerrain: true
  },
  desert: {
    id: 'earth',
    name: 'Erde (Wüste)',
    groundBase: '#87765D',
    groundAlt: '#73634D',
    groundPatch: '#675946',
    craterFill: '#6B5C47',
    craterRim: '#99866A',
    mountainBase: '#574D44',
    mountainMid: '#7A6C5E',
    mountainPeak: '#C2B19B',
    gridFine: 'rgba(15, 23, 42, 0.22)',
    gridSector: 'rgba(15, 23, 42, 0.48)',
    zoneNoBuildFill: 'rgba(230, 57, 70, 0.12)',
    zoneNoBuildStroke: 'rgba(230, 57, 70, 0.72)',
    shadowColor: 'rgba(11, 15, 23, 0.46)',
    shadowBlur: 6,
    minimapBg: '#87765D',
    minimapAlt: '#73634D',
    minimapMountain: '#7A6C5E',
    isLightTerrain: true
  }
};

export const EARTH_CONTINENT_LIST: EarthContinentInfo[] = [
  {
    id: 'europa',
    name: 'Europa',
    subtitle: 'Gemäßigte Wiesen & Alpen-Massiv',
    swatchGround: '#5A7054',
    swatchMountain: '#7D868F'
  },
  {
    id: 'north_america',
    name: 'Nordamerika',
    subtitle: 'Prärie-Hochland & Canyon-Pässe',
    swatchGround: '#636D52',
    swatchMountain: '#80858D'
  },
  {
    id: 'arctic',
    name: 'Arktis',
    subtitle: 'Eis-Tundra & Gletschergrate',
    swatchGround: '#6E7F8D',
    swatchMountain: '#CBD5E1'
  },
  {
    id: 'desert',
    name: 'Wüste',
    subtitle: 'Sandstein-Plateau & Basalt-Felsen',
    swatchGround: '#87765D',
    swatchMountain: '#7A6C5E'
  }
];

export const PLANET_THEMES: Record<PlanetId, PlanetTheme> = {
  earth: EARTH_CONTINENT_THEMES.europa,
  moon: {
    id: 'moon',
    name: 'Mond (Kraterbecken)',
    groundBase: '#161B24',
    groundAlt: '#131820',
    groundPatch: '#1A202B',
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
  continent: EarthContinentId = 'europa'
): PlanetTheme {
  if (planet === 'moon') return PLANET_THEMES.moon;
  return EARTH_CONTINENT_THEMES[continent] ?? EARTH_CONTINENT_THEMES.europa;
}

/**
 * Clean Tactical Sci-Fi Basisfarben aus docs/05 Abschnitt 1.2.
 */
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
