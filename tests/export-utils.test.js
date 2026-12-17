import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_WEBP_QUALITY,
    DEFAULT_JPEG_QUALITY,
    getTargetExportLimits,
    resolveSaveFormat,
    parseWebpQuality,
    canPassthroughOriginal,
    encodeCanvasLossy,
    encodeCanvasLossyAsync,
    copyCanvasAsPng,
    formatFileSize,
    estimateDataUrlBytes,
    buildExportFilename,
    dataUrlToBlob,
    escapeHtmlAttr,
    buildDragOutData,
    populateDragDataTransfer,
    inferImageMimeType,
    formatCanvasFont,
    computeMarkerMetrics,
} from '../export-utils.js';

test('getTargetExportLimits returns 1920 for normal images and 3840 for combined images', () => {
    assert.deepEqual(getTargetExportLimits({ isCombined: false }), {
        targetWidthLandscape: 1920,
        targetHeightPortrait: 1920,
    });
    assert.deepEqual(getTargetExportLimits({ isCombined: true }), {
        targetWidthLandscape: 3840,
        targetHeightPortrait: 3840,
    });
});

test('resolveSaveFormat respects auto, webp, png, and jpeg settings', () => {
    assert.equal(resolveSaveFormat('auto', 'image/png').mimeType, 'image/png');
    assert.equal(resolveSaveFormat('auto', 'image/jpeg').mimeType, 'image/jpeg');
    assert.equal(resolveSaveFormat('auto', 'image/jpeg').extension, '.jpg');
    assert.equal(resolveSaveFormat('auto', 'image/jpeg').opaque, true);
    assert.equal(resolveSaveFormat('auto', 'image/webp').mimeType, 'image/webp');
    assert.equal(resolveSaveFormat('auto', 'image/webp').extension, '.webp');
    assert.equal(resolveSaveFormat('auto', 'image/webp').opaque, false);

    assert.deepEqual(resolveSaveFormat('webp', 'image/jpeg'), {
        mimeType: 'image/webp',
        extension: '.webp',
        label: 'WebP',
        opaque: false,
    });
    assert.equal(resolveSaveFormat('png', 'image/jpeg').extension, '.png');
    assert.equal(resolveSaveFormat('jpeg', 'image/png').extension, '.jpg');
});

test('parseWebpQuality accepts integers 1..100 and rejects invalid input', () => {
    assert.equal(parseWebpQuality('90'), 90);
    assert.equal(parseWebpQuality(1), 1);
    assert.equal(parseWebpQuality(100), 100);
    for (const bad of ['0', '101', '-5', '80.5', 'abc', '', null, undefined, NaN]) {
        assert.equal(parseWebpQuality(bad), null, String(bad));
    }
});

class FakeClipboardItem {
    constructor(items) {
        this.items = items;
        this.types = Object.keys(items);
    }
}

test('copyCanvasAsPng writes image/png and returns byte size', async () => {
    const written = [];
    const res = await copyCanvasAsPng({}, {
        clipboard: { write: async items => written.push(...items) },
        ClipboardItemCtor: FakeClipboardItem,
        toBlob: async (_canvas, mimeType) =>
            mimeType === 'image/png' ? { type: 'image/png', size: 4096 } : null,
    });
    assert.deepEqual(res, { format: 'png', size: 4096 });
    assert.deepEqual(written[0].types, ['image/png']);
});

test('copyCanvasAsPng throws on unavailable clipboard or null blob', async () => {
    await assert.rejects(
        () => copyCanvasAsPng({}, { clipboard: null, ClipboardItemCtor: FakeClipboardItem }),
        /Clipboard API/
    );
    await assert.rejects(
        () =>
            copyCanvasAsPng({}, {
                clipboard: { write: async () => {} },
                ClipboardItemCtor: FakeClipboardItem,
                toBlob: async () => null,
            }),
        /Failed to create image blob/
    );
});

