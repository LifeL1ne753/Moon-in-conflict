import { TACTICAL_COLORS, type TeamColorPreset } from '../config/themes';

/** Kampfdrohne / Gunship: Quad-Rotor-Gondeln mit Teamfarben-Ringen */
export function drawGunship(
  ctx: CanvasRenderingContext2D,
  angle: number,
  color: TeamColorPreset,
  timeSec: number
): void {
  ctx.rotate(angle);
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-11, -13);
  ctx.lineTo(11, 13);
  ctx.moveTo(-11, 13);
  ctx.lineTo(11, -13);
  ctx.stroke();
  ctx.strokeStyle = TACTICAL_COLORS.hullTrim;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  const bladeAngle = timeSec * 18;
  for (const [rx, ry] of [
    [11, -13],
    [11, 13],
    [-11, -13],
    [-11, 13]
  ]) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.beginPath();
    ctx.arc(rx, ry, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = color.glow;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(rx - Math.cos(bladeAngle) * 5.5, ry - Math.sin(bladeAngle) * 5.5);
    ctx.lineTo(rx + Math.cos(bladeAngle) * 5.5, ry + Math.sin(bladeAngle) * 5.5);
    ctx.stroke();
  }

  ctx.fillStyle = TACTICAL_COLORS.hullMid;
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(16, 0);
  ctx.lineTo(6, -7);
  ctx.lineTo(-14, -5.5);
  ctx.lineTo(-16, 0);
  ctx.lineTo(-14, 5.5);
  ctx.lineTo(6, 7);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = color.highlight;
  ctx.beginPath();
  ctx.moveTo(11, 0);
  ctx.lineTo(4, -3.2);
  ctx.lineTo(-5, -2.5);
  ctx.lineTo(-5, 2.5);
  ctx.lineTo(4, 3.2);
  ctx.closePath();
  ctx.fill();
}

/** Abfangjäger (docs/02 Abschnitt 3.3): Pfeilflügler mit leuchtenden Flügelkanten & Nachbrenner */
export function drawInterceptor(
  ctx: CanvasRenderingContext2D,
  angle: number,
  color: TeamColorPreset,
  timeSec: number
): void {
  ctx.rotate(angle);

  const flame = 6 + 3 * Math.sin(timeSec * 22);
  ctx.fillStyle = color.highlight;
  ctx.beginPath();
  ctx.moveTo(-13, -3.5);
  ctx.lineTo(-13 - flame, 0);
  ctx.lineTo(-13, 3.5);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = TACTICAL_COLORS.hullMid;
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(18, 0);
  ctx.lineTo(-9, -15);
  ctx.lineTo(-14, -10);
  ctx.lineTo(-11, 0);
  ctx.lineTo(-14, 10);
  ctx.lineTo(-9, 15);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = color.highlight;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(10, -2);
  ctx.lineTo(-8, -13);
  ctx.moveTo(10, 2);
  ctx.lineTo(-8, 13);
  ctx.stroke();

  ctx.fillStyle = color.glow;
  ctx.beginPath();
  ctx.ellipse(5, 0, 5, 2.4, 0, 0, Math.PI * 2);
  ctx.fill();
}

/** Taktischer Transporter / Dropship (docs/02 Abschnitt 3.3): Breiter VTOL-Rumpf, Stummelflügel */
export function drawDropship(
  ctx: CanvasRenderingContext2D,
  angle: number,
  color: TeamColorPreset,
  timeSec: number
): void {
  ctx.rotate(angle);

  const glow = 0.75 + 0.25 * Math.sin(timeSec * 16);
  ctx.fillStyle = color.highlight;
  ctx.globalAlpha = glow;
  ctx.fillRect(-20, -9, 5, 4.5);
  ctx.fillRect(-20, 4.5, 5, 4.5);
  ctx.globalAlpha = 1;

  ctx.fillStyle = TACTICAL_COLORS.hullDark;
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2.2;
  ctx.fillRect(-8, -18, 14, 36);
  ctx.strokeRect(-8, -18, 14, 36);

  ctx.fillStyle = TACTICAL_COLORS.hullMid;
  ctx.beginPath();
  ctx.roundRect(-16, -10.5, 33, 21, 5);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = TACTICAL_COLORS.hullDark;
  ctx.fillRect(-11, -6.5, 16, 13);
  ctx.strokeStyle = color.glow;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(-11, -6.5, 16, 13);

  ctx.fillStyle = color.highlight;
  ctx.fillRect(9, -6, 4.5, 12);
}

/**
 * Orbital-Transporter (docs/02 Abschnitt 3.3):
 * Massives Raumschiff mit 3 leuchtenden Haupttriebwerken und 4 modularen Frachtcontainern in Teamfarbe.
 */
