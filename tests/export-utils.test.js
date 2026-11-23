import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    getTargetExportLimits,
    resolveSaveFormat,
    parseWebpQuality,
    copyCanvasWithWebpFallback,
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

function createFakeClipboardItemCtor(supportedMimes) {
    return class FakeClipboardItem {
        static supports(mime) {
            return supportedMimes.has(mime);
        }
        constructor(items) {
            this.items = items;
            this.types = Object.keys(items);
        }
    };
}

function fakeToBlob(_canvas, mimeType) {
    if (mimeType === 'image/webp') {
        return Promise.resolve({ type: 'image/webp', size: 2048 });
    }
    if (mimeType === 'image/png') {
        return Promise.resolve({ type: 'image/png', size: 4096 });
    }
    return Promise.resolve(null);
}

test('copyCanvasWithWebpFallback Tier 1 writes image/webp when natively supported', async () => {
    const written = [];
    const res = await copyCanvasWithWebpFallback({}, {
        quality: 0.85,
        clipboard: { write: async items => written.push(...items) },
        ClipboardItemCtor: createFakeClipboardItemCtor(new Set(['image/webp', 'image/png'])),
        toBlob: fakeToBlob,
    });
    assert.equal(res.format, 'webp');
    assert.deepEqual(written[0].types, ['image/webp']);
});

test('copyCanvasWithWebpFallback Tier 2 writes web image/webp + image/png when custom web format supported', async () => {
    const written = [];
    const res = await copyCanvasWithWebpFallback({}, {
        quality: 0.85,
        clipboard: { write: async items => written.push(...items) },
        ClipboardItemCtor: createFakeClipboardItemCtor(new Set(['web image/webp', 'image/png'])),
        toBlob: fakeToBlob,
    });
    assert.equal(res.format, 'web-webp+png');
    assert.deepEqual(written[0].types, ['web image/webp', 'image/png']);
});

test('copyCanvasWithWebpFallback Tier 3 falls back to image/png when WebP clipboard unsupported', async () => {
    const written = [];
    const res = await copyCanvasWithWebpFallback({}, {
        quality: 0.85,
        clipboard: { write: async items => written.push(...items) },
        ClipboardItemCtor: createFakeClipboardItemCtor(new Set(['image/png'])),
        toBlob: fakeToBlob,
    });
    assert.equal(res.format, 'png-fallback');
    assert.equal(res.webpEncoded, true);
    assert.deepEqual(written[0].types, ['image/png']);
});

test('copyCanvasWithWebpFallback rethrows NotAllowedError without masking permission error', async () => {
    const permErr = Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' });
    await assert.rejects(
        () =>
            copyCanvasWithWebpFallback({}, {
                clipboard: { write: async () => { throw permErr; } },
                ClipboardItemCtor: createFakeClipboardItemCtor(new Set(['image/webp'])),
                toBlob: fakeToBlob,
            }),
        err => err === permErr
    );
});