test('copyCanvasAsPng rethrows NotAllowedError without masking permission error', async () => {
    const permErr = Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' });
    await assert.rejects(
        () =>
            copyCanvasAsPng({}, {
                clipboard: { write: async () => { throw permErr; } },
                ClipboardItemCtor: FakeClipboardItem,
                toBlob: async () => ({ type: 'image/png', size: 1234 }),
            }),
        err => err === permErr
    );
});

test('formatFileSize formats KB and MB cleanly', () => {
    assert.equal(formatFileSize(0), '0 KB');
    assert.equal(formatFileSize(-10), '0 KB');
    assert.equal(formatFileSize(NaN), '0 KB');
    assert.equal(formatFileSize(100), '1 KB');
    assert.equal(formatFileSize(280 * 1024), '280 KB');
    assert.equal(formatFileSize(1.5 * 1024 * 1024), '1.5 MB');
    assert.equal(formatFileSize(2 * 1024 * 1024), '2 MB');
});

test('estimateDataUrlBytes decodes base64 byte length accurately', () => {
    assert.equal(estimateDataUrlBytes('data:image/png;base64,AA=='), 1);
    assert.equal(estimateDataUrlBytes('data:image/png;base64,AAA='), 2);
    assert.equal(estimateDataUrlBytes('data:image/png;base64,AAAA'), 3);
    assert.equal(estimateDataUrlBytes('data:image/png;base64,'), 0);
    assert.equal(estimateDataUrlBytes('invalid'), 0);
    assert.equal(estimateDataUrlBytes(null), 0);
});

test('buildExportFilename appends _numbered and extension cleanly', () => {
    assert.equal(buildExportFilename('photo.jpg', '.webp'), 'photo_numbered.webp');
    assert.equal(buildExportFilename('Combined_2x1_1.png', '.png'), 'Combined_2x1_1_numbered.png');
    assert.equal(buildExportFilename('noext', '.png'), 'noext_numbered.png');
    assert.equal(buildExportFilename('', '.jpg'), 'image_numbered.jpg');
});

test('dataUrlToBlob decodes valid base64 data URL and rejects invalid input', async () => {
    const blob = dataUrlToBlob('data:image/webp;base64,UklGRg==');
    assert.equal(blob.type, 'image/webp');
    assert.equal(blob.size, 4);
    assert.equal(await blob.text(), 'RIFF');
    assert.throws(() => dataUrlToBlob('not-valid'), /Invalid base64/);
});

test('escapeHtmlAttr, buildDragOutData, and populateDragDataTransfer build clean drag payloads without text/plain', () => {
    assert.equal(escapeHtmlAttr('a"b<c>&d'), 'a&quot;b&lt;c&gt;&amp;d');

    const dragData = buildDragOutData({
        dataURL: 'data:image/webp;base64,UklGRg==',
        mimeType: 'image/webp',
        filename: 'pic"1.webp',
        blobUrl: 'blob:http://127.0.0.1/abc',
    });
    assert.equal(dragData.downloadUrl, 'image/webp:pic"1.webp:blob:http://127.0.0.1/abc');
    assert.equal(dragData.html, '<img src="data:image/webp;base64,UklGRg==" alt="pic&quot;1.webp">');
    assert.equal(dragData.uriList, 'data:image/webp;base64,UklGRg==');

    const store = new Map();
    const fakeDt = {
        setData(type, value) {
            store.set(type, value);
        },
    };
    populateDragDataTransfer(fakeDt, dragData);
    assert.equal(store.get('DownloadURL'), dragData.downloadUrl);
    assert.equal(store.get('text/html'), dragData.html);
    assert.equal(store.get('text/uri-list'), dragData.uriList);
    assert.equal(store.has('text/plain'), false);
});

