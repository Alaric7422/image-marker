import { convexHull, sortPanelsReadingOrder } from '../core/geometry.js';
import { resolvePanelCollisions, splitPolygonByPolyline } from '../core/polygon-clip.js';

const MAX_UNDO = 50;

function clonePoints(points) {
  return points.map((pt) => ({ x: pt.x, y: pt.y }));
}

function clonePanels(panels) {
  return panels.map((p) => ({
    id: p.id,
    points: clonePoints(p.points),
    basePoints: clonePoints(p.basePoints && p.basePoints.length >= 3 ? p.basePoints : p.points),
    editSeq: p.editSeq || 0,
  }));
}

function cloneDetectionOptions(opts) {
  return {
    gutterMode: opts.gutterMode,
    customGutterColors: (opts.customGutterColors || []).map((c) => ({ r: c.r, g: c.g, b: c.b })),
    gradientMode: Boolean(opts.gradientMode),
    borderColors: (opts.borderColors || []).map((c) => ({ r: c.r, g: c.g, b: c.b })),
    sensitivity: opts.sensitivity,
    minAreaRatio: opts.minAreaRatio,
    padding: opts.padding,
    readingOrder: opts.readingOrder,
  };
}

function makePanelId() {
  return `panel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function isNearColor(a, b, tol = 10) {
  return Math.abs(a.r - b.r) <= tol && Math.abs(a.g - b.g) <= tol && Math.abs(a.b - b.b) <= tol;
}

export function createStore() {
  const state = {
    pages: [],
    activePageId: null,
    selectedPanelIds: new Set(),
    toolMode: 'select', // 'select' | 'pan' | 'polygon' | 'rect' | 'split' | 'number' | 'eyedropper-gutter' | 'eyedropper-border'
    autoDodge: true,
    detectionOptions: {
      gutterMode: 'auto', // 'auto' | 'white' | 'black' | 'custom'
      customGutterColors: [],
      gradientMode: true,
      borderColors: [],
      sensitivity: 35,
      minAreaRatio: 0.015,
      padding: 4,
      readingOrder: 'ltr',
    },
    exportOptions: {
      format: 'image/png', // 'image/png' | 'image/webp'
      background: 'transparent', // 'transparent' | 'white' | 'black'
    },
    lastDetectedGutter: null,
    lastDetectedGutterRgb: { r: 255, g: 255, b: 255 },
    lastDetectedGutterColors: [{ r: 255, g: 255, b: 255 }],
  };

  const listeners = new Set();
  const notify = (reason = 'change') => {
    for (const fn of listeners) fn(state, reason);
  };

  function getActivePage() {
    return state.pages.find((p) => p.id === state.activePageId) || null;
  }

  function pushUndo(page, snapshot = null) {
    const snap = snapshot
      ? {
          panels: clonePanels(snapshot.panels),
          nextEditSeq: snapshot.nextEditSeq ?? page.nextEditSeq ?? 0,
          restoreDetectionOptions: Boolean(snapshot.restoreDetectionOptions),
          detectionOptions: snapshot.detectionOptions
            ? cloneDetectionOptions(snapshot.detectionOptions)
            : null,
        }
      : {
          panels: clonePanels(page.panels),
          nextEditSeq: page.nextEditSeq || 0,
          restoreDetectionOptions: false,
          detectionOptions: null,
        };
    page.undoStack.push(snap);
    if (page.undoStack.length > MAX_UNDO) page.undoStack.shift();
    page.redoStack.length = 0;
  }

  return {
    state,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    getActivePage,

    addPages(newPages) {
      if (!newPages || newPages.length === 0) return;
      for (const p of newPages) {
        state.pages.push({
          id: p.id,
          name: p.name,
          image: p.image,
          width: p.width,
          height: p.height,
          thumbUrl: p.thumbUrl,
          rgba: p.rgba,
          panels: clonePanels(p.panels || []),
          nextEditSeq: 0,
          undoStack: [],
          redoStack: [],
        });
      }
      state.activePageId = newPages[0].id;
      state.selectedPanelIds.clear();
      notify('pages');
    },

    removePage(pageId) {
      const idx = state.pages.findIndex((p) => p.id === pageId);
      if (idx === -1) return;
      const [removed] = state.pages.splice(idx, 1);
      if (typeof removed?.thumbUrl === 'string' && removed.thumbUrl.startsWith('blob:')) {
        URL.revokeObjectURL(removed.thumbUrl);
      }
      if (state.activePageId === pageId) {
        const next = state.pages[idx] || state.pages[idx - 1] || null;
        state.activePageId = next ? next.id : null;
      }
      state.selectedPanelIds.clear();
      notify('pages');
    },

    setActivePage(pageId) {
      if (state.activePageId === pageId) return;
      if (!state.pages.some((p) => p.id === pageId)) return;
      state.activePageId = pageId;
      state.selectedPanelIds.clear();
      notify('activePage');
    },

    setToolMode(mode) {
      if (state.toolMode === mode) return;
      state.toolMode = mode;
      notify('toolMode');
    },

    setAutoDodge(enabled) {
      state.autoDodge = Boolean(enabled);
      const page = getActivePage();
      if (state.autoDodge && page) {
        resolvePanelCollisions(page.panels);
      }
      notify('autoDodge');
    },

    setDetectionOptions(patch) {
      Object.assign(state.detectionOptions, patch);
      notify('detectionOptions');
    },

    addCustomGutterColor(rgb) {
      const list = state.detectionOptions.customGutterColors;
      if (!list.some((c) => isNearColor(c, rgb))) {
        list.push({ r: rgb.r, g: rgb.g, b: rgb.b });
      }
      state.detectionOptions.gutterMode = 'custom';
      notify('detectionOptions');
    },

    removeCustomGutterColor(index) {
      const list = state.detectionOptions.customGutterColors;
      if (index < 0 || index >= list.length) return;
      list.splice(index, 1);
      if (list.length === 0 && state.detectionOptions.gutterMode === 'custom') {
        state.detectionOptions.gutterMode = 'auto';
      }
      notify('detectionOptions');
    },

    clearCustomGutterColors() {
      state.detectionOptions.customGutterColors = [];
      if (state.detectionOptions.gutterMode === 'custom') {
        state.detectionOptions.gutterMode = 'auto';
      }
      notify('detectionOptions');
    },

    addBorderColor(rgb) {
      const list = state.detectionOptions.borderColors;
      if (!list.some((c) => isNearColor(c, rgb))) {
        list.push({ r: rgb.r, g: rgb.g, b: rgb.b });
      }
      notify('detectionOptions');
    },

    removeBorderColor(index) {
      const list = state.detectionOptions.borderColors;
      if (index < 0 || index >= list.length) return;
      list.splice(index, 1);
      notify('detectionOptions');
    },

    clearBorderColors() {
      state.detectionOptions.borderColors = [];
      notify('detectionOptions');
    },

    setExportOptions(patch) {
      Object.assign(state.exportOptions, patch);
      notify('exportOptions');
    },

    setPanels(
      panels,
      {
        recordHistory = true,
        undoSnapshot = null,
        detectedGutter = null,
        detectedGutterRgb = null,
        detectedGutterColors = null,
      } = {}
    ) {
      const page = getActivePage();
      if (!page) return;
      if (recordHistory) {
        const snap = undoSnapshot || {
          panels: page.panels,
          nextEditSeq: page.nextEditSeq || 0,
          restoreDetectionOptions: true,
          detectionOptions: cloneDetectionOptions(state.detectionOptions),
        };
        pushUndo(page, snap);
      }
      page.panels = clonePanels(panels).map((p) => ({
        ...p,
        basePoints: clonePoints(p.points),
        editSeq: 0,
      }));
      page.nextEditSeq = 0;
      state.selectedPanelIds.clear();
      if (detectedGutter) state.lastDetectedGutter = detectedGutter;
      if (detectedGutterRgb) state.lastDetectedGutterRgb = { ...detectedGutterRgb };
      if (Array.isArray(detectedGutterColors) && detectedGutterColors.length > 0) {
        state.lastDetectedGutterColors = detectedGutterColors.map((c) => ({ ...c }));
      }
      notify('panels');
    },

    selectPanel(panelId, additive = false) {
      if (!additive) {
        state.selectedPanelIds.clear();
        if (panelId) state.selectedPanelIds.add(panelId);
      } else if (panelId) {
        if (state.selectedPanelIds.has(panelId)) {
          state.selectedPanelIds.delete(panelId);
        } else {
          state.selectedPanelIds.add(panelId);
        }
      }
      notify('selection');
    },

    clearSelection() {
      if (state.selectedPanelIds.size === 0) return;
      state.selectedPanelIds.clear();
      notify('selection');
    },

    addPanel(points) {
      const page = getActivePage();
      if (!page || points.length < 3) return null;
      pushUndo(page);
      const rounded = points.map((pt) => ({ x: Math.round(pt.x), y: Math.round(pt.y) }));
      page.nextEditSeq = (page.nextEditSeq || 0) + 1;
      const panel = {
        id: makePanelId(),
        points: clonePoints(rounded),
        basePoints: clonePoints(rounded),
        editSeq: page.nextEditSeq,
      };
      page.panels.push(panel);
      if (state.autoDodge) {
        resolvePanelCollisions(page.panels);
      }
      state.selectedPanelIds.clear();
      state.selectedPanelIds.add(panel.id);
      notify('panels');
      return panel;
    },

    snapshotPanels({ restoreDetectionOptions = false } = {}) {
      const page = getActivePage();
      if (!page) return null;
      return {
        panels: clonePanels(page.panels),
        nextEditSeq: page.nextEditSeq || 0,
        restoreDetectionOptions: Boolean(restoreDetectionOptions),
        detectionOptions: restoreDetectionOptions
          ? cloneDetectionOptions(state.detectionOptions)
          : null,
      };
    },

    updatePanelPointsLive(panelId, points) {
      const page = getActivePage();
      if (!page) return;
      const target = page.panels.find((p) => p.id === panelId);
      if (!target) return;
      const nextPts = clonePoints(points);
      target.points = nextPts;
      target.basePoints = clonePoints(nextPts);

      // Give target top editSeq priority without spamming nextEditSeq every frame
      const currentTop = page.nextEditSeq || 0;
      const isAlreadyStrictTop =
        target.editSeq > 0 &&
        target.editSeq === currentTop &&
        page.panels.every((p) => p.id === target.id || (p.editSeq || 0) < target.editSeq);
      if (!isAlreadyStrictTop) {
        page.nextEditSeq = currentTop + 1;
        target.editSeq = page.nextEditSeq;
      }

      if (state.autoDodge) {
        resolvePanelCollisions(page.panels);
      }
      notify('panelsLive');
    },

    commitPanelPoints(prevSnapshot) {
      const page = getActivePage();
      if (!page || !prevSnapshot) return;
      pushUndo(page, prevSnapshot);
      notify('panels');
    },

    mutatePanelPoints(panelId, points) {
      const page = getActivePage();
      if (!page) return;
      const target = page.panels.find((p) => p.id === panelId);
      if (!target) return;
      pushUndo(page);
      const rounded = points.map((pt) => ({ x: Math.round(pt.x), y: Math.round(pt.y) }));
      target.points = clonePoints(rounded);
      target.basePoints = clonePoints(rounded);
      page.nextEditSeq = (page.nextEditSeq || 0) + 1;
      target.editSeq = page.nextEditSeq;
      if (state.autoDodge) {
        resolvePanelCollisions(page.panels);
      }
      notify('panels');
    },

    deletePanel(panelId) {
      const page = getActivePage();
      if (!page) return;
      const idx = page.panels.findIndex((p) => p.id === panelId);
      if (idx === -1) return;
      pushUndo(page);
      page.panels.splice(idx, 1);
      state.selectedPanelIds.delete(panelId);
      if (state.autoDodge) {
        resolvePanelCollisions(page.panels);
      }
      notify('panels');
    },

    deleteSelectedPanels() {
      const page = getActivePage();
      if (!page || state.selectedPanelIds.size === 0) return;
      pushUndo(page);
      page.panels = page.panels.filter((p) => !state.selectedPanelIds.has(p.id));
      state.selectedPanelIds.clear();
      if (state.autoDodge) {
        resolvePanelCollisions(page.panels);
      }
      notify('panels');
    },

    clearActivePanels() {
      const page = getActivePage();
      if (!page || page.panels.length === 0) return false;
      pushUndo(page);
      page.panels = [];
      page.nextEditSeq = 0;
      state.selectedPanelIds.clear();
      notify('panels');
      return true;
    },

    mergeSelectedPanels() {
      const page = getActivePage();
      if (!page || state.selectedPanelIds.size < 2) return null;
      const selected = page.panels.filter((p) => state.selectedPanelIds.has(p.id));
      if (selected.length < 2) return null;

      const allPoints = [];
      for (const p of selected) {
        for (const pt of p.points) allPoints.push(pt);
      }
      const hull = convexHull(allPoints);
      if (hull.length < 3) return null;

      pushUndo(page);
      const firstIdx = page.panels.findIndex((p) => state.selectedPanelIds.has(p.id));
      const rounded = hull.map((pt) => ({ x: Math.round(pt.x), y: Math.round(pt.y) }));
      page.nextEditSeq = (page.nextEditSeq || 0) + 1;
      const merged = {
        id: makePanelId(),
        points: clonePoints(rounded),
        basePoints: clonePoints(rounded),
        editSeq: page.nextEditSeq,
      };
      const remaining = page.panels.filter((p) => !state.selectedPanelIds.has(p.id));
      remaining.splice(firstIdx, 0, merged);
      page.panels = remaining;
      if (state.autoDodge) {
        resolvePanelCollisions(page.panels);
      }
      state.selectedPanelIds.clear();
      state.selectedPanelIds.add(merged.id);
      notify('panels');
      return merged;
    },

    splitPanel(panelId, polylinePoints) {
      const page = getActivePage();
      if (!page) return null;
      const idx = page.panels.findIndex((p) => p.id === panelId);
      if (idx === -1) return null;

      const target = page.panels[idx];
      const pieces = splitPolygonByPolyline(target.points, polylinePoints);
      if (!pieces || pieces.length < 2) return null;

      pushUndo(page);
      const sharedSeq = target.editSeq || 0;
      const rawNew = pieces.map((pts) => ({
        id: makePanelId(),
        points: clonePoints(pts),
        basePoints: clonePoints(pts),
        editSeq: sharedSeq,
      }));
      const sortedNew = sortPanelsReadingOrder(rawNew, state.detectionOptions.readingOrder);

      page.panels.splice(idx, 1, ...sortedNew);
      state.selectedPanelIds.clear();
      state.selectedPanelIds.add(sortedNew[0].id);
      notify('panels');
      return sortedNew;
    },

    reorderPanel(fromIndex, toIndex) {
      const page = getActivePage();
      if (!page) return;
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= page.panels.length ||
        toIndex >= page.panels.length ||
        fromIndex === toIndex
      ) {
        return;
      }
      pushUndo(page);
      const [item] = page.panels.splice(fromIndex, 1);
      page.panels.splice(toIndex, 0, item);
      notify('panels');
    },

    applyPanelOrder(orderedIds) {
      const page = getActivePage();
      if (!page || !orderedIds || orderedIds.length === 0) return;
      pushUndo(page);
      const map = new Map(page.panels.map((p) => [p.id, p]));
      const next = [];
      const seen = new Set();
      for (const id of orderedIds) {
        const p = map.get(id);
        if (p && !seen.has(id)) {
          next.push(p);
          seen.add(id);
        }
      }
      for (const p of page.panels) {
        if (!seen.has(p.id)) next.push(p);
      }
      page.panels = next;
      notify('panels');
    },

    sortActivePanels(direction = state.detectionOptions.readingOrder) {
      const page = getActivePage();
      if (!page || page.panels.length <= 1) return;
      pushUndo(page);
      page.panels = sortPanelsReadingOrder(page.panels, direction);
      notify('panels');
    },

    undo() {
      const page = getActivePage();
      if (!page || page.undoStack.length === 0) return false;
      const prev = page.undoStack.pop();
      const shouldRestoreOpts = Boolean(prev.restoreDetectionOptions && prev.detectionOptions);
      page.redoStack.push({
        panels: clonePanels(page.panels),
        nextEditSeq: page.nextEditSeq || 0,
        restoreDetectionOptions: shouldRestoreOpts,
        detectionOptions: shouldRestoreOpts ? cloneDetectionOptions(state.detectionOptions) : null,
      });
      page.panels = prev.panels;
      page.nextEditSeq = prev.nextEditSeq;
      if (shouldRestoreOpts) {
        Object.assign(state.detectionOptions, cloneDetectionOptions(prev.detectionOptions));
      }
      state.selectedPanelIds.clear();
      notify('panels');
      return true;
    },

    redo() {
      const page = getActivePage();
      if (!page || page.redoStack.length === 0) return false;
      const next = page.redoStack.pop();
      const shouldRestoreOpts = Boolean(next.restoreDetectionOptions && next.detectionOptions);
      page.undoStack.push({
        panels: clonePanels(page.panels),
        nextEditSeq: page.nextEditSeq || 0,
        restoreDetectionOptions: shouldRestoreOpts,
        detectionOptions: shouldRestoreOpts ? cloneDetectionOptions(state.detectionOptions) : null,
      });
      page.panels = next.panels;
      page.nextEditSeq = next.nextEditSeq;
      if (shouldRestoreOpts) {
        Object.assign(state.detectionOptions, cloneDetectionOptions(next.detectionOptions));
      }
      state.selectedPanelIds.clear();
      notify('panels');
      return true;
    },
  };
}
