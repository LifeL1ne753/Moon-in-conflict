/**
 * Prozedurale Clean-Tactical-Sci-Fi Canvas-Texturen für Erde & Mond in der 3D-Orbit-Ansicht.
 */
export function createEarthTexture(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0F2744';
  ctx.fillRect(0, 0, 512, 256);

  ctx.fillStyle = '#4B6348';
  for (const [x, y, rx, ry] of [
    [258, 72, 46, 30], // Europa
    [268, 140, 38, 46], // Afrika
    [355, 86, 68, 42], // Asien
    [125, 82, 52, 34], // Nordamerika
    [160, 162, 30, 44] // Südamerika
  ]) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.18)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= 512; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }
  for (let y = 0; y <= 256; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }
  return c;
}

export function createMoonTexture(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1E2533';
  ctx.fillRect(0, 0, 512, 256);

  for (let i = 0; i < 42; i++) {
    const x = (i * 97) % 512;
    const y = 24 + ((i * 53) % 208);
    const r = 8 + (i % 5) * 6;
    ctx.fillStyle = '#141923';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(34, 211, 238, 0.55)';
  for (const [x, y] of [
    [150, 140],
    [256, 128],
    [350, 110],
    [210, 95]
  ]) {
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  return c;
}

export function buildStarPositions(count: number): Float32Array {
  const starPositions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const r = 28 + Math.random() * 40;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPositions[i * 3 + 1] = r * Math.cos(phi);
    starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  return starPositions;
}