test('canPassthroughOriginal passes only unmodified images within limits and matching format', () => {
    const base = {
        hasMarkers: false,
        originalMimeType: 'image/webp',
        targetMimeType: 'image/webp',
        naturalWidth: 1200,
        naturalHeight: 800,
        targetWidthLandscape: 1920,
        targetHeightPortrait: 1920,
        originalDataUrl: 'data:image/webp;base64,UklGRg==',
    };
    assert.equal(canPassthroughOriginal(base), true);
    assert.equal(canPassthroughOriginal({ ...base, hasMarkers: true }), false);
    assert.equal(canPassthroughOriginal({ ...base, targetMimeType: 'image/png' }), false);
    assert.equal(canPassthroughOriginal({ ...base, naturalWidth: 2400 }), false);
    assert.equal(canPassthroughOriginal({ ...base, naturalWidth: 800, naturalHeight: 2000 }), false);
    assert.equal(canPassthroughOriginal({ ...base, originalDataUrl: null }), false);
    assert.equal(canPassthroughOriginal({ ...base, originalDataUrl: 'data:image/png;base64,AA==' }), false);
});

test('encodeCanvasLossy skips search when under cap, binary-searches when inflated, and respects quality 1.0 & minQuality', () => {
    assert.equal(DEFAULT_WEBP_QUALITY, 80);
    assert.equal(DEFAULT_JPEG_QUALITY, 0.82);

    const makeFakeCanvas = (sizeForQuality, mime = 'image/webp') => {
        const calls = [];
        return {
            calls,
            toDataURL(m, q) {
                calls.push({ m, q });
                const bytes = sizeForQuality(q);
                const payload = 'A'.repeat(Math.ceil(bytes / 3) * 4);
                return `data:${m};base64,${payload}`;
            },
        };
    };

    // Under cap (1.25x): single encode, no adaptation
    const underCanvas = makeFakeCanvas(() => 100 * 1024);
    const underRes = encodeCanvasLossy(underCanvas, 'image/webp', 0.9, { originalBytes: 100 * 1024 });
    assert.equal(underRes.supported, true);
    assert.equal(underRes.adapted, false);
    assert.equal(underRes.quality, 0.9);
    assert.equal(underCanvas.calls.length, 1);

    // Inflated at 0.9 (400KB vs 100KB original): adapts down toward target <= 125KB
    const inflatedCanvas = makeFakeCanvas(q => Math.round((q <= 0.7 ? 110 : q <= 0.8 ? 180 : 400) * 1024));
    const adaptedRes = encodeCanvasLossy(inflatedCanvas, 'image/webp', 0.9, { originalBytes: 100 * 1024 });
    assert.equal(adaptedRes.supported, true);
    assert.equal(adaptedRes.adapted, true);
    assert.ok(adaptedRes.quality <= 0.7 && adaptedRes.quality >= 0.5);
    assert.ok(estimateDataUrlBytes(adaptedRes.dataURL) <= 125 * 1024);

    // Quality 1.0 stays lossless/max without adaptation
    const maxCanvas = makeFakeCanvas(() => 500 * 1024);
    const maxRes = encodeCanvasLossy(maxCanvas, 'image/webp', 1.0, { originalBytes: 100 * 1024 });
    assert.equal(maxRes.adapted, false);
    assert.equal(maxRes.quality, 1.0);
    assert.equal(maxCanvas.calls.length, 1);

    // Still larger than cap at minQuality: falls back to minQuality (0.5) since it's smaller than initial
    const floorCanvas = makeFakeCanvas(q => Math.round(q * 400 * 1024));
    const floorRes = encodeCanvasLossy(floorCanvas, 'image/webp', 0.9, { originalBytes: 100 * 1024 });
    assert.equal(floorRes.adapted, true);
    assert.equal(floorRes.quality, 0.5);

    // Unsupported WebP falls back gracefully with supported: false
    const unsupportedCanvas = { toDataURL: () => 'data:image/png;base64,AAAA' };
    const unsupportedRes = encodeCanvasLossy(unsupportedCanvas, 'image/webp', 0.8, { originalBytes: 100 * 1024 });
    assert.equal(unsupportedRes.supported, false);
});

