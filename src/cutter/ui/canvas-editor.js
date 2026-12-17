import {
  closestEdge,
  pointInPolygon,
  polygonArea,
  polygonCentroid,
  signedPolygonArea,
} from '../core/geometry.js';

const PANEL_COLORS = [
  '#3b82f6',
  '#10b981',
  '#f59e0b',
  '#ec4899',
  '#8b5cf6',
  '#06b6d4',
  '#ef4444',
  '#84cc16',
];

function hexToRgba(hex, alpha) {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function rgbToHex({ r, g, b }) {
  const toHex = (n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function createCanvasEditor({
  canvas,
  viewportEl,
  store,
  isActive = null,
  onZoomChange,
  onToast,
  onPickColor,
  onFinishNumbering,
}) {
  const ctx = canvas.getContext('2d');

  const view = {
    zoom: 1,
    panX: 0,
    panY: 0,
  };

  let spaceDown = false;
  let hover = {
    panelId: null,
    vertexIndex: -1,
    edgePanelId: null,
    edgeIndex: -1,
    edgeMidpoint: null,
    onMidpoint: false,
  };

  function setCanvasCursor(key) {
    canvas.style.cursor = '';
    if (canvas.dataset.cursor !== key) {
      canvas.dataset.cursor = key;
    }
  }

  function edgeResizeCursor(a, b) {
    const nx = -(b.y - a.y);
    const ny = b.x - a.x;
    const deg = ((Math.atan2(ny, nx) * 180) / Math.PI + 180) % 180;
    if (deg < 22.5 || deg >= 157.5) return 'resize-ew';
    if (deg < 67.5) return 'resize-nwse';
    if (deg < 112.5) return 'resize-ns';
    return 'resize-nesw';
  }

  function cornerResizeCursor(points, vertexIndex) {
    const c = polygonCentroid(points);
    const pt = points[vertexIndex];
    return (pt.x - c.x) * (pt.y - c.y) >= 0 ? 'resize-nwse' : 'resize-nesw';
  }

  function isAxisAlignedRect(points) {
    if (!points || points.length !== 4) return false;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < 4; i++) {
      const a = points[i];
      const b = points[(i + 1) % 4];
      const dx = Math.abs(b.x - a.x);
      const dy = Math.abs(b.y - a.y);
      if (dx > 2 && dy > 2) return false;
      if (a.x < minX) minX = a.x;
      if (a.y < minY) minY = a.y;
      if (a.x > maxX) maxX = a.x;
      if (a.y > maxY) maxY = a.y;
    }
    return maxX - minX >= 8 && maxY - minY >= 8;
  }

  let interaction = null;
  let draftPoly = []; // Points while in 'polygon' mode
  let cursorImagePt = null;
  let cursorScreenPt = null;
  let hoveredPixelRgb = null;
  let rectDraft = null; // { start, current } while in 'rect' mode
  let numberQueue = []; // Ordered panel IDs while in 'number' mode
  let splitDraft = null; // { panelId, points: Array<{x,y}> }
  let splitDrag = null; // { panelId, startPt, downSx, downSy, moved }
  let splitSnap = null; // { panelId, point: {x,y}, type: 'vertex'|'edge' }
  let shiftHeld = false;

  function resizeCanvas() {
    if (typeof isActive === 'function' && !isActive()) return;
    const rect = viewportEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;
    render();
  }

  function screenToImage(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return {
      x: (sx - view.panX) / view.zoom,
      y: (sy - view.panY) / view.zoom,
      sx,
      sy,
    };
  }

  function imageToScreen(ix, iy) {
    return {
      x: ix * view.zoom + view.panX,
      y: iy * view.zoom + view.panY,
    };
  }

  function fitToView() {
    const page = store.getActivePage();
    if (!page) return;
    const rect = viewportEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const pad = 28;
    const availW = Math.max(50, rect.width - pad * 2);
    const availH = Math.max(50, rect.height - pad * 2);
    const scale = Math.min(availW / page.width, availH / page.height, 2);
    view.zoom = Math.max(0.05, scale);
    view.panX = (rect.width - page.width * view.zoom) * 0.5;
    view.panY = (rect.height - page.height * view.zoom) * 0.5;
    onZoomChange?.(view.zoom);
    render();
  }

  function setZoom(nextZoom, anchorClientX = null, anchorClientY = null) {
    const rect = viewportEl.getBoundingClientRect();
    const clamped = Math.max(0.08, Math.min(8, nextZoom));
    const sx = anchorClientX !== null ? anchorClientX - rect.left : rect.width * 0.5;
    const sy = anchorClientY !== null ? anchorClientY - rect.top : rect.height * 0.5;
    const ix = (sx - view.panX) / view.zoom;
    const iy = (sy - view.panY) / view.zoom;
    view.zoom = clamped;
    view.panX = sx - ix * view.zoom;
    view.panY = sy - iy * view.zoom;
    onZoomChange?.(view.zoom);
    render();
  }

  function zoomBy(factor, anchorClientX = null, anchorClientY = null) {
    setZoom(view.zoom * factor, anchorClientX, anchorClientY);
  }

  function clampPoint(pt, page) {
    return {
      x: Math.max(0, Math.min(page.width, pt.x)),
      y: Math.max(0, Math.min(page.height, pt.y)),
    };
  }

  function samplePageRgb(page, ix, iy) {
    if (!page || !page.rgba) return null;
    if (ix < 0 || iy < 0 || ix >= page.width || iy >= page.height) return null;
    const x = Math.min(page.width - 1, Math.max(0, Math.floor(ix)));
    const y = Math.min(page.height - 1, Math.max(0, Math.floor(iy)));
    const idx = (y * page.width + x) * 4;
    return {
      r: page.rgba[idx],
      g: page.rgba[idx + 1],
      b: page.rgba[idx + 2],
    };
  }

  function hitTestVertex(sx, sy, page) {
    const hitRadius = 9;
    const ordered = [...page.panels].sort((a, b) => {
      const aSel = store.state.selectedPanelIds.has(a.id) ? 1 : 0;
      const bSel = store.state.selectedPanelIds.has(b.id) ? 1 : 0;
      return bSel - aSel;
    });
    for (const panel of ordered) {
      for (let i = 0; i < panel.points.length; i++) {
        const sp = imageToScreen(panel.points[i].x, panel.points[i].y);
        if (Math.hypot(sx - sp.x, sy - sp.y) <= hitRadius) {
          return { panel, vertexIndex: i };
        }
      }
    }
    return null;
  }

  function hitTestEdge(ix, iy, page) {
    const maxScreenDist = 8;
    const maxImgDist = maxScreenDist / view.zoom;
    const ordered = [...page.panels].sort((a, b) => {
      const aSel = store.state.selectedPanelIds.has(a.id) ? 1 : 0;
      const bSel = store.state.selectedPanelIds.has(b.id) ? 1 : 0;
      return bSel - aSel;
    });
    for (const panel of ordered) {
      const res = closestEdge({ x: ix, y: iy }, panel.points);
      if (res.edgeIndex >= 0 && res.distance <= maxImgDist) {
        const a = panel.points[res.edgeIndex];
        const b = panel.points[(res.edgeIndex + 1) % panel.points.length];
        return {
          panel,
          edgeIndex: res.edgeIndex,
          midpoint: { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 },
          projectedPoint: res.projectedPoint,
        };
      }
    }
    return null;
  }

  function hitTestPanelBody(ix, iy, page) {
    for (let i = page.panels.length - 1; i >= 0; i--) {
      if (pointInPolygon({ x: ix, y: iy }, page.panels[i].points)) {
        return page.panels[i];
      }
    }
    return null;
  }

  function findSplitSnap(sx, sy, ix, iy, page, restrictPanelId = null) {
    if (!page) return null;
    const snapPx = 12;
    const panelsToCheck = restrictPanelId
      ? page.panels.filter((p) => p.id === restrictPanelId)
      : page.panels;

    for (const panel of panelsToCheck) {
      for (let i = 0; i < panel.points.length; i++) {
        const sp = imageToScreen(panel.points[i].x, panel.points[i].y);
        if (Math.hypot(sx - sp.x, sy - sp.y) <= snapPx) {
          return {
            panelId: panel.id,
            point: { x: panel.points[i].x, y: panel.points[i].y },
            type: 'vertex',
          };
        }
      }
    }

    const maxImgDist = snapPx / view.zoom;
    let best = null;
    let bestDist = Infinity;
    for (const panel of panelsToCheck) {
      const res = closestEdge({ x: ix, y: iy }, panel.points);
      if (res.edgeIndex >= 0 && res.distance <= maxImgDist && res.distance < bestDist) {
        bestDist = res.distance;
        best = {
          panelId: panel.id,
          point: {
            x: Math.round(res.projectedPoint.x * 100) / 100,
            y: Math.round(res.projectedPoint.y * 100) / 100,
          },
          type: 'edge',
        };
      }
    }
    return best;
  }

  function constrainAngle(anchor, target) {
    const dx = target.x - anchor.x;
    const dy = target.y - anchor.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) return target;
    const angle = Math.atan2(dy, dx);
    const snappedAngle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
    return {
      x: Math.round((anchor.x + Math.cos(snappedAngle) * len) * 100) / 100,
      y: Math.round((anchor.y + Math.sin(snappedAngle) * len) * 100) / 100,
    };
  }

  function finishSplitDraft() {
    if (!splitDraft || splitDraft.points.length < 2) return false;
    const res = store.splitPanel(splitDraft.panelId, splitDraft.points);
    if (res) {
      splitDraft = null;
      splitSnap = null;
      onToast?.(`ผ่าช่องออกเป็น ${res.length} ช่องแล้ว`, 'success');
      return true;
    }
    onToast?.('เส้นตัดยังไม่พาดทะลุกรอบ กรุณาลากข้ามอีกฝั่ง', 'error');
    return false;
  }

  function undoLastSplitPoint() {
    if (!splitDraft) return false;
    if (splitDraft.points.length <= 1) {
      splitDraft = null;
    } else {
      splitDraft.points.pop();
    }
    render();
    return true;
  }

  function cancelSplitDraft() {
    if (splitDraft || splitDrag) {
      splitDraft = null;
      splitDrag = null;
      splitSnap = null;
      render();
      return true;
    }
    return false;
  }

  function updateCursor(sx, sy, ix, iy, page) {
    if (
      spaceDown ||
      interaction?.type === 'pan' ||
      interaction?.type === 'emptyPan' ||
      interaction?.type === 'rightPan'
    ) {
      setCanvasCursor(interaction ? 'grabbing' : 'grab');
      return;
    }
    const mode = store.state.toolMode;
    if (mode === 'pan') {
      splitSnap = null;
      setCanvasCursor('grab');
      return;
    }
    if (mode === 'eyedropper-gutter' || mode === 'eyedropper-border') {
      setCanvasCursor(mode === 'eyedropper-border' ? 'crosshair-accent' : 'crosshair');
      hoveredPixelRgb = samplePageRgb(page, ix, iy);
      return;
    }
    hoveredPixelRgb = null;

    if (mode === 'polygon') {
      splitSnap = null;
      setCanvasCursor('crosshair');
      return;
    }
    if (mode === 'rect') {
      splitSnap = null;
      if (!page) {
        setCanvasCursor('crosshair');
        return;
      }
      const vHit = hitTestVertex(sx, sy, page);
      if (vHit) {
        hover = {
          panelId: vHit.panel.id,
          vertexIndex: vHit.vertexIndex,
          edgePanelId: null,
          edgeIndex: -1,
          edgeMidpoint: null,
          onMidpoint: false,
        };
        setCanvasCursor(cornerResizeCursor(vHit.panel.points, vHit.vertexIndex));
        return;
      }
      const eHit = hitTestEdge(ix, iy, page);
      if (eHit) {
        hover = {
          panelId: eHit.panel.id,
          vertexIndex: -1,
          edgePanelId: eHit.panel.id,
          edgeIndex: eHit.edgeIndex,
          edgeMidpoint: null,
          onMidpoint: false,
        };
        const a = eHit.panel.points[eHit.edgeIndex];
        const b = eHit.panel.points[(eHit.edgeIndex + 1) % eHit.panel.points.length];
        setCanvasCursor(edgeResizeCursor(a, b));
        return;
      }
      const bHit = hitTestPanelBody(ix, iy, page);
      hover = {
        panelId: bHit ? bHit.id : null,
        vertexIndex: -1,
        edgePanelId: null,
        edgeIndex: -1,
        edgeMidpoint: null,
        onMidpoint: false,
      };
      setCanvasCursor('crosshair');
      return;
    }
    if (mode === 'split') {
      if (!page) {
        splitSnap = null;
        setCanvasCursor('default');
        return;
      }
      splitSnap = findSplitSnap(sx, sy, ix, iy, page, splitDraft ? splitDraft.panelId : null);
      const bodyHit = splitDraft ? null : hitTestPanelBody(ix, iy, page);
      hover = {
        panelId: splitDraft ? splitDraft.panelId : splitSnap ? splitSnap.panelId : bodyHit ? bodyHit.id : null,
        vertexIndex: -1,
        edgePanelId: null,
        edgeIndex: -1,
        edgeMidpoint: null,
        onMidpoint: false,
      };
      setCanvasCursor('crosshair-accent');
      return;
    }
    splitSnap = null;
    if (mode === 'number') {
      if (!page) {
        setCanvasCursor('default');
        return;
      }
      const bHit = hitTestPanelBody(ix, iy, page);
      hover = {
        panelId: bHit ? bHit.id : null,
        vertexIndex: -1,
        edgePanelId: null,
        edgeIndex: -1,
        edgeMidpoint: null,
        onMidpoint: false,
      };
      setCanvasCursor(bHit ? 'pointer' : 'default');
      return;
    }
    if (!page) {
      setCanvasCursor('default');
      return;
    }
    const vHit = hitTestVertex(sx, sy, page);
    if (vHit) {
      hover = {
        panelId: vHit.panel.id,
        vertexIndex: vHit.vertexIndex,
        edgePanelId: null,
        edgeIndex: -1,
        edgeMidpoint: null,
        onMidpoint: false,
      };
      setCanvasCursor('pointer');
      return;
    }
    const eHit = hitTestEdge(ix, iy, page);
    if (eHit) {
      const mSp = imageToScreen(eHit.midpoint.x, eHit.midpoint.y);
      const onMidpoint = Math.hypot(sx - mSp.x, sy - mSp.y) <= 10;
      hover = {
        panelId: eHit.panel.id,
        vertexIndex: -1,
        edgePanelId: eHit.panel.id,
        edgeIndex: eHit.edgeIndex,
        edgeMidpoint: eHit.midpoint,
        onMidpoint,
      };
      if (onMidpoint) {
        setCanvasCursor('copy');
      } else {
        const a = eHit.panel.points[eHit.edgeIndex];
        const b = eHit.panel.points[(eHit.edgeIndex + 1) % eHit.panel.points.length];
        setCanvasCursor(edgeResizeCursor(a, b));
      }
      return;
    }
    const bHit = hitTestPanelBody(ix, iy, page);
    hover = {
      panelId: bHit ? bHit.id : null,
      vertexIndex: -1,
      edgePanelId: null,
      edgeIndex: -1,
      edgeMidpoint: null,
      onMidpoint: false,
    };
    setCanvasCursor(bHit ? 'move' : 'grab');
  }

  function finishNumbering() {
    if (numberQueue.length === 0) return false;
    const ordered = numberQueue.slice();
    numberQueue = [];
    onFinishNumbering?.(ordered);
    return true;
  }

  function undoLastNumber() {
    if (numberQueue.length > 0) {
      numberQueue.pop();
      render();
      return true;
    }
    return false;
  }

  function cancelNumbering() {
    if (numberQueue.length > 0) {
      numberQueue = [];
      render();
      return true;
    }
    return false;
  }

  function onPointerDown(e) {
    const page = store.getActivePage();
    if (!page) return;
    canvas.focus();

    const { x: ix, y: iy, sx, sy } = screenToImage(e.clientX, e.clientY);

    if (e.button === 1 || (e.button === 0 && (spaceDown || store.state.toolMode === 'pan'))) {
      e.preventDefault();
      interaction = {
        type: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        origPanX: view.panX,
        origPanY: view.panY,
      };
      canvas.setPointerCapture(e.pointerId);
      setCanvasCursor('grabbing');
      return;
    }

    if (e.button === 2) {
      e.preventDefault();
      interaction = {
        type: 'rightPan',
        startX: e.clientX,
        startY: e.clientY,
        origPanX: view.panX,
        origPanY: view.panY,
        sx,
        sy,
        moved: false,
      };
      canvas.setPointerCapture(e.pointerId);
      return;
    }

    if (e.button !== 0) return;

    const mode = store.state.toolMode;
    shiftHeld = e.shiftKey;

    if (mode === 'split') {
      if (!splitDraft) {
        const snap = findSplitSnap(sx, sy, ix, iy, page, null);
        const bodyHit = snap ? null : hitTestPanelBody(ix, iy, page);
        const targetId = snap ? snap.panelId : bodyHit ? bodyHit.id : null;
        if (!targetId) {
          onToast?.('คลิกเริ่มจากเส้นขอบหรือด้านในของกรอบที่ต้องการผ่า', 'error');
          return;
        }
        const startPt = snap ? snap.point : clampPoint({ x: ix, y: iy }, page);
        splitDrag = {
          panelId: targetId,
          startPt: { x: Math.round(startPt.x * 100) / 100, y: Math.round(startPt.y * 100) / 100 },
          downSx: sx,
          downSy: sy,
          moved: false,
        };
        interaction = { type: 'splitDrag' };
        canvas.setPointerCapture(e.pointerId);
        render();
        return;
      }

      // Click-polyline continuation for kinked split
      const targetPanel = page.panels.find((p) => p.id === splitDraft.panelId);
      if (!targetPanel) {
        splitDraft = null;
        render();
        return;
      }
      const snap = findSplitSnap(sx, sy, ix, iy, page, splitDraft.panelId);
      const lastPt = splitDraft.points[splitDraft.points.length - 1];
      let nextPt = snap ? snap.point : clampPoint({ x: ix, y: iy }, page);
      if (!snap && e.shiftKey) {
        nextPt = clampPoint(constrainAngle(lastPt, nextPt), page);
      }

      const candidatePts = splitDraft.points.concat([
        { x: Math.round(nextPt.x * 100) / 100, y: Math.round(nextPt.y * 100) / 100 },
      ]);

      const distFromFirst = Math.hypot(
        nextPt.x - splitDraft.points[0].x,
        nextPt.y - splitDraft.points[0].y
      );

      // If snapped onto target panel boundary or clicked outside target panel after crossing, try commit
      if ((snap && distFromFirst >= 10) || (!snap && !pointInPolygon(nextPt, targetPanel.points))) {
        const res = store.splitPanel(splitDraft.panelId, candidatePts);
        if (res) {
          splitDraft = null;
          splitSnap = null;
          onToast?.(`ผ่าช่องออกเป็น ${res.length} ช่องแล้ว`, 'success');
          return;
        }
      }

      splitDraft.points = candidatePts;
      render();
      return;
    }

    if (mode === 'eyedropper-gutter' || mode === 'eyedropper-border') {
      const rgb = samplePageRgb(page, ix, iy);
      if (rgb) {
        hoveredPixelRgb = null;
        onPickColor?.(rgb, mode === 'eyedropper-border' ? 'border' : 'gutter');
      } else {
        onToast?.('กรุณาคลิกบนพื้นที่ภาพ', 'error');
      }
      return;
    }

    if (mode === 'number') {
      const bHit = hitTestPanelBody(ix, iy, page);
      if (bHit) {
        const existingIdx = numberQueue.indexOf(bHit.id);
        if (existingIdx === -1) {
          numberQueue.push(bHit.id);
          if (numberQueue.length >= page.panels.length) {
            finishNumbering();
          } else {
            render();
          }
        }
      }
      return;
    }

    if (mode === 'polygon') {
      const pt = clampPoint({ x: ix, y: iy }, page);
      if (draftPoly.length >= 3) {
        const firstSp = imageToScreen(draftPoly[0].x, draftPoly[0].y);
        if (Math.hypot(sx - firstSp.x, sy - firstSp.y) <= 12) {
          finishPolygonDraft();
          return;
        }
      }
      draftPoly.push({ x: Math.round(pt.x), y: Math.round(pt.y) });
      render();
      return;
    }

    if (mode === 'rect') {
      const vHit = hitTestVertex(sx, sy, page);
      if (vHit) {
        if (!store.state.selectedPanelIds.has(vHit.panel.id) && !e.shiftKey) {
          store.selectPanel(vHit.panel.id, false);
        }
        const isRect = isAxisAlignedRect(vHit.panel.points);
        const anchorIdx = (vHit.vertexIndex + 2) % vHit.panel.points.length;
        interaction = {
          type: 'resizeRectCorner',
          panelId: vHit.panel.id,
          vertexIndex: vHit.vertexIndex,
          isRect,
          anchorCorner: { ...vHit.panel.points[anchorIdx] },
          origCorner: { ...vHit.panel.points[vHit.vertexIndex] },
          snapshot: store.snapshotPanels(),
          moved: false,
        };
        canvas.setPointerCapture(e.pointerId);
        return;
      }

      const eHit = hitTestEdge(ix, iy, page);
      if (eHit) {
        if (!store.state.selectedPanelIds.has(eHit.panel.id) && !e.shiftKey) {
          store.selectPanel(eHit.panel.id, false);
        }
        interaction = {
          type: 'dragEdge',
          panelId: eHit.panel.id,
          edgeIndex: eHit.edgeIndex,
          startIx: ix,
          startIy: iy,
          origPoints: eHit.panel.points.map((p) => ({ x: p.x, y: p.y })),
          snapshot: store.snapshotPanels(),
          moved: false,
        };
        canvas.setPointerCapture(e.pointerId);
        return;
      }

      const pt = clampPoint({ x: ix, y: iy }, page);
      rectDraft = { start: pt, current: pt };
      interaction = { type: 'rect' };
      canvas.setPointerCapture(e.pointerId);
      render();
      return;
    }

    // Mode: 'select'
    const vHit = hitTestVertex(sx, sy, page);
    if (vHit) {
      if (!store.state.selectedPanelIds.has(vHit.panel.id) && !e.shiftKey) {
        store.selectPanel(vHit.panel.id, false);
      }
      interaction = {
        type: 'dragVertex',
        panelId: vHit.panel.id,
        vertexIndex: vHit.vertexIndex,
        snapshot: store.snapshotPanels(),
        moved: false,
      };
      canvas.setPointerCapture(e.pointerId);
      return;
    }

    if (hover.edgePanelId && hover.edgeMidpoint && hover.onMidpoint) {
      const mSp = imageToScreen(hover.edgeMidpoint.x, hover.edgeMidpoint.y);
      if (Math.hypot(sx - mSp.x, sy - mSp.y) <= 11) {
        const target = page.panels.find((p) => p.id === hover.edgePanelId);
        if (target) {
          const snapshot = store.snapshotPanels();
          const newIdx = hover.edgeIndex + 1;
          const nextPts = target.points.map((p) => ({ x: p.x, y: p.y }));
          nextPts.splice(newIdx, 0, {
            x: Math.round(hover.edgeMidpoint.x),
            y: Math.round(hover.edgeMidpoint.y),
          });
          store.selectPanel(target.id, false);
          store.updatePanelPointsLive(target.id, nextPts);
          interaction = {
            type: 'dragVertex',
            panelId: target.id,
            vertexIndex: newIdx,
            snapshot,
            moved: true,
          };
          canvas.setPointerCapture(e.pointerId);
          return;
        }
      }
    }

    const eHitSelect = hitTestEdge(ix, iy, page);
    if (eHitSelect) {
      if (!store.state.selectedPanelIds.has(eHitSelect.panel.id) && !e.shiftKey) {
        store.selectPanel(eHitSelect.panel.id, false);
      }
      interaction = {
        type: 'dragEdge',
        panelId: eHitSelect.panel.id,
        edgeIndex: eHitSelect.edgeIndex,
        startIx: ix,
        startIy: iy,
        origPoints: eHitSelect.panel.points.map((p) => ({ x: p.x, y: p.y })),
        snapshot: store.snapshotPanels(),
        moved: false,
      };
      canvas.setPointerCapture(e.pointerId);
      return;
    }

    const bHit = hitTestPanelBody(ix, iy, page);
    if (bHit) {
      if (e.shiftKey) {
        store.selectPanel(bHit.id, true);
        return;
      }
      if (!store.state.selectedPanelIds.has(bHit.id)) {
        store.selectPanel(bHit.id, false);
      }
      interaction = {
        type: 'movePanel',
        panelId: bHit.id,
        startIx: ix,
        startIy: iy,
        origPoints: bHit.points.map((p) => ({ x: p.x, y: p.y })),
        snapshot: store.snapshotPanels(),
        moved: false,
      };
      canvas.setPointerCapture(e.pointerId);
      return;
    }

    // Empty canvas area in 'select' mode: drag to pan, or click to clear selection
    interaction = {
      type: 'emptyPan',
      startX: e.clientX,
      startY: e.clientY,
      origPanX: view.panX,
      origPanY: view.panY,
      shiftKey: e.shiftKey,
      moved: false,
    };
    canvas.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e) {
    if (typeof isActive === 'function' && !isActive()) return;
    const page = store.getActivePage();
    const { x: ix, y: iy, sx, sy } = screenToImage(e.clientX, e.clientY);
    cursorScreenPt = { x: sx, y: sy };
    cursorImagePt = page ? clampPoint({ x: ix, y: iy }, page) : null;
    shiftHeld = e.shiftKey;

    if (interaction) {
      if (interaction.type === 'splitDrag' && page && splitDrag) {
        if (Math.hypot(sx - splitDrag.downSx, sy - splitDrag.downSy) >= 8) {
          splitDrag.moved = true;
        }
        splitSnap = findSplitSnap(sx, sy, ix, iy, page, splitDrag.panelId);
        render();
        return;
      }
      if (interaction.type === 'pan') {
        view.panX = interaction.origPanX + (e.clientX - interaction.startX);
        view.panY = interaction.origPanY + (e.clientY - interaction.startY);
        render();
        return;
      }
      if (interaction.type === 'emptyPan') {
        const dx = e.clientX - interaction.startX;
        const dy = e.clientY - interaction.startY;
        if (!interaction.moved && Math.hypot(dx, dy) >= 4) {
          interaction.moved = true;
          setCanvasCursor('grabbing');
        }
        if (interaction.moved) {
          view.panX = interaction.origPanX + dx;
          view.panY = interaction.origPanY + dy;
          render();
        }
        return;
      }
      if (interaction.type === 'rightPan') {
        const dx = e.clientX - interaction.startX;
        const dy = e.clientY - interaction.startY;
        if (!interaction.moved && Math.hypot(dx, dy) >= 5) {
          interaction.moved = true;
          setCanvasCursor('grabbing');
        }
        if (interaction.moved) {
          view.panX = interaction.origPanX + dx;
          view.panY = interaction.origPanY + dy;
          render();
        }
        return;
      }
      if (interaction.type === 'rect' && page && rectDraft) {
        rectDraft.current = clampPoint({ x: ix, y: iy }, page);
        render();
        return;
      }
      if (interaction.type === 'resizeRectCorner' && page) {
        const target = page.panels.find((p) => p.id === interaction.panelId);
        if (target) {
          let nextPts;
          if (interaction.isRect) {
            const anchor = interaction.anchorCorner;
            const orig = interaction.origCorner;
            const minSide = 12;
            const cx =
              orig.x <= anchor.x
                ? Math.min(anchor.x - minSide, Math.max(0, ix))
                : Math.max(anchor.x + minSide, Math.min(page.width, ix));
            const cy =
              orig.y <= anchor.y
                ? Math.min(anchor.y - minSide, Math.max(0, iy))
                : Math.max(anchor.y + minSide, Math.min(page.height, iy));
            const x0 = Math.round(Math.min(anchor.x, cx));
            const y0 = Math.round(Math.min(anchor.y, cy));
            const x1 = Math.round(Math.max(anchor.x, cx));
            const y1 = Math.round(Math.max(anchor.y, cy));
            nextPts = [
              { x: x0, y: y0 },
              { x: x1, y: y0 },
              { x: x1, y: y1 },
              { x: x0, y: y1 },
            ];
          } else {
            const clamped = clampPoint({ x: ix, y: iy }, page);
            nextPts = target.points.map((p, idx) =>
              idx === interaction.vertexIndex
                ? { x: Math.round(clamped.x), y: Math.round(clamped.y) }
                : { x: p.x, y: p.y }
            );
          }
          interaction.moved = true;
          store.updatePanelPointsLive(target.id, nextPts);
        }
        return;
      }
      if (interaction.type === 'dragEdge' && page) {
        const orig = interaction.origPoints;
        const n = orig.length;
        const i1 = interaction.edgeIndex;
        const i2 = (i1 + 1) % n;
        const a = orig[i1];
        const b = orig[i2];
        const ex = b.x - a.x;
        const ey = b.y - a.y;
        const elen = Math.hypot(ex, ey) || 1;
        const nx = -ey / elen;
        const ny = ex / elen;
        const proj = (ix - interaction.startIx) * nx + (iy - interaction.startIy) * ny;

        // Jointly clamp projection so both endpoints stay inside image bounds
        let minP = -Infinity;
        let maxP = Infinity;
        for (const ep of [a, b]) {
          if (nx > 1e-6) {
            minP = Math.max(minP, -ep.x / nx);
            maxP = Math.min(maxP, (page.width - ep.x) / nx);
          } else if (nx < -1e-6) {
            minP = Math.max(minP, (page.width - ep.x) / nx);
            maxP = Math.min(maxP, -ep.x / nx);
          }
          if (ny > 1e-6) {
            minP = Math.max(minP, -ep.y / ny);
            maxP = Math.min(maxP, (page.height - ep.y) / ny);
          } else if (ny < -1e-6) {
            minP = Math.max(minP, (page.height - ep.y) / ny);
            maxP = Math.min(maxP, -ep.y / ny);
          }
        }
        const clampedProj = Math.max(minP, Math.min(maxP, proj));
        const nextPts = orig.map((p, idx) => {
          if (idx === i1 || idx === i2) {
            return {
              x: Math.round(p.x + nx * clampedProj),
              y: Math.round(p.y + ny * clampedProj),
            };
          }
          return { x: p.x, y: p.y };
        });

        const origSign = signedPolygonArea(orig) >= 0 ? 1 : -1;
        const nextSigned = signedPolygonArea(nextPts);
        if (polygonArea(nextPts) >= 144 && nextSigned * origSign > 0) {
          interaction.moved = true;
          store.updatePanelPointsLive(interaction.panelId, nextPts);
        }
        return;
      }
      if (interaction.type === 'dragVertex' && page) {
        const target = page.panels.find((p) => p.id === interaction.panelId);
        if (target) {
          const clamped = clampPoint({ x: ix, y: iy }, page);
          const nextPts = target.points.map((p, idx) =>
            idx === interaction.vertexIndex
              ? { x: Math.round(clamped.x), y: Math.round(clamped.y) }
              : { x: p.x, y: p.y }
          );
          interaction.moved = true;
          store.updatePanelPointsLive(target.id, nextPts);
        }
        return;
      }
      if (interaction.type === 'movePanel' && page) {
        let dx = ix - interaction.startIx;
        let dy = iy - interaction.startIy;
        for (const pt of interaction.origPoints) {
          if (pt.x + dx < 0) dx = -pt.x;
          if (pt.x + dx > page.width) dx = page.width - pt.x;
          if (pt.y + dy < 0) dy = -pt.y;
          if (pt.y + dy > page.height) dy = page.height - pt.y;
        }
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
          interaction.moved = true;
        }
        const nextPts = interaction.origPoints.map((pt) => ({
          x: Math.round(pt.x + dx),
          y: Math.round(pt.y + dy),
        }));
        store.updatePanelPointsLive(interaction.panelId, nextPts);
        return;
      }
    }

    updateCursor(sx, sy, ix, iy, page);
    render();
  }

  function onPointerUp(e) {
    if (typeof isActive === 'function' && !isActive()) return;
    if (!interaction) return;
    const prev = interaction;
    interaction = null;
    if (canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }

    if (prev.type === 'emptyPan') {
      if (!prev.moved && !prev.shiftKey) {
        store.clearSelection();
      }
      const { x: ix, y: iy, sx, sy } = screenToImage(e.clientX, e.clientY);
      updateCursor(sx, sy, ix, iy, store.getActivePage());
      return;
    }

    if (prev.type === 'rightPan') {
      const page = store.getActivePage();
      if (!prev.moved && page) {
        if (store.state.toolMode === 'select') {
          const vHit = hitTestVertex(prev.sx, prev.sy, page);
          if (vHit) {
            if (vHit.panel.points.length <= 3) {
              onToast?.('กรอบต้องมีจุดมุมอย่างน้อย 3 จุด', 'error');
            } else {
              const nextPts = vHit.panel.points.filter((_, idx) => idx !== vHit.vertexIndex);
              store.mutatePanelPoints(vHit.panel.id, nextPts);
            }
          }
        } else if (store.state.toolMode === 'polygon' && draftPoly.length > 0) {
          draftPoly.pop();
          render();
        } else if (store.state.toolMode === 'number') {
          undoLastNumber();
        } else if (store.state.toolMode === 'split') {
          undoLastSplitPoint();
        }
      }
      const { x: ix, y: iy, sx, sy } = screenToImage(e.clientX, e.clientY);
      updateCursor(sx, sy, ix, iy, page);
      return;
    }

    if (prev.type === 'splitDrag' && splitDrag) {
      const page = store.getActivePage();
      const { x: ix, y: iy, sx, sy } = screenToImage(e.clientX, e.clientY);
      const dragInfo = splitDrag;
      splitDrag = null;
      if (dragInfo.moved && page) {
        const snap = findSplitSnap(sx, sy, ix, iy, page, dragInfo.panelId);
        let endPt = snap ? snap.point : clampPoint({ x: ix, y: iy }, page);
        if (!snap && e.shiftKey) {
          endPt = clampPoint(constrainAngle(dragInfo.startPt, endPt), page);
        }
        const res = store.splitPanel(dragInfo.panelId, [dragInfo.startPt, endPt]);
        if (res) {
          splitSnap = null;
          onToast?.(`ผ่าช่องออกเป็น ${res.length} ช่องแล้ว`, 'success');
        } else {
          onToast?.('ลากเส้นตัดให้ทะลุผ่านกรอบเพื่อแบ่งเป็น 2 ช่อง', 'error');
        }
      } else {
        // Short click without drag -> start kinked polyline split mode
        splitDraft = {
          panelId: dragInfo.panelId,
          points: [dragInfo.startPt],
        };
      }
      render();
      return;
    }

    if (prev.type === 'rect' && rectDraft) {
      const x0 = Math.min(rectDraft.start.x, rectDraft.current.x);
      const y0 = Math.min(rectDraft.start.y, rectDraft.current.y);
      const x1 = Math.max(rectDraft.start.x, rectDraft.current.x);
      const y1 = Math.max(rectDraft.start.y, rectDraft.current.y);
      rectDraft = null;
      if (x1 - x0 >= 12 && y1 - y0 >= 12) {
        store.addPanel([
          { x: x0, y: y0 },
          { x: x1, y: y0 },
          { x: x1, y: y1 },
          { x: x0, y: y1 },
        ]);
      } else {
        render();
      }
      return;
    }

    if (
      (prev.type === 'dragVertex' ||
        prev.type === 'movePanel' ||
        prev.type === 'dragEdge' ||
        prev.type === 'resizeRectCorner') &&
      prev.moved
    ) {
      store.commitPanelPoints(prev.snapshot);
    }
    const { x: ix, y: iy, sx, sy } = screenToImage(e.clientX, e.clientY);
    updateCursor(sx, sy, ix, iy, store.getActivePage());
  }

  function onDoubleClick(e) {
    const page = store.getActivePage();
    if (!page) return;
    if (store.state.toolMode === 'polygon') {
      if (draftPoly.length >= 3) finishPolygonDraft();
      return;
    }
    if (store.state.toolMode === 'split') {
      finishSplitDraft();
      return;
    }
    if (store.state.toolMode === 'select') {
      const { x: ix, y: iy, sx, sy } = screenToImage(e.clientX, e.clientY);
      if (hitTestVertex(sx, sy, page)) return;
      const eHit = hitTestEdge(ix, iy, page);
      if (eHit) {
        const nextPts = eHit.panel.points.map((p) => ({ x: p.x, y: p.y }));
        nextPts.splice(eHit.edgeIndex + 1, 0, {
          x: Math.round(eHit.projectedPoint.x),
          y: Math.round(eHit.projectedPoint.y),
        });
        store.selectPanel(eHit.panel.id, false);
        store.mutatePanelPoints(eHit.panel.id, nextPts);
      }
    }
  }

  function finishPolygonDraft() {
    if (draftPoly.length < 3) return false;
    const pts = draftPoly.slice();
    draftPoly = [];
    store.addPanel(pts);
    return true;
  }

  function cancelDraft() {
    if (draftPoly.length > 0 || rectDraft) {
      draftPoly = [];
      rectDraft = null;
      render();
      return true;
    }
    return false;
  }

  function onWheel(e) {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    zoomBy(factor, e.clientX, e.clientY);
  }

  function render() {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.width / dpr;
    const h = canvas.height / dpr;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const page = store.getActivePage();
    if (!page) {
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.translate(view.panX, view.panY);
    ctx.scale(view.zoom, view.zoom);
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 18 / view.zoom;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, page.width, page.height);
    ctx.shadowColor = 'transparent';
    ctx.drawImage(page.image, 0, 0, page.width, page.height);
    ctx.restore();

    const mode = store.state.toolMode;

    // During live vertex/panel drag with autoDodge, show faint dashed basePoints of dodging panels
    if (
      store.state.autoDodge &&
      (interaction?.type === 'dragVertex' ||
        interaction?.type === 'movePanel' ||
        interaction?.type === 'dragEdge' ||
        interaction?.type === 'resizeRectCorner')
    ) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      for (const panel of page.panels) {
        if (panel.id === interaction.panelId || !panel.basePoints || panel.basePoints.length < 3) continue;
        ctx.beginPath();
        panel.basePoints.forEach((pt, idx) => {
          const sp = imageToScreen(pt.x, pt.y);
          if (idx === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        });
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();
    }

    // Draw panels in screen space
    page.panels.forEach((panel, idx) => {
      const color = PANEL_COLORS[idx % PANEL_COLORS.length];
      const isSelected = store.state.selectedPanelIds.has(panel.id);
      const isHovered = hover.panelId === panel.id;
      const queuedIdx = mode === 'number' ? numberQueue.indexOf(panel.id) : -1;

      ctx.beginPath();
      panel.points.forEach((pt, pIdx) => {
        const sp = imageToScreen(pt.x, pt.y);
        if (pIdx === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      });
      ctx.closePath();

      if (mode === 'number') {
        const isQueued = queuedIdx !== -1;
        ctx.fillStyle = isQueued
          ? 'rgba(16, 185, 129, 0.26)'
          : isHovered
            ? 'rgba(59, 130, 246, 0.2)'
            : 'rgba(100, 116, 139, 0.14)';
        ctx.fill();
        ctx.lineWidth = isQueued ? 2.5 : 1.75;
        ctx.strokeStyle = isQueued ? '#10b981' : isHovered ? '#60a5fa' : '#64748b';
        ctx.stroke();
      } else {
        ctx.fillStyle = hexToRgba(color, isSelected ? 0.28 : isHovered ? 0.2 : 0.14);
        ctx.fill();

        ctx.lineWidth = isSelected ? 2.5 : 1.75;
        ctx.strokeStyle = isSelected ? '#ffffff' : color;
        ctx.stroke();

        if (isSelected) {
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = color;
          ctx.stroke();
        }
      }

      // Number badge at centroid
      const c = polygonCentroid(panel.points);
      const sc = imageToScreen(c.x, c.y);
      let label = String(idx + 1);
      let badgeFill = isSelected ? '#3b82f6' : color;
      if (mode === 'number') {
        if (queuedIdx !== -1) {
          label = String(queuedIdx + 1);
          badgeFill = '#10b981';
        } else {
          label = '?';
          badgeFill = '#475569';
        }
      }

      ctx.save();
      ctx.beginPath();
      ctx.arc(sc.x, sc.y, 13, 0, Math.PI * 2);
      ctx.fillStyle = badgeFill;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#111827';
      ctx.stroke();

      ctx.font = 'bold 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, sc.x, sc.y + 0.5);
      ctx.restore();

      if (mode === 'select' || mode === 'rect') {
        const showLarge = isSelected || isHovered;
        panel.points.forEach((pt, vIdx) => {
          const sp = imageToScreen(pt.x, pt.y);
          const vHover = hover.panelId === panel.id && hover.vertexIndex === vIdx;
          const r = vHover ? 6.5 : showLarge ? 5 : mode === 'rect' ? 3.5 : 3;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
          ctx.fillStyle = vHover ? '#facc15' : '#ffffff';
          ctx.fill();
          ctx.lineWidth = 1.8;
          ctx.strokeStyle = isSelected ? '#1d4ed8' : color;
          ctx.stroke();
        });
      }
    });

    // Highlight hovered edge when ready to drag-resize
    if ((mode === 'select' || mode === 'rect') && hover.edgePanelId && hover.edgeIndex >= 0 && !hover.onMidpoint) {
      const target = page.panels.find((p) => p.id === hover.edgePanelId);
      if (target && target.points.length >= 2) {
        const a = target.points[hover.edgeIndex];
        const b = target.points[(hover.edgeIndex + 1) % target.points.length];
        const sa = imageToScreen(a.x, a.y);
        const sb = imageToScreen(b.x, b.y);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(sa.x, sa.y);
        ctx.lineTo(sb.x, sb.y);
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#38bdf8';
        ctx.stroke();
        ctx.restore();
      }
    }

    // Edge midpoint '+' affordance
    if (mode === 'select' && hover.edgeMidpoint) {
      const ms = imageToScreen(hover.edgeMidpoint.x, hover.edgeMidpoint.y);
      ctx.save();
      ctx.beginPath();
      ctx.arc(ms.x, ms.y, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#3b82f6';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ms.x - 3.5, ms.y);
      ctx.lineTo(ms.x + 3.5, ms.y);
      ctx.moveTo(ms.x, ms.y - 3.5);
      ctx.lineTo(ms.x, ms.y + 3.5);
      ctx.stroke();
      ctx.restore();
    }

    // Polygon draft preview
    if (mode === 'polygon' && draftPoly.length > 0) {
      ctx.save();
      ctx.beginPath();
      draftPoly.forEach((pt, idx) => {
        const sp = imageToScreen(pt.x, pt.y);
        if (idx === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      });
      if (cursorImagePt) {
        const cp = imageToScreen(cursorImagePt.x, cursorImagePt.y);
        ctx.lineTo(cp.x, cp.y);
      }
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#3b82f6';
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      draftPoly.forEach((pt, idx) => {
        const sp = imageToScreen(pt.x, pt.y);
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, idx === 0 ? 6 : 4.5, 0, Math.PI * 2);
        ctx.fillStyle = idx === 0 ? '#10b981' : '#ffffff';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#111827';
        ctx.stroke();
      });
      ctx.restore();
    }

    // Rect draft preview
    if (rectDraft) {
      const s0 = imageToScreen(rectDraft.start.x, rectDraft.start.y);
      const s1 = imageToScreen(rectDraft.current.x, rectDraft.current.y);
      const rx = Math.min(s0.x, s1.x);
      const ry = Math.min(s0.y, s1.y);
      const rw = Math.abs(s1.x - s0.x);
      const rh = Math.abs(s1.y - s0.y);
      ctx.save();
      ctx.fillStyle = 'rgba(59, 130, 246, 0.2)';
      ctx.fillRect(rx, ry, rw, rh);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#3b82f6';
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.restore();
    }

    // Split tool preview (drag line or kinked polyline + magnetic edge snap dot)
    if (mode === 'split') {
      const activePts = splitDrag ? [splitDrag.startPt] : splitDraft ? splitDraft.points : null;
      const targetId = splitDrag ? splitDrag.panelId : splitDraft ? splitDraft.panelId : null;

      if (targetId) {
        const targetPanel = page.panels.find((p) => p.id === targetId);
        if (targetPanel) {
          ctx.save();
          ctx.beginPath();
          targetPanel.points.forEach((pt, idx) => {
            const sp = imageToScreen(pt.x, pt.y);
            if (idx === 0) ctx.moveTo(sp.x, sp.y);
            else ctx.lineTo(sp.x, sp.y);
          });
          ctx.closePath();
          ctx.lineWidth = 3;
          ctx.strokeStyle = '#06b6d4';
          ctx.stroke();
          ctx.restore();
        }
      }

      if (activePts && activePts.length > 0) {
        const lastPt = activePts[activePts.length - 1];
        let previewEnd = splitSnap ? splitSnap.point : cursorImagePt;
        if (!splitSnap && previewEnd && shiftHeld) {
          previewEnd = constrainAngle(lastPt, previewEnd);
        }

        ctx.save();
        ctx.beginPath();
        activePts.forEach((pt, idx) => {
          const sp = imageToScreen(pt.x, pt.y);
          if (idx === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        });
        if (previewEnd) {
          const ep = imageToScreen(previewEnd.x, previewEnd.y);
          ctx.lineTo(ep.x, ep.y);
        }
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#06b6d4';
        ctx.setLineDash([6, 4]);
        ctx.stroke();
        ctx.setLineDash([]);

        activePts.forEach((pt, idx) => {
          const sp = imageToScreen(pt.x, pt.y);
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, idx === 0 ? 5.5 : 4.5, 0, Math.PI * 2);
          ctx.fillStyle = idx === 0 ? '#facc15' : '#06b6d4';
          ctx.fill();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = '#111827';
          ctx.stroke();
        });
        ctx.restore();
      }

      if (splitSnap) {
        const sp = imageToScreen(splitSnap.point.x, splitSnap.point.y);
        ctx.save();
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 7, 0, Math.PI * 2);
        ctx.fillStyle = splitSnap.type === 'vertex' ? '#facc15' : '#06b6d4';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.restore();
      }

      const splitBanner = splitDraft
        ? 'โหมดผ่าช่อง (หักมุม): คลิกจุดต่อไป หรือคลิกขอบฝั่งตรงข้าม/กด Enter เพื่อผ่า • Backspace ย้อน • Esc ยกเลิก'
        : 'โหมดผ่าช่อง: ลากค้างจากขอบหนึ่งไปอีกขอบเพื่อผ่าตรง (กด Shift ล็อก 45°) หรือคลิกทีละจุดเพื่อหักมุมหลบบอลลูน';
      ctx.save();
      ctx.font = '12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const tw = ctx.measureText(splitBanner).width;
      const bw = Math.min(w - 24, tw + 24);
      const bx = (w - bw) * 0.5;
      ctx.fillStyle = 'rgba(6, 182, 212, 0.92)';
      ctx.beginPath();
      ctx.roundRect(bx, 12, bw, 28, 6);
      ctx.fill();
      ctx.fillStyle = '#083344';
      ctx.font = 'bold 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(splitBanner, w * 0.5, 26.5, bw - 12);
      ctx.restore();
    }

    // Eyedropper floating color preview near cursor
    if ((mode === 'eyedropper-gutter' || mode === 'eyedropper-border') && hoveredPixelRgb && cursorScreenPt) {
      const hex = rgbToHex(hoveredPixelRgb);
      const tagText = mode === 'eyedropper-border' ? 'เส้นกรอบ' : 'พื้นหลัง';
      const boxW = 148;
      const bx = Math.min(w - boxW - 12, cursorScreenPt.x + 16);
      const by = Math.max(12, cursorScreenPt.y - 36);
      ctx.save();
      ctx.fillStyle = 'rgba(28, 29, 31, 0.94)';
      ctx.strokeStyle = mode === 'eyedropper-border' ? '#f59e0b' : '#3b82f6';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, 28, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = hex;
      ctx.fillRect(bx + 6, by + 6, 16, 16);
      ctx.strokeStyle = '#ffffff';
      ctx.strokeRect(bx + 6, by + 6, 16, 16);

      ctx.fillStyle = '#f9fafb';
      ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${tagText} ${hex}`, bx + 28, by + 14.5);
      ctx.restore();
    }

    // Numbering mode top floating banner
    if (mode === 'number' && page.panels.length > 0) {
      const msg = `โหมดเรียงเลข: คลิกเลือกช่องตามลำดับ (${numberQueue.length}/${page.panels.length}) • Enter ยืนยัน • Backspace ย้อน • Esc ยกเลิก`;
      ctx.save();
      ctx.font = '12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const tw = ctx.measureText(msg).width;
      const bw = Math.min(w - 24, tw + 24);
      const bx = (w - bw) * 0.5;
      ctx.fillStyle = 'rgba(16, 185, 129, 0.92)';
      ctx.beginPath();
      ctx.roundRect(bx, 12, bw, 28, 6);
      ctx.fill();
      ctx.fillStyle = '#052e16';
      ctx.font = 'bold 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(msg, w * 0.5, 26.5, bw - 12);
      ctx.restore();
    }

    ctx.restore();
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('dblclick', onDoubleClick);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  const ro = new ResizeObserver(() => resizeCanvas());
  ro.observe(viewportEl);

  function refreshCursor() {
    if (interaction) return;
    if (cursorScreenPt && cursorImagePt) {
      updateCursor(
        cursorScreenPt.x,
        cursorScreenPt.y,
        cursorImagePt.x,
        cursorImagePt.y,
        store.getActivePage()
      );
    } else {
      updateCursor(-1, -1, -1, -1, store.getActivePage());
    }
  }

  return {
    render,
    resizeCanvas,
    resetInteraction() {
      interaction = null;
      spaceDown = false;
      shiftHeld = false;
      splitDrag = null;
      setCanvasCursor('default');
    },
    refreshCursor,
    fitToView,
    setZoom,
    zoomBy,
    getZoom: () => view.zoom,
    setSpaceDown(val) {
      spaceDown = val;
      if (!interaction) {
        if (val) {
          setCanvasCursor('grab');
        } else if (cursorScreenPt && cursorImagePt) {
          updateCursor(
            cursorScreenPt.x,
            cursorScreenPt.y,
            cursorImagePt.x,
            cursorImagePt.y,
            store.getActivePage()
          );
        } else {
          setCanvasCursor('default');
        }
      }
    },
    finishPolygonDraft,
    cancelDraft,
    hasDraft: () => draftPoly.length > 0 || rectDraft !== null,
    finishNumbering,
    undoLastNumber,
    cancelNumbering,
    hasNumbering: () => numberQueue.length > 0,
    finishSplitDraft,
    undoLastSplitPoint,
    cancelSplitDraft,
    hasSplitDraft: () => Boolean(splitDraft || splitDrag),
    destroy() {
      ro.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('dblclick', onDoubleClick);
      canvas.removeEventListener('wheel', onWheel);
    },
  };
}
