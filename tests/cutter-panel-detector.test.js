import test from 'node:test';
import assert from 'node:assert/strict';
import { pointInPolygon, polygonBounds } from '../src/cutter/core/geometry.js';
import { detectPanels } from '../src/cutter/core/panel-detector.js';

function createBuffer(width, height, fillRgba) {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const idx = i * 4;
    buf[idx] = fillRgba[0];
    buf[idx + 1] = fillRgba[1];
    buf[idx + 2] = fillRgba[2];
    buf[idx + 3] = fillRgba[3];
  }
  return buf;
}

function fillPolygon(buf, width, height, poly, rgba) {
  const b = polygonBounds(poly);
  const x0 = Math.max(0, Math.floor(b.minX));
  const x1 = Math.min(width - 1, Math.ceil(b.maxX));
  const y0 = Math.max(0, Math.floor(b.minY));
  const y1 = Math.min(height - 1, Math.ceil(b.maxY));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (pointInPolygon({ x: x + 0.5, y: y + 0.5 }, poly)) {
        const idx = (y * width + x) * 4;
        buf[idx] = rgba[0];
        buf[idx + 1] = rgba[1];
        buf[idx + 2] = rgba[2];
        buf[idx + 3] = rgba[3];
      }
    }
  }
}

test('detectPanels detects 3 panels including slanted trapezoid on white gutter in RTL order', () => {
  const W = 400;
  const H = 600;
  const buf = createBuffer(W, H, [255, 255, 255, 255]);

  // Top-left panel
  fillPolygon(
    buf,
    W,
    H,
    [
      { x: 20, y: 20 },
      { x: 185, y: 20 },
      { x: 165, y: 240 },
      { x: 20, y: 240 },
    ],
    [40, 40, 40, 255]
  );

  // Top-right slanted panel
  fillPolygon(
    buf,
    W,
    H,
    [
      { x: 210, y: 20 },
      { x: 380, y: 20 },
      { x: 380, y: 240 },
      { x: 190, y: 240 },
    ],
    [60, 60, 60, 255]
  );

  // Bottom wide panel
  fillPolygon(
    buf,
    W,
    H,
    [
      { x: 20, y: 270 },
      { x: 380, y: 270 },
      { x: 380, y: 570 },
      { x: 20, y: 570 },
    ],
    [30, 30, 30, 255]
  );

  const { panels, detectedGutterColor } = detectPanels(buf, W, H, {
    gutterMode: 'auto',
    padding: 0,
    readingOrder: 'rtl',
  });

  assert.equal(detectedGutterColor, 'white');
  assert.equal(panels.length, 3);

  // Panel 0 in RTL should be top-right (centerX > 250)
  const b0 = polygonBounds(panels[0].points);
  const b1 = polygonBounds(panels[1].points);
  const b2 = polygonBounds(panels[2].points);
  assert.ok(b0.minX > 180);
  assert.ok(b1.minX < 50);
  assert.ok(b2.minY > 250);
  assert.ok(panels[0].points.length >= 4 && panels[0].points.length <= 6);
});

test('detectPanels detects panels on black gutter', () => {
  const W = 400;
  const H = 400;
  const buf = createBuffer(W, H, [0, 0, 0, 255]);

  fillPolygon(
    buf,
    W,
    H,
    [
      { x: 20, y: 20 },
      { x: 380, y: 20 },
      { x: 380, y: 180 },
      { x: 20, y: 180 },
    ],
    [230, 230, 230, 255]
  );

  fillPolygon(
    buf,
    W,
    H,
    [
      { x: 20, y: 210 },
      { x: 380, y: 210 },
      { x: 380, y: 380 },
      { x: 20, y: 380 },
    ],
    [220, 220, 220, 255]
  );

  const { panels, detectedGutterColor } = detectPanels(buf, W, H, {
    gutterMode: 'auto',
    padding: 0,
  });

  assert.equal(detectedGutterColor, 'black');
  assert.equal(panels.length, 2);
});

