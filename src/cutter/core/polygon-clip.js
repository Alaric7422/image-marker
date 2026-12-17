import polygonClipping from 'polygon-clipping';
import { distanceToSegment, polygonArea, polygonBounds } from './geometry.js';

const pc = polygonClipping.default || polygonClipping;

function clonePoints(points) {
  return points.map((p) => ({ x: p.x, y: p.y }));
}

function boundsOverlap(a, b) {
  return !(a.maxX <= b.minX || b.maxX <= a.minX || a.maxY <= b.minY || b.maxY <= a.minY);
}

function toClosedRing(points) {
  const ring = [];
  for (const p of points) {
    const prev = ring[ring.length - 1];
    if (!prev || Math.hypot(p.x - prev[0], p.y - prev[1]) > 1e-4) {
      ring.push([p.x, p.y]);
    }
  }
  if (ring.length >= 2) {
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) > 1e-4) {
      ring.push([first[0], first[1]]);
    }
  }
  return ring;
}

/**
 * Convert polygon-clipping ring [[x,y], ...] back to clean Array<{x,y}>.
 */
export function cleanRing(ring) {
  if (!ring || ring.length < 3) return [];
  const pts = ring.map(([x, y]) => ({
    x: Math.round(x * 100) / 100,
    y: Math.round(y * 100) / 100,
  }));

  // Remove closing duplicate if present
  if (
    pts.length > 1 &&
    Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 1e-3
  ) {
    pts.pop();
  }

  // Deduplicate consecutive near-identical vertices
  const deduped = [];
  for (const p of pts) {
    const prev = deduped[deduped.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) >= 1.5) {
      deduped.push(p);
    }
  }
  if (
    deduped.length > 3 &&
    Math.hypot(
      deduped[0].x - deduped[deduped.length - 1].x,
      deduped[0].y - deduped[deduped.length - 1].y
    ) < 1.5
  ) {
    deduped.pop();
  }

  if (deduped.length <= 3) return deduped;

  // Remove nearly collinear midpoints
  const simplified = [];
  const n = deduped.length;
  for (let i = 0; i < n; i++) {
    const prev = deduped[(i - 1 + n) % n];
    const curr = deduped[i];
    const next = deduped[(i + 1) % n];
    const { distance } = distanceToSegment(curr, prev, next);
    if (distance >= 0.75 || simplified.length + (n - i) <= 3) {
      simplified.push(curr);
    }
  }

  return simplified.length >= 3 ? simplified : deduped;
}

/**
 * Subtract one or more clip polygons from subjectPoints.
 * Returns the largest surviving outer ring as Array<{x,y}>,
 * or null if completely covered / below minimum area.
 * @param {Array<{x:number,y:number}>} subjectPoints
 * @param {Array<Array<{x:number,y:number}>>} clipPolygons
 * @returns {Array<{x:number,y:number}> | null}
 */
export function subtractPolygons(subjectPoints, clipPolygons) {
  if (!subjectPoints || subjectPoints.length < 3) return null;
  if (!clipPolygons || clipPolygons.length === 0) return clonePoints(subjectPoints);

  const subjBounds = polygonBounds(subjectPoints);
  const overlapping = [];
  for (const clip of clipPolygons) {
    if (!clip || clip.length < 3) continue;
    if (boundsOverlap(subjBounds, polygonBounds(clip))) {
      const ring = toClosedRing(clip);
      if (ring.length >= 4) overlapping.push([[ring]]);
    }
  }

  if (overlapping.length === 0) return clonePoints(subjectPoints);

  const subjRing = toClosedRing(subjectPoints);
  if (subjRing.length < 4) return clonePoints(subjectPoints);

  let diffResult;
  try {
    diffResult = pc.difference([[subjRing]], ...overlapping);
  } catch {
    return clonePoints(subjectPoints);
  }

  if (!diffResult || diffResult.length === 0) return null;

  let bestRing = null;
  let bestArea = 0;
  for (const poly of diffResult) {
    const outer = poly[0];
    if (!outer || outer.length < 4) continue;
    const cleaned = cleanRing(outer);
    if (cleaned.length < 3) continue;
    const area = polygonArea(cleaned);
    if (area > bestArea) {
      bestArea = area;
      bestRing = cleaned;
    }
  }

  if (!bestRing || bestArea < 150) return null;
  return bestRing;
}

/**
 * Resolve elastic non-overlapping collisions across panels.
 * Higher `editSeq` panels keep priority and carve concave indentations out of
 * lower `editSeq` panels' `basePoints`. When higher-priority panels move away,
 * lower-priority panels automatically restore toward their `basePoints`.
 * @param {Array<{id:string, points:Array, basePoints?:Array, editSeq?:number}>} panels
 */
export function resolvePanelCollisions(panels) {
  if (!panels || panels.length <= 1) return;

  // Ensure every panel has basePoints
  for (const p of panels) {
    if (!p.basePoints || p.basePoints.length < 3) {
      p.basePoints = clonePoints(p.points);
    }
  }

  // Sort processing order by descending editSeq so higher-priority panels settle first
  const ordered = [...panels].sort((a, b) => (b.editSeq || 0) - (a.editSeq || 0));

  for (const panel of ordered) {
    const seq = panel.editSeq || 0;
    const higherClips = [];
    for (const other of ordered) {
      if (other.id === panel.id) continue;
      if ((other.editSeq || 0) > seq && other.points && other.points.length >= 3) {
        higherClips.push(other.points);
      }
    }

    if (higherClips.length === 0) {
      panel.points = clonePoints(panel.basePoints);
    } else {
      const carved = subtractPolygons(panel.basePoints, higherClips);
      if (carved && carved.length >= 3) {
        panel.points = carved;
      }
      // If completely covered (carved === null), retain last points so panel isn't lost
      // and can still recover from basePoints when the overlapping panel pulls back.
    }
  }
}

