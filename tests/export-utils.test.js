import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    getTargetExportLimits,
    resolveSaveFormat,
    parseWebpQuality,
    copyCanvasAsPng,
    formatFileSize,
    estimateDataUrlBytes,
    buildExportFilename,
    dataUrlToBlob,
    escapeHtmlAttr,
    buildDragOutData,
    populateDragDataTransfer,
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
