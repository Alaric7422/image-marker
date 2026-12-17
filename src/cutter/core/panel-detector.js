/**
 * Client-side manga/webtoon panel detector.
 * Hybrid engine supporting:
 *  - Multi-color backgrounds (multi-cluster dominant border extraction + custom multi-color palette)
 *  - Smooth gradient backgrounds (neighbor-to-neighbor perceptual color flood-fill)
 *  - Optional frame/border barrier colors (with 1px dilation to prevent anti-aliased leaks)
 *  - Slanted/polygonal panels via Moore-Neighbor contour tracing + closed Douglas-Peucker
 */

import {
  expandPolygon,
  polygonPerimeter,
  simplifyPolygon,
  sortPanelsReadingOrder,
} from './geometry.js';

const MAX_DETECT_DIM = 900;

/**
 * Redmean-weighted perceptual RGB distance squared.
 */
function perceptualDistSq(r1, g1, b1, r2, g2, b2) {
  const rmean = (r1 + r2) * 0.5;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return ((512 + rmean) * dr * dr) / 256 + 4 * dg * dg + ((767 - rmean) * db * db) / 256;
}

/**
 * Downscale RGBA buffer using area/grid sampling so max(w, h) <= MAX_DETECT_DIM.
 * Composites semi-transparent pixels over white.
 */
function downscaleToRgb(rgba, width, height) {
  const maxDim = Math.max(width, height);
  const scale = maxDim > MAX_DETECT_DIM ? MAX_DETECT_DIM / maxDim : 1;
  const sw = Math.max(1, Math.round(width * scale));
  const sh = Math.max(1, Math.round(height * scale));
  const scaleX = width / sw;
  const scaleY = height / sh;

  const rgb = new Uint8Array(sw * sh * 3);
  for (let y = 0; y < sh; y++) {
    const sy = Math.min(height - 1, Math.floor((y + 0.5) * scaleY));
    for (let x = 0; x < sw; x++) {
      const sx = Math.min(width - 1, Math.floor((x + 0.5) * scaleX));
      const sIdx = (sy * width + sx) * 4;
      const dIdx = (y * sw + x) * 3;
      const a = rgba[sIdx + 3] / 255;
      rgb[dIdx] = Math.round(rgba[sIdx] * a + 255 * (1 - a));
      rgb[dIdx + 1] = Math.round(rgba[sIdx + 1] * a + 255 * (1 - a));
      rgb[dIdx + 2] = Math.round(rgba[sIdx + 2] * a + 255 * (1 - a));
    }
  }
  return { rgb, sw, sh, scaleX, scaleY };
}

/**
 * Extract up to 4 distinct dominant gutter colors from the outer 3px border ring
 * (skipping pixels marked as border barriers).
 */
function inferBorderGutterColors(rgb, sw, sh, borderBarrier) {
  const ring = Math.min(3, Math.floor(Math.min(sw, sh) / 2));
  const counts = new Uint32Array(4096);
  const borderPixels = [];

  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      if (x < ring || x >= sw - ring || y < ring || y >= sh - ring) {
        const pxIdx = y * sw + x;
        if (borderBarrier && borderBarrier[pxIdx]) continue;
        const idx = pxIdx * 3;
        const r = rgb[idx];
        const g = rgb[idx + 1];
        const b = rgb[idx + 2];
        const bin = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
        counts[bin]++;
        borderPixels.push(r, g, b);
      }
    }
  }

  const totalBorderPx = borderPixels.length / 3;
  if (totalBorderPx === 0) {
    const def = { r: 255, g: 255, b: 255 };
    return { colors: [def], primary: def };
  }

  const nonEmptyBins = [];
  for (let bin = 0; bin < 4096; bin++) {
    if (counts[bin] > 0) {
      nonEmptyBins.push({ bin, count: counts[bin] });
    }
  }
  nonEmptyBins.sort((a, b) => b.count - a.count);

  const averageClusterColor = (bin) => {
    const br = (bin >> 8) & 0xf;
    const bg = (bin >> 4) & 0xf;
    const bb = bin & 0xf;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let matched = 0;
    for (let i = 0; i < borderPixels.length; i += 3) {
      const r = borderPixels[i];
      const g = borderPixels[i + 1];
      const b = borderPixels[i + 2];
      if (
        Math.abs((r >> 4) - br) <= 1 &&
        Math.abs((g >> 4) - bg) <= 1 &&
        Math.abs((b >> 4) - bb) <= 1
      ) {
        sumR += r;
        sumG += g;
        sumB += b;
        matched++;
      }
    }
    if (matched === 0) {
      return { r: (br << 4) + 8, g: (bg << 4) + 8, b: (bb << 4) + 8 };
    }
    return {
      r: Math.round(sumR / matched),
      g: Math.round(sumG / matched),
      b: Math.round(sumB / matched),
    };
  };

  const selected = [];
  const minClusterDistSq = 75 * 75;
  const minRatioCount = totalBorderPx * 0.08;

  for (const candidate of nonEmptyBins) {
    if (selected.length === 0) {
      selected.push(averageClusterColor(candidate.bin));
      continue;
    }
    if (selected.length >= 4 || candidate.count < minClusterDistSq * 0 + minRatioCount) {
      if (candidate.count < minRatioCount) break;
      if (selected.length >= 4) break;
    }
    const color = averageClusterColor(candidate.bin);
    const farEnough = selected.every(
      (s) => perceptualDistSq(color.r, color.g, color.b, s.r, s.g, s.b) > minClusterDistSq
    );
    if (farEnough) {
      selected.push(color);
    }
  }

  return {
    colors: selected,
    primary: selected[0],
  };
}

