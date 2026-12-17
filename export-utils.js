/**
 * Pure & injectable helpers for export limits, format resolution, WebP encoding,
 * and clipboard fallback handling.
 */

export const DEFAULT_EXPORT_LIMITS = {
    landscape: 1920,
    portrait: 1920,
    combined: 3840,
};

export const DEFAULT_WEBP_QUALITY = 80;
export const DEFAULT_JPEG_QUALITY = 0.82;

/**
 * Returns the maximum export dimensions for an image entry.
 * Combined images get a higher 3840px cap; standard images keep 1920px.
 * @param {{isCombined?: boolean}|null|undefined} imageEntry
 * @param {{landscape: number, portrait: number, combined: number}} [limits]
 * @returns {{targetWidthLandscape: number, targetHeightPortrait: number}}
 */
export function getTargetExportLimits(imageEntry, limits = DEFAULT_EXPORT_LIMITS) {
    if (imageEntry?.isCombined) {
        return {
            targetWidthLandscape: limits.combined,
            targetHeightPortrait: limits.combined,
        };
    }
    return {
        targetWidthLandscape: limits.landscape,
        targetHeightPortrait: limits.portrait,
    };
}

/**
 * Resolves the target save format metadata from user setting and source MIME type.
 * @param {string} saveFormatSetting
 * @param {string|undefined} originalMimeType
 * @returns {{mimeType: string, extension: string, label: string, opaque: boolean}}
 */
export function resolveSaveFormat(saveFormatSetting, originalMimeType) {
    switch (saveFormatSetting) {
        case 'webp':
            return { mimeType: 'image/webp', extension: '.webp', label: 'WebP', opaque: false };
        case 'png':
            return { mimeType: 'image/png', extension: '.png', label: 'PNG', opaque: false };
        case 'jpeg':
            return { mimeType: 'image/jpeg', extension: '.jpg', label: 'JPEG', opaque: true };
        case 'auto':
        default:
            if (originalMimeType === 'image/jpeg') {
                return { mimeType: 'image/jpeg', extension: '.jpg', label: 'JPEG', opaque: true };
            }
            if (originalMimeType === 'image/webp') {
                return { mimeType: 'image/webp', extension: '.webp', label: 'WebP', opaque: false };
            }
            return { mimeType: 'image/png', extension: '.png', label: 'PNG', opaque: false };
    }
}

/**
 * Determines whether the original image bytes can be exported directly without
 * re-encoding through a canvas (no markers, matching format, and within limits).
 * @param {{
 *   hasMarkers: boolean,
 *   originalMimeType?: string,
 *   targetMimeType: string,
 *   naturalWidth: number,
 *   naturalHeight: number,
 *   targetWidthLandscape: number,
 *   targetHeightPortrait: number,
 *   originalDataUrl?: string | null,
 * }} params
 * @returns {boolean}
 */
export function canPassthroughOriginal({
    hasMarkers,
    originalMimeType,
    targetMimeType,
    naturalWidth,
    naturalHeight,
    targetWidthLandscape,
    targetHeightPortrait,
    originalDataUrl,
}) {
    if (hasMarkers) return false;
    if (typeof originalMimeType !== 'string' || originalMimeType !== targetMimeType) return false;
    if (!(naturalWidth > 0 && naturalHeight > 0)) return false;
    const withinLimits = naturalWidth > naturalHeight
        ? naturalWidth <= targetWidthLandscape
        : naturalHeight <= targetHeightPortrait;
    if (!withinLimits) return false;
    return typeof originalDataUrl === 'string' && originalDataUrl.startsWith(`data:${targetMimeType};base64,`);
}

function shouldAttemptAdaptiveLossy(requestedQuality, originalBytes, minQuality, minOriginalBytes) {
    return (
        requestedQuality < 1
        && requestedQuality > minQuality
        && Number.isFinite(originalBytes)
        && originalBytes >= minOriginalBytes
    );
}

function hasValidQualityHint(initialQualityHint, minQuality, requestedQuality) {
    return (
        typeof initialQualityHint === 'number'
        && Number.isFinite(initialQualityHint)
        && initialQualityHint >= minQuality
        && initialQualityHint < requestedQuality
    );
}

