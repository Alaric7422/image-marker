/**
 * Pure & injectable helpers for export limits, format resolution, WebP encoding,
 * and clipboard fallback handling.
 */

export const DEFAULT_EXPORT_LIMITS = {
    landscape: 1920,
    portrait: 1920,
    combined: 3840,
};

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
            return { mimeType: 'image/png', extension: '.png', label: 'PNG', opaque: false };
    }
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
