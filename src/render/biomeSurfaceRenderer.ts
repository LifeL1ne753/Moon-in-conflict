import type { PlanetTheme } from '../config/themes';
import type { GameMapData } from '../types/game';

/**
 * Zeichnet dezente, biom-authentische Top-Down-Oberflächenakzente für alle 7 Erdkontinente
 * (Viewport-gecullt und erst ab Zoom >= 0.32 aktiv, für stabile Smartphone-Performance).
 */
export function drawEarthBiomeDetails(
  ctx: CanvasRenderingContext2D,
  map: GameMapData,
  theme: PlanetTheme,
  zoom: number,
  minCol: number,
  maxCol: number,
  minRow: number,
  maxRow: number
): void {
  if (zoom < 0.32 || theme.biomeStyle === 'lunar') return;

  const ts = map.tileSize;
  const cols = map.cols;
  const variants = map.terrainVariant;
  const mountains = map.mountainLevel;

  ctx.save();
  ctx.fillStyle = theme.biomeAccent;
  ctx.strokeStyle = theme.biomeAccent;
  ctx.lineWidth = 1.6;

  // Raster in 3×3-Kachelschritten abtasten (schnell & optisch ruhig)
  const startRow = Math.floor(minRow / 3) * 3;
  const startCol = Math.floor(minCol / 3) * 3;

  for (let ty = startRow; ty <= maxRow; ty += 3) {
    if (ty < 0 || ty >= map.rows) continue;
    const rowOff = ty * cols;
    for (let tx = startCol; tx <= maxCol; tx += 3) {
      if (tx < 0 || tx >= cols) continue;
      const idx = rowOff + tx;
      if (mountains[idx] > 0) continue;

      const hash = ((tx * 73856093) ^ (ty * 19349663)) >>> 0;
      if (hash % 5 !== 0) continue;

      const x = tx * ts + ts * 0.5;
      const y = ty * ts + ts * 0.5;
      const v = variants[idx];

      switch (theme.biomeStyle) {
        case 'steppe':
          // Asien: gestufte Hochland-Terrassen
          ctx.strokeRect(x - ts * 0.7, y - ts * 0.35, ts * 1.4, ts * 0.7);
          break;
        case 'savanna':
          // Afrika: windgeformte Dünen- & Savannen-Bögen
          ctx.beginPath();
          ctx.arc(x, y, ts * (0.65 + v * 0.15), 0.15 * Math.PI, 0.85 * Math.PI);
          ctx.stroke();
          break;
        case 'prairie':
          // Nordamerika: sanfte Prärie- & Canyon-Linien
          ctx.beginPath();
          ctx.moveTo(x - ts * 0.8, y - ts * 0.25);
          ctx.lineTo(x + ts * 0.8, y + ts * 0.25);
          ctx.stroke();
          break;
        case 'rainforest':
          // Südamerika: dichte Regenwald-Kronencluster
          ctx.beginPath();
          ctx.arc(x - ts * 0.22, y, ts * 0.42, 0, Math.PI * 2);
          ctx.arc(x + ts * 0.26, y + ts * 0.18, ts * 0.34, 0, Math.PI * 2);
          ctx.fill();
          break;
        case 'ice':
          // Antarktika: Gletscher-Facetten & Eisspalten
          ctx.beginPath();
          ctx.moveTo(x - ts * 0.7, y - ts * 0.4);
          ctx.lineTo(x + ts * 0.1, y);
          ctx.lineTo(x + ts * 0.75, y - ts * 0.35);
          ctx.stroke();
          break;
        case 'temperate':
          // Europa: geordnete Wiesen- & Feldstrukturen
          ctx.fillRect(x - ts * 0.6, y - ts * 0.25, ts * 1.2, ts * 0.5);
          break;
        case 'outback':
          // Australien / Ozeanien: rote Sandstein-Mesa-Ringe
          ctx.beginPath();
          ctx.ellipse(x, y, ts * 0.75, ts * 0.45, 0.2, 0, Math.PI * 2);
          ctx.stroke();
          break;
      }
    }
  }

  ctx.restore();
}