/**
 * Encodes a canvas in a lossy format (WebP or JPEG), adaptively stepping quality
 * down via binary search when re-encoding inflates the file well beyond the
 * original source size.
 * @param {{ toDataURL: (mimeType: string, quality?: number) => string }} canvas
 * @param {string} mimeType
 * @param {number} requestedQuality
 * @param {{
 *   originalBytes?: number | null,
 *   maxSizeRatio?: number,
 *   minOriginalBytes?: number,
 *   minQuality?: number,
 *   maxIterations?: number,
 *   initialQualityHint?: number | null,
 * }} [options]
 * @returns {{ dataURL: string, quality: number, supported: boolean, adapted: boolean }}
 */
export function encodeCanvasLossy(
    canvas,
    mimeType,
    requestedQuality,
    {
        originalBytes = null,
        maxSizeRatio = 1.25,
        minOriginalBytes = 10 * 1024,
        minQuality = 0.5,
        maxIterations = 4,
        initialQualityHint = null,
    } = {}
) {
    const canAdapt = shouldAttemptAdaptiveLossy(requestedQuality, originalBytes, minQuality, minOriginalBytes);
    const targetMaxBytes = canAdapt ? Math.round(originalBytes * maxSizeRatio) : 0;
    const useHint = canAdapt && hasValidQualityHint(initialQualityHint, minQuality, requestedQuality);
    const firstQuality = useHint ? initialQualityHint : requestedQuality;

    const initialDataUrl = canvas.toDataURL(mimeType, firstQuality);
    if (!initialDataUrl.startsWith(`data:${mimeType}`)) {
        return { dataURL: initialDataUrl, quality: requestedQuality, supported: false, adapted: false };
    }

    const initialBytes = estimateDataUrlBytes(initialDataUrl);
    if (!canAdapt) {
        return { dataURL: initialDataUrl, quality: requestedQuality, supported: true, adapted: false };
    }
    if (initialBytes <= targetMaxBytes) {
        return { dataURL: initialDataUrl, quality: firstQuality, supported: true, adapted: useHint };
    }

    let lo = minQuality;
    let hi = firstQuality;
    let bestUnder = null;

    for (let i = 0; i < maxIterations; i++) {
        const mid = Math.round(((lo + hi) / 2) * 100) / 100;
        if (mid <= lo || mid >= hi) break;
        const candidateUrl = canvas.toDataURL(mimeType, mid);
        if (!candidateUrl.startsWith(`data:${mimeType}`)) break;
        const candidateBytes = estimateDataUrlBytes(candidateUrl);
        if (candidateBytes <= targetMaxBytes) {
            bestUnder = { dataURL: candidateUrl, quality: mid, bytes: candidateBytes };
            lo = mid;
        } else {
            hi = mid;
        }
    }

    if (bestUnder) {
        return { dataURL: bestUnder.dataURL, quality: bestUnder.quality, supported: true, adapted: true };
    }

    if (firstQuality > minQuality) {
        const minUrl = canvas.toDataURL(mimeType, minQuality);
        if (minUrl.startsWith(`data:${mimeType}`) && estimateDataUrlBytes(minUrl) < initialBytes) {
            return { dataURL: minUrl, quality: minQuality, supported: true, adapted: true };
        }
    }

    return { dataURL: initialDataUrl, quality: firstQuality, supported: true, adapted: useHint };
}

/**
 * Asynchronous counterpart of `encodeCanvasLossy` backed by `canvas.toBlob`
 * so background/hover drag preparation never blocks the main thread.
 * @param {HTMLCanvasElement} canvas
 * @param {string} mimeType
 * @param {number} requestedQuality
 * @param {{
 *   originalBytes?: number | null,
 *   maxSizeRatio?: number,
 *   minOriginalBytes?: number,
 *   minQuality?: number,
 *   maxIterations?: number,
 *   initialQualityHint?: number | null,
 *   toBlob?: Function,
 *   shouldCancel?: (() => boolean) | null,
 * }} [options]
 * @returns {Promise<{ blob: Blob | null, quality: number, supported: boolean, adapted: boolean, cancelled: boolean }>}
 */