/**
 * Split a polygon into 2+ flush (0px gap) polygons along an open polyline.
 * Returns null if the polyline does not cleanly bisect the polygon into >= 2 pieces.
 * @param {Array<{x:number,y:number}>} subjectPoints
 * @param {Array<{x:number,y:number}>} polylinePoints
 * @returns {Array<Array<{x:number,y:number}>> | null}
 */
export function splitPolygonByPolyline(subjectPoints, polylinePoints) {
  if (!subjectPoints || subjectPoints.length < 3) return null;
  if (!polylinePoints || polylinePoints.length < 2) return null;

  // Deduplicate consecutive near-identical points (< 1px)
  const pts = [];
  for (const p of polylinePoints) {
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) >= 1) {
      pts.push({ x: p.x, y: p.y });
    }
  }
  if (pts.length < 2) return null;

  // Extend endpoints by 4px so edge-snapped endpoints cleanly cross the polygon boundary
  const extPts = pts.map((p) => ({ x: p.x, y: p.y }));
  {
    const dx = extPts[0].x - extPts[1].x;
    const dy = extPts[0].y - extPts[1].y;
    const len = Math.hypot(dx, dy) || 1;
    extPts[0] = {
      x: extPts[0].x + (dx / len) * 4,
      y: extPts[0].y + (dy / len) * 4,
    };
  }
  {
    const last = extPts.length - 1;
    const dx = extPts[last].x - extPts[last - 1].x;
    const dy = extPts[last].y - extPts[last - 1].y;
    const len = Math.hypot(dx, dy) || 1;
    extPts[last] = {
      x: extPts[last].x + (dx / len) * 4,
      y: extPts[last].y + (dy / len) * 4,
    };
  }

  // Build mitered razor-thin ribbon (halfWidth = 0.04px) around extPts
  const halfWidth = 0.04;
  const segNormals = [];
  for (let i = 0; i < extPts.length - 1; i++) {
    const a = extPts[i];
    const b = extPts[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    segNormals.push({ nx: -dy / len, ny: dx / len });
  }

  const leftSide = [];
  const rightSide = [];
  for (let i = 0; i < extPts.length; i++) {
    const p = extPts[i];
    let ox;
    let oy;
    if (i === 0) {
      ox = segNormals[0].nx * halfWidth;
      oy = segNormals[0].ny * halfWidth;
    } else if (i === extPts.length - 1) {
      const lastN = segNormals[segNormals.length - 1];
      ox = lastN.nx * halfWidth;
      oy = lastN.ny * halfWidth;
    } else {
      const nPrev = segNormals[i - 1];
      const nCurr = segNormals[i];
      let ax = nPrev.nx + nCurr.nx;
      let ay = nPrev.ny + nCurr.ny;
      const len = Math.hypot(ax, ay);
      if (len < 1e-4) {
        ox = nCurr.nx * halfWidth;
        oy = nCurr.ny * halfWidth;
      } else {
        ax /= len;
        ay /= len;
        const dot = nCurr.nx * ax + nCurr.ny * ay;
        const miter = dot > 0.35 ? halfWidth / dot : halfWidth * 2.5;
        ox = ax * miter;
        oy = ay * miter;
      }
    }
    leftSide.push({ x: p.x + ox, y: p.y + oy });
    rightSide.push({ x: p.x - ox, y: p.y - oy });
  }

  const ribbonPoly = leftSide.concat(rightSide.reverse());
  const subjRing = toClosedRing(subjectPoints);
  const ribbonRing = toClosedRing(ribbonPoly);
  if (subjRing.length < 4 || ribbonRing.length < 4) return null;

  let diffResult;
  try {
    diffResult = pc.difference([[subjRing]], [[ribbonRing]]);
  } catch {
    return null;
  }

  if (!diffResult || diffResult.length < 2) return null;

  const round2 = (v) => Math.round(v * 100) / 100;
  const pieces = [];

  for (const poly of diffResult) {
    const outer = poly[0];
    if (!outer || outer.length < 4) continue;
    const cleaned = cleanRing(outer);
    if (cleaned.length < 3) continue;

    // Snap vertices along the cut ribbon back onto the exact cut polyline for 0.00px flush seam
    const snapped = cleaned.map((v) => {
      for (const kp of pts) {
        if (Math.hypot(v.x - kp.x, v.y - kp.y) <= 0.18) {
          return { x: round2(kp.x), y: round2(kp.y) };
        }
      }
      let bestDist = Infinity;
      let bestProj = null;
      for (let i = 0; i < extPts.length - 1; i++) {
        const res = distanceToSegment(v, extPts[i], extPts[i + 1]);
        if (res.distance < bestDist) {
          bestDist = res.distance;
          bestProj = res.projectedPoint;
        }
      }
      if (bestProj && bestDist <= 0.18) {
        return { x: round2(bestProj.x), y: round2(bestProj.y) };
      }
      return v;
    });

    if (polygonArea(snapped) >= 150) {
      pieces.push(snapped);
    }
  }

  return pieces.length >= 2 ? pieces : null;
}