test('inferImageMimeType uses file.type when present and falls back to filename extension', () => {
    assert.equal(inferImageMimeType({ type: 'image/webp', name: 'x.bin' }), 'image/webp');
    assert.equal(inferImageMimeType({ type: '', name: 'photo.webp' }), 'image/webp');
    assert.equal(inferImageMimeType({ type: '', name: 'PHOTO.JPG' }), 'image/jpeg');
    assert.equal(inferImageMimeType({ type: 'application/octet-stream', name: 'scan.png' }), 'image/png');
    assert.equal(inferImageMimeType({ type: '', name: 'readme.txt' }), '');
    assert.equal(inferImageMimeType(null), '');
});

test('formatCanvasFont preserves multi-word font families and comma-separated lists', () => {
    assert.equal(formatCanvasFont(40, 'Arial'), '40px Arial');
    assert.equal(formatCanvasFont(24, 'Times New Roman'), '24px "Times New Roman"');
    assert.equal(formatCanvasFont(18, 'Segoe UI, Noto Sans Thai, sans-serif'), '18px "Segoe UI", "Noto Sans Thai", sans-serif');
    assert.equal(formatCanvasFont(16, '"Courier New"'), '16px "Courier New"');
    assert.equal(formatCanvasFont(0, '   '), '1px Arial');
});

test('encodeCanvasLossy uses initialQualityHint to skip full-quality pass when hint fits cap', () => {
    const calls = [];
    const canvas = {
        toDataURL(m, q) {
            calls.push(q);
            const bytes = q <= 0.68 ? 105 * 1024 : 300 * 1024;
            return `data:${m};base64,${'A'.repeat(Math.ceil(bytes / 3) * 4)}`;
        },
    };
    const fastRes = encodeCanvasLossy(canvas, 'image/webp', 0.9, {
        originalBytes: 100 * 1024,
        initialQualityHint: 0.68,
    });
    assert.equal(fastRes.supported, true);
    assert.equal(fastRes.adapted, true);
    assert.equal(fastRes.quality, 0.68);
    assert.deepEqual(calls, [0.68]);

    // If hint exceeds cap, searches only [minQuality, hint]
    const calls2 = [];
    const canvas2 = {
        toDataURL(m, q) {
            calls2.push(q);
            const bytes = q <= 0.58 ? 110 * 1024 : 250 * 1024;
            return `data:${m};base64,${'A'.repeat(Math.ceil(bytes / 3) * 4)}`;
        },
    };
    const narrowedRes = encodeCanvasLossy(canvas2, 'image/webp', 0.9, {
        originalBytes: 100 * 1024,
        initialQualityHint: 0.68,
    });
    assert.equal(narrowedRes.adapted, true);
    assert.ok(narrowedRes.quality <= 0.58 && narrowedRes.quality >= 0.5);
    assert.ok(calls2.every(q => q <= 0.68));
});