export async function encodeCanvasLossyAsync(
    canvas,
    mimeType,
    requestedQuality,
    {
        originalBytes = null,
        maxSizeRatio = 1.25,
        minOriginalBytes = 10 * 1024,
        minQuality = 0.5,
        maxIterations = 4,
        initialQualityHint = null,
        toBlob = canvasToBlob,
        shouldCancel = null,
    } = {}
) {
    const isCancelled = () => typeof shouldCancel === 'function' && shouldCancel();
    if (isCancelled()) {
        return { blob: null, quality: requestedQuality, supported: true, adapted: false, cancelled: true };
    }

    const canAdapt = shouldAttemptAdaptiveLossy(requestedQuality, originalBytes, minQuality, minOriginalBytes);
    const targetMaxBytes = canAdapt ? Math.round(originalBytes * maxSizeRatio) : 0;
    const useHint = canAdapt && hasValidQualityHint(initialQualityHint, minQuality, requestedQuality);
    const firstQuality = useHint ? initialQualityHint : requestedQuality;

    const initialBlob = await toBlob(canvas, mimeType, firstQuality);
    if (isCancelled()) {
        return { blob: null, quality: requestedQuality, supported: true, adapted: false, cancelled: true };
    }
    if (!initialBlob || initialBlob.type !== mimeType) {
        return { blob: null, quality: requestedQuality, supported: false, adapted: false, cancelled: false };
    }

    const initialBytes = initialBlob.size;
    if (!canAdapt) {
        return { blob: initialBlob, quality: requestedQuality, supported: true, adapted: false, cancelled: false };
    }
    if (initialBytes <= targetMaxBytes) {
        return { blob: initialBlob, quality: firstQuality, supported: true, adapted: useHint, cancelled: false };
    }

    let lo = minQuality;
    let hi = firstQuality;
    let bestUnder = null;

    for (let i = 0; i < maxIterations; i++) {
        if (isCancelled()) {
            return { blob: null, quality: requestedQuality, supported: true, adapted: false, cancelled: true };
        }
        const mid = Math.round(((lo + hi) / 2) * 100) / 100;
        if (mid <= lo || mid >= hi) break;
        const candidateBlob = await toBlob(canvas, mimeType, mid);
        if (isCancelled()) {
            return { blob: null, quality: requestedQuality, supported: true, adapted: false, cancelled: true };
        }
        if (!candidateBlob || candidateBlob.type !== mimeType) break;
        if (candidateBlob.size <= targetMaxBytes) {
            bestUnder = { blob: candidateBlob, quality: mid };
            lo = mid;
        } else {
            hi = mid;
        }
    }

    if (bestUnder) {
        return { blob: bestUnder.blob, quality: bestUnder.quality, supported: true, adapted: true, cancelled: false };
    }

    if (firstQuality > minQuality && !isCancelled()) {
        const minBlob = await toBlob(canvas, mimeType, minQuality);
        if (isCancelled()) {
            return { blob: null, quality: requestedQuality, supported: true, adapted: false, cancelled: true };
        }
        if (minBlob && minBlob.type === mimeType && minBlob.size < initialBytes) {
            return { blob: minBlob, quality: minQuality, supported: true, adapted: true, cancelled: false };
        }
    }

    return { blob: initialBlob, quality: firstQuality, supported: true, adapted: useHint, cancelled: false };
}

/**
 * Validates and parses WebP quality percentage (integer 1..100).
 * @param {unknown} value
 * @returns {number|null}
 */
export function parseWebpQuality(value) {
    if (typeof value === 'string') {
        const trimmed = value.trim();
        if (!/^\d+$/.test(trimmed)) return null;
        value = Number(trimmed);
    }
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 100) {
        return null;
    }
    return value;
}

/**
 * Promisified wrapper around canvas.toBlob.
 * @param {HTMLCanvasElement} canvas
 * @param {string} mimeType
 * @param {number} [quality]
 * @returns {Promise<Blob|null>}
 */
export function canvasToBlob(canvas, mimeType, quality) {
    return new Promise(resolve => {
        canvas.toBlob(resolve, mimeType, quality);
    });
}

/**
 * Converts a Blob into a base64 data URL asynchronously via FileReader.
 * @param {Blob} blob
 * @returns {Promise<string>}
 */
export function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image blob.'));
        reader.readAsDataURL(blob);
    });
}

