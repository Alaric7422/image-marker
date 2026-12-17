
import { openCombineDialog } from './combine-images.js';
import { createMarkerSidebar } from './marker-sidebar.js';
import {
    DEFAULT_WEBP_QUALITY,
    DEFAULT_JPEG_QUALITY,
    getTargetExportLimits,
    resolveSaveFormat,
    parseWebpQuality,
    canPassthroughOriginal,
    encodeCanvasLossy,
    encodeCanvasLossyAsync,
    canvasToBlob,
    blobToDataUrl,
    copyCanvasAsPng,
    formatFileSize,
    estimateDataUrlBytes,
    buildExportFilename,
    dataUrlToBlob,
    buildDragOutData,
    populateDragDataTransfer,
    inferImageMimeType,
    formatCanvasFont,
    computeMarkerMetrics,
} from './export-utils.js';

// @ts-nocheck
// Using @ts-nocheck for brevity in this example to avoid extensive DOM type assertions.
// In a real project, use proper TypeScript types for DOM elements.
class ImageEditor {
    canvas;
    ctx;
    dpr = 1;
    displayWidth = 0;
    displayHeight = 0;
    // --- ค่าคงที่สำหรับขนาดเป้าหมาย ---
    TARGET_WIDTH_LANDSCAPE = 1920;
    TARGET_HEIGHT_PORTRAIT = 1920;
    TARGET_WIDTH_COMBINED = 3840;
    TARGET_HEIGHT_COMBINED = 3840;
    // DOM Elements
    loadImageInput;
    insertImageInput; // New for inserting images after current
    toolbarElement; // New for wheel scroll
    prevImageBtn;
    nextImageBtn;
    imageSelectElement; // New
    modeABtn;
    modeBBtn;
    undoBtn;
    redoBtn; // Redo button
    saveImageBtn;
    copyImageBtn;
    pasteImageBtn;
    clearAllImagesBtn;
    resetZoomBtn;
    settingsBtn;
    statusBar;
    filenameDisplay;
    dimensionsDisplay;
    canvasDropArea;
    dragOutLeftHandle;
    dragOutRightHandle;
    // Settings Modal Elements
    settingsModal;
    fontSizeInput;
    circleRadiusInput;
    fontColorInput;
    circleFillColorAInput;
    circleFillColorBInput;
    circleOutlineColorInput;
    fontFamilyInput;
    saveFormatSelect;
    webpQualityInput;
    saveSettingsBtn;
    cancelSettingsBtn;
    // Confirm Modal Elements (New)
    confirmModal;
    confirmModalMessage;
    confirmModalConfirmBtn;
    confirmModalCancelBtn;
    onConfirmAction = null;
    // State
    loadedImages = [];
    isImporting = false;
    currentImageIndex = -1;
    originalImage = null;
    history = [];
    undoStack = []; // State stack for Undo
    redoStack = []; // State stack for Redo
    counterA = 1;
    counterB = 1;
    drawingMode = null;
    zoomLevel = 1.0;
    panX = 0;
    panY = 0;
    isPanning = false; // For mouse and single touch pan
    lastPanX = 0; // For mouse and single touch pan
    lastPanY = 0; // For mouse and single touch pan
    minZoomLevel = 0.1;
    maxZoomLevel = 10.0;
    dragOccurred = false; // Flag to distinguish mouse drag from click
    isSpacePressed = false; // Flag for spacebar panning
    hoveredMarkerIndex = -1; // Index of marker hovered by mouse
    DRAG_HOLD_DELAY_MS = 200;
    DRAG_HOLD_MOVE_THRESHOLD = 6;
    dragHoldTimer = null;
    dragHoldStart = null;
    leftButtonDown = false;
    isReadyToDragOut = false;
    isDraggingOut = false;
    suppressNextClick = false;
    preparedDragPayload = null;
    dragExportCache = null;
    dragExportDirty = true;
    dragExportVersion = 0;
    dragExportInFlight = null;
    dprAbortController = null;
    settings = {
        autoSizeMarkers: true,
        fontFamily: "Arial",
        fontSize: 40,
        fontColor: "#000000",
        circleRadius: 30,
        circleFillColorA: "#FFFFFF",
        circleFillColorB: "#FF0000",
        circleOutlineColor: "#000000",
        saveFormat: "auto",
        webpQuality: DEFAULT_WEBP_QUALITY,
    };
    statusTimeout = null;
    MAX_FILENAME_DISPLAY_LENGTH = 30;
    // Touch specific state
    activeTouches = new Map();
    currentTouchAction = null;
    initialPinchState = null;
    markerPlacementDelay = 150; // milliseconds
    markerPlacementTimeoutId = null;
    pendingMarkerTouchData = null;
    initialSingleTouchDragAnchor = null;
    SINGLE_TOUCH_DRAG_THRESHOLD = 8; // pixels
    longPressTimeoutId = null; // Timeout for mobile long-press delete
    longPressTriggered = false; // Flag to prevent placing marker after long-press delete
    isActive = () => true;
    onSwitchMode = () => {};
    onSendToCutter = () => {};
    pendingFitOnActivate = false;
    markerSidebar = null;
    canvasResizeObserver = null;
    constructor(options = {}) {
        this.isActive = options.isActive || (() => true);
        this.onSwitchMode = options.onSwitchMode || (() => {});
        this.onSendToCutter = options.onSendToCutter || (() => {});
        this.canvas = document.getElementById('imageCanvas');
        this.ctx = this.canvas.getContext('2d');
        // Toolbar
        this.toolbarElement = document.getElementById('mainToolbar');
        this.loadImageInput = document.getElementById('loadImageInput');
        this.insertImageInput = document.getElementById('insertImageInput');
        this.prevImageBtn = document.getElementById('prevImageBtn');
        this.nextImageBtn = document.getElementById('nextImageBtn');
        this.imageSelectElement = document.getElementById('imageSelect'); // New
        this.modeABtn = document.getElementById('modeABtn');
        this.modeBBtn = document.getElementById('modeBBtn');
        this.undoBtn = document.getElementById('undoBtn');
        this.redoBtn = document.getElementById('redoBtn'); // Redo
        this.saveImageBtn = document.getElementById('saveImageBtn');
        this.copyImageBtn = document.getElementById('copyImageBtn');
        this.pasteImageBtn = document.getElementById('pasteImageBtn');
        this.clearAllImagesBtn = document.getElementById('clearAllImagesBtn');
        this.resetZoomBtn = document.getElementById('resetZoomBtn');
        this.settingsBtn = document.getElementById('settingsBtn');
        this.filenameDisplay = document.getElementById('filename-display');
        this.dimensionsDisplay = document.getElementById('dimensions-display');
        this.canvasDropArea = document.getElementById('canvasDropArea');
        this.dragOutLeftHandle = document.getElementById('dragOutLeftHandle');
        this.dragOutRightHandle = document.getElementById('dragOutRightHandle');
        // Status Bar
        this.statusBar = document.getElementById('statusBar');
        // Settings Modal
        this.settingsModal = document.getElementById('settingsModal');
        this.autoSizeMarkersInput = document.getElementById('autoSizeMarkersInput');
        this.autoSizeHint = document.getElementById('autoSizeHint');
        this.fontSizeInput = document.getElementById('fontSizeInput');
        this.circleRadiusInput = document.getElementById('circleRadiusInput');
        this.fontColorInput = document.getElementById('fontColorInput');
        this.circleFillColorAInput = document.getElementById('circleFillColorAInput');
        this.circleFillColorBInput = document.getElementById('circleFillColorBInput');
        this.circleOutlineColorInput = document.getElementById('circleOutlineColorInput');
        this.fontFamilyInput = document.getElementById('fontFamilyInput');
        this.saveFormatSelect = document.getElementById('saveFormatSelect');
        this.webpQualityInput = document.getElementById('webpQualityInput');
        this.saveSettingsBtn = document.getElementById('saveSettingsBtn');
        this.cancelSettingsBtn = document.getElementById('cancelSettingsBtn');
        // Confirm Modal Elements
        this.confirmModal = document.getElementById('confirmModal');
        this.confirmModalMessage = document.getElementById('confirmModalMessage');
        this.confirmModalConfirmBtn = document.getElementById('confirmModalConfirmBtn');
        this.confirmModalCancelBtn = document.getElementById('confirmModalCancelBtn');
        this.loadSettings();
        this.initMarkerSidebar();
        this.bindEvents();
        this.updateButtonStates();
        this.resizeCanvas();
        this.updateCursorStyle();
        this.updateImageDropdown(); // New: Initial population
    }
    initMarkerSidebar() {
        const sidebarEl = document.getElementById('markerSidebar');
        const backdropEl = document.getElementById('markerSidebarBackdrop');
        const toggleBtn = document.getElementById('markerToggleSidebarBtn');
        const toggleArrowEl = document.getElementById('markerToggleSidebarArrow');
        const toggleCountEl = document.getElementById('markerToggleImageCount');
        const listEl = document.getElementById('markerImageList');
        const headerCountEl = document.getElementById('markerSidebarCount');
        const combineBtn = document.getElementById('markerSidebarCombineBtn');
        const sendAllBtn = document.getElementById('markerSidebarSendAllBtn');
        if (!sidebarEl || !listEl || !toggleBtn) return;
        this.markerSidebar = createMarkerSidebar({
            sidebarEl,
            backdropEl,
            toggleBtn,
            toggleArrowEl,
            toggleCountEl,
            listEl,
            headerCountEl,
            combineBtn,
            sendAllBtn,
            onSelect: (idx) => {
                if (idx < 0 || idx >= this.loadedImages.length || idx === this.currentImageIndex) return;
                this.saveCurrentState();
                this.switchToImage(idx);
                this.showStatus(`Switched to image: ${this.truncateFilename(this.loadedImages[idx].name)}`, false, 1500);
            },
            onReorder: (fromIdx, toIdx) => this.reorderLoadedImage(fromIdx, toIdx),
            onDelete: (idx) => this.deleteImageAtIndex(idx),
            onSendOneToCutter: (idx) => this.sendImagesToCutter([idx]),
            onSendAllToCutter: () => this.sendImagesToCutter('all'),
            onCombine: () => this.openCombineImagesDialog(),
        });
    }
    syncMarkerSidebar() {
        if (!this.markerSidebar) return;
        if (this.currentImageIndex !== -1 && this.loadedImages[this.currentImageIndex]) {
            this.loadedImages[this.currentImageIndex].history = [...this.history];
        }
        this.markerSidebar.render(this.loadedImages, this.currentImageIndex);
    }
    bindEvents() {
        if (this.toolbarElement) {
            this.toolbarElement.addEventListener('wheel', (e) => {
                if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                    e.preventDefault();
                    this.toolbarElement.scrollLeft += e.deltaY;
                }
            }, { passive: false });
        }
        this.loadImageInput.addEventListener('change', (e) => this.handleFileSelect(e));
        if (this.insertImageInput) {
            this.insertImageInput.addEventListener('change', (e) => this.handleInsertFileSelect(e));
        }
        this.prevImageBtn.addEventListener('click', () => this.navigateToImage(-1));
        this.nextImageBtn.addEventListener('click', () => this.navigateToImage(1));
        this.imageSelectElement.addEventListener('change', () => this.handleImageSelectChange()); // New
        this.modeABtn.addEventListener('click', () => this.setDrawingMode('A'));
        this.modeBBtn.addEventListener('click', () => this.setDrawingMode('B'));
        this.undoBtn.addEventListener('click', () => this.undoLastAction());
        if (this.redoBtn) this.redoBtn.addEventListener('click', () => this.redoLastAction());
        this.saveImageBtn.addEventListener('click', () => this.saveImage());
        this.copyImageBtn.addEventListener('click', () => this.copyImageToClipboard());
        this.pasteImageBtn.addEventListener('click', () => this.handlePaste());
        if (this.clearAllImagesBtn) this.clearAllImagesBtn.addEventListener('click', () => this.confirmAndClearAllImages());
        document.addEventListener('paste', (e) => {
            if (!this.isActive()) return;
            this.handleNativePaste(e);
        });
        this.resetZoomBtn.addEventListener('click', () => this.resetZoomAndPan());
        if (this.settingsBtn) this.settingsBtn.addEventListener('click', () => this.openSettingsModal());
        // Canvas Mouse Events
        this.canvas.addEventListener('click', (e) => this.handleCanvasClick(e));
        this.canvas.addEventListener('wheel', (e) => this.handleWheelZoom(e), { passive: false });
        this.canvas.addEventListener('mousedown', (e) => this.handleMouseDown(e));
        this.canvas.addEventListener('mousemove', (e) => this.handleMouseMove(e));
        window.addEventListener('mouseup', (e) => {
            if (!this.isActive()) return;
            this.handleMouseUp(e);
        });
        this.canvas.addEventListener('mouseleave', () => this.handleCanvasMouseLeave());
        this.canvas.addEventListener('dragstart', (e) => this.handleCanvasDragStart(e));
        this.canvas.addEventListener('dragend', (e) => this.handleCanvasDragEnd(e));
        for (const handle of [this.dragOutLeftHandle, this.dragOutRightHandle].filter(Boolean)) {
            handle.addEventListener('pointerenter', () => {
                this.warmDragExportCacheAsync();
            });
            handle.addEventListener('mousedown', (e) => {
                e.stopPropagation();
                this.warmDragExportCacheAsync();
            });
            handle.addEventListener('click', (e) => e.stopPropagation());
            handle.addEventListener('dragstart', (e) => this.handleDragHandleDragStart(e));
            handle.addEventListener('dragend', (e) => this.handleDragHandleDragEnd(e));
        }
        this.canvas.addEventListener('contextmenu', (e) => this.handleContextMenu(e)); // Right click to delete marker
        // Canvas Touch Events
        this.canvas.addEventListener('touchstart', (e) => this.handleTouchStart(e), { passive: false });
        this.canvas.addEventListener('touchmove', (e) => this.handleTouchMove(e), { passive: false });
        this.canvas.addEventListener('touchend', (e) => this.handleTouchEnd(e), { passive: false });
        this.canvas.addEventListener('touchcancel', (e) => this.handleTouchEnd(e), { passive: false });
        // Drag and Drop
        this.canvasDropArea.addEventListener('dragover', (e) => this.handleDragOver(e));
        this.canvasDropArea.addEventListener('drop', (e) => this.handleDrop(e));
        this.canvasDropArea.addEventListener('dragleave', () => { this.canvasDropArea.style.borderColor = 'var(--input-border)'; });
        // Settings Modal
        this.saveSettingsBtn.addEventListener('click', () => this.applyAndSaveSettings());
        this.cancelSettingsBtn.addEventListener('click', () => this.closeSettingsModal());
        if (this.autoSizeMarkersInput) {
            this.autoSizeMarkersInput.addEventListener('change', () => this.updateAutoSizeHint());
        }
        this.fontSizeInput.addEventListener('input', () => this.updateAutoSizeHint());
        this.circleRadiusInput.addEventListener('input', () => this.updateAutoSizeHint());
        // Confirm Modal
        this.confirmModalConfirmBtn.addEventListener('click', () => this.handleConfirmDialogAction());
        this.confirmModalCancelBtn.addEventListener('click', () => this.closeConfirmModal());
        window.addEventListener('resize', () => {
            if (!this.isActive()) return;
            this.resizeCanvas();
        });
        if (typeof ResizeObserver !== 'undefined' && this.canvasDropArea) {
            this.canvasResizeObserver = new ResizeObserver(() => {
                if (this.isActive()) this.resizeCanvas();
            });
            this.canvasResizeObserver.observe(this.canvasDropArea);
        }
        document.addEventListener('keydown', (e) => {
            if (!this.isActive()) return;
            if (this.isNativeDialogOpen()) return;
            if (e.key === 'Escape') {
                if (this.settingsModal.style.display === 'flex') {
                    this.closeSettingsModal();
                    e.preventDefault();
                    return;
                }
                if (this.confirmModal && this.confirmModal.style.display === 'flex') {
                    this.closeConfirmModal();
                    e.preventDefault();
                    return;
                }
                if (this.markerSidebar?.closeIfNarrow()) {
                    e.preventDefault();
                    return;
                }
                if (this.drawingMode) {
                    this.setDrawingMode(null);
                    this.showStatus("Drawing mode deactivated.", false, 1500);
                    e.preventDefault();
                    return;
                }
            }
            this.handleKeyboardShortcuts(e);
        });
        document.addEventListener('keyup', (e) => {
            if (!this.isActive()) return;
            if (e.code === 'Space') {
                this.isSpacePressed = false;
                this.updateCursorStyle();
            }
        });
        window.addEventListener('blur', () => {
            this.isSpacePressed = false;
            this.isPanning = false;
            this.leftButtonDown = false;
            this.dragHoldStart = null;
            this.clearDragHoldTimer();
            this.updateCursorStyle();
        });
    }
    isNativeDialogOpen() {
        return Boolean(
            document.getElementById('pdfImportDialog')?.open ||
            document.getElementById('combineImagesDialog')?.open
        );
    }
    isAnyModalOpen() {
        return Boolean(
            this.isNativeDialogOpen() ||
            this.settingsModal?.style.display === 'flex' ||
            this.confirmModal?.style.display === 'flex'
        );
    }
    handleKeyboardShortcuts(e) {
        if (this.isAnyModalOpen()) return;
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
            return;
        }
        if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault();
            this.markerSidebar?.toggle();
            return;
        }
        // Spacebar for panning
        if (e.code === 'Space') {
            if (!this.isSpacePressed) {
                this.isSpacePressed = true;
                this.updateCursorStyle();
            }
            e.preventDefault();
            return;
        }
        if (e.ctrlKey || e.metaKey) {
            // Redo: Ctrl+Y or Ctrl+Shift+Z / Cmd+Shift+Z
            if (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z')) {
                e.preventDefault();
                if (this.redoBtn && !this.redoBtn.disabled)
                    this.redoLastAction();
                return;
            }
            // Undo: Ctrl+Z (without shift)
            if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
                e.preventDefault();
                if (!this.undoBtn.disabled)
                    this.undoLastAction();
                return;
            }
            switch (e.key.toLowerCase()) {
                case 's':
                    e.preventDefault();
                    if (!this.saveImageBtn.disabled)
                        this.saveImage();
                    break;
                case 'c':
                    if (!this.copyImageBtn.disabled) {
                        e.preventDefault();
                        this.copyImageToClipboard();
                    }
                    break;
                case 'r':
                    e.preventDefault();
                    if (!this.resetZoomBtn.disabled)
                        this.resetZoomAndPan();
                    break;
            }
            return;
        }
        // Single key shortcuts (when no Ctrl / Meta / Alt)
        if (!e.ctrlKey && !e.metaKey && !e.altKey) {
            if (e.key.toLowerCase() === 'a' || e.key === '1') {
                e.preventDefault();
                if (this.originalImage)
                    this.setDrawingMode('A');
                return;
            }
            if (e.key.toLowerCase() === 'b' || e.key === '2') {
                e.preventDefault();
                if (this.originalImage)
                    this.setDrawingMode('B');
                return;
            }
            if (e.key === '+' || e.key === '=') {
                e.preventDefault();
                if (this.originalImage)
                    this.applyZoom(1.2, this.displayWidth / 2, this.displayHeight / 2);
                return;
            }
            if (e.key === '-' || e.key === '_') {
                e.preventDefault();
                if (this.originalImage)
                    this.applyZoom(1 / 1.2, this.displayWidth / 2, this.displayHeight / 2);
                return;
            }
            if (e.key === '0') {
                e.preventDefault();
                if (!this.resetZoomBtn.disabled)
                    this.resetZoomAndPan();
                return;
            }
            if (e.key === 'Delete' || e.key === 'Backspace') {
                if (this.hoveredMarkerIndex !== -1) {
                    e.preventDefault();
                    this.deleteMarker(this.hoveredMarkerIndex);
                    return;
                }
            }
        }
        if (this.currentImageIndex !== -1 && this.loadedImages.length > 1) {
            if (e.key === 'ArrowLeft') {
                e.preventDefault();
                if (!this.prevImageBtn.disabled)
                    this.navigateToImage(-1);
            }
            else if (e.key === 'ArrowRight') {
                e.preventDefault();
                if (!this.nextImageBtn.disabled)
                    this.navigateToImage(1);
            }
        }
    }
    resizeCanvas() {
        if (!this.isActive()) return;
        const container = this.canvas.parentElement;
        if (!container || container.clientWidth <= 0 || container.clientHeight <= 0) return;
        this.dpr = window.devicePixelRatio || 1;
        this.displayWidth = container.clientWidth;
        this.displayHeight = container.clientHeight;
        this.canvas.width = Math.round(this.displayWidth * this.dpr);
        this.canvas.height = Math.round(this.displayHeight * this.dpr);
        this.canvas.style.width = `${this.displayWidth}px`;
        this.canvas.style.height = `${this.displayHeight}px`;

        if (this.dprAbortController) {
            this.dprAbortController.abort();
            this.dprAbortController = null;
        }
        if (window.matchMedia) {
            this.dprAbortController = new AbortController();
            window.matchMedia(`(resolution: ${this.dpr}dppx)`).addEventListener(
                'change',
                () => this.resizeCanvas(),
                { once: true, signal: this.dprAbortController.signal }
            );
        }

        if (this.originalImage) {
            this.calculateMinZoom();
            if (this.zoomLevel < this.minZoomLevel) {
                this.zoomLevel = this.minZoomLevel;
            }
            this.redrawCanvas();
        }
        else {
            this.ctx.setTransform(1, 0, 0, 1, 0, 0);
            this.ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--canvas-bg').trim();
            this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        }
        this.updateCursorStyle();
    }
    async _processAndAddFiles(files) {
        const entries = [];
        const errors = [];
        let cancelledPdfs = 0;
        for (const file of files) {
            try {
                if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
                    const { importPdf } = await import('./pdf-import.js');
                    const pages = await importPdf(file);
                    if (pages === null) cancelledPdfs++;
                    else entries.push(...pages.map(page => this.createImageEntry(page)));
                    continue;
                }
                const mimeType = inferImageMimeType(file);
                if (!mimeType) throw new Error('Unsupported file type. Choose images or PDFs.');
                const image = await new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = (e_reader) => {
                        const img = new Image();
                        img.onload = () => resolve(img);
                        img.onerror = () => reject(new Error('Could not decode this image.'));
                        img.src = e_reader.target?.result;
                    };
                    reader.onerror = () => reject(new Error('Could not read this file.'));
                    reader.readAsDataURL(file);
                });
                const originalDataUrl = typeof image.src === 'string' && image.src.startsWith('data:') ? image.src : null;
                entries.push(this.createImageEntry({
                    file,
                    name: file.name,
                    image,
                    mimeType,
                    originalDataUrl,
                    originalSize: typeof file.size === 'number' ? file.size : null,
                }));
            } catch (err) {
                errors.push(`${file.name}: ${err.message}`);
            }
        }
        return { entries, errors, cancelledPdfs };
    }
    createImageEntry(source) {
        return { ...source, history: [], undoStack: [], redoStack: [], counterA: 1, counterB: 1 };
    }
    async importFiles(files, insertAfter = false) {
        if (this.isImporting) {
            this.showStatus('Please finish the current import first.', false);
            return;
        }
        this.isImporting = true;
        this.loadImageInput.disabled = true;
        if (this.insertImageInput) this.insertImageInput.disabled = true;
        this.canvasDropArea.setAttribute('aria-busy', 'true');
        try {
            const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
            files.sort((a, b) => collator.compare(a.name, b.name));
            this.showStatus('Loading images / PDF…', false, 0);
            const { entries, errors, cancelledPdfs } = await this._processAndAddFiles(files);
            if (entries.length) {
                this.saveCurrentState();
                const index = insertAfter ? this.currentImageIndex + 1 : this.loadedImages.length;
                this.loadedImages.splice(index, 0, ...entries);
                this.switchToImage(index);
            }
            const summary = entries.length ? `${entries.length} image(s) loaded. Total: ${this.loadedImages.length}.` : 'No images imported.';
            const cancelled = cancelledPdfs ? ` ${cancelledPdfs} PDF import(s) cancelled.` : '';
            this.showStatus(`${summary}${cancelled}${errors.length ? ` ${errors.join(' | ')}` : ''}`, errors.length > 0, errors.length ? 12000 : 5000);
        } catch (err) {
            this.showStatus(`Import failed: ${err.message}`, true, 12000);
        } finally {
            this.isImporting = false;
            this.loadImageInput.disabled = false;
            if (this.insertImageInput) this.insertImageInput.disabled = false;
            this.canvasDropArea.removeAttribute('aria-busy');
            this.updateButtonStates();
        }
    }
    async handleFileSelect(event) {
        const files = Array.from(event.target.files || []);
        event.target.value = '';
        if (files.length) await this.importFiles(files);
    }
    async handleInsertFileSelect(event) {
        const files = Array.from(event.target.files || []);
        event.target.value = '';
        if (files.length) await this.importFiles(files, true);
    }
    handleDragOver(event) {
        if (this.isDraggingOut || !event.dataTransfer?.types?.includes('Files')) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.dataTransfer) {
            event.dataTransfer.dropEffect = 'copy';
        }
        this.canvasDropArea.style.borderColor = 'var(--button-mode-active-bg)';
    }
    async handleDrop(event) {
        if (this.isDraggingOut || !event.dataTransfer?.types?.includes('Files')) return;
        event.preventDefault();
        event.stopPropagation();
        this.canvasDropArea.style.borderColor = 'var(--input-border)';
        const files = Array.from(event.dataTransfer?.files || []);
        if (files.length) await this.importFiles(files);
    }
    async handleNativePaste(event) {
        if (this.isAnyModalOpen()) return;
        if (!event.clipboardData)
            return;
        if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
            return;
        }
        const items = event.clipboardData.items;
        for (let i = 0; i < items.length; i++) {
            if (items[i].type.indexOf('image') !== -1) {
                event.preventDefault();
                const file = items[i].getAsFile();
                if (file) {
                    this.loadImageFromFile(file, "[Pasted Image]");
                    return;
                }
            }
        }
    }
    async handlePaste() {
        try {
            if (!navigator.clipboard || !navigator.clipboard.read) {
                this.showStatus("Clipboard API not available for paste. Try Ctrl+V.", true);
                return;
            }
            const clipboardItems = await navigator.clipboard.read();
            for (const item of clipboardItems) {
                for (const type of item.types) {
                    if (type.startsWith('image/')) {
                        const blob = await item.getType(type);
                        const file = new File([blob], "pasted_image.png", { type: blob.type });
                        this.loadImageFromFile(file, "[Pasted Image]");
                        return;
                    }
                }
            }
            this.showStatus("No image found in clipboard.", false);
        }
        catch (err) {
            console.error('Paste error:', err);
            if (err.name === 'NotAllowedError' || err.name === 'SecurityError') {
                this.showStatus(`Clipboard read permission denied. Try Ctrl+V.`, true);
            }
            else {
                this.showStatus(`Error pasting image. Try Ctrl+V. Error: ${err.message}`, true);
            }
        }
    }
    loadImageFromFile(file, displayName) {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                const originalDataUrl = typeof img.src === 'string' && img.src.startsWith('data:') ? img.src : null;
                const newImageEntry = {
                    file: file,
                    name: displayName,
                    image: img,
                    history: [],
                    undoStack: [],
                    redoStack: [],
                    counterA: 1,
                    counterB: 1,
                    mimeType: file.type, // Store mimeType from pasted/blob file
                    originalDataUrl,
                    originalSize: typeof file.size === 'number' ? file.size : null,
                };
                const wasImageListEmpty = this.loadedImages.length === 0;
                if (wasImageListEmpty) {
                    this.loadedImages = [newImageEntry];
                    this.currentImageIndex = 0;
                    this.switchToImage(this.currentImageIndex);
                    this.showStatus(`Pasted image "${this.truncateFilename(displayName)}" loaded.`, false);
                }
                else {
                    this.saveCurrentState();
                    this.loadedImages.push(newImageEntry);
                    this.currentImageIndex = this.loadedImages.length - 1;
                    this.switchToImage(this.currentImageIndex);
                    this.showStatus(`Pasted and displaying image "${this.truncateFilename(displayName)}". Total: ${this.loadedImages.length}.`, false);
                }
                this.updateButtonStates();
                // updateImageDropdown is called by switchToImage
            };
            img.onerror = () => {
                this.showStatus(`Error loading image: ${displayName}`, true);
            };
            img.src = e.target?.result;
        };
        reader.readAsDataURL(file);
    }
    switchToImage(index) {
        if (index < 0 || index >= this.loadedImages.length) {
            this.clearCanvasAndState(); // This will also call updateImageDropdown
            if (this.loadedImages.length === 0) {
                this.currentImageIndex = -1;
            }
            return;
        }
        this.currentImageIndex = index;
        this.pendingFitOnActivate = false;
        const current = this.loadedImages[this.currentImageIndex];
        this.originalImage = current.image;
        this.history = current.history || [];
        this.undoStack = current.undoStack || [];
        this.redoStack = current.redoStack || [];
        this.counterA = current.counterA || 1;
        this.counterB = current.counterB || 1;
        this.hoveredMarkerIndex = -1;
        this.filenameDisplay.textContent = this.truncateFilename(current.name);
        this.filenameDisplay.title = current.name;
        this.dimensionsDisplay.textContent = `${this.originalImage.naturalWidth} x ${this.originalImage.naturalHeight} px`;
        this.resetZoomAndPan(false); // don't redraw yet
        this.panX = 0; // Reset pan for new image
        this.panY = 0;
        this.redrawCanvas();
        this.updateButtonStates();
        this.updateCursorStyle();
        this.updateImageDropdown(); // New: ensure dropdown reflects change
        this.invalidateDragExportCache(true);
    }
    saveCurrentState() {
        if (this.currentImageIndex !== -1 && this.currentImageIndex < this.loadedImages.length && this.loadedImages[this.currentImageIndex]) {
            this.loadedImages[this.currentImageIndex].history = [...this.history];
            this.loadedImages[this.currentImageIndex].undoStack = [...this.undoStack];
            this.loadedImages[this.currentImageIndex].redoStack = [...this.redoStack];
            this.loadedImages[this.currentImageIndex].counterA = this.counterA;
            this.loadedImages[this.currentImageIndex].counterB = this.counterB;
        }
    }
    navigateToImage(direction) {
        if (this.loadedImages.length <= 1)
            return;
        this.saveCurrentState();
        let newIndex = this.currentImageIndex + direction;
        if (newIndex < 0)
            newIndex = this.loadedImages.length - 1;
        if (newIndex >= this.loadedImages.length)
            newIndex = 0;
        this.switchToImage(newIndex);
        this.showStatus(`Switched to image: ${this.truncateFilename(this.loadedImages[newIndex].name)}`, false, 1500);
        // updateImageDropdown is called by switchToImage
    }
    handleImageSelectChange() {
        const val = this.imageSelectElement.value;
        if (val.startsWith('action:')) {
            // Restore visual selection in dropdown back to the current active image (or default)
            if (this.currentImageIndex !== -1) {
                this.imageSelectElement.value = this.currentImageIndex.toString();
            } else {
                this.imageSelectElement.selectedIndex = 0;
            }
            const action = val.substring('action:'.length);
            switch (action) {
                case 'insert_after':
                    if (this.insertImageInput) {
                        this.insertImageInput.click();
                    }
                    break;
                case 'combine_images':
                    this.openCombineImagesDialog();
                    break;
                case 'send_current_to_cutter':
                    this.sendImagesToCutter([this.currentImageIndex]);
                    break;
                case 'send_all_to_cutter':
                    this.sendImagesToCutter('all');
                    break;
                case 'move_prev':
                    this.moveCurrentImage(-1);
                    break;
                case 'move_next':
                    this.moveCurrentImage(1);
                    break;
                case 'sort_name':
                    this.sortLoadedImagesNaturally();
                    break;
                case 'delete_current':
                    this.deleteCurrentImage();
                    break;
                case 'settings':
                    this.openSettingsModal();
                    break;
                case 'clear_all':
                    this.confirmAndClearAllImages();
                    break;
            }
            return;
        }

        const selectedIndex = parseInt(val, 10);
        if (isNaN(selectedIndex) || selectedIndex < 0 || selectedIndex >= this.loadedImages.length || selectedIndex === this.currentImageIndex) {
            if (this.currentImageIndex !== -1)
                this.imageSelectElement.value = this.currentImageIndex.toString();
            else
                this.imageSelectElement.selectedIndex = 0;
            return;
        }
        this.saveCurrentState();
        this.switchToImage(selectedIndex);
        this.showStatus(`Switched to image: ${this.truncateFilename(this.loadedImages[selectedIndex].name)}`, false, 1500);
        // updateImageDropdown is called by switchToImage
    }
    async openCombineImagesDialog() {
        if (this.loadedImages.length === 0) {
            this.showStatus("Load at least one image first.", true);
            return;
        }
        this.saveCurrentState();
        const combinedCount = this.loadedImages.filter(i => i.isCombined).length;
        const result = await openCombineDialog({
            loadedImages: this.loadedImages,
            currentImageIndex: this.currentImageIndex,
            combinedCount,
        });
        if (!result) return;
        const entry = this.createImageEntry(result);
        this.loadedImages.push(entry);
        this.switchToImage(this.loadedImages.length - 1);
        this.showStatus(
            `Created combined image "${this.truncateFilename(entry.name)}" (${entry.image.naturalWidth} x ${entry.image.naturalHeight} px).`,
            false,
            4000
        );
    }
    moveCurrentImage(direction) {
        if (this.loadedImages.length <= 1) return;
        const newIndex = this.currentImageIndex + direction;
        if (newIndex < 0 || newIndex >= this.loadedImages.length) return;

        this.saveCurrentState();
        const [movedItem] = this.loadedImages.splice(this.currentImageIndex, 1);
        this.loadedImages.splice(newIndex, 0, movedItem);

        this.switchToImage(newIndex);
        this.showStatus(`Moved image to position ${newIndex + 1} of ${this.loadedImages.length}.`, false, 1500);
    }
    sortLoadedImagesNaturally() {
        if (this.loadedImages.length <= 1) return;
        this.saveCurrentState();
        const currentItem = this.loadedImages[this.currentImageIndex];
        const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
        this.loadedImages.sort(
            (a, b) => (Number(Boolean(a.isCombined)) - Number(Boolean(b.isCombined))) || collator.compare(a.name, b.name)
        );

        const newIndex = this.loadedImages.indexOf(currentItem);
        this.switchToImage(newIndex !== -1 ? newIndex : 0);
        this.showStatus("Images sorted naturally by filename (A-Z).", false, 2000);
    }
    deleteCurrentImage() {
        if (this.currentImageIndex < 0 || this.currentImageIndex >= this.loadedImages.length) return;
        this.deleteImageAtIndex(this.currentImageIndex);
    }
    deleteImageAtIndex(index) {
        if (index < 0 || index >= this.loadedImages.length) return;
        const targetName = this.truncateFilename(this.loadedImages[index].name);
        this.openConfirmModal(`Are you sure you want to delete image "${targetName}"?`, () => this.performDeleteImageAtIndex(index));
    }
    performDeleteCurrentImage() {
        this.performDeleteImageAtIndex(this.currentImageIndex);
    }
    performDeleteImageAtIndex(index) {
        if (index < 0 || index >= this.loadedImages.length) return;
        const deletingCurrent = index === this.currentImageIndex;
        this.loadedImages.splice(index, 1);
        if (this.loadedImages.length === 0) {
            this.performClearAllImages();
            return;
        }
        if (deletingCurrent) {
            let nextIndex = index;
            if (nextIndex >= this.loadedImages.length) {
                nextIndex = this.loadedImages.length - 1;
            }
            this.switchToImage(nextIndex);
        } else {
            if (index < this.currentImageIndex) {
                this.currentImageIndex--;
            }
            this.updateButtonStates();
            this.updateImageDropdown();
        }
        this.showStatus("Image deleted.", false, 1500);
    }
    reorderLoadedImage(fromIdx, toIdx) {
        if (
            fromIdx < 0 ||
            toIdx < 0 ||
            fromIdx >= this.loadedImages.length ||
            toIdx >= this.loadedImages.length ||
            fromIdx === toIdx
        ) {
            return;
        }
        this.saveCurrentState();
        const currentItem = this.loadedImages[this.currentImageIndex];
        const [movedItem] = this.loadedImages.splice(fromIdx, 1);
        this.loadedImages.splice(toIdx, 0, movedItem);
        this.currentImageIndex = this.loadedImages.indexOf(currentItem);
        this.updateButtonStates();
        this.updateImageDropdown();
        this.showStatus(`Moved image to position ${toIdx + 1} of ${this.loadedImages.length}.`, false, 1500);
    }
    appendExternalImages(items, { switchToFirst = false } = {}) {
        if (!Array.isArray(items) || items.length === 0) return;
        if (this.currentImageIndex !== -1) {
            this.saveCurrentState();
        }
        const entries = items.map(item => this.createImageEntry({ ...item, isCombined: false }));
        const firstNewIndex = this.loadedImages.length;
        this.loadedImages.push(...entries);
        if (switchToFirst) {
            this.switchToImage(firstNewIndex);
            return;
        }
        if (this.currentImageIndex === -1 && this.loadedImages.length > 0) {
            this.currentImageIndex = 0;
            const current = this.loadedImages[0];
            this.originalImage = current.image;
            this.history = current.history || [];
            this.undoStack = current.undoStack || [];
            this.redoStack = current.redoStack || [];
            this.counterA = current.counterA || 1;
            this.counterB = current.counterB || 1;
            this.hoveredMarkerIndex = -1;
            this.filenameDisplay.textContent = this.truncateFilename(current.name);
            this.filenameDisplay.title = current.name;
            this.dimensionsDisplay.textContent = `${this.originalImage.naturalWidth} x ${this.originalImage.naturalHeight} px`;
            this.pendingFitOnActivate = true;
            this.invalidateDragExportCache(false);
        }
        this.updateButtonStates();
        this.updateCursorStyle();
        this.updateImageDropdown();
    }
    sendImagesToCutter(target) {
        if (this.loadedImages.length === 0) {
            this.showStatus("Load at least one image first.", true);
            return;
        }
        let selectedEntries = [];
        if (target === 'all') {
            selectedEntries = this.loadedImages;
        } else if (Array.isArray(target)) {
            selectedEntries = target
                .filter(idx => idx >= 0 && idx < this.loadedImages.length)
                .map(idx => this.loadedImages[idx]);
        } else if (this.currentImageIndex >= 0 && this.currentImageIndex < this.loadedImages.length) {
            selectedEntries = [this.loadedImages[this.currentImageIndex]];
        }
        if (selectedEntries.length === 0) return;
        const payload = selectedEntries.map(entry => ({
            name: entry.name,
            image: entry.image,
        }));
        this.onSendToCutter(payload);
    }
    onActivated() {
        this.resizeCanvas();
        if (this.pendingFitOnActivate && this.originalImage) {
            this.pendingFitOnActivate = false;
            this.panX = 0;
            this.panY = 0;
            this.resetZoomAndPan(true);
        }
        this.syncMarkerSidebar();
    }
    onDeactivated() {
        this.isSpacePressed = false;
        this.isPanning = false;
        this.leftButtonDown = false;
        this.dragHoldStart = null;
        this.clearDragHoldTimer();
        this.resetDragOutReadyVisuals();
        this.updateCursorStyle();
    }
    updateImageDropdown() {
        this.imageSelectElement.innerHTML = ''; // Clear existing options
        this.imageSelectElement.disabled = false;

        if (this.loadedImages.length === 0) {
            const defaultOption = document.createElement('option');
            defaultOption.textContent = "No images loaded";
            defaultOption.value = "-1";
            defaultOption.disabled = true;
            defaultOption.selected = true;
            this.imageSelectElement.appendChild(defaultOption);

            const toolsGroup = document.createElement('optgroup');
            toolsGroup.label = '── Tools / System ──';
            const setOpt = document.createElement('option');
            setOpt.value = 'action:settings';
            setOpt.textContent = '⚙️ ตั้งค่า (Settings)';
            toolsGroup.appendChild(setOpt);
            this.imageSelectElement.appendChild(toolsGroup);
            this.syncMarkerSidebar();
            return;
        }

        const normalItems = [];
        const combinedItems = [];
        this.loadedImages.forEach((imgEntry, index) => {
            if (imgEntry.isCombined) {
                combinedItems.push({ imgEntry, index });
            } else {
                normalItems.push({ imgEntry, index });
            }
        });

        // Group 1: Normal Images List
        if (normalItems.length > 0) {
            const imgGroup = document.createElement('optgroup');
            imgGroup.label = `── Images (${normalItems.length}) ──`;
            normalItems.forEach(({ imgEntry, index }, idx) => {
                const option = document.createElement('option');
                option.value = index.toString();
                option.textContent = `${idx + 1}. ${this.truncateFilename(imgEntry.name)}`;
                if (index === this.currentImageIndex) {
                    option.selected = true;
                }
                imgGroup.appendChild(option);
            });
            this.imageSelectElement.appendChild(imgGroup);
        }

        // Group 1b: Combined Images List
        if (combinedItems.length > 0) {
            const combinedGroup = document.createElement('optgroup');
            combinedGroup.label = `── Combined Images (${combinedItems.length}) ──`;
            combinedItems.forEach(({ imgEntry, index }, idx) => {
                const option = document.createElement('option');
                option.value = index.toString();
                option.textContent = `🧩 ${idx + 1}. ${this.truncateFilename(imgEntry.name)}`;
                if (index === this.currentImageIndex) {
                    option.selected = true;
                }
                combinedGroup.appendChild(option);
            });
            this.imageSelectElement.appendChild(combinedGroup);
        }

        // Group 2: Actions & Reorder
        const actionGroup = document.createElement('optgroup');
        actionGroup.label = '── Actions / Reorder ──';

        const addActionOption = (value, text, disabled = false) => {
            const opt = document.createElement('option');
            opt.value = `action:${value}`;
            opt.textContent = text;
            if (disabled) opt.disabled = true;
            actionGroup.appendChild(opt);
        };

        addActionOption('insert_after', '➕ แทรกภาพต่อจากนี้... (Insert)');
        addActionOption('combine_images', '🧩 รวมภาพหลายภาพ... (Combine)');
        addActionOption('send_current_to_cutter', '✂️ ตัดช่องภาพนี้ (Send to Cutter)');
        addActionOption('send_all_to_cutter', '✂️ ส่งทุกภาพไปตัดช่อง (Send All to Cutter)', this.loadedImages.length <= 1);
        addActionOption('move_prev', '⬅️ ย้ายภาพนี้ไปก่อนหน้า (Move Prev)', this.currentImageIndex <= 0);
        addActionOption('move_next', '➡️ ย้ายภาพนี้ไปถัดไป (Move Next)', this.currentImageIndex >= this.loadedImages.length - 1);
        addActionOption('sort_name', '🔤 จัดเรียงชื่อไฟล์ (A-Z Sort)', this.loadedImages.length <= 1);
        addActionOption('delete_current', '🗑️ ลบเฉพาะภาพนี้ (Delete)');

        this.imageSelectElement.appendChild(actionGroup);

        // Group 3: Tools & System
        const toolsGroup = document.createElement('optgroup');
        toolsGroup.label = '── Tools / System ──';
        const setOpt = document.createElement('option');
        setOpt.value = 'action:settings';
        setOpt.textContent = '⚙️ ตั้งค่า (Settings)';
        toolsGroup.appendChild(setOpt);

        const clearOpt = document.createElement('option');
        clearOpt.value = 'action:clear_all';
        clearOpt.textContent = '💥 ล้างภาพทั้งหมด (Clear All)';
        toolsGroup.appendChild(clearOpt);

        this.imageSelectElement.appendChild(toolsGroup);

        if (this.currentImageIndex !== -1) {
            this.imageSelectElement.value = this.currentImageIndex.toString();
        }
        this.syncMarkerSidebar();
    }
    clearCanvasAndState() {
        this.originalImage = null;
        this.history = [];
        this.undoStack = [];
        this.redoStack = [];
        this.counterA = 1;
        this.counterB = 1;
        this.hoveredMarkerIndex = -1;
        this.zoomLevel = 1.0;
        this.panX = 0;
        this.panY = 0;
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        this.ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--canvas-bg').trim();
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        this.filenameDisplay.textContent = "No file loaded";
        this.dimensionsDisplay.textContent = "- x - px";
        this.setDrawingMode(null);
        this.updateButtonStates();
        this.updateImageDropdown(); // Ensure dropdown reflects empty state
        this.invalidateDragExportCache(false);
    }
    confirmAndClearAllImages() {
        if (this.loadedImages.length === 0) {
            this.showStatus("No images to clear.", false);
            return;
        }
        this.openConfirmModal("Are you sure you want to clear all loaded images? This action cannot be undone.", () => this.performClearAllImages());
    }
    performClearAllImages() {
        this.loadedImages = [];
        this.currentImageIndex = -1;
        this.clearCanvasAndState(); // This will call updateButtonStates and updateImageDropdown
        this.showStatus("All images cleared.", false);
    }
    calculateMinZoom() {
        if (!this.originalImage || this.displayWidth <= 0 || this.displayHeight <= 0) {
            this.minZoomLevel = 0.1;
            return;
        }
        const hRatio = this.displayWidth / this.originalImage.naturalWidth;
        const vRatio = this.displayHeight / this.originalImage.naturalHeight;
        this.minZoomLevel = Math.min(hRatio, vRatio);
        if (this.originalImage.naturalWidth < this.displayWidth && this.originalImage.naturalHeight < this.displayHeight) {
            this.minZoomLevel = Math.min(this.minZoomLevel, 1.0);
        }
        if (this.minZoomLevel <= 0)
            this.minZoomLevel = 0.01;
        if (this.originalImage && this.zoomLevel < this.minZoomLevel) {
            this.zoomLevel = this.minZoomLevel;
        }
    }
    resetZoomAndPan(redraw = true) {
        if (!this.originalImage)
            return;
        this.calculateMinZoom();
        this.zoomLevel = this.minZoomLevel;
        this.panX = 0;
        this.panY = 0;
        if (redraw) {
            this.redrawCanvas();
            this.showStatus("Zoom and pan reset.", false, 1500);
        }
        this.updateButtonStates();
        this.updateCursorStyle();
    }
    setDrawingMode(mode) {
        if (this.drawingMode === mode && mode !== null) {
            this.drawingMode = null;
        }
        else {
            this.drawingMode = mode;
        }
        this.modeABtn.classList.toggle('active-mode', this.drawingMode === 'A');
        this.modeBBtn.classList.toggle('active-mode', this.drawingMode === 'B');
        this.updateCursorStyle();
        this.updateButtonStates();
    }
    getOriginalImageCoordinatesFromScreenPoint(screenX, screenY) {
        if (!this.originalImage)
            return null;
        const rect = this.canvas.getBoundingClientRect();
        const canvasX = screenX - rect.left;
        const canvasY = screenY - rect.top;
        const imgDisplayWidth = this.originalImage.naturalWidth * this.zoomLevel;
        const imgDisplayHeight = this.originalImage.naturalHeight * this.zoomLevel;
        const imgCanvasX = (this.displayWidth - imgDisplayWidth) / 2 + this.panX;
        const imgCanvasY = (this.displayHeight - imgDisplayHeight) / 2 + this.panY;
        if (canvasX < imgCanvasX || canvasX > imgCanvasX + imgDisplayWidth ||
            canvasY < imgCanvasY || canvasY > imgCanvasY + imgDisplayHeight) {
            return null;
        }
        const xOnScaledImg = canvasX - imgCanvasX;
        const yOnScaledImg = canvasY - imgCanvasY;
        const originalX = Math.round(xOnScaledImg / this.zoomLevel);
        const originalY = Math.round(yOnScaledImg / this.zoomLevel);
        if (originalX < 0 || originalX > this.originalImage.naturalWidth ||
            originalY < 0 || originalY > this.originalImage.naturalHeight) {
            return null;
        }
        return { x: originalX, y: originalY };
    }
    handleCanvasClick(event) {
        if (this.suppressNextClick) {
            this.suppressNextClick = false;
            return;
        }
        // If a drag occurred with the mouse or spacebar is pressed, don't treat this click as a marker placement.
        if (this.dragOccurred || this.isSpacePressed) {
            return;
        }
        if (!this.originalImage || !this.drawingMode)
            return;
        if (event.button !== 0)
            return; // Only left click for markers

        const originalCoords = this.getOriginalImageCoordinatesFromScreenPoint(event.clientX, event.clientY);
        if (originalCoords) {
            this.addMarker(originalCoords.x, originalCoords.y);
        }
    }
    saveStateForUndo() {
        this.undoStack.push({
            markers: this.history.map(m => ({ ...m })),
            counterA: this.counterA,
            counterB: this.counterB
        });
    }
    addMarker(originalX, originalY) {
        if (!this.originalImage || !this.drawingMode)
            return;
        this.saveStateForUndo();
        this.redoStack = []; // Clear redo stack on new action

        const number = this.drawingMode === 'A' ? this.counterA++ : this.counterB++;
        const fillColor = this.drawingMode === 'A' ? this.settings.circleFillColorA : this.settings.circleFillColorB;
        const { fontSize, circleRadius } = this.getEffectiveMarkerMetrics();
        const marker = {
            x: originalX,
            y: originalY,
            number: number,
            mode: this.drawingMode,
            font: formatCanvasFont(fontSize, this.settings.fontFamily),
            fontFamily: this.settings.fontFamily,
            fontSize,
            fontColor: this.settings.fontColor,
            circleRadius,
            fillColor: fillColor,
            outlineColor: this.settings.circleOutlineColor,
        };
        this.history.push(marker);
        this.redrawCanvas();
        this.updateButtonStates();
        this.syncMarkerSidebar();
        this.invalidateDragExportCache(true);
        this.showStatus(`Placed Mode ${marker.mode} #${marker.number}.`, false, 1500);
    }
    deleteMarker(index) {
        if (index < 0 || index >= this.history.length)
            return;
        const removed = this.history[index];
        this.saveStateForUndo();
        this.redoStack = [];

        this.history.splice(index, 1);
        this.renumberMarkers();
        this.hoveredMarkerIndex = -1;
        this.redrawCanvas();
        this.updateButtonStates();
        this.syncMarkerSidebar();
        this.updateCursorStyle();
        this.invalidateDragExportCache(true);
        this.showStatus(`Deleted Mode ${removed.mode} #${removed.number}. Auto-renumbered.`, false, 2000);
    }
    renumberMarkers() {
        let countA = 1;
        let countB = 1;
        for (const marker of this.history) {
            if (marker.mode === 'A') {
                marker.number = countA++;
            }
            else if (marker.mode === 'B') {
                marker.number = countB++;
            }
        }
        this.counterA = countA;
        this.counterB = countB;
    }
    undoLastAction() {
        if (this.undoStack.length === 0)
            return;
        this.redoStack.push({
            markers: this.history.map(m => ({ ...m })),
            counterA: this.counterA,
            counterB: this.counterB
        });
        const prevState = this.undoStack.pop();
        this.history = prevState.markers.map(m => ({ ...m }));
        this.counterA = prevState.counterA;
        this.counterB = prevState.counterB;
        this.hoveredMarkerIndex = -1;
        this.redrawCanvas();
        this.updateButtonStates();
        this.syncMarkerSidebar();
        this.updateCursorStyle();
        this.invalidateDragExportCache(true);
        this.showStatus("Undone.", false, 1500);
    }
    redoLastAction() {
        if (this.redoStack.length === 0)
            return;
        this.undoStack.push({
            markers: this.history.map(m => ({ ...m })),
            counterA: this.counterA,
            counterB: this.counterB
        });
        const nextState = this.redoStack.pop();
        this.history = nextState.markers.map(m => ({ ...m }));
        this.counterA = nextState.counterA;
        this.counterB = nextState.counterB;
        this.hoveredMarkerIndex = -1;
        this.redrawCanvas();
        this.updateButtonStates();
        this.syncMarkerSidebar();
        this.updateCursorStyle();
        this.invalidateDragExportCache(true);
        this.showStatus("Redone.", false, 1500);
    }
    getMarkerIndexAtScreenPoint(screenX, screenY) {
        if (!this.originalImage || this.history.length === 0)
            return -1;
        const rect = this.canvas.getBoundingClientRect();
        const canvasX = screenX - rect.left;
        const canvasY = screenY - rect.top;
        const imgDisplayWidth = this.originalImage.naturalWidth * this.zoomLevel;
        const imgDisplayHeight = this.originalImage.naturalHeight * this.zoomLevel;
        const drawX = (this.displayWidth - imgDisplayWidth) / 2 + this.panX;
        const drawY = (this.displayHeight - imgDisplayHeight) / 2 + this.panY;

        // Iterate in reverse to detect topmost marker first
        for (let i = this.history.length - 1; i >= 0; i--) {
            const marker = this.history[i];
            const markerCanvasX = drawX + (marker.x * this.zoomLevel);
            const markerCanvasY = drawY + (marker.y * this.zoomLevel);
            const radius = Math.max(marker.circleRadius * this.zoomLevel, 14);
            const dx = canvasX - markerCanvasX;
            const dy = canvasY - markerCanvasY;
            if ((dx * dx + dy * dy) <= (radius * radius)) {
                return i;
            }
        }
        return -1;
    }
    handleContextMenu(event) {
        event.preventDefault();
        if (!this.originalImage)
            return;
        const markerIndex = this.getMarkerIndexAtScreenPoint(event.clientX, event.clientY);
        if (markerIndex !== -1) {
            this.deleteMarker(markerIndex);
        }
    }
    redrawCanvas() {
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--canvas-bg').trim();
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        if (!this.originalImage) {
            return;
        }
        this.ctx.save();
        this.ctx.scale(this.dpr, this.dpr);
        const imgDisplayWidth = this.originalImage.naturalWidth * this.zoomLevel;
        const imgDisplayHeight = this.originalImage.naturalHeight * this.zoomLevel;
        const drawX = (this.displayWidth - imgDisplayWidth) / 2 + this.panX;
        const drawY = (this.displayHeight - imgDisplayHeight) / 2 + this.panY;
        this.ctx.imageSmoothingEnabled = true;
        this.ctx.imageSmoothingQuality = "high";
        this.ctx.drawImage(this.originalImage, drawX, drawY, imgDisplayWidth, imgDisplayHeight);
        this.history.forEach((marker, index) => {
            const markerCanvasX = drawX + (marker.x * this.zoomLevel);
            const markerCanvasY = drawY + (marker.y * this.zoomLevel);
            const radius = marker.circleRadius * this.zoomLevel;
            const fontSize = marker.fontSize * this.zoomLevel;
            const isHovered = index === this.hoveredMarkerIndex;

            // Draw highlight ring when marker is hovered
            if (isHovered) {
                this.ctx.save();
                this.ctx.beginPath();
                this.ctx.arc(markerCanvasX, markerCanvasY, Math.max(1, radius) + 4, 0, Math.PI * 2);
                this.ctx.strokeStyle = '#ff4444';
                this.ctx.lineWidth = 2.5;
                this.ctx.stroke();
                this.ctx.restore();
            }

            this.ctx.beginPath();
            this.ctx.arc(markerCanvasX, markerCanvasY, Math.max(1, radius), 0, Math.PI * 2);
            this.ctx.fillStyle = marker.fillColor;
            this.ctx.fill();
            this.ctx.strokeStyle = isHovered ? '#ff4444' : marker.outlineColor;
            this.ctx.lineWidth = Math.max(0.5, (marker.circleRadius * 0.05) * this.zoomLevel);
            this.ctx.stroke();
            this.ctx.fillStyle = marker.fontColor;
            this.ctx.font = formatCanvasFont(fontSize, marker.fontFamily || this.settings.fontFamily);
            this.ctx.textAlign = 'center';
            this.ctx.textBaseline = 'middle';
            this.ctx.fillText(marker.number.toString(), markerCanvasX, markerCanvasY);
        });
        this.ctx.restore();
    }
    handleWheelZoom(event) {
        if (!this.originalImage)
            return;
        event.preventDefault();
        const rect = this.canvas.getBoundingClientRect();
        const mouseX = event.clientX - rect.left;
        const mouseY = event.clientY - rect.top;
        const zoomFactor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
        this.applyZoom(zoomFactor, mouseX, mouseY);
    }
    applyZoom(zoomFactor, centerX, centerY) {
        if (!this.originalImage)
            return;
        const oldZoomLevel = this.zoomLevel;
        let newZoomLevelProposed = oldZoomLevel * zoomFactor;
        this.calculateMinZoom();
        const newZoomLevel = Math.max(this.minZoomLevel, Math.min(this.maxZoomLevel, newZoomLevelProposed));
        if (newZoomLevel === oldZoomLevel)
            return;
        const imgPointX = (centerX - ((this.displayWidth - this.originalImage.naturalWidth * oldZoomLevel) / 2 + this.panX)) / oldZoomLevel;
        const imgPointY = (centerY - ((this.displayHeight - this.originalImage.naturalHeight * oldZoomLevel) / 2 + this.panY)) / oldZoomLevel;
        this.zoomLevel = newZoomLevel;
        this.panX = centerX - imgPointX * this.zoomLevel - (this.displayWidth - this.originalImage.naturalWidth * this.zoomLevel) / 2;
        this.panY = centerY - imgPointY * this.zoomLevel - (this.displayHeight - this.originalImage.naturalHeight * this.zoomLevel) / 2;
        this.redrawCanvas();
    }
    clearDragHoldTimer() {
        if (this.dragHoldTimer) {
            clearTimeout(this.dragHoldTimer);
            this.dragHoldTimer = null;
        }
    }
    resetDragOutReadyVisuals() {
        this.canvasDropArea?.classList.remove('drag-out-ready');
        this.canvas?.classList.remove('drag-out-ready');
    }
    scheduleRevokeBlobUrl(blobUrl) {
        if (!blobUrl) return;
        window.setTimeout(() => {
            try { URL.revokeObjectURL(blobUrl); } catch { }
        }, 30000);
    }
    prepareDragOutPayload() {
        const artifact = this.buildExportArtifact();
        const blob = artifact.blob || dataUrlToBlob(artifact.dataURL);
        const blobUrl = URL.createObjectURL(blob);
        return { ...artifact, blobUrl };
    }
    updateDragHandlesUI() {
        const handles = [this.dragOutLeftHandle, this.dragOutRightHandle].filter(Boolean);
        if (handles.length === 0) return;
        const hasImage = Boolean(this.originalImage && this.currentImageIndex >= 0 && this.loadedImages[this.currentImageIndex]);
        if (!hasImage) {
            for (const h of handles) {
                h.hidden = true;
            }
            return;
        }
        const entry = this.loadedImages[this.currentImageIndex];
        const fmt = resolveSaveFormat(this.settings.saveFormat, entry.mimeType);
        const badgeLabel = this.dragExportCache ? this.dragExportCache.label : fmt.label;
        const displayBadge = badgeLabel === 'JPEG' ? 'JPG' : badgeLabel;
        const text = `📤 ${displayBadge}`;
        const tooltip = this.dragExportCache
            ? `Drag image out (${this.dragExportCache.filename} · ${this.dragExportCache.label} · ${this.dragExportCache.sizeLabel})`
            : `Drag image out (${fmt.label})`;
        for (const h of handles) {
            h.hidden = false;
            h.textContent = text;
            h.title = tooltip;
        }
    }
    invalidateDragExportCache(_scheduleWarmup = false) {
        this.dragExportVersion++;
        this.dragExportInFlight = null;
        this.dragExportDirty = true;
        if (this.dragExportCache) {
            const old = this.dragExportCache;
            this.dragExportCache = null;
            if (old.blobUrl && old !== this.preparedDragPayload) {
                if (old.wasDragged) {
                    this.scheduleRevokeBlobUrl(old.blobUrl);
                }
                else {
                    try { URL.revokeObjectURL(old.blobUrl); } catch { }
                }
            }
        }
        this.updateDragHandlesUI();
    }
    warmDragExportCache() {
        if (!this.originalImage) return null;
        if (!this.dragExportDirty && this.dragExportCache) {
            return this.dragExportCache;
        }
        this.dragExportVersion++;
        this.dragExportInFlight = null;
        const payload = this.prepareDragOutPayload();
        payload.dragData = buildDragOutData(payload);
        payload.wasDragged = false;
        this.dragExportCache = payload;
        this.dragExportDirty = false;
        this.updateDragHandlesUI();
        return payload;
    }
    warmDragExportCacheAsync() {
        if (!this.originalImage) return Promise.resolve(null);
        if (!this.dragExportDirty && this.dragExportCache) {
            return Promise.resolve(this.dragExportCache);
        }
        if (this.dragExportInFlight) {
            return this.dragExportInFlight;
        }
        const version = this.dragExportVersion;
        const task = (async () => {
            try {
                const artifact = await this.buildExportArtifactAsync(version);
                if (!artifact || version !== this.dragExportVersion || !this.originalImage) {
                    return null;
                }
                const blob = artifact.blob || dataUrlToBlob(artifact.dataURL);
                const blobUrl = URL.createObjectURL(blob);
                if (version !== this.dragExportVersion || !this.originalImage) {
                    try { URL.revokeObjectURL(blobUrl); } catch { }
                    return null;
                }
                const payload = { ...artifact, blobUrl, wasDragged: false };
                payload.dragData = buildDragOutData(payload);
                this.dragExportCache = payload;
                this.dragExportDirty = false;
                this.updateDragHandlesUI();
                return payload;
            }
            catch (err) {
                console.warn('Async drag-out preparation failed:', err);
                return null;
            }
            finally {
                if (this.dragExportInFlight === task) {
                    this.dragExportInFlight = null;
                }
            }
        })();
        this.dragExportInFlight = task;
        return task;
    }
    handleDragHandleDragStart(event) {
        event.stopPropagation();
        if (!this.originalImage) {
            event.preventDefault();
            return;
        }
        const payload = this.warmDragExportCache();
        if (!payload) {
            event.preventDefault();
            return;
        }
        payload.wasDragged = true;
        this.preparedDragPayload = payload;
        this.isDraggingOut = true;
        this.isPanning = false;
        this.dragOccurred = true;
        if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = 'copy';
            populateDragDataTransfer(event.dataTransfer, payload.dragData);
        }
        this.showStatus(`Dragging ${payload.filename} (${payload.label}, ${payload.sizeLabel})...`, false, 0);
    }
    handleDragHandleDragEnd(event) {
        event.stopPropagation();
        const payload = this.preparedDragPayload;
        this.isDraggingOut = false;
        this.preparedDragPayload = null;
        if (payload) {
            if (payload !== this.dragExportCache) {
                this.scheduleRevokeBlobUrl(payload.blobUrl);
            }
            if (event.dataTransfer?.dropEffect && event.dataTransfer.dropEffect !== 'none') {
                this.showStatus(`Dragged out ${payload.filename} (${payload.label}, ${payload.sizeLabel}).`, false, 2500);
            }
            else {
                this.showStatus("Drag cancelled.", false, 2500);
            }
        }
    }
    handleMouseDown(event) {
        if (event.pointerType !== undefined && event.pointerType !== 'mouse')
            return;
        this.dragOccurred = false; // Reset drag flag for new mouse interaction
        this.suppressNextClick = false;
        if (!this.originalImage)
            return;
        // Clear any touch-related intentions
        this.currentTouchAction = null;
        if (this.markerPlacementTimeoutId) {
            clearTimeout(this.markerPlacementTimeoutId);
            this.markerPlacementTimeoutId = null;
        }
        this.pendingMarkerTouchData = null;
        this.initialSingleTouchDragAnchor = null;

        if (event.button === 2) {
            // Right click is handled by contextmenu event for marker deletion
            return;
        }

        if (event.button === 1 || this.isSpacePressed) { // Middle mouse button or Spacebar+Click always pans
            this.clearDragHoldTimer();
            this.isPanning = true;
            this.lastPanX = event.clientX;
            this.lastPanY = event.clientY;
            this.updateCursorStyle();
            event.preventDefault();
            return;
        }
        else if (event.button === 0) { // Left mouse button: quick click marks, immediate move pans, >=400ms hold readies drag-out
            this.clearDragHoldTimer();
            this.resetDragOutReadyVisuals();
            if (this.preparedDragPayload && this.preparedDragPayload !== this.dragExportCache && this.preparedDragPayload.blobUrl) {
                try { URL.revokeObjectURL(this.preparedDragPayload.blobUrl); } catch { }
            }
            this.preparedDragPayload = null;
            this.leftButtonDown = true;
            this.isPanning = false;
            this.isReadyToDragOut = false;
            this.dragHoldStart = { x: event.clientX, y: event.clientY };
            this.lastPanX = event.clientX;
            this.lastPanY = event.clientY;

            if (this.getOriginalImageCoordinatesFromScreenPoint(event.clientX, event.clientY) !== null) {
                this.dragHoldTimer = window.setTimeout(() => {
                    this.dragHoldTimer = null;
                    if (!this.leftButtonDown || this.isPanning || !this.originalImage) {
                        return;
                    }
                    try {
                        const payload = this.warmDragExportCache();
                        if (!payload) return;
                        this.preparedDragPayload = payload;
                        this.isReadyToDragOut = true;
                        this.suppressNextClick = true;
                        this.canvasDropArea?.classList.add('drag-out-ready');
                        this.canvas?.classList.add('drag-out-ready');
                        this.updateCursorStyle();
                        this.showStatus(
                            `Ready to drag out ${payload.filename} (${payload.label}, ${payload.sizeLabel}) — drag to drop.`,
                            false,
                            0
                        );
                    }
                    catch (err) {
                        console.error('Failed to prepare drag-out payload:', err);
                        this.showStatus(`Failed to prepare drag-out: ${err.message}`, true);
                    }
                }, this.DRAG_HOLD_DELAY_MS);
            }
        }
    }
    handleMouseMove(event) {
        if (this.leftButtonDown && !this.isReadyToDragOut && !this.isPanning && this.dragHoldStart && (event.pointerType === undefined || event.pointerType === 'mouse') && this.originalImage) {
            const dist = Math.hypot(event.clientX - this.dragHoldStart.x, event.clientY - this.dragHoldStart.y);
            if (dist > this.DRAG_HOLD_MOVE_THRESHOLD) {
                this.clearDragHoldTimer();
                this.isPanning = true;
                this.dragOccurred = true;
                const dx = event.clientX - this.lastPanX;
                const dy = event.clientY - this.lastPanY;
                this.panX += dx;
                this.panY += dy;
                this.lastPanX = event.clientX;
                this.lastPanY = event.clientY;
                this.redrawCanvas();
                this.updateCursorStyle();
                return;
            }
        }
        if (this.isPanning && (event.pointerType === undefined || event.pointerType === 'mouse') && this.originalImage) {
            this.dragOccurred = true; // Mouse moved while panning button was down
            const dx = event.clientX - this.lastPanX;
            const dy = event.clientY - this.lastPanY;
            this.panX += dx;
            this.panY += dy;
            this.lastPanX = event.clientX;
            this.lastPanY = event.clientY;
            this.redrawCanvas();
            return;
        }
        if (this.originalImage && !this.isPanning && !this.leftButtonDown) {
            const prevHovered = this.hoveredMarkerIndex;
            this.hoveredMarkerIndex = this.getMarkerIndexAtScreenPoint(event.clientX, event.clientY);
            if (prevHovered !== this.hoveredMarkerIndex) {
                this.redrawCanvas();
                this.updateCursorStyle();
            }
        }
    }
    handleCanvasMouseLeave() {
        if (this.isDraggingOut || this.isReadyToDragOut) {
            return;
        }
        this.clearDragHoldTimer();
        let needsUpdate = false;
        if (this.hoveredMarkerIndex !== -1) {
            this.hoveredMarkerIndex = -1;
            this.redrawCanvas();
            needsUpdate = true;
        }
        if (this.isPanning) {
            this.isPanning = false;
            needsUpdate = true;
        }
        if (needsUpdate) {
            this.updateCursorStyle();
        }
    }
    handleCanvasDragStart(event) {
        if (!this.isReadyToDragOut || !this.preparedDragPayload) {
            event.preventDefault();
            if (this.leftButtonDown && !this.isPanning) {
                this.clearDragHoldTimer();
                this.isPanning = true;
                this.dragOccurred = true;
                this.updateCursorStyle();
            }
            return;
        }
        this.preparedDragPayload.wasDragged = true;
        this.isDraggingOut = true;
        this.isPanning = false;
        this.dragOccurred = true;
        if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = 'copy';
            populateDragDataTransfer(
                event.dataTransfer,
                this.preparedDragPayload.dragData || buildDragOutData(this.preparedDragPayload)
            );
        }
        this.showStatus(
            `Dragging ${this.preparedDragPayload.filename} (${this.preparedDragPayload.label}, ${this.preparedDragPayload.sizeLabel})...`,
            false,
            0
        );
    }
    handleCanvasDragEnd(event) {
        const payload = this.preparedDragPayload;
        this.clearDragHoldTimer();
        this.resetDragOutReadyVisuals();
        this.isDraggingOut = false;
        this.isReadyToDragOut = false;
        this.leftButtonDown = false;
        this.dragHoldStart = null;
        this.preparedDragPayload = null;
        window.setTimeout(() => { this.suppressNextClick = false; }, 0);
        this.updateCursorStyle();
        if (payload) {
            if (payload !== this.dragExportCache) {
                this.scheduleRevokeBlobUrl(payload.blobUrl);
            }
            if (event.dataTransfer?.dropEffect && event.dataTransfer.dropEffect !== 'none') {
                this.showStatus(`Dragged out ${payload.filename} (${payload.label}, ${payload.sizeLabel}).`, false, 2500);
            }
            else {
                this.showStatus("Drag cancelled.", false, 2500);
            }
        }
    }
    handleMouseUp(event) {
        if (this.isDraggingOut) {
            return;
        }
        this.clearDragHoldTimer();
        this.resetDragOutReadyVisuals();
        if (this.isReadyToDragOut && this.preparedDragPayload) {
            if (this.preparedDragPayload !== this.dragExportCache) {
                try { URL.revokeObjectURL(this.preparedDragPayload.blobUrl); } catch { }
            }
            this.preparedDragPayload = null;
            this.isReadyToDragOut = false;
            this.showStatus("Drag cancelled.", false, 1500);
        }
        this.isPanning = false;
        this.leftButtonDown = false;
        this.dragHoldStart = null;
        this.updateCursorStyle();
    }
    updateCursorStyle() {
        this.canvas.classList.toggle('panning', this.isPanning);
        this.canvas.style.cursor = '';
        let cursorKey;
        if (this.isReadyToDragOut) {
            cursorKey = 'copy';
        }
        else if (this.isPanning) {
            cursorKey = 'grabbing';
        }
        else if (this.isSpacePressed) {
            cursorKey = 'grab';
        }
        else if (!this.originalImage) {
            cursorKey = 'default';
        }
        else if (this.hoveredMarkerIndex !== -1) {
            cursorKey = 'pointer';
        }
        else if (this.drawingMode === 'A') {
            cursorKey = 'crosshair-a';
        }
        else if (this.drawingMode === 'B') {
            cursorKey = 'crosshair-b';
        }
        else {
            cursorKey = 'grab';
        }
        this.canvas.dataset.cursor = cursorKey;
    }
    // --- Touch Event Handlers ---
    handleTouchStart(event) {
        if (!this.originalImage)
            return;
        event.preventDefault();
        for (let i = 0; i < event.touches.length; i++) {
            const touch = event.touches[i];
            if (!this.activeTouches.has(touch.identifier)) {
                this.activeTouches.set(touch.identifier, { identifier: touch.identifier, clientX: touch.clientX, clientY: touch.clientY });
            }
        }
        if (this.markerPlacementTimeoutId) {
            clearTimeout(this.markerPlacementTimeoutId);
            this.markerPlacementTimeoutId = null;
        }
        if (this.longPressTimeoutId) {
            clearTimeout(this.longPressTimeoutId);
            this.longPressTimeoutId = null;
        }
        this.longPressTriggered = false;

        if (this.activeTouches.size >= 2) {
            this.currentTouchAction = 'pinch';
            this.isPanning = false;
            this.pendingMarkerTouchData = null;
            this.initialSingleTouchDragAnchor = null;
            const t1 = Array.from(this.activeTouches.values())[0];
            const t2 = Array.from(this.activeTouches.values())[1];
            const dx = t1.clientX - t2.clientX;
            const dy = t1.clientY - t2.clientY;
            const distance = Math.sqrt(dx * dx + dy * dy);
            const canvasRect = this.canvas.getBoundingClientRect();
            const pinchCanvasMidX = ((t1.clientX + t2.clientX) / 2) - canvasRect.left;
            const pinchCanvasMidY = ((t1.clientY + t2.clientY) / 2) - canvasRect.top;
            const imgPointX = (pinchCanvasMidX - ((this.displayWidth - this.originalImage.naturalWidth * this.zoomLevel) / 2 + this.panX)) / this.zoomLevel;
            const imgPointY = (pinchCanvasMidY - ((this.displayHeight - this.originalImage.naturalHeight * this.zoomLevel) / 2 + this.panY)) / this.zoomLevel;
            this.initialPinchState = {
                distance: distance,
                centerX: pinchCanvasMidX,
                centerY: pinchCanvasMidY,
                panX: this.panX,
                panY: this.panY,
                zoomLevel: this.zoomLevel,
                imagePointX: imgPointX,
                imagePointY: imgPointY
            };
        }
        else if (this.activeTouches.size === 1) {
            const touch = Array.from(this.activeTouches.values())[0];
            this.isPanning = false;

            // Check if touching an existing marker to start long-press delete timer
            const targetMarkerIdx = this.getMarkerIndexAtScreenPoint(touch.clientX, touch.clientY);
            if (targetMarkerIdx !== -1) {
                this.longPressTimeoutId = window.setTimeout(() => {
                    this.longPressTriggered = true;
                    if (this.markerPlacementTimeoutId) {
                        clearTimeout(this.markerPlacementTimeoutId);
                        this.markerPlacementTimeoutId = null;
                    }
                    this.pendingMarkerTouchData = null;
                    this.currentTouchAction = null;
                    if (navigator.vibrate) {
                        try { navigator.vibrate(50); } catch (e) { }
                    }
                    this.deleteMarker(targetMarkerIdx);
                }, 450);
            }

            if (this.drawingMode) {
                this.currentTouchAction = 'potential-marker';
                this.pendingMarkerTouchData = { ...touch };
                this.initialSingleTouchDragAnchor = { x: touch.clientX, y: touch.clientY };
                this.markerPlacementTimeoutId = window.setTimeout(() => {
                    if (this.currentTouchAction === 'potential-marker' && this.pendingMarkerTouchData && this.originalImage && this.drawingMode && !this.longPressTriggered) {
                        const originalCoords = this.getOriginalImageCoordinatesFromScreenPoint(this.pendingMarkerTouchData.clientX, this.pendingMarkerTouchData.clientY);
                        if (originalCoords)
                            this.addMarker(originalCoords.x, originalCoords.y);
                    }
                    this.pendingMarkerTouchData = null;
                    this.markerPlacementTimeoutId = null;
                    if (this.currentTouchAction === 'potential-marker')
                        this.currentTouchAction = null;
                    this.updateCursorStyle();
                }, this.markerPlacementDelay);
            }
            else {
                this.currentTouchAction = 'pan';
                this.isPanning = true;
                this.lastPanX = touch.clientX;
                this.lastPanY = touch.clientY;
                this.pendingMarkerTouchData = null;
                this.initialSingleTouchDragAnchor = null;
            }
        }
        this.updateCursorStyle();
    }
    handleTouchMove(event) {
        if (!this.originalImage || this.activeTouches.size === 0)
            return;
        event.preventDefault();
        for (let i = 0; i < event.touches.length; i++) {
            const touch = event.touches[i];
            if (this.activeTouches.has(touch.identifier)) {
                const existingTouch = this.activeTouches.get(touch.identifier);
                existingTouch.clientX = touch.clientX;
                existingTouch.clientY = touch.clientY;
            }
        }
        if (this.currentTouchAction === 'pinch' && this.activeTouches.size >= 2 && this.initialPinchState) {
            if (this.longPressTimeoutId) {
                clearTimeout(this.longPressTimeoutId);
                this.longPressTimeoutId = null;
            }
            const touchesForPinch = Array.from(this.activeTouches.values()).slice(0, 2);
            if (touchesForPinch.length < 2)
                return;
            const t1 = touchesForPinch[0];
            const t2 = touchesForPinch[1];
            const dxDist = t1.clientX - t2.clientX;
            const dyDist = t1.clientY - t2.clientY;
            const newDistance = Math.sqrt(dxDist * dxDist + dyDist * dyDist);
            if (!this.initialPinchState.distance || this.initialPinchState.distance <= 0 || newDistance <= 0) {
                return;
            }
            const zoomFactor = newDistance / this.initialPinchState.distance;
            const oldZoomLevelFromPinchStart = this.initialPinchState.zoomLevel;
            this.calculateMinZoom();
            let newZoomLevelProposed = oldZoomLevelFromPinchStart * zoomFactor;
            const newZoomLevel = Math.max(this.minZoomLevel, Math.min(this.maxZoomLevel, newZoomLevelProposed));
            this.zoomLevel = newZoomLevel;
            const canvasRect = this.canvas.getBoundingClientRect();
            const currentPinchCanvasMidX = ((t1.clientX + t2.clientX) / 2) - canvasRect.left;
            const currentPinchCanvasMidY = ((t1.clientY + t2.clientY) / 2) - canvasRect.top;
            this.panX = currentPinchCanvasMidX - this.initialPinchState.imagePointX * this.zoomLevel - (this.displayWidth - this.originalImage.naturalWidth * this.zoomLevel) / 2;
            this.panY = currentPinchCanvasMidY - this.initialPinchState.imagePointY * this.zoomLevel - (this.displayHeight - this.originalImage.naturalHeight * this.zoomLevel) / 2;
            this.redrawCanvas();
        }
        else if (this.activeTouches.size === 1) {
            const touch = Array.from(this.activeTouches.values())[0];
            if (this.currentTouchAction === 'potential-marker' && this.drawingMode && this.initialSingleTouchDragAnchor) {
                const dxMove = touch.clientX - this.initialSingleTouchDragAnchor.x;
                const dyMove = touch.clientY - this.initialSingleTouchDragAnchor.y;
                if (Math.sqrt(dxMove * dxMove + dyMove * dyMove) > this.SINGLE_TOUCH_DRAG_THRESHOLD) {
                    if (this.longPressTimeoutId) {
                        clearTimeout(this.longPressTimeoutId);
                        this.longPressTimeoutId = null;
                    }
                    if (this.markerPlacementTimeoutId) {
                        clearTimeout(this.markerPlacementTimeoutId);
                        this.markerPlacementTimeoutId = null;
                    }
                    this.currentTouchAction = 'pan';
                    this.isPanning = true;
                    this.pendingMarkerTouchData = null;
                    this.initialSingleTouchDragAnchor = null;
                    this.lastPanX = touch.clientX;
                    this.lastPanY = touch.clientY;
                    this.updateCursorStyle();
                }
            }
            if (this.currentTouchAction === 'pan' && this.isPanning) {
                if (this.longPressTimeoutId) {
                    clearTimeout(this.longPressTimeoutId);
                    this.longPressTimeoutId = null;
                }
                const dx = touch.clientX - this.lastPanX;
                const dy = touch.clientY - this.lastPanY;
                this.panX += dx;
                this.panY += dy;
                this.lastPanX = touch.clientX;
                this.lastPanY = touch.clientY;
                this.redrawCanvas();
            }
        }
    }
    handleTouchEnd(event) {
        if (!this.originalImage)
            return;
        if (this.longPressTimeoutId) {
            clearTimeout(this.longPressTimeoutId);
            this.longPressTimeoutId = null;
        }
        if (this.longPressTriggered) {
            this.longPressTriggered = false;
            this.pendingMarkerTouchData = null;
            for (const t of event.changedTouches) {
                this.activeTouches.delete(t.identifier);
            }
            return;
        }
        let releasedPotentialMarkerIdentifier = null;
        if (this.currentTouchAction === 'potential-marker' && this.pendingMarkerTouchData) {
            for (const t of event.changedTouches) {
                if (t.identifier === this.pendingMarkerTouchData.identifier) {
                    releasedPotentialMarkerIdentifier = t.identifier;
                    break;
                }
            }
        }
        for (const t of event.changedTouches) {
            this.activeTouches.delete(t.identifier);
        }
        if (releasedPotentialMarkerIdentifier !== null) {
            if (this.markerPlacementTimeoutId) {
                clearTimeout(this.markerPlacementTimeoutId);
                this.markerPlacementTimeoutId = null;
            }
            if (this.pendingMarkerTouchData && this.pendingMarkerTouchData.identifier === releasedPotentialMarkerIdentifier && this.drawingMode) {
                const originalCoords = this.getOriginalImageCoordinatesFromScreenPoint(this.pendingMarkerTouchData.clientX, this.pendingMarkerTouchData.clientY);
                if (originalCoords)
                    this.addMarker(originalCoords.x, originalCoords.y);
            }
            this.pendingMarkerTouchData = null;
        }
        if (this.activeTouches.size === 0) {
            if (this.markerPlacementTimeoutId)
                clearTimeout(this.markerPlacementTimeoutId);
            this.markerPlacementTimeoutId = null;
            this.pendingMarkerTouchData = null;
            this.currentTouchAction = null;
            this.isPanning = false;
            this.initialPinchState = null;
            this.initialSingleTouchDragAnchor = null;
        }
        else if (this.activeTouches.size === 1) {
            this.initialPinchState = null;
            this.isPanning = false;
            const touch = Array.from(this.activeTouches.values())[0];
            if (this.drawingMode) {
                this.currentTouchAction = 'potential-marker';
                this.pendingMarkerTouchData = { ...touch };
                this.initialSingleTouchDragAnchor = { x: touch.clientX, y: touch.clientY };
                if (this.markerPlacementTimeoutId)
                    clearTimeout(this.markerPlacementTimeoutId);
                this.markerPlacementTimeoutId = window.setTimeout(() => {
                    if (this.currentTouchAction === 'potential-marker' && this.pendingMarkerTouchData && this.originalImage && this.drawingMode) {
                        const originalCoords = this.getOriginalImageCoordinatesFromScreenPoint(this.pendingMarkerTouchData.clientX, this.pendingMarkerTouchData.clientY);
                        if (originalCoords)
                            this.addMarker(originalCoords.x, originalCoords.y);
                    }
                    this.pendingMarkerTouchData = null;
                    this.markerPlacementTimeoutId = null;
                    if (this.currentTouchAction === 'potential-marker')
                        this.currentTouchAction = null;
                    this.updateCursorStyle();
                }, this.markerPlacementDelay);
            }
            else {
                this.currentTouchAction = 'pan';
                this.isPanning = true;
                this.lastPanX = touch.clientX;
                this.lastPanY = touch.clientY;
                this.pendingMarkerTouchData = null;
                this.initialSingleTouchDragAnchor = null;
            }
        }
        else {
            this.currentTouchAction = 'pinch';
            this.isPanning = false;
            this.pendingMarkerTouchData = null;
            this.initialSingleTouchDragAnchor = null;
            if (this.markerPlacementTimeoutId)
                clearTimeout(this.markerPlacementTimeoutId);
            const t1 = Array.from(this.activeTouches.values())[0];
            const t2 = Array.from(this.activeTouches.values())[1];
            if (t1 && t2) {
                const dx = t1.clientX - t2.clientX;
                const dy = t1.clientY - t2.clientY;
                const distance = Math.sqrt(dx * dx + dy * dy);
                const canvasRect = this.canvas.getBoundingClientRect();
                const pinchCanvasMidX = ((t1.clientX + t2.clientX) / 2) - canvasRect.left;
                const pinchCanvasMidY = ((t1.clientX + t2.clientX) / 2) - canvasRect.top;
                const imgPointX = (pinchCanvasMidX - ((this.displayWidth - this.originalImage.naturalWidth * this.zoomLevel) / 2 + this.panX)) / this.zoomLevel;
                const imgPointY = (pinchCanvasMidY - ((this.displayHeight - this.originalImage.naturalHeight * this.zoomLevel) / 2 + this.panY)) / this.zoomLevel;
                this.initialPinchState = {
                    distance: distance, centerX: pinchCanvasMidX, centerY: pinchCanvasMidY,
                    panX: this.panX, panY: this.panY, zoomLevel: this.zoomLevel,
                    imagePointX: imgPointX, imagePointY: imgPointY
                };
            }
            else {
                this.initialPinchState = null;
                this.currentTouchAction = null;
            }
        }
        this.updateCursorStyle();
    }
    createFinalImageCanvas(targetWidthLandscape, targetHeightPortrait, forceOpaque = null) {
        if (!this.originalImage) {
            const emptyCanvas = document.createElement('canvas');
            emptyCanvas.width = 1;
            emptyCanvas.height = 1;
            return emptyCanvas;
        }
        const originalWidth = this.originalImage.naturalWidth;
        const originalHeight = this.originalImage.naturalHeight;
        let targetWidth = originalWidth;
        let targetHeight = originalHeight;
        let scaleRatio = 1.0;
        // Calculate new dimensions based on orientation
        if (originalWidth > originalHeight) { // Landscape
            if (originalWidth > targetWidthLandscape) {
                scaleRatio = targetWidthLandscape / originalWidth;
                targetWidth = targetWidthLandscape;
                targetHeight = originalHeight * scaleRatio;
            }
        }
        else { // Portrait or Square
            if (originalHeight > targetHeightPortrait) {
                scaleRatio = targetHeightPortrait / originalHeight;
                targetHeight = targetHeightPortrait;
                targetWidth = originalWidth * scaleRatio;
            }
        }
        targetWidth = Math.max(1, Math.round(targetWidth));
        targetHeight = Math.max(1, Math.round(targetHeight));
        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = targetWidth;
        tempCanvas.height = targetHeight;
        const currentImageEntry = this.loadedImages[this.currentImageIndex];
        const shouldUseOpaqueContext = forceOpaque !== null ? forceOpaque : (currentImageEntry?.mimeType === 'image/jpeg');
        const tempCtx = tempCanvas.getContext('2d', { alpha: !shouldUseOpaqueContext });
        if (shouldUseOpaqueContext) {
            tempCtx.fillStyle = 'white';
            tempCtx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);
        }
        tempCtx.imageSmoothingEnabled = true;
        tempCtx.imageSmoothingQuality = 'high';
        tempCtx.drawImage(this.originalImage, 0, 0, targetWidth, targetHeight);
        // Draw scaled markers
        this.history.forEach(marker => {
            const markerX = marker.x * scaleRatio;
            const markerY = marker.y * scaleRatio;
            const circleRadius = marker.circleRadius * scaleRatio;
            const fontSize = marker.fontSize * scaleRatio;
            const lineWidth = Math.max(1, (marker.circleRadius * 0.05) * scaleRatio);
            tempCtx.beginPath();
            tempCtx.arc(markerX, markerY, circleRadius, 0, Math.PI * 2);
            tempCtx.fillStyle = marker.fillColor;
            tempCtx.fill();
            tempCtx.strokeStyle = marker.outlineColor;
            tempCtx.lineWidth = lineWidth;
            tempCtx.stroke();
            tempCtx.fillStyle = marker.fontColor;
            tempCtx.font = formatCanvasFont(fontSize, marker.fontFamily || this.settings.fontFamily);
            tempCtx.textAlign = 'center';
            tempCtx.textBaseline = 'middle';
            tempCtx.fillText(marker.number.toString(), markerX, markerY);
        });
        return tempCanvas;
    }
    getLossyQualityHint(imageEntry, mimeType, requestedQuality, targetWidth, targetHeight) {
        const key = `${mimeType}:${requestedQuality}:${targetWidth}x${targetHeight}`;
        const cached = imageEntry?._lossyQualityHint;
        return cached && cached.key === key ? cached.quality : null;
    }
    setLossyQualityHint(imageEntry, mimeType, requestedQuality, targetWidth, targetHeight, quality) {
        if (!imageEntry) return;
        imageEntry._lossyQualityHint = {
            key: `${mimeType}:${requestedQuality}:${targetWidth}x${targetHeight}`,
            quality,
        };
    }
    getPassthroughBlob(imageEntry, targetMimeType) {
        if (!(imageEntry?.file instanceof Blob)) return null;
        return imageEntry.file.type === targetMimeType
            ? imageEntry.file
            : imageEntry.file.slice(0, imageEntry.file.size, targetMimeType);
    }
    buildPassthroughArtifact(currentImageEntry, fmt) {
        const dataURL = currentImageEntry.originalDataUrl;
        const filename = buildExportFilename(currentImageEntry.name, fmt.extension);
        const blob = this.getPassthroughBlob(currentImageEntry, fmt.mimeType);
        const bytes = blob ? blob.size : estimateDataUrlBytes(dataURL);
        const sizeLabel = formatFileSize(bytes);
        return {
            dataURL,
            blob,
            mimeType: fmt.mimeType,
            fileExtension: fmt.extension,
            filename,
            label: fmt.label,
            sizeLabel,
            webpFallback: false,
            passthrough: true,
            effectiveQuality: null,
        };
    }
    buildExportArtifact() {
        const currentImageEntry = this.loadedImages[this.currentImageIndex];
        const fmt = resolveSaveFormat(this.settings.saveFormat, currentImageEntry.mimeType);
        const { targetWidthLandscape, targetHeightPortrait } = getTargetExportLimits(currentImageEntry, {
            landscape: this.TARGET_WIDTH_LANDSCAPE,
            portrait: this.TARGET_HEIGHT_PORTRAIT,
            combined: this.TARGET_WIDTH_COMBINED,
        });
        if (canPassthroughOriginal({
            hasMarkers: this.history.length > 0,
            originalMimeType: currentImageEntry.mimeType,
            targetMimeType: fmt.mimeType,
            naturalWidth: this.originalImage.naturalWidth,
            naturalHeight: this.originalImage.naturalHeight,
            targetWidthLandscape,
            targetHeightPortrait,
            originalDataUrl: currentImageEntry.originalDataUrl,
        })) {
            return this.buildPassthroughArtifact(currentImageEntry, fmt);
        }
        const tempCanvas = this.createFinalImageCanvas(targetWidthLandscape, targetHeightPortrait, fmt.opaque);
        let dataURL;
        let fileExtension = fmt.extension;
        let mimeType = fmt.mimeType;
        let label = fmt.label;
        let webpFallback = false;
        let effectiveQuality = null;
        try {
            if (fmt.mimeType === 'image/webp' || fmt.mimeType === 'image/jpeg') {
                const requestedQuality = fmt.mimeType === 'image/webp'
                    ? this.settings.webpQuality / 100
                    : DEFAULT_JPEG_QUALITY;
                const res = encodeCanvasLossy(tempCanvas, fmt.mimeType, requestedQuality, {
                    originalBytes: currentImageEntry.originalSize,
                    initialQualityHint: this.getLossyQualityHint(
                        currentImageEntry,
                        fmt.mimeType,
                        requestedQuality,
                        tempCanvas.width,
                        tempCanvas.height
                    ),
                });
                if (!res.supported && fmt.mimeType === 'image/webp') {
                    dataURL = tempCanvas.toDataURL('image/png');
                    fileExtension = '.png';
                    mimeType = 'image/png';
                    label = 'PNG';
                    webpFallback = true;
                }
                else {
                    dataURL = res.dataURL;
                    effectiveQuality = Math.round(res.quality * 100);
                    if (res.adapted) {
                        this.setLossyQualityHint(
                            currentImageEntry,
                            fmt.mimeType,
                            requestedQuality,
                            tempCanvas.width,
                            tempCanvas.height,
                            res.quality
                        );
                    }
                }
            }
            else {
                dataURL = tempCanvas.toDataURL('image/png');
            }
        }
        finally {
            tempCanvas.width = 0;
            tempCanvas.height = 0;
        }
        const filename = buildExportFilename(currentImageEntry.name, fileExtension);
        const bytes = estimateDataUrlBytes(dataURL);
        const sizeLabel = formatFileSize(bytes);
        return { dataURL, mimeType, fileExtension, filename, label, sizeLabel, webpFallback, passthrough: false, effectiveQuality };
    }
    async buildExportArtifactAsync(version) {
        if (version !== this.dragExportVersion || !this.originalImage || this.currentImageIndex < 0) {
            return null;
        }
        const currentImageEntry = this.loadedImages[this.currentImageIndex];
        if (!currentImageEntry) return null;
        const fmt = resolveSaveFormat(this.settings.saveFormat, currentImageEntry.mimeType);
        const { targetWidthLandscape, targetHeightPortrait } = getTargetExportLimits(currentImageEntry, {
            landscape: this.TARGET_WIDTH_LANDSCAPE,
            portrait: this.TARGET_HEIGHT_PORTRAIT,
            combined: this.TARGET_WIDTH_COMBINED,
        });
        if (canPassthroughOriginal({
            hasMarkers: this.history.length > 0,
            originalMimeType: currentImageEntry.mimeType,
            targetMimeType: fmt.mimeType,
            naturalWidth: this.originalImage.naturalWidth,
            naturalHeight: this.originalImage.naturalHeight,
            targetWidthLandscape,
            targetHeightPortrait,
            originalDataUrl: currentImageEntry.originalDataUrl,
        })) {
            return this.buildPassthroughArtifact(currentImageEntry, fmt);
        }
        const tempCanvas = this.createFinalImageCanvas(targetWidthLandscape, targetHeightPortrait, fmt.opaque);
        const canvasWidth = tempCanvas.width;
        const canvasHeight = tempCanvas.height;
        let blob = null;
        let fileExtension = fmt.extension;
        let mimeType = fmt.mimeType;
        let label = fmt.label;
        let webpFallback = false;
        let effectiveQuality = null;
        const shouldCancel = () => version !== this.dragExportVersion;
        try {
            if (fmt.mimeType === 'image/webp' || fmt.mimeType === 'image/jpeg') {
                const requestedQuality = fmt.mimeType === 'image/webp'
                    ? this.settings.webpQuality / 100
                    : DEFAULT_JPEG_QUALITY;
                const res = await encodeCanvasLossyAsync(tempCanvas, fmt.mimeType, requestedQuality, {
                    originalBytes: currentImageEntry.originalSize,
                    initialQualityHint: this.getLossyQualityHint(
                        currentImageEntry,
                        fmt.mimeType,
                        requestedQuality,
                        canvasWidth,
                        canvasHeight
                    ),
                    shouldCancel,
                });
                if (res.cancelled || shouldCancel()) return null;
                if (!res.supported && fmt.mimeType === 'image/webp') {
                    blob = await canvasToBlob(tempCanvas, 'image/png');
                    fileExtension = '.png';
                    mimeType = 'image/png';
                    label = 'PNG';
                    webpFallback = true;
                }
                else if (!res.supported) {
                    blob = await canvasToBlob(tempCanvas, fmt.mimeType, requestedQuality);
                    effectiveQuality = Math.round(requestedQuality * 100);
                }
                else {
                    blob = res.blob;
                    effectiveQuality = Math.round(res.quality * 100);
                    if (res.adapted) {
                        this.setLossyQualityHint(
                            currentImageEntry,
                            fmt.mimeType,
                            requestedQuality,
                            canvasWidth,
                            canvasHeight,
                            res.quality
                        );
                    }
                }
            }
            else {
                blob = await canvasToBlob(tempCanvas, 'image/png');
            }
        }
        finally {
            tempCanvas.width = 0;
            tempCanvas.height = 0;
        }
        if (!blob || shouldCancel()) return null;
        const dataURL = await blobToDataUrl(blob);
        if (shouldCancel()) return null;
        const filename = buildExportFilename(currentImageEntry.name, fileExtension);
        const sizeLabel = formatFileSize(blob.size);
        return { dataURL, blob, mimeType, fileExtension, filename, label, sizeLabel, webpFallback, passthrough: false, effectiveQuality };
    }
    saveImage() {
        if (!this.originalImage || this.currentImageIndex < 0 || !this.loadedImages[this.currentImageIndex]) {
            this.showStatus("No image to save.", true);
            return;
        }
        const artifact = (!this.dragExportDirty && this.dragExportCache)
            ? this.dragExportCache
            : this.buildExportArtifact();
        if (artifact.webpFallback) {
            this.showStatus(`WebP encoding is not supported by this browser; saved as PNG (${artifact.sizeLabel}).`, false);
        }
        else if (artifact.passthrough) {
            this.showStatus(`Image saved as ${artifact.label} (${artifact.sizeLabel}, original).`, false);
        }
        else if (artifact.mimeType === 'image/webp') {
            this.showStatus(`Image saved as WebP (${artifact.sizeLabel}, quality ${artifact.effectiveQuality ?? this.settings.webpQuality}%).`, false);
        }
        else {
            this.showStatus(`Image saved as ${artifact.label} (${artifact.sizeLabel}).`, false);
        }
        const link = document.createElement('a');
        link.download = artifact.filename;
        link.href = artifact.dataURL;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }
    async copyImageToClipboard() {
        if (!this.originalImage || this.currentImageIndex < 0 || !this.loadedImages[this.currentImageIndex]) {
            this.showStatus("No image to copy.", true);
            return;
        }
        if (!navigator.clipboard || !navigator.clipboard.write) {
            this.showStatus("Clipboard API for writing images not supported by your browser.", true, 5000);
            return;
        }
        const currentImageEntry = this.loadedImages[this.currentImageIndex];
        const { targetWidthLandscape, targetHeightPortrait } = getTargetExportLimits(currentImageEntry, {
            landscape: this.TARGET_WIDTH_LANDSCAPE,
            portrait: this.TARGET_HEIGHT_PORTRAIT,
            combined: this.TARGET_WIDTH_COMBINED,
        });
        const tempCanvas = this.createFinalImageCanvas(targetWidthLandscape, targetHeightPortrait, false);
        try {
            const res = await copyCanvasAsPng(tempCanvas);
            this.showStatus(`Image copied as PNG (${formatFileSize(res.size)}).`, false);
        }
        catch (err) {
            console.error('Copy to clipboard failed:', err);
            this.showStatus(`Failed to copy image: ${err.message}`, true, 5000);
        }
        finally {
            tempCanvas.width = 0;
            tempCanvas.height = 0;
        }
    }
    updateButtonStates() {
        const hasImage = !!this.originalImage;
        const canUndo = this.undoStack.length > 0;
        const canRedo = this.redoStack.length > 0;
        this.undoBtn.disabled = !canUndo;
        if (this.redoBtn) this.redoBtn.disabled = !canRedo;
        this.saveImageBtn.disabled = !hasImage;
        this.copyImageBtn.disabled = !hasImage;
        this.resetZoomBtn.disabled = !hasImage;
        if (this.settingsBtn) this.settingsBtn.disabled = false;
        this.modeABtn.disabled = !hasImage;
        this.modeBBtn.disabled = !hasImage;
        if (this.clearAllImagesBtn) this.clearAllImagesBtn.disabled = this.loadedImages.length === 0;
        if (!hasImage && this.drawingMode) {
            this.setDrawingMode(null);
        }
        const multipleImagesLoaded = this.loadedImages.length > 1;
        this.prevImageBtn.disabled = !multipleImagesLoaded;
        this.nextImageBtn.disabled = !multipleImagesLoaded;
        this.imageSelectElement.disabled = false;
    }
    showStatus(message, isError = false, duration = 3000) {
        if (this.statusTimeout) {
            clearTimeout(this.statusTimeout);
        }
        this.statusBar.textContent = message;
        this.statusBar.title = message;
        this.statusBar.className = 'status-bar';
        if (isError) {
            this.statusBar.classList.add('error');
        }
        else if (message.includes("success") || message.includes("loaded") || message.includes("saved") || message.includes("undone") || message.includes("reset") || message.includes("applied") || message.includes("added") || message.includes("displaying") || message.includes("copied") || message.includes("Copied") || message.includes("cleared") || message.includes("JPEG") || message.includes("PNG") || message.includes("WebP") || message.includes("Created combined") || message.includes("Ready to drag") || message.includes("Dragged out")) {
            this.statusBar.classList.add('success');
        }
        else {
            this.statusBar.classList.add('info');
        }
        if (duration > 0) {
            this.statusTimeout = window.setTimeout(() => {
                this.statusBar.textContent = 'Ready';
                this.statusBar.title = 'Ready';
                this.statusBar.className = 'status-bar info';
            }, duration);
        }
    }
    truncateFilename(name) {
        if (name.length > this.MAX_FILENAME_DISPLAY_LENGTH) {
            return name.substring(0, this.MAX_FILENAME_DISPLAY_LENGTH - 3) + "...";
        }
        return name;
    }
    // --- Settings Modal Logic ---
    getEffectiveMarkerMetrics(image = this.originalImage, overrides = null) {
        const autoSize = overrides?.autoSizeMarkers ?? this.settings.autoSizeMarkers;
        const baseFontSize = overrides?.fontSize ?? this.settings.fontSize;
        const baseCircleRadius = overrides?.circleRadius ?? this.settings.circleRadius;
        return computeMarkerMetrics({
            baseFontSize,
            baseCircleRadius,
            autoSize: Boolean(autoSize),
            imageWidth: image?.naturalWidth || 0,
            imageHeight: image?.naturalHeight || 0,
        });
    }
    updateAutoSizeHint() {
        if (!this.autoSizeHint) return;
        const autoSize = this.autoSizeMarkersInput
            ? Boolean(this.autoSizeMarkersInput.checked)
            : Boolean(this.settings.autoSizeMarkers);
        const parsedFont = parseInt(this.fontSizeInput.value, 10);
        const parsedRadius = parseInt(this.circleRadiusInput.value, 10);
        const baseFontSize = Number.isInteger(parsedFont) && parsedFont > 0 ? parsedFont : this.settings.fontSize;
        const baseCircleRadius = Number.isInteger(parsedRadius) && parsedRadius > 0 ? parsedRadius : this.settings.circleRadius;
        if (!autoSize) {
            this.autoSizeHint.textContent = `Fixed pixel size (${baseCircleRadius} px radius · ${baseFontSize} px font) on all images.`;
            return;
        }
        if (this.originalImage && this.originalImage.naturalWidth > 0 && this.originalImage.naturalHeight > 0) {
            const { fontSize, circleRadius } = this.getEffectiveMarkerMetrics(this.originalImage, {
                autoSizeMarkers: true,
                fontSize: baseFontSize,
                circleRadius: baseCircleRadius,
            });
            this.autoSizeHint.textContent = `Current image (${this.originalImage.naturalWidth} × ${this.originalImage.naturalHeight}): Radius ${circleRadius} px · Font ${fontSize} px`;
            return;
        }
        this.autoSizeHint.textContent = 'Scales proportionally to each image\'s shorter side (base 1000 px).';
    }
    openSettingsModal() {
        if (this.autoSizeMarkersInput) {
            this.autoSizeMarkersInput.checked = Boolean(this.settings.autoSizeMarkers);
        }
        this.fontSizeInput.value = this.settings.fontSize.toString();
        this.circleRadiusInput.value = this.settings.circleRadius.toString();
        this.fontColorInput.value = this.settings.fontColor;
        this.circleFillColorAInput.value = this.settings.circleFillColorA;
        this.circleFillColorBInput.value = this.settings.circleFillColorB;
        this.circleOutlineColorInput.value = this.settings.circleOutlineColor;
        this.fontFamilyInput.value = this.settings.fontFamily;
        if (this.saveFormatSelect) this.saveFormatSelect.value = this.settings.saveFormat;
        if (this.webpQualityInput) this.webpQualityInput.value = this.settings.webpQuality.toString();
        this.updateAutoSizeHint();
        this.settingsModal.style.display = 'flex';
        this.settingsModal.setAttribute('aria-hidden', 'false');
        this.fontSizeInput.focus();
    }
    closeSettingsModal() {
        this.settingsModal.style.display = 'none';
        this.settingsModal.setAttribute('aria-hidden', 'true');
    }
    applyAndSaveSettings() {
        const newFontSize = parseInt(this.fontSizeInput.value);
        const newRadius = parseInt(this.circleRadiusInput.value);
        if (isNaN(newFontSize) || newFontSize <= 0 || isNaN(newRadius) || newRadius <= 0) {
            this.showStatus("Font size and radius must be positive numbers.", true);
            this.fontSizeInput.value = this.settings.fontSize.toString();
            this.circleRadiusInput.value = this.settings.circleRadius.toString();
            return;
        }
        const newWebpQuality = parseWebpQuality(this.webpQualityInput ? this.webpQualityInput.value : this.settings.webpQuality);
        if (newWebpQuality === null) {
            this.showStatus("WebP quality must be an integer between 1 and 100.", true);
            if (this.webpQualityInput) this.webpQualityInput.value = this.settings.webpQuality.toString();
            return;
        }
        this.settings.autoSizeMarkers = this.autoSizeMarkersInput
            ? Boolean(this.autoSizeMarkersInput.checked)
            : Boolean(this.settings.autoSizeMarkers);
        this.settings.fontSize = newFontSize;
        this.settings.circleRadius = newRadius;
        this.settings.fontColor = this.fontColorInput.value;
        this.settings.circleFillColorA = this.circleFillColorAInput.value;
        this.settings.circleFillColorB = this.circleFillColorBInput.value;
        this.settings.circleOutlineColor = this.circleOutlineColorInput.value;
        this.settings.fontFamily = this.fontFamilyInput.value.trim() || "Arial";
        const selectedFormat = this.saveFormatSelect?.value;
        this.settings.saveFormat = ['auto', 'webp', 'png', 'jpeg'].includes(selectedFormat) ? selectedFormat : 'auto';
        this.settings.webpQuality = newWebpQuality;
        if (this.originalImage && this.history.length > 0) {
            const { fontSize, circleRadius } = this.getEffectiveMarkerMetrics();
            this.saveStateForUndo();
            this.redoStack = [];
            this.history.forEach(marker => {
                marker.fontSize = fontSize;
                marker.fontFamily = this.settings.fontFamily;
                marker.font = formatCanvasFont(fontSize, this.settings.fontFamily);
                marker.fontColor = this.settings.fontColor;
                marker.circleRadius = circleRadius;
                marker.outlineColor = this.settings.circleOutlineColor;
                marker.fillColor = marker.mode === 'A' ? this.settings.circleFillColorA : this.settings.circleFillColorB;
            });
            this.redrawCanvas();
            this.updateButtonStates();
            this.syncMarkerSidebar();
            this.showStatus("Settings applied and image updated.", false);
        }
        else {
            this.showStatus("Settings saved.", false);
        }
        if (this.originalImage) {
            this.invalidateDragExportCache(true);
        }
        try {
            localStorage.setItem('imageEditorSettings', JSON.stringify(this.settings));
        }
        catch (err) {
            console.warn('Could not persist settings to localStorage:', err);
        }
        this.closeSettingsModal();
    }
    loadSettings() {
        let savedSettings = null;
        try {
            savedSettings = localStorage.getItem('imageEditorSettings');
        }
        catch (err) {
            console.warn('Could not read settings from localStorage:', err);
        }
        if (savedSettings) {
            try {
                const parsed = JSON.parse(savedSettings);
                if (parsed && typeof parsed === 'object') {
                    this.settings = { ...this.settings, ...parsed };
                    this.settings.autoSizeMarkers = typeof this.settings.autoSizeMarkers === 'boolean'
                        ? this.settings.autoSizeMarkers
                        : true;
                    const parsedFontSize = Number(this.settings.fontSize);
                    this.settings.fontSize = Number.isInteger(parsedFontSize) && parsedFontSize > 0 ? parsedFontSize : 40;
                    const parsedRadius = Number(this.settings.circleRadius);
                    this.settings.circleRadius = Number.isInteger(parsedRadius) && parsedRadius > 0 ? parsedRadius : 30;
                    this.settings.fontFamily = typeof this.settings.fontFamily === 'string' && this.settings.fontFamily.trim()
                        ? this.settings.fontFamily.trim()
                        : 'Arial';
                    if (!['auto', 'webp', 'png', 'jpeg'].includes(this.settings.saveFormat)) {
                        this.settings.saveFormat = 'auto';
                    }
                    this.settings.webpQuality = parseWebpQuality(this.settings.webpQuality) ?? DEFAULT_WEBP_QUALITY;
                }
            }
            catch (e) {
                console.error("Failed to parse saved settings:", e);
                try { localStorage.removeItem('imageEditorSettings'); } catch { }
            }
        }
        if (this.autoSizeMarkersInput) {
            this.autoSizeMarkersInput.checked = Boolean(this.settings.autoSizeMarkers);
        }
        this.fontSizeInput.value = this.settings.fontSize.toString();
        this.circleRadiusInput.value = this.settings.circleRadius.toString();
        this.fontColorInput.value = this.settings.fontColor;
        this.circleFillColorAInput.value = this.settings.circleFillColorA;
        this.circleFillColorBInput.value = this.settings.circleFillColorB;
        this.circleOutlineColorInput.value = this.settings.circleOutlineColor;
        this.fontFamilyInput.value = this.settings.fontFamily;
        if (this.saveFormatSelect) this.saveFormatSelect.value = this.settings.saveFormat;
        if (this.webpQualityInput) this.webpQualityInput.value = this.settings.webpQuality.toString();
    }
    // --- Custom Confirm Modal Logic ---
    openConfirmModal(message, onConfirm) {
        this.onConfirmAction = onConfirm;
        this.confirmModalMessage.textContent = message;
        this.confirmModal.style.display = 'flex';
        this.confirmModal.setAttribute('aria-hidden', 'false');
        this.confirmModalConfirmBtn.focus();
    }
    closeConfirmModal() {
        this.confirmModal.style.display = 'none';
        this.confirmModal.setAttribute('aria-hidden', 'true');
        this.onConfirmAction = null;
    }
    handleConfirmDialogAction() {
        if (this.onConfirmAction) {
            this.onConfirmAction();
        }
        this.closeConfirmModal();
    }
}
const markerAppEl = document.getElementById('markerApp');
const cutterAppEl = document.getElementById('cutterApp');
const markerModeToggleBtn = document.getElementById('markerModeToggleBtn');

