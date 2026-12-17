import fs from 'node:fs';
import { test, expect } from '@playwright/test';

async function makePngFile(page, name, width, height, color) {
    const base64 = await page.evaluate(({ w, h, c }) => {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = c;
        ctx.fillRect(0, 0, w, h);
        return canvas.toDataURL('image/png').split(',')[1];
    }, { w: width, h: height, c: color });
    return { name, mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') };
}

function readPngDimensions(buffer) {
    // PNG IHDR width/height are 4-byte big-endian unsigned ints at offsets 16 and 20.
    return {
        width: buffer.readUInt32BE(16),
        height: buffer.readUInt32BE(20),
    };
}

test.beforeEach(async ({ page }) => {
    await page.goto('./');
});

test('combines multiple images cleanly, separates dropdown groups, and excludes source markers', async ({ page }) => {
    const img1 = await makePngFile(page, 'img1.png', 400, 200, '#ff0000');
    const img2 = await makePngFile(page, 'img2.png', 300, 600, '#00ff00');
    const img3 = await makePngFile(page, 'img3.png', 500, 300, '#0000ff');

    await page.locator('#loadImageInput').setInputFiles([img1, img2, img3]);
    await expect(page.locator('#filename-display')).toHaveText('img1.png');

    // Place a white Mode A marker at center of img1
    await page.locator('#modeABtn').click();
    const canvasBox = await page.locator('#imageCanvas').boundingBox();
    await page.locator('#imageCanvas').click({
        position: { x: canvasBox.width / 2, y: canvasBox.height / 2 },
    });
    await expect(page.locator('#undoBtn')).toBeEnabled();

    // Open Combine dialog from dropdown
    await page.locator('#imageSelect').selectOption('action:combine_images');
    const dialog = page.locator('#combineImagesDialog');
    await expect(dialog).toBeVisible();

    // Verify defaults: 2x1, gap 10, white #ffffff, live preview output 1510 x 600 px
    await expect(page.locator('#combineColsInput')).toHaveValue('2');
    await expect(page.locator('#combineRowsInput')).toHaveValue('1');
    await expect(page.locator('#combineGapInput')).toHaveValue('10');
    await expect(page.locator('#combineBgColorInput')).toHaveValue('#ffffff');
    await expect(page.locator('#combinePreviewInfo')).toContainText('1510 × 600 px · 2 images');

    // Confirm creation
    await page.locator('#combineConfirmBtn').click();
    await expect(dialog).not.toBeVisible();

    // Verify dropdown optgroups: Images first, Combined Images second
    const optgroups = page.locator('#imageSelect optgroup');
    await expect(optgroups.nth(0)).toHaveAttribute('label', '── Images (3) ──');
    await expect(optgroups.nth(1)).toHaveAttribute('label', '── Combined Images (1) ──');
    await expect(optgroups.nth(1).locator('option')).toHaveText(['🧩 1. Combined_2x1_1.png']);

    await expect(page.locator('#filename-display')).toHaveText('Combined_2x1_1.png');
    await expect(page.locator('#dimensions-display')).toHaveText('1510 x 600 px');

    // Verify source marker on img1 was NOT baked into the combined image:
    // Save combined image and check pixel around center of left half (red img1 region)
    const downloadPromise = page.waitForEvent('download');
    await page.locator('#saveImageBtn').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('Combined_2x1_1_numbered.png');
    const filePath = await download.path();
    const pngDims = readPngDimensions(fs.readFileSync(filePath));
    expect(pngDims).toEqual({ width: 1510, height: 600 });

    const leftCenterColor = await page.evaluate(() => {
        const canvas = document.getElementById('imageCanvas');
        const ctx = canvas.getContext('2d');
        // Sample near left-middle of canvas where scaled img1 occupies ~79% of width
        const x = Math.round(canvas.width * 0.35);
        const y = Math.round(canvas.height * 0.5);
        const [r, g, b] = ctx.getImageData(x, y, 1, 1).data;
        return { r, g, b };
    });
    expect(leftCenterColor.r).toBeGreaterThan(240);
    expect(leftCenterColor.g).toBeLessThan(15);
    expect(leftCenterColor.b).toBeLessThan(15);

    // Navigate with prev/next buttons across combined and normal images
    await page.locator('#prevImageBtn').click();
    await expect(page.locator('#filename-display')).toHaveText('img3.png');
    await page.locator('#nextImageBtn').click();
    await expect(page.locator('#filename-display')).toHaveText('Combined_2x1_1.png');

    // Create a 2x2 grid with gap 0
    await page.locator('#imageSelect').selectOption('action:combine_images');
    await expect(dialog).toBeVisible();
    await dialog.locator('.combine-preset-btn[data-cols="2"][data-rows="2"]').click();
    await page.locator('#combineGapInput').fill('0');
    await page.locator('#combineGapInput').dispatchEvent('input');
    // Slot 4 defaults to Combined_2x1_1 or img1 — set Slot 4 explicitly to img1 (value '0')
    await page.locator('#combineSlotsGrid .combine-slot-select').nth(3).selectOption('0');
    await expect(page.locator('#combinePreviewInfo')).toContainText('4 images');
    await page.locator('#combineConfirmBtn').click();
    await expect(dialog).not.toBeVisible();

    await expect(optgroups.nth(1)).toHaveAttribute('label', '── Combined Images (2) ──');
});

test('preserves higher 3840px export cap for combined images and exports WebP when configured', async ({ page }) => {
    const big1 = await makePngFile(page, 'big1.png', 1400, 800, '#ff4400');
    const big2 = await makePngFile(page, 'big2.png', 1400, 800, '#0088ff');
    await page.locator('#loadImageInput').setInputFiles([big1, big2]);

    await page.locator('#imageSelect').selectOption('action:combine_images');
    await expect(page.locator('#combinePreviewInfo')).toContainText('2810 × 800 px');
    await page.locator('#combineConfirmBtn').click();
    await expect(page.locator('#dimensions-display')).toHaveText('2810 x 800 px');

    // Default Auto format exports combined image at full 2810px width (exceeds normal 1920px cap)
    const pngDownloadPromise = page.waitForEvent('download');
    await page.locator('#saveImageBtn').click();
    const pngDownload = await pngDownloadPromise;
    expect(pngDownload.suggestedFilename()).toBe('Combined_2x1_1_numbered.png');
    const pngBuffer = fs.readFileSync(await pngDownload.path());
    expect(readPngDimensions(pngBuffer)).toEqual({ width: 2810, height: 800 });

    // Switch Settings -> Save Format = WebP (.webp), Quality = 80
    await page.locator('#imageSelect').selectOption('action:settings');
    await expect(page.locator('#settingsModal')).toBeVisible();
    await page.locator('#saveFormatSelect').selectOption('webp');
    await page.locator('#webpQualityInput').fill('80');
    await page.locator('#saveSettingsBtn').click();
    await expect(page.locator('#settingsModal')).not.toBeVisible();

    const webpDownloadPromise = page.waitForEvent('download');
    await page.locator('#saveImageBtn').click();
    const webpDownload = await webpDownloadPromise;
    expect(webpDownload.suggestedFilename()).toBe('Combined_2x1_1_numbered.webp');
    const webpBuffer = fs.readFileSync(await webpDownload.path());
    expect(webpBuffer.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(webpBuffer.subarray(8, 12).toString('ascii')).toBe('WEBP');
});

test('copy button copies plain PNG and reports exact size', async ({ page }) => {
    const img = await makePngFile(page, 'sample.png', 300, 200, '#123456');
    await page.locator('#loadImageInput').setInputFiles([img]);

    await page.evaluate(() => {
        window.__copiedMimeSets = [];
        class MockClipboardItem {
            constructor(items) {
                this.items = items;
                this.types = Object.keys(items);
            }
        }
        window.ClipboardItem = MockClipboardItem;
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: {
                write: async items => {
                    window.__copiedMimeSets.push(items.map(i => i.types));
                },
            },
        });
    });

    await page.locator('#copyImageBtn').click();
    await expect(page.locator('#statusBar')).toContainText('Image copied as PNG (');
    const copiedTypes = await page.evaluate(() => window.__copiedMimeSets);
    expect(copiedTypes).toEqual([[['image/png']]]);
});