/**
 * Copies a canvas to the clipboard as standard PNG and returns its byte size.
 * Never swallows NotAllowedError / SecurityError permission denials.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {{
 *   clipboard?: { write: Function },
 *   ClipboardItemCtor?: any,
 *   toBlob?: Function
 * }} [options]
 * @returns {Promise<{format: 'png', size: number}>}
 */
export async function copyCanvasAsPng(
    canvas,
    {
        clipboard = globalThis.navigator?.clipboard,
        ClipboardItemCtor = globalThis.ClipboardItem,
        toBlob = canvasToBlob,
    } = {}
) {
    if (!clipboard || typeof clipboard.write !== 'function' || typeof ClipboardItemCtor !== 'function') {
        throw new Error('Clipboard API for writing images not supported by your browser.');
    }

    const pngBlob = await toBlob(canvas, 'image/png');
    if (!pngBlob) {
        throw new Error('Failed to create image blob for copying.');
    }
    await clipboard.write([new ClipboardItemCtor({ 'image/png': pngBlob })]);
    return { format: 'png', size: pngBlob.size };
}

/**
 * Formats a byte count into KB or MB for human-readable status messages.
 * @param {number} bytes
 * @returns {string}
 */
export function formatFileSize(bytes) {
    if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
        return '0 KB';
    }
    if (bytes >= 1024 * 1024) {
        return `${(bytes / (1024 * 1024)).toFixed(2).replace(/\.?0+$/, '')} MB`;
    }
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Estimates decoded byte length from a base64 data URL.
 * @param {string} dataURL
 * @returns {number}
 */
export function estimateDataUrlBytes(dataURL) {
    if (typeof dataURL !== 'string') return 0;
    const commaIdx = dataURL.indexOf(',');
    if (commaIdx === -1) return 0;
    const header = dataURL.slice(0, commaIdx);
    const payload = dataURL.slice(commaIdx + 1).trim();
    if (!payload || !/;base64$/i.test(header)) return 0;
    let padding = 0;
    if (payload.endsWith('==')) padding = 2;
    else if (payload.endsWith('=')) padding = 1;
    return Math.max(0, Math.floor((payload.length * 3) / 4) - padding);
}

/**
 * Builds the `_numbered.<ext>` export filename from an original image name.
 * @param {string|undefined} originalName
 * @param {string} fileExtension
 * @returns {string}
 */
export function buildExportFilename(originalName, fileExtension) {
    const currentName = originalName || 'image';
    const dotIdx = currentName.lastIndexOf('.');
    const base = dotIdx > 0 ? currentName.substring(0, dotIdx) : currentName;
    return `${base}_numbered${fileExtension}`;
}

/**
 * Converts a base64 data URL synchronously into a Blob.
 * @param {string} dataURL
 * @returns {Blob}
 */
export function dataUrlToBlob(dataURL) {
    if (typeof dataURL !== 'string') {
        throw new Error('Invalid base64 data URL.');
    }
    const match = /^data:([^;,]+);base64,(.*)$/.exec(dataURL.trim());
    if (!match) {
        throw new Error('Invalid base64 data URL.');
    }
    const mimeType = match[1];
    const binary = atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType });
}

/**
 * Escapes characters unsafe inside double-quoted HTML attributes.
 * @param {string} value
 * @returns {string}
 */
export function escapeHtmlAttr(value) {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

/**
 * Builds drag-out payload strings for DownloadURL (desktop/Explorer) and
 * HTML/URI (cross-tab rich-text editors). Intentionally omits text/plain.
 * @param {{ dataURL: string, mimeType: string, filename: string, blobUrl: string }} artifact
 * @returns {{ downloadUrl: string, html: string, uriList: string }}
 */
export function buildDragOutData({ dataURL, mimeType, filename, blobUrl }) {
    return {
        downloadUrl: `${mimeType}:${filename}:${blobUrl}`,
        html: `<img src="${dataURL}" alt="${escapeHtmlAttr(filename)}">`,
        uriList: dataURL,
    };
}

/**
 * Populates a DataTransfer object with drag-out payloads safely across engines.
 * @param {DataTransfer} dataTransfer
 * @param {{ downloadUrl: string, html: string, uriList: string }} dragData
 */
export function populateDragDataTransfer(dataTransfer, dragData) {
    if (!dataTransfer || typeof dataTransfer.setData !== 'function') return;
    try {
        dataTransfer.setData('DownloadURL', dragData.downloadUrl);
    } catch {
        // Custom DownloadURL type is Chromium-specific; ignore on other engines.
    }
    try {
        dataTransfer.setData('text/html', dragData.html);
    } catch {
        // Ignore if engine restricts text/html during synthetic tests.
    }
    try {
        dataTransfer.setData('text/uri-list', dragData.uriList);
    } catch {
        // Ignore if engine restricts text/uri-list.
    }
}

const EXTENSION_MIME_MAP = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.jfif': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.bmp': 'image/bmp',
    '.svg': 'image/svg+xml',
    '.avif': 'image/avif',
};

