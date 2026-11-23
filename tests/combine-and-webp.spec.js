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

test('copy button uses WebP capability tiers and falls back cleanly to PNG', async ({ page }) => {
    const img = await makePngFile(page, 'sample.png', 300, 200, '#123456');
    await page.locator('#loadImageInput').setInputFiles([img]);

    // Tier 2 simulation: web image/webp + image/png supported
    await page.evaluate(() => {
        window.__copiedMimeSets = [];
        class MockClipboardItem {
            static supports(mime) {
                return mime === 'web image/webp' || mime === 'image/png';
            }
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
    await expect(page.locator('#statusBar')).toContainText('WebP + PNG fallback');
    const tier2Types = await page.evaluate(() => window.__copiedMimeSets);
    expect(tier2Types).toEqual([[['web image/webp', 'image/png']]]);

    // Tier 3 simulation: only PNG supported
    await page.evaluate(() => {
        window.__copiedMimeSets = [];
        window.ClipboardItem.supports = mime => mime === 'image/png';
    });

    await page.locator('#copyImageBtn').click();
    await expect(page.locator('#statusBar')).toContainText('copied as PNG');
    const tier3Types = await page.evaluate(() => window.__copiedMimeSets);
    expect(tier3Types).toEqual([[['image/png']]]);
});