test('detectPanels preserves enclosed white interior inside black-bordered panel', () => {
  const W = 300;
  const H = 300;
  const buf = createBuffer(W, H, [255, 255, 255, 255]);

  // Outer black frame
  fillPolygon(
    buf,
    W,
    H,
    [
      { x: 30, y: 30 },
      { x: 270, y: 30 },
      { x: 270, y: 270 },
      { x: 30, y: 270 },
    ],
    [0, 0, 0, 255]
  );

  // Enclosed white interior inside frame
  fillPolygon(
    buf,
    W,
    H,
    [
      { x: 40, y: 40 },
      { x: 260, y: 40 },
      { x: 260, y: 260 },
      { x: 40, y: 260 },
    ],
    [255, 255, 255, 255]
  );

  const { panels } = detectPanels(buf, W, H, {
    gutterMode: 'white',
    padding: 0,
  });

  assert.equal(panels.length, 1);
  // Center of white interior must be inside the detected panel
  assert.equal(pointInPolygon({ x: 150, y: 150 }, panels[0].points), true);
});

test('detectPanels handles cream/sepia background with red and blue panel borders', () => {
  const W = 400;
  const H = 400;
  // Cream/sepia background
  const bg = [240, 232, 210, 255];
  const buf = createBuffer(W, H, bg);

  // Panel 1: Red-bordered panel with cream interior (tests border flood-fill + colored frame)
  fillPolygon(
    buf,
    W,
    H,
    [
      { x: 20, y: 20 },
      { x: 185, y: 20 },
      { x: 185, y: 380 },
      { x: 20, y: 380 },
    ],
    [190, 35, 35, 255]
  );
  fillPolygon(
    buf,
    W,
    H,
    [
      { x: 28, y: 28 },
      { x: 177, y: 28 },
      { x: 177, y: 372 },
      { x: 28, y: 372 },
    ],
    bg
  );

  // Panel 2: Blue-bordered panel with light blue interior
  fillPolygon(
    buf,
    W,
    H,
    [
      { x: 215, y: 20 },
      { x: 380, y: 20 },
      { x: 380, y: 380 },
      { x: 215, y: 380 },
    ],
    [30, 80, 180, 255]
  );
  fillPolygon(
    buf,
    W,
    H,
    [
      { x: 223, y: 28 },
      { x: 372, y: 28 },
      { x: 372, y: 372 },
      { x: 223, y: 372 },
    ],
    [225, 235, 245, 255]
  );

  const { panels, detectedGutterColor, detectedGutterRgb } = detectPanels(buf, W, H, {
    gutterMode: 'auto',
    padding: 0,
  });

  assert.equal(detectedGutterColor, 'color');
  assert.ok(Math.abs(detectedGutterRgb.r - 240) <= 5);
  assert.equal(panels.length, 2);
  assert.equal(pointInPolygon({ x: 100, y: 200 }, panels[1].points), true);
  assert.equal(pointInPolygon({ x: 300, y: 200 }, panels[0].points), true);
});

test('detectPanels supports customGutterRgb on pastel pink background', () => {
  const W = 300;
  const H = 300;
  const buf = createBuffer(W, H, [245, 200, 215, 255]);

  fillPolygon(
    buf,
    W,
    H,
    [
      { x: 30, y: 30 },
      { x: 270, y: 30 },
      { x: 270, y: 270 },
      { x: 30, y: 270 },
    ],
    [60, 120, 80, 255]
  );

  const { panels } = detectPanels(buf, W, H, {
    gutterMode: 'custom',
    customGutterRgb: { r: 245, g: 200, b: 215 },
    padding: 0,
  });

  assert.equal(panels.length, 1);
  assert.ok(panels[0].basePoints.length === panels[0].points.length);
  assert.equal(panels[0].editSeq, 0);
});