test('hold-to-drag prepares WebP drag-out payload in Mode A without placing stray marker', async ({ page }) => {
    const img = await makePngFile(page, 'dragme.png', 300, 200, '#2266aa');
    await page.locator('#loadImageInput').setInputFiles([img]);

    // Configure WebP in Settings
    await page.locator('#imageSelect').selectOption('action:settings');
    await page.locator('#saveFormatSelect').selectOption('webp');
    await page.locator('#webpQualityInput').fill('80');
    await page.locator('#saveSettingsBtn').click();

    await page.locator('#modeABtn').click();
    const box = await page.locator('#imageCanvas').boundingBox();
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    // Quick click places Marker #1
    await page.mouse.click(cx, cy);
    await expect(page.locator('#undoBtn')).toBeEnabled();
    await expect(page.locator('#statusBar')).toContainText('Placed Mode A #1.');

    // Hold still >= 450ms activates drag-out ready state
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.waitForTimeout(480);
    await expect(page.locator('#canvasDropArea')).toHaveClass(/drag-out-ready/);
    await expect(page.locator('#statusBar')).toContainText('Ready to drag out dragme_numbered.webp');

    // Dispatch dragstart while drag-out-ready and verify DataTransfer entries
    const dragPayload = await page.evaluate(() => {
        const canvas = document.getElementById('imageCanvas');
        const store = {};
        const dt = new DataTransfer();
        const origSetData = dt.setData.bind(dt);
        dt.setData = (k, v) => {
            store[k] = v;
            try { origSetData(k, v); } catch { }
        };
        const evt = new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt });
        canvas.dispatchEvent(evt);
        const endEvt = new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt });
        canvas.dispatchEvent(endEvt);
        return store;
    });

    await page.mouse.up();
    await expect(page.locator('#canvasDropArea')).not.toHaveClass(/drag-out-ready/);
    // Marker count stayed 1 (hold did not place marker #2)
    await expect(page.locator('#statusBar')).not.toContainText('Placed Mode A #2');

    expect(dragPayload['DownloadURL']).toMatch(/^image\/webp:dragme_numbered\.webp:blob:/);
    expect(dragPayload['text/html']).toMatch(/^<img src="data:image\/webp;base64,/);
    expect(dragPayload['text/uri-list']).toMatch(/^data:image\/webp;base64,/);
    expect(dragPayload['text/plain']).toBeUndefined();
});

