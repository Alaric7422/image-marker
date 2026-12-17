import { test, expect } from '@playwright/test';

async function makePngFile(page, name, width, height, color) {
  const base64 = await page.evaluate(
    ({ w, h, c }) => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, w, h);
      return canvas.toDataURL('image/png').split(',')[1];
    },
    { w: width, h: height, c: color }
  );
  return { name, mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') };
}

async function makeTwoPanelMangaPng(page, name = 'manga_page.png') {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 500;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 400, 500);
    // Panel 1 (top): solid dark blue block
    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(30, 30, 340, 200);
    // Panel 2 (bottom): solid dark green block
    ctx.fillStyle = '#065f46';
    ctx.fillRect(30, 270, 340, 200);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  return { name, mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') };
}

function samplePdf(pageCount = 2) {
  const objects = [null, '<< /Type /Catalog /Pages 2 0 R >>', ''];
  const kids = [];
  for (let i = 0; i < pageCount; i++) {
    const pageId = objects.length;
    kids.push(`${pageId} 0 R`);
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> /Contents ${pageId + 1} 0 R >>`
    );
    const stream = `1 0 0 rg 20 20 80 60 re f BT /F1 24 Tf 20 300 Td (Page ${i + 1}) Tj ET`;
    objects.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
  }
  objects[2] = `<< /Type /Pages /Count ${pageCount} /Kids [${kids.join(' ')}] >>`;
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 1; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  pdf += offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
    .join('');
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf);
}

test.beforeEach(async ({ page }) => {
  await page.goto('./');
});

test('unified compact toolbar fits 720px half-screen and keep-alive mode switching preserve state', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 800 });
  await expect(page.locator('#markerApp')).toBeVisible();
  await expect(page.locator('#cutterApp')).toBeHidden();
  await expect(page.locator('#markerSidebar')).toHaveClass(/collapsed/);

  const markerToolbarBox = await page.locator('#mainToolbar').boundingBox();
  const markerToggleBox = await page.locator('#markerModeToggleBtn').boundingBox();
  const resetZoomBox = await page.locator('#resetZoomBtn').boundingBox();
  const markerOverflow = await page.locator('#mainToolbar').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(markerOverflow).toBeLessThanOrEqual(0);
  expect(resetZoomBox.x + resetZoomBox.width).toBeLessThanOrEqual(720);

  // Load image and place a marker in Image Marker
  const img = await makePngFile(page, 'marker_keep.png', 400, 300, '#334155');
  await page.locator('#loadImageInput').setInputFiles(img);
  await page.locator('#modeABtn').click();
  const canvasBox = await page.locator('#imageCanvas').boundingBox();
  await page.locator('#imageCanvas').click({
    position: { x: canvasBox.width / 2, y: canvasBox.height / 2 },
  });
  await expect(page.locator('#undoBtn')).toBeEnabled();

  // Switch to Panel Cutter
  await page.locator('#markerModeToggleBtn').click();
  await expect(page.locator('#cutterApp')).toBeVisible();
  await expect(page.locator('#markerApp')).toBeHidden();

  const cutterToolbarBox = await page.locator('#cutter-toolbar').boundingBox();
  const cutterToggleBox = await page.locator('#cutter-mode-toggle-btn').boundingBox();
  const selectToolBox = await page.locator('#cutter-tool-select').boundingBox();
  const detectBtnBox = await page.locator('#cutter-btn-detect').boundingBox();
  const zoomInBox = await page.locator('#cutter-btn-zoom-in').boundingBox();
  const cutterOverflow = await page.locator('#cutter-toolbar').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(cutterOverflow).toBeLessThanOrEqual(0);
  await expect(page.locator('#cutter-tool-select .btn-label')).toBeHidden();
  expect(selectToolBox.width).toBeGreaterThanOrEqual(28);
  expect(detectBtnBox.width).toBeGreaterThanOrEqual(72);
  expect(zoomInBox.x + zoomInBox.width).toBeGreaterThanOrEqual(695);
  expect(zoomInBox.x + zoomInBox.width).toBeLessThanOrEqual(720);

  expect(Math.abs(cutterToolbarBox.height - markerToolbarBox.height)).toBeLessThanOrEqual(4);
  expect(Math.abs(cutterToggleBox.x - markerToggleBox.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(cutterToggleBox.y - markerToggleBox.y)).toBeLessThanOrEqual(2);

  // Full-screen (1280x800): Thai text labels appear next to icons with zero overflow
  await page.setViewportSize({ width: 1280, height: 800 });
  const fullOverflow = await page.locator('#cutter-toolbar').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(fullOverflow).toBeLessThanOrEqual(0);
  await expect(page.locator('#cutter-tool-select .btn-label')).toBeVisible();
  await expect(page.locator('#cutter-tool-select .btn-label')).toHaveText('เลือก');
  await expect(page.locator('#cutter-tool-polygon .btn-label')).toBeVisible();
  await expect(page.locator('#cutter-tool-polygon .btn-label')).toHaveText('หลายเหลี่ยม');
  await expect(page.locator('#cutter-btn-detect-settings .btn-label')).toBeVisible();
  await expect(page.locator('#cutter-btn-detect-settings .btn-label')).toHaveText('ตั้งค่า');
  await expect(page.locator('#cutter-btn-undo .btn-label')).toBeVisible();
  await expect(page.locator('#cutter-btn-undo .btn-label')).toHaveText('ย้อน');
  const fullZoomInBox = await page.locator('#cutter-btn-zoom-in').boundingBox();
  expect(fullZoomInBox.x + fullZoomInBox.width).toBeLessThanOrEqual(1280);
  await page.setViewportSize({ width: 720, height: 800 });

  // Auto-dodge toggle inside settings popover & zoom-fit percentage button
  await page.locator('#cutter-btn-detect-settings').click();
  await expect(page.locator('#cutter-opt-auto-dodge')).toBeVisible();
  await expect(page.locator('#cutter-opt-auto-dodge')).toBeChecked();
  await page.locator('#cutter-opt-auto-dodge').uncheck();
  await expect(page.locator('#cutter-opt-auto-dodge')).not.toBeChecked();
  await page.locator('#cutter-btn-detect-settings').click();

  // Load manga page in Cutter
  const manga = await makeTwoPanelMangaPng(page, 'cutter_keep.png');
  await page.locator('#cutter-file-input').setInputFiles(manga);
  await expect(page.locator('#cutter-page-strip .page-tab')).toHaveCount(1);
  await page.locator('#cutter-btn-zoom-fit').click();
  await expect(page.locator('#cutter-zoom-label')).toHaveText(/^\d+%$/);

  // Switch back to Marker -> image and marker preserved
  await page.locator('#cutter-mode-toggle-btn').click();
  await expect(page.locator('#markerApp')).toBeVisible();
  await expect(page.locator('#filename-display')).toHaveText('marker_keep.png');
  await expect(page.locator('#undoBtn')).toBeEnabled();

  // Switch back to Cutter -> page preserved
  await page.locator('#markerModeToggleBtn').click();
  await expect(page.locator('#cutterApp')).toBeVisible();
  await expect(page.locator('#cutter-page-strip .page-tab-name')).toHaveText(['cutter_keep.png']);
});

test('image marker sidebar stays collapsed initially, renders thumbnails & marker counts, and reorders', async ({ page }) => {
  const img1 = await makePngFile(page, 'alpha.png', 300, 200, '#ef4444');
  const img2 = await makePngFile(page, 'beta.png', 200, 300, '#10b981');
  await page.locator('#loadImageInput').setInputFiles([img1, img2]);

  // Sidebar stays collapsed even after loading images
  await expect(page.locator('#markerSidebar')).toHaveClass(/collapsed/);
  await expect(page.locator('#markerToggleImageCount')).toHaveText('2');

  // Create a Combined Image and verify sidebar still stays collapsed and count updates to 3
  await page.locator('#imageSelect').selectOption('action:combine_images');
  await page.locator('#combineConfirmBtn').click();
  await expect(page.locator('#combineImagesDialog')).not.toBeVisible();
  await expect(page.locator('#markerSidebar')).toHaveClass(/collapsed/);
  await expect(page.locator('#markerToggleImageCount')).toHaveText('3');

  // Place a Mode A marker on Combined image and open sidebar via toggle button
  await page.locator('#modeABtn').click();
  const canvasBox = await page.locator('#imageCanvas').boundingBox();
  await page.locator('#imageCanvas').click({
    position: { x: canvasBox.width / 2, y: canvasBox.height / 2 },
  });

  await page.locator('#markerToggleSidebarBtn').click();
  await expect(page.locator('#markerSidebar')).not.toHaveClass(/collapsed/);

  const cards = page.locator('#markerImageList .marker-image-card');
  await expect(cards).toHaveCount(3);

  // Verify all thumbnails (including combined image) rendered cleanly
  const thumbWidths = await cards.locator('.marker-thumb-img').evaluateAll((imgs) =>
    imgs.map((img) => img.naturalWidth)
  );
  expect(thumbWidths.every((w) => w > 0)).toBe(true);

  // Combined card (#3) shows A:1 pill
  await expect(cards.nth(2).locator('.marker-count-pill.pill-a')).toHaveText('A:1');

  // Click card #1 to switch to alpha.png
  await cards.nth(0).click();
  await expect(page.locator('#filename-display')).toHaveText('alpha.png');

  // Drag card #2 (beta.png) onto top half of card #1 (alpha.png) to reorder
  const card1Box = await cards.nth(0).boundingBox();
  await cards.nth(1).dragTo(cards.nth(0), {
    targetPosition: { x: card1Box.width / 2, y: 6 },
  });
  await expect(cards.nth(0).locator('.marker-card-name')).toHaveText('beta.png');
  await expect(cards.nth(1).locator('.marker-card-name')).toHaveText('alpha.png');

  // Tab key toggles sidebar closed and open
  await page.keyboard.press('Tab');
  await expect(page.locator('#markerSidebar')).toHaveClass(/collapsed/);
  await page.keyboard.press('Tab');
  await expect(page.locator('#markerSidebar')).not.toHaveClass(/collapsed/);
});

test('sends single panel staying in cutter and batch panels switching to marker', async ({ page }) => {
  await page.locator('#markerModeToggleBtn').click();
  const manga = await makeTwoPanelMangaPng(page, 'chapter01.png');
  await page.locator('#cutter-file-input').setInputFiles(manga);

  // Initially 0 panels (no auto-detect on import)
  await expect(page.locator('#cutter-panel-count')).toHaveText('0 ช่อง');

  // Run auto-detect -> finds 2 panels
  await page.locator('#cutter-btn-detect').click();
  await expect(page.locator('#cutter-panel-count')).toHaveText('2 ช่อง');

  // Single panel send: stays in Cutter, shows toast, increments Marker count to 1
  await page.locator('#cutter-panel-list .panel-card').nth(0).locator('.btn-send-marker').click();
  await expect(page.locator('#cutterApp')).toBeVisible();
  await expect(page.locator('#cutter-toast')).toContainText('ส่งช่อง #1 เข้า Image Marker แล้ว');
  await expect(page.locator('#markerToggleImageCount')).toHaveText('1');

  // Batch send page: switches immediately to Marker with 2 new panels appended (total 3)
  await page.locator('#cutter-btn-send-page').click();
  await expect(page.locator('#markerApp')).toBeVisible();
  await expect(page.locator('#cutterApp')).toBeHidden();
  await expect(page.locator('#markerToggleImageCount')).toHaveText('3');

  const imagesGroup = page.locator('#imageSelect optgroup').first();
  await expect(imagesGroup).toHaveAttribute('label', '── Images (3) ──');
  await expect(page.locator('#filename-display')).toHaveText('chapter01_panel_01.png');

  // Can place Mode A marker on the received panel
  await page.locator('#modeABtn').click();
  const canvasBox = await page.locator('#imageCanvas').boundingBox();
  await page.locator('#imageCanvas').click({
    position: { x: canvasBox.width / 2, y: canvasBox.height / 2 },
  });
  await expect(page.locator('#undoBtn')).toBeEnabled();
});

test('sends clean original images from Marker to Cutter via dropdown and sidebar', async ({ page }) => {
  const blue1 = await makePngFile(page, 'blue1.png', 300, 300, '#0000ff');
  const green2 = await makePngFile(page, 'green2.png', 300, 300, '#00ff00');
  await page.locator('#loadImageInput').setInputFiles([blue1, green2]);

  // Place a bright red Mode B marker right at the center of blue1.png
  await page.locator('#modeBBtn').click();
  const canvasBox = await page.locator('#imageCanvas').boundingBox();
  await page.locator('#imageCanvas').click({
    position: { x: canvasBox.width / 2, y: canvasBox.height / 2 },
  });

  // Send current image via dropdown action
  await page.locator('#imageSelect').selectOption('action:send_current_to_cutter');
  await expect(page.locator('#cutterApp')).toBeVisible();
  await expect(page.locator('#cutter-page-strip .page-tab')).toHaveCount(1);
  await expect(page.locator('#cutter-panel-count')).toHaveText('0 ช่อง');

  // Verify center pixel on Cutter canvas is still pure blue (no red marker baked in)
  const centerColor = await page.locator('#cutter-editor-canvas').evaluate((canvas) => {
    const ctx = canvas.getContext('2d');
    const [r, g, b] = ctx.getImageData(Math.round(canvas.width / 2), Math.round(canvas.height / 2), 1, 1).data;
    return { r, g, b };
  });
  expect(centerColor.b).toBeGreaterThan(240);
  expect(centerColor.r).toBeLessThan(15);

  // Switch back to Marker, open sidebar, test Send All to Cutter from sidebar footer
  await page.locator('#cutter-mode-toggle-btn').click();
  await page.locator('#markerToggleSidebarBtn').click();
  await page.locator('#markerSidebarSendAllBtn').click();
  await expect(page.locator('#cutterApp')).toBeVisible();
  await expect(page.locator('#cutter-page-strip .page-tab')).toHaveCount(3);
});

test('imports PDF inside Cutter via shared dialog and isolates keyboard shortcuts', async ({ page }) => {
  // Load one image in Marker without placing any markers (undo disabled)
  const img = await makePngFile(page, 'isolated.png', 300, 300, '#64748b');
  await page.locator('#loadImageInput').setInputFiles(img);
  await expect(page.locator('#undoBtn')).toBeDisabled();

  // Switch to Cutter and import a 2-page PDF
  await page.locator('#markerModeToggleBtn').click();
  await page.locator('#cutter-file-input').setInputFiles({
    name: 'cutter_sample.pdf',
    mimeType: 'application/pdf',
    buffer: samplePdf(2),
  });

  await expect(page.locator('#pdfImportForm')).toBeVisible();
  await page.getByRole('button', { name: 'Import pages', exact: true }).click();
  await expect(page.locator('#pdfImportDialog')).not.toBeVisible();

  await expect(page.locator('#cutter-page-strip .page-tab')).toHaveCount(2);
  await expect(page.locator('#cutter-panel-count')).toHaveText('0 ช่อง');

  // Press 'r' (rect tool in Cutter), 'v' (select tool in Cutter), and 'a' (should NOT activate Mode A in Marker)
  await page.keyboard.press('r');
  await expect(page.locator('#cutter-tool-rect')).toHaveClass(/active/);
  await page.keyboard.press('a');
  await page.keyboard.press('v');
  await expect(page.locator('#cutter-tool-select')).toHaveClass(/active/);

  // Switch back to Marker -> Mode A was NOT activated by Cutter shortcut
  await page.locator('#cutter-mode-toggle-btn').click();
  await expect(page.locator('#modeABtn')).not.toHaveClass(/active-mode/);
  await expect(page.locator('#undoBtn')).toBeDisabled();
});