function classifyGutterLabel({ r, g, b }) {
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  const sat = Math.max(r, g, b) - Math.min(r, g, b);
  if (sat <= 15 && lum >= 225) return 'white';
  if (sat <= 15 && lum <= 40) return 'black';
  return 'color';
}

/**
 * Moore-Neighbor contour tracing on a 1px-padded binary mask (mw x mh).
 */
function traceOuterContour(mask, mw, mh, startX, startY) {
  const dx = [-1, -1, 0, 1, 1, 1, 0, -1];
  const dy = [0, -1, -1, -1, 0, 1, 1, 1];

  const contour = [{ x: startX - 1, y: startY - 1 }];
  let px = startX;
  let py = startY;
  let backDir = 0;

  let firstNextX = -1;
  let firstNextY = -1;
  const maxSteps = mw * mh * 4;

  for (let step = 0; step < maxSteps; step++) {
    let found = false;
    let nextX = px;
    let nextY = py;
    let nextBackDir = backDir;

    for (let k = 1; k <= 8; k++) {
      const dir = (backDir + k) % 8;
      const nx = px + dx[dir];
      const ny = py + dy[dir];
      if (nx >= 0 && nx < mw && ny >= 0 && ny < mh && mask[ny * mw + nx] === 1) {
        nextX = nx;
        nextY = ny;
        const emptyDir = (dir + 7) % 8;
        const ex = px + dx[emptyDir];
        const ey = py + dy[emptyDir];
        const rx = ex - nextX;
        const ry = ey - nextY;
        for (let d = 0; d < 8; d++) {
          if (dx[d] === rx && dy[d] === ry) {
            nextBackDir = d;
            break;
          }
        }
        found = true;
        break;
      }
    }

    if (!found) break;

    if (step === 0) {
      firstNextX = nextX;
      firstNextY = nextY;
    } else if (px === startX && py === startY && nextX === firstNextX && nextY === firstNextY) {
      break;
    }

    px = nextX;
    py = nextY;
    backDir = nextBackDir;

    if (!(px === startX && py === startY)) {
      contour.push({ x: px - 1, y: py - 1 });
    }
  }

  return contour;
}

function sanitizeRgb(c) {
  return {
    r: Math.max(0, Math.min(255, Math.round(c.r))),
    g: Math.max(0, Math.min(255, Math.round(c.g))),
    b: Math.max(0, Math.min(255, Math.round(c.b))),
  };
}

/**
 * Detect manga/comic panels from an RGBA pixel buffer.
 * @param {Uint8ClampedArray|Uint8Array} rgba
 * @param {number} width
 * @param {number} height
 * @param {object} options
 */