test('bottom-left and bottom-right corner handles drag immediately with zero hold delay', async ({ page }) => {
    await expect(page.locator('#dragOutLeftHandle')).toBeHidden();
    await expect(page.locator('#dragOutRightHandle')).toBeHidden();

    const img = await makePngFile(page, 'corners.png', 300, 200, '#3377bb');
    await page.locator('#loadImageInput').setInputFiles([img]);

    await expect(page.locator('#dragOutLeftHandle')).toBeVisible();
    await expect(page.locator('#dragOutRightHandle')).toBeVisible();
    await expect(page.locator('#dragOutLeftHandle')).toHaveText('📤 PNG');
    await expect(page.locator('#dragOutRightHandle')).toHaveText('📤 PNG');

    await page.locator('#imageSelect').selectOption('action:settings');
    await page.locator('#saveFormatSelect').selectOption('webp');
    await page.locator('#webpQualityInput').fill('80');
    await page.locator('#saveSettingsBtn').click();

    await expect(page.locator('#dragOutLeftHandle')).toHaveText('📤 WebP');
    await expect(page.locator('#dragOutRightHandle')).toHaveText('📤 WebP');

    for (const selector of ['#dragOutLeftHandle', '#dragOutRightHandle']) {
        const store = await page.evaluate(sel => {
            const el = document.querySelector(sel);
            const captured = {};
            const dt = new DataTransfer();
            const origSetData = dt.setData.bind(dt);
            dt.setData = (k, v) => {
                captured[k] = v;
                try { origSetData(k, v); } catch { }
            };
            el.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
            el.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
            return captured;
        }, selector);

        expect(store['DownloadURL']).toMatch(/^image\/webp:corners_numbered\.webp:blob:/);
        expect(store['text/html']).toMatch(/^<img src="data:image\/webp;base64,/);
        expect(store['text/uri-list']).toMatch(/^data:image\/webp;base64,/);
        expect(store['text/plain']).toBeUndefined();
    }
});

test('auto mode preserves WebP format/size via passthrough when unmodified and caps inflation when marked', async ({ page }) => {
    // Create a noisy WebP image that is small at low quality (e.g. ~20-40KB) so re-encoding at 90% would inflate it
    const webpBase64 = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 640;
        canvas.height = 480;
        const ctx = canvas.getContext('2d');
        const imgData = ctx.createImageData(640, 480);
        let seed = 1337;
        for (let i = 0; i < imgData.data.length; i += 4) {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            imgData.data[i] = seed & 0xff;
            imgData.data[i + 1] = (seed >>> 8) & 0xff;
            imgData.data[i + 2] = (seed >>> 16) & 0xff;
            imgData.data[i + 3] = 255;
        }
        ctx.putImageData(imgData, 0, 0);
        return canvas.toDataURL('image/webp', 0.35).split(',')[1];
    });
    const originalBuffer = Buffer.from(webpBase64, 'base64');
    await page.locator('#loadImageInput').setInputFiles([{
        name: 'photo.webp',
        mimeType: 'image/webp',
        buffer: originalBuffer,
    }]);

    await expect(page.locator('#filename-display')).toHaveText('photo.webp');
    await expect(page.locator('#dragOutLeftHandle')).toHaveText('📤 WebP');

    // Unmodified Save in default Auto mode preserves WebP and exact original bytes
    const downloadPromise = page.waitForEvent('download');
    await page.locator('#saveImageBtn').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('photo_numbered.webp');
    const savedBuffer = fs.readFileSync(await download.path());
    expect(savedBuffer.length).toBe(originalBuffer.length);
    await expect(page.locator('#statusBar')).toContainText('original');

    // Unmodified Drag-Out also serves exact original WebP bytes
    const dragPayload = await page.evaluate(() => {
        const el = document.querySelector('#dragOutLeftHandle');
        const captured = {};
        const dt = new DataTransfer();
        const origSetData = dt.setData.bind(dt);
        dt.setData = (k, v) => {
            captured[k] = v;
            try { origSetData(k, v); } catch { }
        };
        el.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
        el.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
        return captured;
    });
    expect(dragPayload['DownloadURL']).toMatch(/^image\/webp:photo_numbered\.webp:blob:/);
    const draggedBase64 = dragPayload['text/uri-list'].split(',')[1];
    expect(Buffer.from(draggedBase64, 'base64').length).toBe(originalBuffer.length);

    // Even if user sets WebP quality to 90%, adding a marker adapts quality so file size doesn't explode
    await page.locator('#imageSelect').selectOption('action:settings');
    await page.locator('#webpQualityInput').fill('90');
    await page.locator('#saveSettingsBtn').click();

    await page.locator('#modeABtn').click();
    const box = await page.locator('#imageCanvas').boundingBox();
    await page.locator('#imageCanvas').click({ position: { x: box.width / 2, y: box.height / 2 } });

    const markedDownloadPromise = page.waitForEvent('download');
    await page.locator('#saveImageBtn').click();
    const markedDownload = await markedDownloadPromise;
    expect(markedDownload.suggestedFilename()).toBe('photo_numbered.webp');
    const markedBuffer = fs.readFileSync(await markedDownload.path());
    // Should be far smaller than naive 90% re-encode (adaptive cap targets ~1.25x or 50% quality floor)
    expect(markedBuffer.length).toBeLessThan(originalBuffer.length * 2.2);
});

