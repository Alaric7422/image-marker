import './cutter-styles.css';
import {
  canvasToBlob,
  canvasToImageSource,
  copyCanvasToClipboard,
  downloadBlob,
  formatPanelFilename,
  renderPanelToCanvas,
  stripExtension,
} from './core/crop-exporter.js';
import { detectPanels } from './core/panel-detector.js';
import { createZipBlob } from './core/zip-writer.js';
import { CUTTER_TEMPLATE_HTML } from './cutter-template.js';
import { createStore } from './state/store.js';
import { createCanvasEditor } from './ui/canvas-editor.js';
import { createPreviewPanel } from './ui/preview-panel.js';

function isImageFile(file) {
  if (!file) return false;
  if (file.type && file.type.startsWith('image/')) return true;
  return /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name || '');
}

function isPdfFile(file) {
  if (!file) return false;
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
}

function extractRgba(img) {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || img.width;
  c.height = img.naturalHeight || img.height;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, c.width, c.height).data;
}

function createThumbDataUrl(img) {
  const maxDim = 96;
  const w = img.naturalWidth || img.width || 1;
  const h = img.naturalHeight || img.height || 1;
  const scale = Math.min(1, maxDim / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * scale));
  c.height = Math.max(1, Math.round(h * scale));
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}

function createPageFromImageElement(name, img) {
  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  const rgba = extractRgba(img);
  return {
    id: `page-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name: name || 'manga-page.png',
    image: img,
    width,
    height,
    thumbUrl: createThumbDataUrl(img),
    rgba,
    panels: [],
  };
}

function loadImageFile(file, fallbackName) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      const rgba = extractRgba(img);
      resolve({
        id: `page-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name || fallbackName || 'manga-page.png',
        image: img,
        width,
        height,
        thumbUrl: url,
        rgba,
        panels: [],
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`ไม่สามารถเปิดไฟล์ ${file.name || 'ภาพ'} ได้`));
    };
    img.src = url;
  });
}

function hexToRgb(hex) {
  const clean = (hex || '#ffffff').replace('#', '');
  return {
    r: parseInt(clean.slice(0, 2), 16) || 0,
    g: parseInt(clean.slice(2, 4), 16) || 0,
    b: parseInt(clean.slice(4, 6), 16) || 0,
  };
}