export function drawOrbitalTransporter(
  ctx: CanvasRenderingContext2D,
  angle: number,
  color: TeamColorPreset,
  timeSec: number,
  hasHqKit: boolean
): void {
  ctx.rotate(angle);

  // 3 leuchtende Haupttriebwerke am Heck
  const thrust = 0.72 + 0.28 * Math.sin(timeSec * 20);
  ctx.fillStyle = color.highlight;
  ctx.globalAlpha = thrust;
  for (const ty of [-10, 0, 10]) {
    ctx.beginPath();
    ctx.moveTo(-22, ty - 2.6);
    ctx.lineTo(-22 - 7 * thrust, ty);
    ctx.lineTo(-22, ty + 2.6);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Massiver Raumschiff-Rumpf + seitliche Ausleger
  ctx.fillStyle = TACTICAL_COLORS.hullDark;
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2.5;
  ctx.fillRect(-20, -18, 28, 36);
  ctx.strokeRect(-20, -18, 28, 36);

  ctx.fillStyle = TACTICAL_COLORS.hullMid;
  ctx.beginPath();
  ctx.moveTo(23, 0);
  ctx.lineTo(12, -13);
  ctx.lineTo(-21, -13);
  ctx.lineTo(-21, 13);
  ctx.lineTo(12, 13);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // 4 modulare Frachtcontainer in Teamfarbe
  for (const [cx, cy] of [
    [-11, -7.5],
    [1, -7.5],
    [-11, 2.2],
    [1, 2.2]
  ]) {
    ctx.fillStyle = hasHqKit ? '#F59E0B' : color.primary;
    ctx.fillRect(cx, cy, 9, 5.2);
    ctx.strokeStyle = TACTICAL_COLORS.outline;
    ctx.lineWidth = 1.4;
    ctx.strokeRect(cx, cy, 9, 5.2);
  }

  // Brücke
  ctx.fillStyle = color.highlight;
  ctx.fillRect(12, -4.5, 5, 9);
}

/**
 * Autonomer Erzsammler (docs/02 & docs/05 Abschnitt 4):
 * Schwerlast-Sammler (#2B3544) mit gelb-schwarzer Frontschaufel, Teamfarben-Leuchtstreifen
 * auf der Kabine und offener Heck-Ladefläche (füllt sich golden-metallisch gemäß cargoRatio).
 */
export function drawOreHarvester(
  ctx: CanvasRenderingContext2D,
  angle: number,
  color: TeamColorPreset,
  cargoRatio: number
): void {
  ctx.rotate(angle);

  ctx.fillStyle = '#0F172A';
  for (const [wx, wy] of [
    [6, -13],
    [6, 8.5],
    [-11, -13],
    [-11, 8.5]
  ]) {
    ctx.fillRect(wx - 4, wy, 9.5, 4.5);
  }

  ctx.fillStyle = TACTICAL_COLORS.hazardYellow;
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2;
  ctx.fillRect(11, -11, 6.5, 22);
  ctx.strokeRect(11, -11, 6.5, 22);
  ctx.fillStyle = TACTICAL_COLORS.hazardDark;
  ctx.fillRect(12.5, -8, 3.5, 4);
  ctx.fillRect(12.5, -1, 3.5, 4);
  ctx.fillRect(12.5, 6, 3.5, 3.5);

  ctx.fillStyle = TACTICAL_COLORS.hullMid;
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.roundRect(-16, -10.5, 28, 21, 3);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = TACTICAL_COLORS.hullLight;
  ctx.fillRect(3, -8, 7.5, 16);
  ctx.strokeRect(3, -8, 7.5, 16);
  ctx.fillStyle = color.highlight;
  ctx.fillRect(5.2, -6.5, 3, 13);

  ctx.fillStyle = '#141A24';
  ctx.fillRect(-13.5, -7.5, 14.5, 15);
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(-13.5, -7.5, 14.5, 15);

  if (cargoRatio > 0.02) {
    const fillW = Math.max(2, 12.5 * Math.min(1, cargoRatio));
    ctx.fillStyle = '#D99B26';
    ctx.fillRect(-12.5, -6.5, fillW, 13);
    ctx.fillStyle = '#FDE68A';
    ctx.fillRect(-11.5, -4.5, fillW * 0.72, 4);
  }
}

/**
 * 2v2 Team-Versorgungstransporter: Unbewaffneter VTOL-Kurier in Teamfarbe mit
 * gut sichtbarem Frachtcontainer (Gold = Metall, Cyan = ³He, Smaragd = Energie-Kondensator).
 */
export function drawTeamSupplyTransporter(
  ctx: CanvasRenderingContext2D,
  angle: number,
  color: TeamColorPreset,
  timeSec: number,
  cargoKind: 'metal' | 'he3' | 'energy_capacitor'
): void {
  ctx.rotate(angle);

  const glow = 0.72 + 0.28 * Math.sin(timeSec * 18);
  ctx.fillStyle = color.highlight;
  ctx.globalAlpha = glow;
  ctx.fillRect(-19, -8.5, 4.5, 4);
  ctx.fillRect(-19, 4.5, 4.5, 4);
  ctx.globalAlpha = 1;

  // VTOL-Auslegerflügel mit Teamfarben-Markierung
  ctx.fillStyle = TACTICAL_COLORS.hullDark;
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 2.1;
  ctx.fillRect(-6, -17, 10, 34);
  ctx.strokeRect(-6, -17, 10, 34);

  ctx.fillStyle = color.primary;
  ctx.fillRect(-3, -15, 4, 30);

  // Schlanker Kurier-Rumpf
  ctx.fillStyle = TACTICAL_COLORS.hullMid;
  ctx.beginPath();
  ctx.moveTo(17, 0);
  ctx.lineTo(9, -8.5);
  ctx.lineTo(-15, -8.5);
  ctx.lineTo(-15, 8.5);
  ctx.lineTo(9, 8.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Leuchtender Frachtcontainer mittig
  const podFill =
    cargoKind === 'he3' ? '#22D3EE' : cargoKind === 'energy_capacitor' ? '#4ADE80' : '#F59E0B';
  ctx.fillStyle = podFill;
  ctx.fillRect(-10, -5, 14, 10);
  ctx.strokeStyle = TACTICAL_COLORS.outline;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(-10, -5, 14, 10);

  // Teamfarben-Cockpit
  ctx.fillStyle = color.highlight;
  ctx.fillRect(8, -4, 4.5, 8);
}