test('handles empty-MIME image import, clears hover on mouseleave, and blocks shortcuts while settings modal is open', async ({ page }) => {
    const webpBase64 = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 240;
        canvas.height = 180;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#336699';
        ctx.fillRect(0, 0, 240, 180);
        return canvas.toDataURL('image/webp', 0.8).split(',')[1];
    });

    // Import .webp with empty MIME type
    await page.locator('#loadImageInput').setInputFiles([{
        name: 'empty-mime.webp',
        mimeType: '',
        buffer: Buffer.from(webpBase64, 'base64'),
    }]);
    await expect(page.locator('#filename-display')).toHaveText('empty-mime.webp');

    // Place marker #1 at canvas center
    await page.locator('#modeABtn').click();
    const box = await page.locator('#imageCanvas').boundingBox();
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.click(cx, cy);
    await expect(page.locator('#undoBtn')).toBeEnabled();

    // Hover marker then move outside canvas; Delete must NOT delete marker after mouseleave
    await page.mouse.move(cx, cy);
    await page.mouse.move(box.x - 10, box.y - 10);
    await page.locator('#imageCanvas').dispatchEvent('mouseleave');
    await page.keyboard.press('Delete');
    await expect(page.locator('#statusBar')).not.toContainText('Deleted Mode A');

    // Open Settings modal: shortcuts like 'b' must not toggle Mode B behind modal
    await page.locator('#imageSelect').selectOption('action:settings');
    await expect(page.locator('#settingsModal')).toBeVisible();
    await page.locator('#fontFamilyInput').blur();
    await page.keyboard.press('b');
    await expect(page.locator('#modeBBtn')).not.toHaveClass(/active-mode/);
    await expect(page.locator('#modeABtn')).toHaveClass(/active-mode/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#settingsModal')).not.toBeVisible();
});