function rgbToHex({ r, g, b }) {
  const toHex = (n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function mountCutterApp({
  rootEl,
  isActive,
  onSwitchMode,
  onSendImagesToMarker,
  importPdf,
}) {
  rootEl.innerHTML = CUTTER_TEMPLATE_HTML;

  const store = createStore();
  const q = (sel) => rootEl.querySelector(sel);

  const toolbarEl = q('#cutter-toolbar');
  const fileInput = q('#cutter-file-input');
  const toolSelectBtn = q('#cutter-tool-select');
  const toolPanBtn = q('#cutter-tool-pan');
  const toolPolygonBtn = q('#cutter-tool-polygon');
  const toolRectBtn = q('#cutter-tool-rect');
  const toolSplitBtn = q('#cutter-tool-split');
  const toolNumberBtn = q('#cutter-tool-number');
  const btnDetect = q('#cutter-btn-detect');
  const btnDetectSettings = q('#cutter-btn-detect-settings');
  const detectPopover = q('#cutter-detect-popover');
  const optGutter = q('#cutter-opt-gutter');
  const optGradient = q('#cutter-opt-gradient');
  const gutterChipsEl = q('#cutter-gutter-chips');
  const pickGutterColorEl = q('#cutter-pick-gutter-color');
  const btnEyedropperGutter = q('#cutter-btn-eyedropper-gutter');
  const btnClearGutter = q('#cutter-btn-clear-gutter');
  const borderChipsEl = q('#cutter-border-chips');
  const btnBorderBlack = q('#cutter-btn-border-black');
  const btnBorderWhite = q('#cutter-btn-border-white');
  const pickBorderColorEl = q('#cutter-pick-border-color');
  const btnEyedropperBorder = q('#cutter-btn-eyedropper-border');
  const btnClearBorder = q('#cutter-btn-clear-border');
  const optSensitivity = q('#cutter-opt-sensitivity');
  const optMinArea = q('#cutter-opt-min-area');
  const optPadding = q('#cutter-opt-padding');
  const optReadingOrder = q('#cutter-opt-reading-order');
  const optLiveDetect = q('#cutter-opt-live-detect');
  const optAutoDodge = q('#cutter-opt-auto-dodge');
  const valSensitivity = q('#cutter-val-sensitivity');
  const valMinArea = q('#cutter-val-min-area');
  const valPadding = q('#cutter-val-padding');

  const btnMerge = q('#cutter-btn-merge');
  const btnDelete = q('#cutter-btn-delete');
  const btnClearPage = q('#cutter-btn-clear-page');
  const btnUndo = q('#cutter-btn-undo');
  const btnRedo = q('#cutter-btn-redo');
  const btnZoomOut = q('#cutter-btn-zoom-out');
  const btnZoomIn = q('#cutter-btn-zoom-in');
  const btnZoomFit = q('#cutter-btn-zoom-fit');
  const zoomLabel = q('#cutter-zoom-label');

  const pageStrip = q('#cutter-page-strip');
  const viewportEl = q('#cutter-viewport');
  const editorCanvas = q('#cutter-editor-canvas');
  const emptyState = q('#cutter-empty-state');
  const dropOverlay = q('#cutter-drop-overlay');
  const hintBar = q('#cutter-hint-bar');

  const panelListEl = q('#cutter-panel-list');
  const panelCountEl = q('#cutter-panel-count');
  const sidebarEl = q('#cutter-sidebar');
  const sidebarBackdropEl = q('#cutter-sidebar-backdrop');
  const btnToggleSidebar = q('#cutter-btn-toggle-sidebar');
  const toggleSidebarArrow = q('#cutter-toggle-sidebar-arrow');
  const togglePanelCount = q('#cutter-toggle-panel-count');
  const exportFormatEl = q('#cutter-export-format');
  const exportBgEl = q('#cutter-export-bg');
  const btnSendPage = q('#cutter-btn-send-page');
  const btnSendAll = q('#cutter-btn-send-all');
  const btnZipPage = q('#cutter-btn-zip-page');
  const btnZipAll = q('#cutter-btn-zip-all');
  const toastEl = q('#cutter-toast');

  const modeToggleBtn = q('#cutter-mode-toggle-btn');
  modeToggleBtn?.addEventListener('click', () => onSwitchMode?.('marker'));

  toolbarEl.addEventListener(
    'wheel',
    (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        toolbarEl.scrollLeft += e.deltaY;
      }
    },
    { passive: false }
  );

  function isPdfDialogOpen() {
    return Boolean(document.getElementById('pdfImportDialog')?.open);
  }

  function canHandleGlobalEvent() {
    return Boolean(isActive() && !isPdfDialogOpen());
  }

  let toastTimer = null;
  let needsFitOnActivate = false;
  let isSendingToMarker = false;
  const narrowMedia = window.matchMedia('(max-width: 820px)');
  let sidebarOpen = !narrowMedia.matches;

  function applySidebarState() {
    sidebarEl.classList.toggle('collapsed', !sidebarOpen);
    btnToggleSidebar.setAttribute('aria-expanded', String(sidebarOpen));
    toggleSidebarArrow.textContent = sidebarOpen ? '▶' : '◀';
    sidebarBackdropEl.classList.toggle('hidden', !(sidebarOpen && narrowMedia.matches));
  }

  narrowMedia.addEventListener('change', (e) => {
    sidebarOpen = !e.matches;
    applySidebarState();
  });

  btnToggleSidebar.addEventListener('click', () => {
    sidebarOpen = !sidebarOpen;
    applySidebarState();
  });

  sidebarBackdropEl.addEventListener('click', () => {
    sidebarOpen = false;
    applySidebarState();
  });

  function showToast(message, type = 'info') {
    if (toastTimer) clearTimeout(toastTimer);
    toastEl.textContent = message;
    toastEl.className = `toast ${type}`;
    toastTimer = setTimeout(() => {
      toastEl.classList.add('hidden');
    }, 2600);
  }

  function createColorChip(rgb, onRemove = null) {
    const hex = rgbToHex(rgb);
    const chip = document.createElement('span');
    chip.className = 'color-chip';

    const dot = document.createElement('span');
    dot.className = 'color-swatch';
    dot.style.backgroundColor = hex;

    const text = document.createElement('span');
    text.textContent = hex;

    chip.append(dot, text);

    if (onRemove) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-remove';
      btn.title = 'ลบสีนี้';
      btn.textContent = '✕';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        onRemove();
      });
      chip.appendChild(btn);
    }
    return chip;
  }

  function renderColorChips() {
    const opts = store.state.detectionOptions;
    optGutter.value = opts.gutterMode;
    optGradient.checked = Boolean(opts.gradientMode);

    gutterChipsEl.innerHTML = '';
    btnClearGutter.classList.toggle('hidden', opts.customGutterColors.length === 0);
    if (opts.gutterMode === 'custom') {
      if (opts.customGutterColors.length === 0) {
        gutterChipsEl.innerHTML = '<span class="chip-empty">กดดูดสีหรือเลือกสีพื้นหลัง</span>';
      } else {
        opts.customGutterColors.forEach((c, idx) => {
          gutterChipsEl.appendChild(
            createColorChip(c, () => {
              store.removeCustomGutterColor(idx);
              renderColorChips();
              if (optLiveDetect.checked && store.getActivePage()) {
                runAutoDetectOnActivePage({ silent: true });
              }
            })
          );
        });
      }
    } else {
      const shown =
        opts.gutterMode === 'white'
          ? [{ r: 255, g: 255, b: 255 }]
          : opts.gutterMode === 'black'
            ? [{ r: 0, g: 0, b: 0 }]
            : store.state.lastDetectedGutterColors || [store.state.lastDetectedGutterRgb];
      shown.forEach((c) => gutterChipsEl.appendChild(createColorChip(c, null)));
    }

    borderChipsEl.innerHTML = '';
    btnClearBorder.classList.toggle('hidden', opts.borderColors.length === 0);
    if (opts.borderColors.length === 0) {
      borderChipsEl.innerHTML = '<span class="chip-empty">ยังไม่ระบุ (ใช้เส้นขอบอัตโนมัติ)</span>';
    } else {
      opts.borderColors.forEach((c, idx) => {
        borderChipsEl.appendChild(
          createColorChip(c, () => {
            store.removeBorderColor(idx);
            renderColorChips();
            if (optLiveDetect.checked && store.getActivePage()) {
              runAutoDetectOnActivePage({ silent: true });
            }
          })
        );
      });
    }
  }

  const editor = createCanvasEditor({
    canvas: editorCanvas,
    viewportEl,
    store,
    isActive,
    onZoomChange: (zoom) => {
      zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
    },
    onToast: showToast,
    onPickColor: (rgb, target) => {
      const preSnap = store.snapshotPanels({ restoreDetectionOptions: true });
      if (target === 'border') {
        store.addBorderColor(rgb);
      } else {
        store.addCustomGutterColor(rgb);
      }
      store.setToolMode('select');
      renderColorChips();
      runAutoDetectOnActivePage({ undoSnapshot: preSnap });
    },
    onFinishNumbering: (orderedIds) => {
      store.applyPanelOrder(orderedIds);
      store.setToolMode('select');
      showToast('เรียงลำดับช่องใหม่แล้ว', 'success');
    },
  });

  async function renderPanelExportItem(page, panel, idx, format, background) {
    const canvas = renderPanelToCanvas(page.image, panel.points, { background });
    const source = await canvasToImageSource(canvas, format, 0.92);
    return {
      ...source,
      name: formatPanelFilename(page.name, idx, format),
    };
  }

  const previewPanel = createPreviewPanel({
    listEl: panelListEl,
    countEl: panelCountEl,
    store,
    onToast: showToast,
    onSendPanelToMarker: async (page, panel, idx) => {
      if (!onSendImagesToMarker) return;
      const { format, background } = store.state.exportOptions;
      const item = await renderPanelExportItem(page, panel, idx, format, background);
      await onSendImagesToMarker([item], { switchToMarker: false });
      showToast(`ส่งช่อง #${idx + 1} เข้า Image Marker แล้ว`, 'success');
    },
  });

  async function handleInputFiles(files) {
    const rawFiles = Array.from(files || []);
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    rawFiles.sort((a, b) => collator.compare(a.name || '', b.name || ''));

    const validFiles = rawFiles.filter((f) => isImageFile(f) || isPdfFile(f));
    if (validFiles.length === 0) {
      showToast('กรุณาเลือกไฟล์รูปภาพ (PNG, JPG, WebP) หรือ PDF', 'error');
      return;
    }

    try {
      const loaded = [];
      let cancelledPdfs = 0;

      for (let i = 0; i < validFiles.length; i++) {
        const f = validFiles[i];
        if (isPdfFile(f)) {
          if (!importPdf) continue;
          const pdfPages = await importPdf(f);
          if (pdfPages === null) {
            cancelledPdfs++;
            continue;
          }
          for (const pdfPage of pdfPages) {
            loaded.push(createPageFromImageElement(pdfPage.name, pdfPage.image));
          }
        } else {
          const page = await loadImageFile(
            f,
            `page_${store.state.pages.length + loaded.length + 1}.png`
          );
          loaded.push(page);
        }
      }

      if (loaded.length > 0) {
        store.addPages(loaded);
        if (isActive()) {
          requestAnimationFrame(() => {
            editor.resizeCanvas();
            editor.fitToView();
          });
        } else {
          needsFitOnActivate = true;
        }
        showToast(
          `นำเข้า ${loaded.length} หน้าแล้ว (กด "ตรวจจับ" หรือวาดกรอบได้เลย)`,
          'success'
        );
      } else if (cancelledPdfs > 0) {
        showToast('ยกเลิกการนำเข้า PDF แล้ว', 'info');
      }
    } catch (err) {
      showToast(err.message || 'นำเข้าภาพไม่สำเร็จ', 'error');
    }
  }

  function syncDetectionControlsFromStore() {
    const opts = store.state.detectionOptions;
    optGutter.value = opts.gutterMode;
    optGradient.checked = Boolean(opts.gradientMode);
    optSensitivity.value = String(opts.sensitivity);
    valSensitivity.textContent = String(opts.sensitivity);
    const minAreaPct = Math.round(opts.minAreaRatio * 1000) / 10;
    optMinArea.value = String(minAreaPct);
    valMinArea.textContent = `${minAreaPct}%`;
    optPadding.value = String(opts.padding);
    valPadding.textContent = `${opts.padding} px`;
    optReadingOrder.value = opts.readingOrder || 'ltr';
    renderColorChips();
  }

  function runAutoDetectOnActivePage({ silent = false, recordHistory = true, undoSnapshot = null } = {}) {
    const page = store.getActivePage();
    if (!page) return;
    const { panels, detectedGutterColor, detectedGutterRgb, detectedGutterColors } = detectPanels(
      page.rgba,
      page.width,
      page.height,
      store.state.detectionOptions
    );
    store.setPanels(panels, {
      recordHistory,
      undoSnapshot,
      detectedGutter: detectedGutterColor,
      detectedGutterRgb,
      detectedGutterColors,
    });
    renderColorChips();
    if (!silent) {
      const countColors = (detectedGutterColors || []).length;
      const gutterText =
        countColors > 1
          ? `หลายสี (${countColors} สี)`
          : detectedGutterColor === 'white'
            ? 'ขอบขาว'
            : detectedGutterColor === 'black'
              ? 'ขอบดำ'
              : `สี ${rgbToHex(detectedGutterRgb)}`;
      showToast(`ตรวจพบ ${panels.length} ช่อง (${gutterText})`, 'success');
    }
  }

  function renderPageStrip() {
    const pages = store.state.pages;
    if (pages.length === 0) {
      pageStrip.classList.add('hidden');
      pageStrip.innerHTML = '';
      return;
    }
    pageStrip.classList.remove('hidden');
    pageStrip.innerHTML = '';

    for (const page of pages) {
      const tab = document.createElement('div');
      tab.className = `page-tab${page.id === store.state.activePageId ? ' active' : ''}`;

      const img = document.createElement('img');
      img.src = page.thumbUrl;
      img.alt = page.name;

      const info = document.createElement('div');
      info.className = 'page-tab-info';
      const nameSpan = document.createElement('span');
      nameSpan.className = 'page-tab-name';
      nameSpan.textContent = page.name;
      const countSpan = document.createElement('span');
      countSpan.className = 'page-tab-count';
      countSpan.textContent = `${page.panels.length} ช่อง`;
      info.append(nameSpan, countSpan);

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'page-tab-close';
      closeBtn.title = 'ปิดหน้านี้';
      closeBtn.textContent = '✕';
      closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        store.removePage(page.id);
      });

      tab.append(img, info, closeBtn);
      tab.addEventListener('click', () => {
        editor.cancelDraft();
        editor.cancelNumbering();
        editor.cancelSplitDraft();
        store.setActivePage(page.id);
        requestAnimationFrame(() => editor.fitToView());
      });
      pageStrip.appendChild(tab);
    }
  }

  function updateToolbarUI() {
    const page = store.getActivePage();
    const hasPage = Boolean(page);
    const selCount = store.state.selectedPanelIds.size;

    emptyState.classList.toggle('hidden', hasPage);
    hintBar.classList.toggle('hidden', !hasPage);

    toolSelectBtn.classList.toggle('active', store.state.toolMode === 'select');
    toolPanBtn.classList.toggle('active', store.state.toolMode === 'pan');
    toolPolygonBtn.classList.toggle('active', store.state.toolMode === 'polygon');
    toolRectBtn.classList.toggle('active', store.state.toolMode === 'rect');
    toolSplitBtn.classList.toggle('active', store.state.toolMode === 'split');
    toolSplitBtn.disabled = !hasPage || page.panels.length === 0;
    toolNumberBtn.classList.toggle('active', store.state.toolMode === 'number');
    toolNumberBtn.disabled = !hasPage || page.panels.length < 2;

    btnEyedropperGutter.classList.toggle('active', store.state.toolMode === 'eyedropper-gutter');
    btnEyedropperGutter.disabled = !hasPage;
    btnEyedropperBorder.classList.toggle('active', store.state.toolMode === 'eyedropper-border');
    btnEyedropperBorder.disabled = !hasPage;

    if (optAutoDodge) {
      optAutoDodge.checked = Boolean(store.state.autoDodge);
    }

    btnDetect.disabled = !hasPage;
    btnMerge.disabled = selCount < 2;
    btnDelete.disabled = selCount === 0;
    btnClearPage.disabled = !hasPage || page.panels.length === 0;
    btnUndo.disabled = !page || page.undoStack.length === 0;
    btnRedo.disabled = !page || page.redoStack.length === 0;

    const hasPagePanels = Boolean(page && page.panels.length > 0);
    const anyPanels = store.state.pages.some((p) => p.panels.length > 0);
    btnZipPage.disabled = !hasPagePanels;
    btnZipAll.disabled = !anyPanels;
    btnSendPage.disabled = !hasPagePanels || isSendingToMarker;
    btnSendAll.disabled = !anyPanels || isSendingToMarker;

    const activeCount = page ? page.panels.length : 0;
    togglePanelCount.textContent = String(activeCount);
    togglePanelCount.classList.toggle('zero', activeCount === 0);
  }

  store.subscribe((_, reason) => {
    syncDetectionControlsFromStore();
    updateToolbarUI();
    renderPageStrip();
    if (reason === 'toolMode' || reason === 'pages' || reason === 'activePage') {
      editor.refreshCursor();
    }
    editor.render();
    if (
      reason !== 'selection' &&
      reason !== 'toolMode' &&
      reason !== 'detectionOptions' &&
      reason !== 'autoDodge'
    ) {
      previewPanel.scheduleRender(reason !== 'panelsLive');
    } else if (reason === 'selection') {
      const cards = panelListEl.querySelectorAll('.panel-card');
      cards.forEach((card) => {
        card.classList.toggle('selected', store.state.selectedPanelIds.has(card.dataset.panelId));
      });
    }
  });

  // File Input
  fileInput.addEventListener('change', (e) => {
    if (e.target.files?.length) {
      handleInputFiles(e.target.files);
      fileInput.value = '';
    }
  });

  // Drag & Drop image/PDF files onto window (guarded by active mode & Files type)
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    if (!canHandleGlobalEvent()) return;
    if (e.dataTransfer?.types?.includes('Files')) {
      e.preventDefault();
      dragDepth++;
      dropOverlay.classList.remove('hidden');
    }
  });
  window.addEventListener('dragover', (e) => {
    if (!canHandleGlobalEvent()) return;
    if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
  });
  window.addEventListener('dragleave', (e) => {
    if (!canHandleGlobalEvent()) return;
    if (e.dataTransfer?.types?.includes('Files')) {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) dropOverlay.classList.add('hidden');
    }
  });
  window.addEventListener('drop', (e) => {
    if (!canHandleGlobalEvent()) return;
    if (!e.dataTransfer?.types?.includes('Files')) return;
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    dragDepth = 0;
    dropOverlay.classList.add('hidden');
    handleInputFiles(e.dataTransfer.files);
  });

  // Paste from clipboard (Ctrl+V)
  window.addEventListener('paste', (e) => {
    if (!canHandleGlobalEvent()) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    const files = [];
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      handleInputFiles(files);
    }
  });

  function switchToolMode(nextMode) {
    if (store.state.toolMode !== nextMode) {
      editor.cancelDraft();
      editor.cancelNumbering();
      editor.cancelSplitDraft();
      store.setToolMode(nextMode);
    }
  }

  toolSelectBtn.addEventListener('click', () => switchToolMode('select'));
  toolPanBtn.addEventListener('click', () => switchToolMode('pan'));
  toolPolygonBtn.addEventListener('click', () => switchToolMode('polygon'));
  toolRectBtn.addEventListener('click', () => switchToolMode('rect'));
  toolSplitBtn.addEventListener('click', () => {
    const page = store.getActivePage();
    if (!page || page.panels.length === 0) return;
    switchToolMode('split');
  });
  toolNumberBtn.addEventListener('click', () => {
    const page = store.getActivePage();
    if (!page || page.panels.length < 2) return;
    switchToolMode('number');
  });

  pickGutterColorEl.addEventListener('change', () => {
    const preSnap = store.snapshotPanels({ restoreDetectionOptions: true });
    const rgb = hexToRgb(pickGutterColorEl.value);
    store.addCustomGutterColor(rgb);
    renderColorChips();
    if (optLiveDetect.checked && store.getActivePage()) {
      runAutoDetectOnActivePage({ silent: true, undoSnapshot: preSnap });
    }
  });

  btnClearGutter.addEventListener('click', () => {
    const preSnap = store.snapshotPanels({ restoreDetectionOptions: true });
    store.clearCustomGutterColors();
    renderColorChips();
    if (optLiveDetect.checked && store.getActivePage()) {
      runAutoDetectOnActivePage({ silent: true, undoSnapshot: preSnap });
    }
  });

  pickBorderColorEl.addEventListener('change', () => {
    const preSnap = store.snapshotPanels({ restoreDetectionOptions: true });
    const rgb = hexToRgb(pickBorderColorEl.value);
    store.addBorderColor(rgb);
    renderColorChips();
    if (optLiveDetect.checked && store.getActivePage()) {
      runAutoDetectOnActivePage({ silent: true, undoSnapshot: preSnap });
    }
  });

  btnClearBorder.addEventListener('click', () => {
    const preSnap = store.snapshotPanels({ restoreDetectionOptions: true });
    store.clearBorderColors();
    renderColorChips();
    if (optLiveDetect.checked && store.getActivePage()) {
      runAutoDetectOnActivePage({ silent: true, undoSnapshot: preSnap });
    }
  });

  btnEyedropperGutter.addEventListener('click', () => {
    if (!store.getActivePage()) return;
    detectPopover.classList.add('hidden');
    btnDetectSettings.setAttribute('aria-expanded', 'false');
    switchToolMode('eyedropper-gutter');
    showToast('คลิกดูดสีพื้นหลัง/ช่องว่างบนภาพ (เพิ่มได้หลายสี)', 'info');
  });

  btnEyedropperBorder.addEventListener('click', () => {
    if (!store.getActivePage()) return;
    detectPopover.classList.add('hidden');
    btnDetectSettings.setAttribute('aria-expanded', 'false');
    switchToolMode('eyedropper-border');
    showToast('คลิกดูดสีเส้นกรอบของช่องมังงะบนภาพ', 'info');
  });

  btnBorderBlack.addEventListener('click', () => {
    const preSnap = store.snapshotPanels({ restoreDetectionOptions: true });
    store.addBorderColor({ r: 0, g: 0, b: 0 });
    renderColorChips();
    if (optLiveDetect.checked && store.getActivePage()) {
      runAutoDetectOnActivePage({ silent: true, undoSnapshot: preSnap });
    }
  });

  btnBorderWhite.addEventListener('click', () => {
    const preSnap = store.snapshotPanels({ restoreDetectionOptions: true });
    store.addBorderColor({ r: 255, g: 255, b: 255 });
    renderColorChips();
    if (optLiveDetect.checked && store.getActivePage()) {
      runAutoDetectOnActivePage({ silent: true, undoSnapshot: preSnap });
    }
  });

  optAutoDodge?.addEventListener('change', () => {
    store.setAutoDodge(optAutoDodge.checked);
    showToast(
      store.state.autoDodge
        ? 'เปิดโหมดหลบกรอบอัตโนมัติ (ขยายทับแล้วกรอบข้างเคียงจะเว้าหลบ)'
        : 'ปิดโหมดหลบกรอบอัตโนมัติ (กรอบทับซ้อนกันได้)',
      'info'
    );
  });

  btnDetect.addEventListener('click', () => runAutoDetectOnActivePage());

  btnDetectSettings.addEventListener('click', (e) => {
    e.stopPropagation();
    const rect = btnDetectSettings.getBoundingClientRect();
    detectPopover.style.left = `${Math.max(8, Math.min(window.innerWidth - 328, rect.left))}px`;
    detectPopover.style.top = `${rect.bottom + 6}px`;
    const isHidden = detectPopover.classList.toggle('hidden');
    btnDetectSettings.setAttribute('aria-expanded', String(!isHidden));
  });

  document.addEventListener('click', (e) => {
    if (!canHandleGlobalEvent()) return;
    if (
      !detectPopover.classList.contains('hidden') &&
      !detectPopover.contains(e.target) &&
      e.target !== btnDetectSettings &&
      !e.target.closest?.('.chip-remove')
    ) {
      detectPopover.classList.add('hidden');
      btnDetectSettings.setAttribute('aria-expanded', 'false');
    }
  });

  let liveDetectTimer = null;
  let pendingSliderSnapshot = null;

  function applyDetectionInputsToStore() {
    store.setDetectionOptions({
      gutterMode: optGutter.value,
      gradientMode: optGradient.checked,
      sensitivity: Number(optSensitivity.value),
      minAreaRatio: Number(optMinArea.value) / 100,
      padding: Number(optPadding.value),
    });
    valSensitivity.textContent = optSensitivity.value;
    valMinArea.textContent = `${optMinArea.value}%`;
    valPadding.textContent = `${optPadding.value} px`;
  }

  function onDiscreteDetectChange() {
    const preSnap = store.snapshotPanels({ restoreDetectionOptions: true });
    applyDetectionInputsToStore();
    if (optLiveDetect.checked && store.getActivePage()) {
      runAutoDetectOnActivePage({ silent: true, undoSnapshot: preSnap });
    }
  }

  function captureSliderSnapshot() {
    if (!pendingSliderSnapshot) {
      pendingSliderSnapshot = store.snapshotPanels({ restoreDetectionOptions: true });
    }
  }

  function onSliderInput() {
    captureSliderSnapshot();
    applyDetectionInputsToStore();
    if (optLiveDetect.checked && store.getActivePage()) {
      if (liveDetectTimer) clearTimeout(liveDetectTimer);
      liveDetectTimer = setTimeout(() => {
        runAutoDetectOnActivePage({ silent: true, recordHistory: false });
      }, 70);
    }
  }

  function onSliderCommit() {
    if (liveDetectTimer) {
      clearTimeout(liveDetectTimer);
      liveDetectTimer = null;
    }
    applyDetectionInputsToStore();
    if (optLiveDetect.checked && store.getActivePage()) {
      runAutoDetectOnActivePage({
        silent: true,
        recordHistory: true,
        undoSnapshot: pendingSliderSnapshot,
      });
    }
    pendingSliderSnapshot = null;
  }

  optGutter.addEventListener('change', onDiscreteDetectChange);
  optGradient.addEventListener('change', onDiscreteDetectChange);

  for (const slider of [optSensitivity, optMinArea, optPadding]) {
    slider.addEventListener('pointerdown', captureSliderSnapshot);
    slider.addEventListener('keydown', captureSliderSnapshot);
    slider.addEventListener('input', onSliderInput);
    slider.addEventListener('change', onSliderCommit);
  }

  btnMerge.addEventListener('click', () => {
    const merged = store.mergeSelectedPanels();
    if (merged) showToast('รวมช่องที่เลือกเป็นกรอบเดียวแล้ว', 'success');
  });
  btnDelete.addEventListener('click', () => store.deleteSelectedPanels());
  btnClearPage.addEventListener('click', () => {
    editor.cancelDraft();
    editor.cancelSplitDraft();
    editor.cancelNumbering();
    if (store.clearActivePanels()) {
      showToast('ล้างกรอบทั้งหมดบนหน้านี้แล้ว (กด Ctrl+Z เพื่อย้อนกลับ)', 'info');
    }
  });
  btnUndo.addEventListener('click', () => store.undo());
  btnRedo.addEventListener('click', () => store.redo());

  optReadingOrder.addEventListener('change', () => {
    const nextDir = optReadingOrder.value;
    store.setDetectionOptions({ readingOrder: nextDir });
    const page = store.getActivePage();
    if (page && page.panels.length > 1) {
      store.sortActivePanels(nextDir);
    }
    showToast(
      nextDir === 'rtl' ? 'เรียงลำดับแบบมังงะ (ขวา → ซ้าย)' : 'เรียงลำดับแบบซ้าย → ขวา',
      'info'
    );
  });

  btnZoomIn.addEventListener('click', () => editor.zoomBy(1.2));
  btnZoomOut.addEventListener('click', () => editor.zoomBy(1 / 1.2));
  btnZoomFit.addEventListener('click', () => editor.fitToView());

  exportFormatEl.addEventListener('change', () => {
    store.setExportOptions({ format: exportFormatEl.value });
  });
  exportBgEl.addEventListener('change', () => {
    store.setExportOptions({ background: exportBgEl.value });
    previewPanel.renderNow();
  });

  async function sendPagesToMarker(pagesToSend) {
    if (!onSendImagesToMarker || isSendingToMarker) return;
    const { format, background } = store.state.exportOptions;
    const items = [];
    isSendingToMarker = true;
    updateToolbarUI();
    try {
      for (const page of pagesToSend) {
        for (let i = 0; i < page.panels.length; i++) {
          items.push(await renderPanelExportItem(page, page.panels[i], i, format, background));
        }
      }
      if (items.length === 0) {
        showToast('ไม่มีช่องสำหรับส่งไป Image Marker', 'error');
        return;
      }
      await onSendImagesToMarker(items, { switchToMarker: true });
    } catch (err) {
      showToast(err.message || 'ส่งภาพไป Image Marker ไม่สำเร็จ', 'error');
    } finally {
      isSendingToMarker = false;
      updateToolbarUI();
    }
  }

  btnSendPage.addEventListener('click', () => {
    const page = store.getActivePage();
    if (!page || page.panels.length === 0) return;
    sendPagesToMarker([page]);
  });

  btnSendAll.addEventListener('click', () => {
    const nonEmpty = store.state.pages.filter((p) => p.panels.length > 0);
    if (nonEmpty.length === 0) return;
    sendPagesToMarker(nonEmpty);
  });

  async function exportPagesAsZip(pagesToExport, zipFilename) {
    const { format, background } = store.state.exportOptions;
    const entries = [];

    for (let pIdx = 0; pIdx < pagesToExport.length; pIdx++) {
      const page = pagesToExport[pIdx];
      const folder = pagesToExport.length > 1 ? `${stripExtension(page.name)}/` : '';
      for (let i = 0; i < page.panels.length; i++) {
        const canvas = renderPanelToCanvas(page.image, page.panels[i].points, { background });
        const blob = await canvasToBlob(canvas, format, 0.92);
        const buf = new Uint8Array(await blob.arrayBuffer());
        entries.push({
          name: `${folder}${formatPanelFilename(page.name, i, format)}`,
          data: buf,
        });
      }
    }

    if (entries.length === 0) {
      showToast('ไม่มีช่องสำหรับส่งออก', 'error');
      return;
    }

    const zipBlob = createZipBlob(entries);
    downloadBlob(zipBlob, zipFilename);
    showToast(`ดาวน์โหลด ZIP (${entries.length} ช่อง) แล้ว`, 'success');
  }

  btnZipPage.addEventListener('click', () => {
    const page = store.getActivePage();
    if (!page) return;
    exportPagesAsZip([page], `${stripExtension(page.name)}_panels.zip`);
  });

  btnZipAll.addEventListener('click', () => {
    const nonEmpty = store.state.pages.filter((p) => p.panels.length > 0);
    if (nonEmpty.length === 0) return;
    exportPagesAsZip(nonEmpty, 'manga_all_panels.zip');
  });

  // Keyboard shortcuts (only when Cutter mode is active and PDF dialog is closed)
  window.addEventListener('keydown', async (e) => {
    if (!canHandleGlobalEvent()) return;
    const activeEl = document.activeElement;
    const tag = activeEl?.tagName;
    const isTextInput =
      tag === 'TEXTAREA' ||
      (tag === 'INPUT' && /^(text|search|url|email|password|number)$/i.test(activeEl.type || ''));
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    const code = e.code;

    if (!isTextInput && ctrl && (code === 'KeyZ' || k === 'z')) {
      e.preventDefault();
      if (e.shiftKey) store.redo();
      else store.undo();
      return;
    }
    if (!isTextInput && ctrl && (code === 'KeyY' || k === 'y')) {
      e.preventDefault();
      store.redo();
      return;
    }

    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

    if (e.key === 'Tab' && !ctrl && !e.altKey) {
      e.preventDefault();
      sidebarOpen = !sidebarOpen;
      applySidebarState();
      return;
    }

    if (code === 'Space') {
      e.preventDefault();
      editor.setSpaceDown(true);
      return;
    }
    if (ctrl && (code === 'KeyC' || k === 'c')) {
      const page = store.getActivePage();
      if (page && store.state.selectedPanelIds.size === 1) {
        e.preventDefault();
        const selId = Array.from(store.state.selectedPanelIds)[0];
        const idx = page.panels.findIndex((p) => p.id === selId);
        if (idx !== -1) {
          try {
            const full = renderPanelToCanvas(page.image, page.panels[idx].points, {
              background: store.state.exportOptions.background,
            });
            await copyCanvasToClipboard(full);
            showToast(`คัดลอกช่อง #${idx + 1} แล้ว`, 'success');
          } catch (err) {
            showToast(err.message || 'คัดลอกไม่สำเร็จ', 'error');
          }
        }
      }
      return;
    }

    if (e.key === 'Escape') {
      if (!detectPopover.classList.contains('hidden')) {
        detectPopover.classList.add('hidden');
        btnDetectSettings.setAttribute('aria-expanded', 'false');
        return;
      }
      if (store.state.toolMode === 'split') {
        if (editor.cancelSplitDraft()) return;
        store.setToolMode('select');
        return;
      }
      if (store.state.toolMode === 'number') {
        editor.cancelNumbering();
        store.setToolMode('select');
        return;
      }
      if (
        store.state.toolMode === 'eyedropper-gutter' ||
        store.state.toolMode === 'eyedropper-border'
      ) {
        store.setToolMode('select');
        return;
      }
      if (editor.cancelDraft()) return;
      if (narrowMedia.matches && sidebarOpen) {
        sidebarOpen = false;
        applySidebarState();
        return;
      }
      store.clearSelection();
      return;
    }

    if (e.key === 'Enter') {
      if (store.state.toolMode === 'polygon') {
        editor.finishPolygonDraft();
        return;
      }
      if (store.state.toolMode === 'split') {
        editor.finishSplitDraft();
        return;
      }
      if (store.state.toolMode === 'number') {
        if (!editor.finishNumbering()) {
          store.setToolMode('select');
        }
        return;
      }
    }

    if (e.key === 'Backspace' && store.state.toolMode === 'number') {
      e.preventDefault();
      editor.undoLastNumber();
      return;
    }
    if (e.key === 'Backspace' && store.state.toolMode === 'split') {
      e.preventDefault();
      editor.undoLastSplitPoint();
      return;
    }

    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (store.state.selectedPanelIds.size > 0) {
        e.preventDefault();
        store.deleteSelectedPanels();
      }
      return;
    }

    if (ctrl) return;
    if (code === 'KeyV' || k === 'v') {
      switchToolMode('select');
    } else if (code === 'KeyH' || k === 'h') {
      switchToolMode('pan');
    } else if (code === 'KeyP' || k === 'p') {
      switchToolMode('polygon');
    } else if (code === 'KeyR' || k === 'r') {
      switchToolMode('rect');
    } else if (code === 'KeyS' || k === 's') {
      const page = store.getActivePage();
      if (page && page.panels.length > 0) {
        switchToolMode('split');
      }
    } else if (code === 'KeyN' || k === 'n') {
      const page = store.getActivePage();
      if (page && page.panels.length >= 2) {
        switchToolMode('number');
      }
    } else if (code === 'KeyM' || k === 'm') {
      if (store.state.selectedPanelIds.size >= 2) {
        const merged = store.mergeSelectedPanels();
        if (merged) showToast('รวมช่องที่เลือกเป็นกรอบเดียวแล้ว', 'success');
      }
    } else if (code === 'Digit0' || code === 'Numpad0' || k === '0') {
      editor.fitToView();
    }
  });

  window.addEventListener('keyup', (e) => {
    if (!canHandleGlobalEvent()) return;
    if (e.code === 'Space') {
      editor.setSpaceDown(false);
    }
  });

  renderColorChips();
  updateToolbarUI();
  applySidebarState();

  return {
    onActivated() {
      editor.resizeCanvas();
      if (needsFitOnActivate && store.getActivePage()) {
        needsFitOnActivate = false;
        requestAnimationFrame(() => {
          editor.resizeCanvas();
          editor.fitToView();
        });
      } else {
        editor.render();
      }
    },
    onDeactivated() {
      dragDepth = 0;
      dropOverlay.classList.add('hidden');
      detectPopover.classList.add('hidden');
      btnDetectSettings.setAttribute('aria-expanded', 'false');
      editor.cancelDraft();
      editor.cancelSplitDraft();
      editor.cancelNumbering();
      editor.resetInteraction();
    },
    addPagesFromExternalImages(items) {
      if (!Array.isArray(items) || items.length === 0) return;
      const pages = items.map((item, idx) =>
        createPageFromImageElement(item.name || `marker_image_${idx + 1}.png`, item.image)
      );
      store.addPages(pages);
      store.setActivePage(pages[0].id);
      if (isActive()) {
        requestAnimationFrame(() => {
          editor.resizeCanvas();
          editor.fitToView();
        });
      } else {
        needsFitOnActivate = true;
      }
      showToast(
        `นำเข้า ${pages.length} หน้าจาก Image Marker แล้ว (กด "ตรวจจับ" หรือวาดกรอบได้เลย)`,
        'success'
      );
    },
    syncModeButtons() {},
  };
}
