/**
 * Pure geometry helpers for manga panel polygons.
 * Zero DOM dependencies so this module can be reused across projects or Node tests.
 */

/**
 * Compute signed shoelace area (positive if clockwise in screen Y-down coords).
 * @param {Array<{x:number, y:number}>} points
 * @returns {number}
 */
export function signedPolygonArea(points) {
  const n = points.length;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum * 0.5;
}

/**
 * Compute absolute area of a polygon.
 * @param {Array<{x:number, y:number}>} points
 * @returns {number}
 */
export function polygonArea(points) {
  return Math.abs(signedPolygonArea(points));
}

/**
 * Compute axis-aligned bounding box of a polygon.
 * @param {Array<{x:number, y:number}>} points
 */
export function polygonBounds(points) {
  if (!points || points.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Compute centroid of a polygon (falls back to vertex average if degenerate).
 * @param {Array<{x:number, y:number}>} points
 */
export function polygonCentroid(points) {
  const n = points.length;
  if (n === 0) return { x: 0, y: 0 };
  if (n < 3) {
    let sx = 0;
    let sy = 0;
    for (const p of points) {
      sx += p.x;
      sy += p.y;
    }
    return { x: sx / n, y: sy / n };
  }
  let cx = 0;
  let cy = 0;
  let twiceArea = 0;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const cross = a.x * b.y - b.x * a.y;
    twiceArea += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  if (Math.abs(twiceArea) < 1e-6) {
    let sx = 0;
    let sy = 0;
    for (const p of points) {
      sx += p.x;
      sy += p.y;
    }
    return { x: sx / n, y: sy / n };
  }
  const factor = 1 / (3 * twiceArea);
  return { x: cx * factor, y: cy * factor };
}

/**
 * Ray-casting point-in-polygon check.
 * @param {{x:number, y:number}} pt
 * @param {Array<{x:number, y:number}>} points
 * @returns {boolean}
 */
export function pointInPolygon(pt, points) {
  const n = points.length;
  if (n < 3) return false;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = points[i].x;
    const yi = points[i].y;
    const xj = points[j].x;
    const yj = points[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Perpendicular distance and projection from point pt to line segment ab.
 */
export function distanceToSegment(pt, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) {
    return {
      distance: Math.hypot(pt.x - a.x, pt.y - a.y),
      projectedPoint: { x: a.x, y: a.y },
      t: 0,
    };
  }
  let t = ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const px = a.x + t * dx;
  const py = a.y + t * dy;
  return {
    distance: Math.hypot(pt.x - px, pt.y - py),
    projectedPoint: { x: px, y: py },
    t,
  };
}

/**
 * Find the closest polygon edge to pt.
 * @param {{x:number, y:number}} pt
 * @param {Array<{x:number, y:number}>} points
 */
export function closestEdge(pt, points) {
  const n = points.length;
  if (n < 2) {
    return { edgeIndex: -1, distance: Infinity, projectedPoint: { x: pt.x, y: pt.y } };
  }
  let bestIndex = 0;
  let bestDist = Infinity;
  let bestProj = { x: pt.x, y: pt.y };
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const res = distanceToSegment(pt, a, b);
    if (res.distance < bestDist) {
      bestDist = res.distance;
      bestIndex = i;
      bestProj = res.projectedPoint;
    }
  }
  return { edgeIndex: bestIndex, distance: bestDist, projectedPoint: bestProj };
}

/**
 * Compute perimeter of a closed polygon.
 * @param {Array<{x:number, y:number}>} points
 * @returns {number}
 */
export function polygonPerimeter(points) {
  const n = points.length;
  if (n < 2) return 0;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return total;
}

function perpendicularDistance(pt, lineStart, lineEnd) {
  const dx = lineEnd.x - lineStart.x;
  const dy = lineEnd.y - lineStart.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-12) return Math.hypot(pt.x - lineStart.x, pt.y - lineStart.y);
  return Math.abs(dy * pt.x - dx * pt.y + lineEnd.x * lineStart.y - lineEnd.y * lineStart.x) / len;
}

function douglasPeuckerOpen(chain, epsilon) {
  if (chain.length <= 2) return chain.slice();
  let maxDist = -1;
  let maxIdx = 0;
  const first = chain[0];
  const last = chain[chain.length - 1];
  for (let i = 1; i < chain.length - 1; i++) {
    const d = perpendicularDistance(chain[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      maxIdx = i;
    }
  }
  if (maxDist > epsilon) {
    const left = douglasPeuckerOpen(chain.slice(0, maxIdx + 1), epsilon);
    const right = douglasPeuckerOpen(chain.slice(maxIdx), epsilon);
    return left.slice(0, -1).concat(right);
  }
  return [first, last];
}

/**
 * Closed-loop Douglas-Peucker simplification.
 * Splits the ring at the two farthest vertices so corners aren't lost at an arbitrary seam.
 * @param {Array<{x:number, y:number}>} points
 * @param {number} epsilon
 * @returns {Array<{x:number, y:number}>}
 */
export function simplifyPolygon(points, epsilon) {
  if (!points || points.length <= 3) return (points || []).map((p) => ({ x: p.x, y: p.y }));
  const n = points.length;

  // Find vertex farthest from centroid as first anchor, then vertex farthest from it
  const c = polygonCentroid(points);
  let idxA = 0;
  let bestDistA = -1;
  for (let i = 0; i < n; i++) {
    const d = (points[i].x - c.x) ** 2 + (points[i].y - c.y) ** 2;
    if (d > bestDistA) {
      bestDistA = d;
      idxA = i;
    }
  }
  let idxB = (idxA + Math.floor(n / 2)) % n;
  let bestDistB = -1;
  for (let i = 0; i < n; i++) {
    if (i === idxA) continue;
    const d = (points[i].x - points[idxA].x) ** 2 + (points[i].y - points[idxA].y) ** 2;
    if (d > bestDistB) {
      bestDistB = d;
      idxB = i;
    }
  }

  const chain1 = [];
  for (let i = idxA; ; i = (i + 1) % n) {
    chain1.push(points[i]);
    if (i === idxB) break;
  }
  const chain2 = [];
  for (let i = idxB; ; i = (i + 1) % n) {
    chain2.push(points[i]);
    if (i === idxA) break;
  }

  const simp1 = douglasPeuckerOpen(chain1, epsilon);
  const simp2 = douglasPeuckerOpen(chain2, epsilon);
  const merged = simp1.slice(0, -1).concat(simp2.slice(0, -1)).map((p) => ({ x: p.x, y: p.y }));

  if (merged.length < 3) {
    // Fallback with smaller epsilon
    const fallback = simplifyPolygon(points, epsilon * 0.35);
    return fallback.length >= 3 ? fallback : points.slice(0, 3).map((p) => ({ x: p.x, y: p.y }));
  }
  return merged;
}

/**
 * Andrew's monotone chain convex hull.
 * Used to merge multiple selected panels into one bounding polygon.
 * @param {Array<{x:number, y:number}>} points
 * @returns {Array<{x:number, y:number}>}
 */
export function convexHull(points) {
  if (!points || points.length < 3) return (points || []).map((p) => ({ x: p.x, y: p.y }));
  const sorted = points
    .map((p) => ({ x: p.x, y: p.y }))
    .sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));

  // Deduplicate exact points
  const unique = [];
  for (const p of sorted) {
    const prev = unique[unique.length - 1];
    if (!prev || Math.abs(prev.x - p.x) > 1e-6 || Math.abs(prev.y - p.y) > 1e-6) {
      unique.push(p);
    }
  }
  if (unique.length < 3) return unique;

  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower = [];
  for (const p of unique) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper = [];
  for (let i = unique.length - 1; i >= 0; i--) {
    const p = unique[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/**
 * Expand (or shrink if padding < 0) a polygon along averaged outward edge normals,
 * clamped to [0, maxW] x [0, maxH].
 * @param {Array<{x:number, y:number}>} points
 * @param {number} padding
 * @param {number} maxW
 * @param {number} maxH
 * @returns {Array<{x:number, y:number}>}
 */
export function expandPolygon(points, padding, maxW = Infinity, maxH = Infinity) {
  const n = points.length;
  if (n < 3) return points.map((p) => ({ x: p.x, y: p.y }));

  const clampX = (x) => Math.max(0, Math.min(maxW, Math.round(x)));
  const clampY = (y) => Math.max(0, Math.min(maxH, Math.round(y)));

  if (!padding) {
    return points.map((p) => ({ x: clampX(p.x), y: clampY(p.y) }));
  }

  // Determine orientation via signed area: if signedArea > 0, (dx, dy) rotated +90deg?
  // In screen coords (Y down): signedArea = sum(x_i*y_{i+1} - x_{i+1}*y_i)/2.
  // For CW square (0,0)->(10,0)->(10,10)->(0,10): signedArea > 0.
  // Edge (0,0)->(10,0) has dx=10, dy=0. Outward normal is (0, -1) = (dy, -dx).
  const sign = signedPolygonArea(points) >= 0 ? 1 : -1;

  const edgeNormals = [];
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    edgeNormals.push({
      nx: (sign * dy) / len,
      ny: (-sign * dx) / len,
    });
  }

  const out = [];
  for (let i = 0; i < n; i++) {
    const nPrev = edgeNormals[(i - 1 + n) % n];
    const nCurr = edgeNormals[i];
    let ax = nPrev.nx + nCurr.nx;
    let ay = nPrev.ny + nCurr.ny;
    const len = Math.hypot(ax, ay);
    if (len < 1e-4) {
      out.push({ x: clampX(points[i].x), y: clampY(points[i].y) });
      continue;
    }
    ax /= len;
    ay /= len;
    // Miter scale so straight-edge offset equals padding, capped to avoid spikes on acute angles
    const dot = nPrev.nx * ax + nPrev.ny * ay;
    const miter = dot > 0.45 ? padding / dot : padding * 1.5;
    out.push({
      x: clampX(points[i].x + ax * miter),
      y: clampY(points[i].y + ay * miter),
    });
  }
  return out;
}

/**
 * Sort panels in manga reading order ('rtl' = right-to-left top-to-bottom, 'ltr' = left-to-right).
 * Groups panels into horizontal row bands based on vertical overlap before sorting horizontally.
 * @template {{ points: Array<{x:number, y:number}> }} T
 * @param {T[]} panels
 * @param {'rtl'|'ltr'} direction
 * @returns {T[]}
 */
export function sortPanelsReadingOrder(panels, direction = 'rtl') {
  if (!panels || panels.length <= 1) return (panels || []).slice();

  const items = panels.map((panel) => {
    const b = polygonBounds(panel.points);
    return {
      panel,
      minY: b.minY,
      maxY: b.maxY,
      height: Math.max(1, b.height),
      centerX: (b.minX + b.maxX) * 0.5,
      centerY: (b.minY + b.maxY) * 0.5,
    };
  });

  // Sort top-to-bottom first to build transitive row groups
  items.sort((a, b) => a.minY - b.minY || a.centerY - b.centerY);

  const rows = [];
  for (const item of items) {
    let placed = false;
    for (const row of rows) {
      const overlap = Math.min(row.maxY, item.maxY) - Math.max(row.minY, item.minY);
      const minH = Math.min(row.maxY - row.minY, item.height);
      if (overlap > minH * 0.35) {
        row.items.push(item);
        row.minY = Math.min(row.minY, item.minY);
        row.maxY = Math.max(row.maxY, item.maxY);
        placed = true;
        break;
      }
    }
    if (!placed) {
      rows.push({
        minY: item.minY,
        maxY: item.maxY,
        items: [item],
      });
    }
  }

  rows.sort((a, b) => a.minY - b.minY);

  const sorted = [];
  for (const row of rows) {
    row.items.sort((a, b) =>
      direction === 'rtl' ? b.centerX - a.centerX : a.centerX - b.centerX
    );
    for (const item of row.items) {
      sorted.push(item.panel);
    }
  }
  return sorted;
}
