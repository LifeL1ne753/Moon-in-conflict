import { getUnitDefinition } from '../config';
import type { TeamColorPreset } from '../config/themes';
import type { UnitEntity, Vec2 } from '../types/game';

export type SelectionOverlayState =
  | {
      kind: 'box';
      startWorld: Vec2;
      endWorld: Vec2;
    }
  | {
      kind: 'lasso';
      pointsWorld: Vec2[];
    };

/**
 * Ray-Casting Point-in-Polygon Test für die freie Touch-Lasso-Auswahl.
 */
export function isPointInPolygon(px: number, py: number, polygon: Vec2[]): boolean {
  const n = polygon.length;
  if (n < 3) return false;

  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    const intersects =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

export function isPointInBox(px: number, py: number, start: Vec2, end: Vec2): boolean {
  const minX = Math.min(start.x, end.x);
  const maxX = Math.max(start.x, end.x);
  const minY = Math.min(start.y, end.y);
  const maxY = Math.max(start.y, end.y);
  return px >= minX && px <= maxX && py >= minY && py <= maxY;
}

/**
 * Findet alle eigenen steuerbaren Einheiten innerhalb eines Auswahlrahmens oder einer Lasso-Form.
 */
export function findUnitsInSelectionOverlay(
  units: UnitEntity[],
  overlay: SelectionOverlayState
): UnitEntity[] {
  const matched: UnitEntity[] = [];

  if (overlay.kind === 'box') {
    const minX = Math.min(overlay.startWorld.x, overlay.endWorld.x);
    const maxX = Math.max(overlay.startWorld.x, overlay.endWorld.x);
    const minY = Math.min(overlay.startWorld.y, overlay.endWorld.y);
    const maxY = Math.max(overlay.startWorld.y, overlay.endWorld.y);

    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.owner !== 'player' || u.hp <= 0) continue;
      if (!getUnitDefinition(u.type).controllable) continue;
      if (u.x >= minX && u.x <= maxX && u.y >= minY && u.y <= maxY) {
        matched.push(u);
      }
    }
    return matched;
  }

  // Lasso: schneller AABB-Vortest, danach exakter Point-in-Polygon-Test
  const pts = overlay.pointsWorld;
  if (pts.length < 3) return matched;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.owner !== 'player' || u.hp <= 0) continue;
    if (!getUnitDefinition(u.type).controllable) continue;
    if (u.x < minX || u.x > maxX || u.y < minY || u.y > maxY) continue;
    if (isPointInPolygon(u.x, u.y, pts)) {
      matched.push(u);
    }
  }
  return matched;
}

/**
 * Zeichnet Auswahlrahmen (PC) oder freie Lasso-Linie (Touch) gut sichtbar in Teamfarbe.
 */
export function renderSelectionOverlay(
  ctx: CanvasRenderingContext2D,
  overlay: SelectionOverlayState,
  color: TeamColorPreset,
  zoom: number,
  timeSec: number
): void {
  const invZoom = 1 / Math.max(0.25, zoom);
  const [r, g, b] = color.rgb;

  ctx.save();
  if (overlay.kind === 'box') {
    const x = Math.min(overlay.startWorld.x, overlay.endWorld.x);
    const y = Math.min(overlay.startWorld.y, overlay.endWorld.y);
    const w = Math.abs(overlay.endWorld.x - overlay.startWorld.x);
    const h = Math.abs(overlay.endWorld.y - overlay.startWorld.y);

    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.16)`;
    ctx.fillRect(x, y, w, h);

    ctx.strokeStyle = 'rgba(11, 15, 23, 0.72)';
    ctx.lineWidth = 4 * invZoom;
    ctx.strokeRect(x, y, w, h);

    ctx.strokeStyle = color.highlight;
    ctx.lineWidth = 2 * invZoom;
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
    return;
  }

  const pts = overlay.pointsWorld;
  if (pts.length < 2) {
    ctx.restore();
    return;
  }

  // Gefüllte geschlossene Lasso-Fläche
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.closePath();
  ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.18)`;
  ctx.fill();

  // Gestrichelte Schließlinie vom aktuellen Finger zurück zum Startpunkt
  if (pts.length >= 3) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    ctx.lineTo(pts[0].x, pts[0].y);
    ctx.setLineDash([7 * invZoom, 6 * invZoom]);
    ctx.lineDashOffset = -timeSec * 28 * invZoom;
    ctx.strokeStyle = color.glow;
    ctx.lineWidth = 2 * invZoom;
    ctx.stroke();
    ctx.restore();
  }

  // Gezeichnete Haupt-Lasso-Linie mit dunkler Kontur + Teamfarben-Kern
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(11, 15, 23, 0.78)';
  ctx.lineWidth = 5 * invZoom;
  ctx.stroke();

  ctx.strokeStyle = color.highlight;
  ctx.lineWidth = 2.6 * invZoom;
  ctx.stroke();
  ctx.restore();
}