test('detectPanels handles smooth vertical gradient background (white -> dark charcoal)', () => {
  const W = 360;
  const H = 500;
  const buf = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const v = Math.round(255 - (y / (H - 1)) * 225); // 255 down to 30
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      buf[idx] = v;
      buf[idx + 1] = v;
      buf[idx + 2] = v;
      buf[idx + 3] = 255;
    }
  }

  // Top panel (dark frame with white interior)
  fillPolygon(
    buf,
    W,
    H,
    [
      { x: 30, y: 30 },
      { x: 330, y: 30 },
      { x: 330, y: 210 },
      { x: 30, y: 210 },
    ],
    [15, 15, 15, 255]
  );
  fillPolygon(
    buf,
    W,
    H,
    [
      { x: 38, y: 38 },
      { x: 322, y: 38 },
      { x: 322, y: 202 },
      { x: 38, y: 202 },
    ],
    [250, 250, 250, 255]
  );

  // Bottom panel (bright frame with dark interior in dark gradient region)
  fillPolygon(
    buf,
    W,
    H,
    [
      { x: 30, y: 260 },
      { x: 330, y: 260 },
      { x: 330, y: 460 },
      { x: 30, y: 460 },
    ],
    [245, 245, 245, 255]
  );
  fillPolygon(
    buf,
    W,
    H,
    [
      { x: 38, y: 268 },
      { x: 322, y: 268 },
      { x: 322, y: 452 },
      { x: 38, y: 452 },
    ],
    [35, 35, 35, 255]
  );

  const { panels } = detectPanels(buf, W, H, {
    gutterMode: 'auto',
    gradientMode: true,
    padding: 0,
  });

  assert.equal(panels.length, 2);
  assert.equal(pointInPolygon({ x: 180, y: 120 }, panels[0].points), true);
  assert.equal(pointInPolygon({ x: 180, y: 360 }, panels[1].points), true);
});

test('detectPanels handles multi-color split background (top white + bottom dark navy)', () => {
  const W = 360;
  const H = 500;
  const buf = createBuffer(W, H, [255, 255, 255, 255]);

  // Bottom half dark navy
  fillPolygon(
    buf,
    W,
    H,
    [
      { x: 0, y: 250 },
      { x: 360, y: 250 },
      { x: 360, y: 500 },
      { x: 0, y: 500 },
    ],
    [20, 30, 65, 255]
  );

  // Panel in top white half
  fillPolygon(
    buf,
    W,
    H,
    [
      { x: 30, y: 30 },
      { x: 330, y: 30 },
      { x: 330, y: 210 },
      { x: 30, y: 210 },
    ],
    [40, 40, 40, 255]
  );

  // Panel in bottom navy half
  fillPolygon(
    buf,
    W,
    H,
    [
      { x: 30, y: 280 },
      { x: 330, y: 280 },
      { x: 330, y: 470 },
      { x: 30, y: 470 },
    ],
    [230, 230, 235, 255]
  );

  const { panels, detectedGutterColors } = detectPanels(buf, W, H, {
    gutterMode: 'auto',
    gradientMode: false,
    padding: 0,
  });

  assert.ok(detectedGutterColors.length >= 2);
  assert.equal(panels.length, 2);
});

test('detectPanels uses borderColors barrier with 1px dilation to prevent gradient leakage', () => {
  const W = 300;
  const H = 300;
  const buf = createBuffer(W, H, [245, 245, 245, 255]);

  // Thin 1px red border frame around a panel whose interior matches the background color
  const x0 = 40;
  const y0 = 40;
  const x1 = 260;
  const y1 = 260;
  for (let x = x0; x <= x1; x++) {
    for (const y of [y0, y1]) {
      const idx = (y * W + x) * 4;
      buf[idx] = 190;
      buf[idx + 1] = 30;
      buf[idx + 2] = 30;
    }
  }
  for (let y = y0; y <= y1; y++) {
    for (const x of [x0, x1]) {
      const idx = (y * W + x) * 4;
      buf[idx] = 190;
      buf[idx + 1] = 30;
      buf[idx + 2] = 30;
    }
  }

  const { panels } = detectPanels(buf, W, H, {
    gutterMode: 'auto',
    gradientMode: true,
    borderColors: [{ r: 190, g: 30, b: 30 }],
    padding: 0,
  });

  assert.equal(panels.length, 1);
  assert.equal(pointInPolygon({ x: 150, y: 150 }, panels[0].points), true);
});