let activeMode = 'marker';
let cutterApp = null;
let cutterMountPromise = null;

async function ensureCutterMounted() {
    if (cutterApp) return cutterApp;
    if (!cutterMountPromise) {
        cutterMountPromise = (async () => {
            const { mountCutterApp } = await import('./src/cutter/cutter-app.js');
            cutterApp = mountCutterApp({
                rootEl: cutterAppEl,
                isActive: () => activeMode === 'cutter',
                onSwitchMode: switchAppMode,
                onSendImagesToMarker: handleReceiveFromCutter,
                importPdf: async (file) => {
                    const { importPdf } = await import('./pdf-import.js');
                    return importPdf(file);
                },
            });
            return cutterApp;
        })();
    }
    return cutterMountPromise;
}

async function switchAppMode(nextMode) {
    if (nextMode !== 'marker' && nextMode !== 'cutter') return;
    if (nextMode === activeMode) return;
    if (nextMode === 'cutter') {
        await ensureCutterMounted();
    }
    if (activeMode === 'marker') {
        editor.onDeactivated();
    } else {
        cutterApp?.onDeactivated();
    }
    activeMode = nextMode;
    markerAppEl?.classList.toggle('app-view-hidden', nextMode !== 'marker');
    cutterAppEl?.classList.toggle('app-view-hidden', nextMode !== 'cutter');
    if (nextMode === 'marker') {
        editor.onActivated();
    } else {
        cutterApp?.onActivated();
    }
}

async function handleReceiveFromCutter(items, { switchToMarker = false } = {}) {
    if (!Array.isArray(items) || items.length === 0) return;
    if (switchToMarker) {
        await switchAppMode('marker');
        editor.appendExternalImages(items, { switchToFirst: true });
        editor.showStatus(`Received ${items.length} panel(s) from Panel Cutter.`, false, 3500);
    } else {
        editor.appendExternalImages(items, { switchToFirst: false });
    }
}

async function handleSendFromMarkerToCutter(items) {
    if (!Array.isArray(items) || items.length === 0) return;
    await switchAppMode('cutter');
    cutterApp?.addPagesFromExternalImages(items);
}

const editor = new ImageEditor({
    isActive: () => activeMode === 'marker',
    onSwitchMode: switchAppMode,
    onSendToCutter: handleSendFromMarkerToCutter,
});

markerModeToggleBtn?.addEventListener('click', () => switchAppMode('cutter'));