/**
 * Infers an image MIME type from `file.type` or falls back to the filename extension
 * when the browser/OS leaves `file.type` empty.
 * @param {{ type?: string, name?: string } | null | undefined} file
 * @returns {string}
 */
export function inferImageMimeType(file) {
    if (typeof file?.type === 'string' && file.type.startsWith('image/')) {
        return file.type;
    }
    const name = typeof file?.name === 'string' ? file.name.trim() : '';
    const dotIdx = name.lastIndexOf('.');
    if (dotIdx === -1) return '';
    const ext = name.slice(dotIdx).toLowerCase();
    return EXTENSION_MIME_MAP[ext] || '';
}

/**
 * Formats a CSS font string for Canvas 2D, safely quoting multi-word font
 * family names (e.g. "Times New Roman", "Segoe UI, sans-serif").
 * @param {number} fontSize
 * @param {string} [fontFamily]
 * @returns {string}
 */
export function formatCanvasFont(fontSize, fontFamily = 'Arial') {
    const safeSize = Math.max(1, Number.isFinite(Number(fontSize)) ? Number(fontSize) : 1);
    const rawFamily = typeof fontFamily === 'string' ? fontFamily.trim() : '';
    const family = rawFamily || 'Arial';
    const formatted = family
        .split(',')
        .map(part => {
            const token = part.trim();
            if (!token) return '';
            if ((token.startsWith('"') && token.endsWith('"')) || (token.startsWith("'") && token.endsWith("'"))) {
                return token;
            }
            if (/\s/.test(token)) {
                return `"${token.replace(/"/g, '\\"')}"`;
            }
            return token;
        })
        .filter(Boolean)
        .join(', ');
    return `${safeSize}px ${formatted || 'Arial'}`;
}

export const DEFAULT_AUTO_SIZE_REFERENCE_PX = 1000;
export const MIN_AUTO_CIRCLE_RADIUS = 8;
export const MIN_AUTO_FONT_SIZE = 10;

/**
 * Computes effective marker circle radius and font size, optionally scaling
 * proportionally to the image's shorter side (`Math.min(width, height)`).
 * @param {{
 *   baseFontSize: number,
 *   baseCircleRadius: number,
 *   autoSize?: boolean,
 *   imageWidth?: number,
 *   imageHeight?: number,
 *   referenceSide?: number,
 * }} params
 * @returns {{ fontSize: number, circleRadius: number, scale: number }}
 */
export function computeMarkerMetrics({
    baseFontSize,
    baseCircleRadius,
    autoSize = false,
    imageWidth = 0,
    imageHeight = 0,
    referenceSide = DEFAULT_AUTO_SIZE_REFERENCE_PX,
}) {
    const safeFont = Math.max(1, Math.round(Number(baseFontSize)) || 40);
    const safeRadius = Math.max(1, Math.round(Number(baseCircleRadius)) || 30);
    if (!autoSize || !(imageWidth > 0 && imageHeight > 0) || !(referenceSide > 0)) {
        return { fontSize: safeFont, circleRadius: safeRadius, scale: 1 };
    }
    const shortSide = Math.min(imageWidth, imageHeight);
    const scale = shortSide / referenceSide;
    const minRadius = Math.min(MIN_AUTO_CIRCLE_RADIUS, safeRadius);
    const minFont = Math.min(MIN_AUTO_FONT_SIZE, safeFont);
    return {
        fontSize: Math.max(minFont, Math.round(safeFont * scale)),
        circleRadius: Math.max(minRadius, Math.round(safeRadius * scale)),
        scale,
    };
}
