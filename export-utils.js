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
 * Attempts to copy a canvas to the clipboard as WebP using a 3-tier browser-safe
 * capability check, falling back to PNG when OS/browser clipboard rejects WebP.
 * Never swallows NotAllowedError / SecurityError permission denials.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {{
 *   quality?: number,
 *   clipboard?: { write: Function },
 *   ClipboardItemCtor?: any,
 *   toBlob?: Function
 * }} [options]
 * @returns {Promise<{format: 'webp'|'web-webp+png'|'png-fallback', size: number, pngSize?: number, webpEncoded?: boolean}>}
 */
export async function copyCanvasWithWebpFallback(
    canvas,
    {
        quality = 0.9,
        clipboard = globalThis.navigator?.clipboard,
        ClipboardItemCtor = globalThis.ClipboardItem,
        toBlob = canvasToBlob,
    } = {}
) {
    if (!clipboard || typeof clipboard.write !== 'function' || typeof ClipboardItemCtor !== 'function') {
        throw new Error('Clipboard API for writing images not supported by your browser.');
    }

    const supports = mime =>
        typeof ClipboardItemCtor.supports === 'function' && ClipboardItemCtor.supports(mime);
    const isPermissionError = err =>
        err?.name === 'NotAllowedError' || err?.name === 'SecurityError';

    const webpBlob = await toBlob(canvas, 'image/webp', quality);
    const hasWebp = Boolean(webpBlob && webpBlob.type === 'image/webp');

    // Tier 1: Native 'image/webp' clipboard support
    if (hasWebp && supports('image/webp')) {
        try {
            await clipboard.write([new ClipboardItemCtor({ 'image/webp': webpBlob })]);
            return { format: 'webp', size: webpBlob.size };
        } catch (err) {
            if (isPermissionError(err)) throw err;
        }
    }

    // Tier 2: Chromium custom web format 'web image/webp' paired with PNG fallback
    let pngBlob = null;
    if (hasWebp && supports('web image/webp')) {
        pngBlob = await toBlob(canvas, 'image/png');
        if (pngBlob) {
            try {
                await clipboard.write([
                    new ClipboardItemCtor({
                        'web image/webp': webpBlob,
                        'image/png': pngBlob,
                    }),
                ]);
                return { format: 'web-webp+png', size: webpBlob.size, pngSize: pngBlob.size };
            } catch (err) {
                if (isPermissionError(err)) throw err;
            }
        }
    }

    // Tier 3: Standard 'image/png' fallback
    pngBlob = pngBlob || (await toBlob(canvas, 'image/png'));
    if (!pngBlob) {
        throw new Error('Failed to create image blob for copying.');
    }
    await clipboard.write([new ClipboardItemCtor({ 'image/png': pngBlob })]);
    return { format: 'png-fallback', size: pngBlob.size, webpEncoded: hasWebp };
}