test('does not auto-encode during rapid marking/page switching and warms drag handle asynchronously on hover', async ({ page }) => {
    const makeSample = async (name, color) => {
        const base64 = await page.evaluate(c => {
            const canvas = document.createElement('canvas');
            canvas.width = 320;
            canvas.height = 240;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = c;
            ctx.fillRect(0, 0, 320, 240);
            return canvas.toDataURL('image/png').split(',')[1];
        }, color);
        return { name, mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') };
    };

    await page.locator('#loadImageInput').setInputFiles([
        await makeSample('p1.png', '#114488'),
        await makeSample('p2.png', '#884411'),
    ]);

    // Waiting > 250ms after loading/switching should NOT have triggered background encoding (stays on-demand)
    await page.waitForTimeout(250);
    await expect(page.locator('#dragOutLeftHandle')).toHaveAttribute('title', 'Drag image out (PNG)');

    // Place markers rapidly and switch pages; still no background encoding until hover/drag/save
    await page.locator('#modeABtn').click();
    const box = await page.locator('#imageCanvas').boundingBox();
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.4);
    await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.6);
    await page.locator('#nextImageBtn').click();
    await page.locator('#prevImageBtn').click();
    await page.waitForTimeout(250);
    await expect(page.locator('#dragOutLeftHandle')).toHaveAttribute('title', 'Drag image out (PNG)');

    // Hovering corner drag handle warms cache asynchronously and updates tooltip with byte size
    await page.locator('#dragOutLeftHandle').dispatchEvent('pointerenter');
    await expect(page.locator('#dragOutLeftHandle')).toHaveAttribute('title', /p1_numbered\.png · PNG · \d+/);

    // Subsequent dragstart and save reuse warm cache cleanly
    const dragStore = await page.evaluate(() => {
        const el = document.querySelector('#dragOutLeftHandle');
        const captured = {};
        const dt = new DataTransfer();
        const origSetData = dt.setData.bind(dt);
        dt.setData = (k, v) => {
            captured[k] = v;
            try { origSetData(k, v); } catch { }
        };
        el.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
        el.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
        return captured;
    });
    expect(dragStore['DownloadURL']).toMatch(/^image\/png:p1_numbered\.png:blob:/);

    const downloadPromise = page.waitForEvent('download');
    await page.locator('#saveImageBtn').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('p1_numbered.png');
});