test('encodeCanvasLossyAsync adapts quality, honors hints, supports cancellation, and detects unsupported MIME', async () => {
    const makeAsyncToBlob = sizeFn => {
        const calls = [];
        return {
            calls,
            toBlob: async (_canvas, mimeType, q) => {
                calls.push(q);
                return { type: mimeType, size: sizeFn(q) };
            },
        };
    };

    // Under cap
    const under = makeAsyncToBlob(() => 95 * 1024);
    const underRes = await encodeCanvasLossyAsync({}, 'image/webp', 0.9, {
        originalBytes: 100 * 1024,
        toBlob: under.toBlob,
    });
    assert.equal(underRes.supported, true);
    assert.equal(underRes.adapted, false);
    assert.equal(underRes.cancelled, false);
    assert.equal(underRes.quality, 0.9);
    assert.deepEqual(under.calls, [0.9]);

    // Binary search when inflated
    const inflated = makeAsyncToBlob(q => Math.round((q <= 0.65 ? 115 : 350) * 1024));
    const adaptedRes = await encodeCanvasLossyAsync({}, 'image/webp', 0.9, {
        originalBytes: 100 * 1024,
        toBlob: inflated.toBlob,
    });
    assert.equal(adaptedRes.adapted, true);
    assert.ok(adaptedRes.quality <= 0.65 && adaptedRes.quality >= 0.5);

    // Hint fast path
    const hint = makeAsyncToBlob(() => 105 * 1024);
    const hintRes = await encodeCanvasLossyAsync({}, 'image/webp', 0.9, {
        originalBytes: 100 * 1024,
        initialQualityHint: 0.65,
        toBlob: hint.toBlob,
    });
    assert.equal(hintRes.adapted, true);
    assert.equal(hintRes.quality, 0.65);
    assert.deepEqual(hint.calls, [0.65]);

    // Cancellation stops before encoding
    let cancelledFlag = false;
    const cancelRes = await encodeCanvasLossyAsync({}, 'image/webp', 0.9, {
        originalBytes: 100 * 1024,
        toBlob: async () => {
            cancelledFlag = true;
            return { type: 'image/webp', size: 300 * 1024 };
        },
        shouldCancel: () => cancelledFlag,
    });
    assert.equal(cancelRes.cancelled, true);
    assert.equal(cancelRes.blob, null);

    // Unsupported MIME type fallback check
    const unsupportedRes = await encodeCanvasLossyAsync({}, 'image/webp', 0.8, {
        originalBytes: 100 * 1024,
        toBlob: async () => ({ type: 'image/png', size: 200 * 1024 }),
    });
    assert.equal(unsupportedRes.supported, false);
    assert.equal(unsupportedRes.cancelled, false);
});

test('computeMarkerMetrics scales proportionally by shorter image side when autoSize is enabled', () => {
    // Fixed mode returns base dimensions unchanged
    assert.deepEqual(
        computeMarkerMetrics({ baseFontSize: 40, baseCircleRadius: 30, autoSize: false, imageWidth: 400, imageHeight: 300 }),
        { fontSize: 40, circleRadius: 30, scale: 1 }
    );

    // 1000px reference image keeps exact base values
    assert.deepEqual(
        computeMarkerMetrics({ baseFontSize: 40, baseCircleRadius: 30, autoSize: true, imageWidth: 1600, imageHeight: 1000 }),
        { fontSize: 40, circleRadius: 30, scale: 1 }
    );

    // Small image (400x300 -> shortSide 300 -> scale 0.3)
    assert.deepEqual(
        computeMarkerMetrics({ baseFontSize: 40, baseCircleRadius: 30, autoSize: true, imageWidth: 400, imageHeight: 300 }),
        { fontSize: 12, circleRadius: 9, scale: 0.3 }
    );

    // Very tiny image clamps at readable floor (min radius 8, min font 10)
    assert.deepEqual(
        computeMarkerMetrics({ baseFontSize: 40, baseCircleRadius: 30, autoSize: true, imageWidth: 120, imageHeight: 80 }),
        { fontSize: 10, circleRadius: 8, scale: 0.08 }
    );

    // Very tiny user-chosen base respects user base instead of inflating above it
    assert.deepEqual(
        computeMarkerMetrics({ baseFontSize: 6, baseCircleRadius: 5, autoSize: true, imageWidth: 100, imageHeight: 100 }),
        { fontSize: 6, circleRadius: 5, scale: 0.1 }
    );

    // Large image (3000x4000 -> shortSide 3000 -> scale 3)
    assert.deepEqual(
        computeMarkerMetrics({ baseFontSize: 40, baseCircleRadius: 30, autoSize: true, imageWidth: 3000, imageHeight: 4000 }),
        { fontSize: 120, circleRadius: 90, scale: 3 }
    );

    // Long narrow screenshot (600x5000 -> uses shortSide 600 -> scale 0.6)
    assert.deepEqual(
        computeMarkerMetrics({ baseFontSize: 40, baseCircleRadius: 30, autoSize: true, imageWidth: 600, imageHeight: 5000 }),
        { fontSize: 24, circleRadius: 18, scale: 0.6 }
    );
});