export function detectPanels(rgba, width, height, options = {}) {
  const {
    gutterMode = 'auto',
    customGutterColors = null,
    customGutterRgb = null,
    gradientMode = true,
    borderColors = [],
    sensitivity = 35,
    minAreaRatio = 0.015,
    padding = 4,
    simplifyRatio = 0.014,
    readingOrder = 'rtl',
  } = options;

  if (!rgba || width <= 0 || height <= 0) {
    const fallbackRgb = { r: 255, g: 255, b: 255 };
    return {
      panels: [],
      detectedGutterRgb: fallbackRgb,
      detectedGutterColors: [fallbackRgb],
      detectedGutterColor: 'white',
    };
  }

  const { rgb, sw, sh, scaleX, scaleY } = downscaleToRgb(rgba, width, height);
  const total = sw * sh;
  const clampedSens = Math.max(1, Math.min(100, sensitivity));

  // Optional 1px-dilated border barrier mask
  const cleanBorders = Array.isArray(borderColors) ? borderColors.map(sanitizeRgb) : [];
  const borderBarrier = new Uint8Array(total);
  if (cleanBorders.length > 0) {
    const borderMaxDist = 25 + (clampedSens / 100) * 85;
    const borderMaxDistSq = borderMaxDist * borderMaxDist;
    const borderRaw = new Uint8Array(total);

    for (let i = 0; i < total; i++) {
      const pIdx = i * 3;
      const r = rgb[pIdx];
      const g = rgb[pIdx + 1];
      const b = rgb[pIdx + 2];
      for (let c = 0; c < cleanBorders.length; c++) {
        const bc = cleanBorders[c];
        if (perceptualDistSq(r, g, b, bc.r, bc.g, bc.b) <= borderMaxDistSq) {
          borderRaw[i] = 1;
          break;
        }
      }
    }

    // 1px 4-connected dilation prevents thin/diagonal border leaks while keeping lines inside panels
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const idx = y * sw + x;
        if (!borderRaw[idx]) continue;
        borderBarrier[idx] = 1;
        if (x > 0) borderBarrier[idx - 1] = 1;
        if (x + 1 < sw) borderBarrier[idx + 1] = 1;
        if (y > 0) borderBarrier[idx - sw] = 1;
        if (y + 1 < sh) borderBarrier[idx + sw] = 1;
      }
    }
  }

  // Resolve target gutter palette
  let gutterColors;
  if (gutterMode === 'white') {
    gutterColors = [{ r: 255, g: 255, b: 255 }];
  } else if (gutterMode === 'black') {
    gutterColors = [{ r: 0, g: 0, b: 0 }];
  } else if (gutterMode === 'custom') {
    if (Array.isArray(customGutterColors) && customGutterColors.length > 0) {
      gutterColors = customGutterColors.map(sanitizeRgb);
    } else if (customGutterRgb) {
      gutterColors = [sanitizeRgb(customGutterRgb)];
    } else {
      gutterColors = [{ r: 255, g: 255, b: 255 }];
    }
  } else {
    gutterColors = inferBorderGutterColors(rgb, sw, sh, borderBarrier).colors;
  }

  // Direct palette match bitmask (up to 4 clusters -> bits 0..3)
  const maxDist = 12 + (clampedSens / 100) * 100;
  const maxDistSq = maxDist * maxDist;
  const clusterMask = new Uint8Array(total);

  for (let i = 0; i < total; i++) {
    if (borderBarrier[i]) continue;
    const pIdx = i * 3;
    const r = rgb[pIdx];
    const g = rgb[pIdx + 1];
    const b = rgb[pIdx + 2];
    let mask = 0;
    for (let c = 0; c < gutterColors.length && c < 8; c++) {
      const gc = gutterColors[c];
      if (perceptualDistSq(r, g, b, gc.r, gc.g, gc.b) <= maxDistSq) {
        mask |= 1 << c;
      }
    }
    clusterMask[i] = mask;
  }

  // Hybrid Border Flood-Fill:
  // Step from p -> n if they share a gutter color cluster OR (when gradientMode) n is a smooth color step from p.
  const stepMaxDist = 14 + (clampedSens / 100) * 40;
  const stepMaxDistSq = stepMaxDist * stepMaxDist;

  const outsideGutter = new Uint8Array(total);
  const queue = new Int32Array(total);
  let qHead = 0;
  let qTail = 0;

  const enqueueBorder = (idx) => {
    if (clusterMask[idx] !== 0 && !outsideGutter[idx] && !borderBarrier[idx]) {
      outsideGutter[idx] = 1;
      queue[qTail++] = idx;
    }
  };

  for (let x = 0; x < sw; x++) {
    enqueueBorder(x);
    enqueueBorder((sh - 1) * sw + x);
  }
  for (let y = 1; y < sh - 1; y++) {
    enqueueBorder(y * sw);
    enqueueBorder(y * sw + (sw - 1));
  }

  const tryStep = (pMask, pr, pg, pb, n) => {
    if (outsideGutter[n] || borderBarrier[n]) return;
    if ((pMask & clusterMask[n]) !== 0) {
      outsideGutter[n] = 1;
      queue[qTail++] = n;
      return;
    }
    if (gradientMode) {
      const nIdx = n * 3;
      const distSq = perceptualDistSq(pr, pg, pb, rgb[nIdx], rgb[nIdx + 1], rgb[nIdx + 2]);
      if (distSq <= stepMaxDistSq) {
        outsideGutter[n] = 1;
        queue[qTail++] = n;
      }
    }
  };

  while (qHead < qTail) {
    const idx = queue[qHead++];
    const x = idx % sw;
    const y = (idx - x) / sw;
    const pIdx = idx * 3;
    const pr = rgb[pIdx];
    const pg = rgb[pIdx + 1];
    const pb = rgb[pIdx + 2];
    const pMask = clusterMask[idx];

    if (x > 0) tryStep(pMask, pr, pg, pb, idx - 1);
    if (x + 1 < sw) tryStep(pMask, pr, pg, pb, idx + 1);
    if (y > 0) tryStep(pMask, pr, pg, pb, idx - sw);
    if (y + 1 < sh) tryStep(pMask, pr, pg, pb, idx + sw);
  }

  // Connected component labeling on foreground pixels (outsideGutter === 0)
  const visited = new Uint8Array(total);
  const minPixels = Math.max(16, Math.floor(total * minAreaRatio));
  const rawPanels = [];

  for (let startIdx = 0; startIdx < total; startIdx++) {
    if (outsideGutter[startIdx] || visited[startIdx]) continue;

    qHead = 0;
    qTail = 0;
    visited[startIdx] = 1;
    queue[qTail++] = startIdx;

    let minX = sw;
    let minY = sh;
    let maxX = -1;
    let maxY = -1;

    while (qHead < qTail) {
      const idx = queue[qHead++];
      const x = idx % sw;
      const y = (idx - x) / sw;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      if (x > 0) {
        const n = idx - 1;
        if (!outsideGutter[n] && !visited[n]) {
          visited[n] = 1;
          queue[qTail++] = n;
        }
      }
      if (x + 1 < sw) {
        const n = idx + 1;
        if (!outsideGutter[n] && !visited[n]) {
          visited[n] = 1;
          queue[qTail++] = n;
        }
      }
      if (y > 0) {
        const n = idx - sw;
        if (!outsideGutter[n] && !visited[n]) {
          visited[n] = 1;
          queue[qTail++] = n;
        }
      }
      if (y + 1 < sh) {
        const n = idx + sw;
        if (!outsideGutter[n] && !visited[n]) {
          visited[n] = 1;
          queue[qTail++] = n;
        }
      }
    }

    if (qTail < minPixels) continue;

    const lw = maxX - minX + 1;
    const lh = maxY - minY + 1;
    const mw = lw + 2;
    const mh = lh + 2;
    const localMask = new Uint8Array(mw * mh);

    for (let i = 0; i < qTail; i++) {
      const idx = queue[i];
      const x = idx % sw;
      const y = (idx - x) / sw;
      localMask[(y - minY + 1) * mw + (x - minX + 1)] = 1;
    }

    let traceStartX = -1;
    let traceStartY = -1;
    outer: for (let ly = 1; ly < mh - 1; ly++) {
      for (let lx = 1; lx < mw - 1; lx++) {
        if (localMask[ly * mw + lx] === 1) {
          traceStartX = lx;
          traceStartY = ly;
          break outer;
        }
      }
    }
    if (traceStartX === -1) continue;

    const localContour = traceOuterContour(localMask, mw, mh, traceStartX, traceStartY);
    if (localContour.length < 3) continue;

    const fullContour = localContour.map((pt) => ({
      x: (minX + pt.x + 0.5) * scaleX,
      y: (minY + pt.y + 0.5) * scaleY,
    }));

    const perim = polygonPerimeter(fullContour);
    const epsilon = Math.max(2, perim * simplifyRatio);
    const simplified = simplifyPolygon(fullContour, epsilon);
    const padded = expandPolygon(simplified, padding, width, height);

    if (padded.length >= 3) {
      rawPanels.push({ points: padded });
    }
  }

  const sorted = sortPanelsReadingOrder(rawPanels, readingOrder);
  const panels = sorted.map((p, idx) => ({
    id: `panel-${Date.now().toString(36)}-${idx + 1}-${Math.random().toString(36).slice(2, 6)}`,
    points: p.points,
    basePoints: p.points.map((pt) => ({ x: pt.x, y: pt.y })),
    editSeq: 0,
  }));

  return {
    panels,
    detectedGutterRgb: gutterColors[0],
    detectedGutterColors: gutterColors,
    detectedGutterColor: classifyGutterLabel(gutterColors[0]),
  };
}