test('uses high-contrast dual-outline custom SVG cursors across canvas modes', async ({ page }) => {
    const canvas = page.locator('#imageCanvas');
    await expect(canvas).toHaveAttribute('data-cursor', 'default');

    // Load a pure white image to verify cursors don't rely on single-color defaults
    const whitePng = await makePngFile(page, 'white.png', 300, 200, '#ffffff');
    await page.locator('#loadImageInput').setInputFiles([whitePng]);

    await expect(canvas).toHaveAttribute('data-cursor', 'grab');
    const grabCursor = await canvas.evaluate(el => getComputedStyle(el).cursor);
    expect(grabCursor).toContain('url("data:image/svg+xml,');
    expect(grabCursor).toContain('grab');

    // Mode A -> crosshair-a
    await page.locator('#modeABtn').click();
    await expect(canvas).toHaveAttribute('data-cursor', 'crosshair-a');
    const cursorA = await canvas.evaluate(el => getComputedStyle(el).cursor);
    expect(cursorA).toContain('url("data:image/svg+xml,');

    // Mode B -> crosshair-b (distinct from Mode A)
    await page.locator('#modeBBtn').click();
    await expect(canvas).toHaveAttribute('data-cursor', 'crosshair-b');
    const cursorB = await canvas.evaluate(el => getComputedStyle(el).cursor);
    expect(cursorB).toContain('url("data:image/svg+xml,');
    expect(cursorB).not.toBe(cursorA);

    // Place marker and hover over it -> pointer
    const box = await canvas.boundingBox();
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.click(cx, cy);
    await page.mouse.move(cx + 1, cy + 1);
    await expect(canvas).toHaveAttribute('data-cursor', 'pointer');
    const pointerCursor = await canvas.evaluate(el => getComputedStyle(el).cursor);
    expect(pointerCursor).toContain('url("data:image/svg+xml,');

    // Validate all SVG data URLs defined in #imageCanvas[data-cursor] rules parse cleanly
    const svgChecks = await page.evaluate(() => {
        const keys = ['crosshair-a', 'crosshair-b', 'grab', 'grabbing', 'pointer', 'copy'];
        const canvasEl = document.getElementById('imageCanvas');
        const orig = canvasEl.dataset.cursor;
        const parser = new DOMParser();
        const results = keys.map(key => {
            canvasEl.dataset.cursor = key;
            const cssCursor = getComputedStyle(canvasEl).cursor;
            const match = /url\("data:image\/svg\+xml,([^"]+)"\)/.exec(cssCursor);
            if (!match) return { key, ok: false, reason: 'no svg data url' };
            const svgText = decodeURIComponent(match[1]);
            const doc = parser.parseFromString(svgText, 'image/svg+xml');
            const root = doc.documentElement;
            const hasErr = !!doc.querySelector('parsererror');
            return {
                key,
                ok: !hasErr && root.tagName === 'svg' && !!root.getAttribute('width') && !!root.getAttribute('height'),
            };
        });
        canvasEl.dataset.cursor = orig;
        return results;
    });
    for (const check of svgChecks) {
        expect(check.ok, `SVG cursor ${check.key} should parse cleanly`).toBe(true);
    }
});

test('auto-sizes marker radius and font by image dimensions and allows switching to fixed pixel size', async ({ page }) => {
    const small = await makePngFile(page, 'small.png', 400, 300, '#ffffff');
    const large = await makePngFile(page, 'large.png', 2000, 1600, '#ffffff');
    await page.locator('#loadImageInput').setInputFiles([small, large]);

    // Natural sort puts large.png first (2000x1600 -> shortSide = 1600 -> Radius 48 px, Font 64 px)
    await expect(page.locator('#filename-display')).toHaveText('large.png');
    await page.locator('#imageSelect').selectOption('action:settings');
    await expect(page.locator('#autoSizeMarkersInput')).toBeChecked();
    await expect(page.locator('#autoSizeHint')).toHaveText('Current image (2000 × 1600): Radius 48 px · Font 64 px');
    await page.locator('#cancelSettingsBtn').click();

    // Switch to small.png (400x300 -> shortSide = 300 -> Radius 9 px, Font 12 px)
    await page.locator('#nextImageBtn').click();
    await expect(page.locator('#filename-display')).toHaveText('small.png');
    await page.locator('#imageSelect').selectOption('action:settings');
    await expect(page.locator('#autoSizeHint')).toHaveText('Current image (400 × 300): Radius 9 px · Font 12 px');

    // Unchecking switches hint to fixed pixel size and applies on save
    await page.locator('#autoSizeMarkersInput').uncheck();
    await expect(page.locator('#autoSizeHint')).toHaveText('Fixed pixel size (30 px radius · 40 px font) on all images.');
    await page.locator('#saveSettingsBtn').click();

    // Re-open settings to verify persistence
    await page.locator('#imageSelect').selectOption('action:settings');
    await expect(page.locator('#autoSizeMarkersInput')).not.toBeChecked();
    await page.locator('#cancelSettingsBtn').click();
});
