import type {
  OrbitalTransitMission,
  OwnerId,
  PlanetId,
  PlayerEconomy
} from '../types/game';
import { setFootprintBlocked } from './buildingLifecycle';
import { recalculateEconomyStats } from './economy';
import type { PlanetWorldState } from './matchState';

/**
 * Überträgt nach Ablauf der 30s-Disconnect-Kulanzzeit im 2v2 alle Einheiten, Gebäude,
 * Zonen, Orbital-Missionen und Ressourcen des getrennten Spielers temporär an seinen
 * Teamkollegen (`originalOwner` bleibt für nahtlose Wiederherstellung beim Reconnect erhalten).
 */
export function delegateOwnerAssetsToTeammate(
  fromOwner: OwnerId,
  toOwner: OwnerId,
  planets: Record<PlanetId, PlanetWorldState>,
  economies: Record<OwnerId, PlayerEconomy>,
  orbitalMissions: OrbitalTransitMission[]
): void {
  for (const world of [planets.earth, planets.moon]) {
    for (const b of world.buildings) {
      if (b.owner !== fromOwner) continue;
      b.originalOwner = b.originalOwner ?? fromOwner;
      b.owner = toOwner;
      if (b.status === 'completed') {
        setFootprintBlocked(world.map, b.footprint, 2, toOwner);
      }
    }

    for (const u of world.units) {
      if (u.owner !== fromOwner) continue;
      u.originalOwner = u.originalOwner ?? fromOwner;
      u.owner = toOwner;
      for (const c of u.cargo) {
        c.originalOwner = c.originalOwner ?? fromOwner;
        c.owner = toOwner;
      }
    }

    for (const z of world.map.zones) {
      if (z.owner !== fromOwner) continue;
      z.originalOwner = z.originalOwner ?? fromOwner;
      z.owner = toOwner;
    }

    for (const hq of world.map.hqs) {
      if (hq.owner === fromOwner) {
        hq.owner = toOwner;
      }
    }
    world.fog[toOwner].dirty = true;
  }

  for (const m of orbitalMissions) {
    if (m.unit.owner !== fromOwner) continue;
    m.unit.originalOwner = m.unit.originalOwner ?? fromOwner;
    m.unit.owner = toOwner;
    for (const c of m.unit.cargo) {
      c.originalOwner = c.originalOwner ?? fromOwner;
      c.owner = toOwner;
    }
  }

  const fromEcon = economies[fromOwner];
  const toEcon = economies[toOwner];
  toEcon.metalEarth += fromEcon.metalEarth;
  toEcon.metalMoon += fromEcon.metalMoon;
  toEcon.he3Earth += fromEcon.he3Earth;
  fromEcon.metalEarth = 0;
  fromEcon.metalMoon = 0;
  fromEcon.he3Earth = 0;

  recalculateEconomyStats(toEcon, planets.earth.buildings, planets.moon.buildings);
  recalculateEconomyStats(fromEcon, planets.earth.buildings, planets.moon.buildings);
}

/**
 * Gibt beim Reconnect eines zuvor getrennten 2v2-Spielers alle delegierten Einheiten,
 * Gebäude, Zonen, Orbital-Missionen und einen fairen Ressourcenanteil zurück.
 */
export function restoreDelegatedAssetsToOwner(
  owner: OwnerId,
  fromTeammate: OwnerId,
  planets: Record<PlanetId, PlanetWorldState>,
  economies: Record<OwnerId, PlayerEconomy>,
  orbitalMissions: OrbitalTransitMission[]
): void {
  for (const world of [planets.earth, planets.moon]) {
    for (const b of world.buildings) {
      if (b.originalOwner !== owner) continue;
      b.owner = owner;
      delete b.originalOwner;
      if (b.status === 'completed') {
        setFootprintBlocked(world.map, b.footprint, 2, owner);
      }
    }

    for (const u of world.units) {
      if (u.originalOwner !== owner) continue;
      u.owner = owner;
      delete u.originalOwner;
      for (const c of u.cargo) {
        if (c.originalOwner === owner) {
          c.owner = owner;
          delete c.originalOwner;
        }
      }
    }

    for (const z of world.map.zones) {
      if (z.originalOwner !== owner) continue;
      z.owner = owner;
      delete z.originalOwner;
    }

    for (const hq of world.map.hqs) {
      if (hq.buildZone.owner === owner) {
        hq.owner = owner;
      }
    }
    world.fog[owner].dirty = true;
  }

  for (const m of orbitalMissions) {
    if (m.unit.originalOwner !== owner) continue;
    m.unit.owner = owner;
    delete m.unit.originalOwner;
    for (const c of m.unit.cargo) {
      if (c.originalOwner === owner) {
        c.owner = owner;
        delete c.originalOwner;
      }
    }
  }

  // Fairen Ressourcenanteil (50 % des aktuellen Team-Bestands) an den zurückgekehrten Spieler übergeben
  const mateEcon = economies[fromTeammate];
  const ownEcon = economies[owner];
  const shareEarth = Math.floor(mateEcon.metalEarth * 0.5);
  const shareMoon = Math.floor(mateEcon.metalMoon * 0.5);
  const shareHe3 = Math.floor(mateEcon.he3Earth * 0.5);

  mateEcon.metalEarth -= shareEarth;
  ownEcon.metalEarth += shareEarth;
  mateEcon.metalMoon -= shareMoon;
  ownEcon.metalMoon += shareMoon;
  mateEcon.he3Earth -= shareHe3;
  ownEcon.he3Earth += shareHe3;

  recalculateEconomyStats(mateEcon, planets.earth.buildings, planets.moon.buildings);
  recalculateEconomyStats(ownEcon, planets.earth.buildings, planets.moon.buildings);
}
