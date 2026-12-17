import test from 'node:test';
import assert from 'node:assert/strict';
import {
  convexHull,
  expandPolygon,
  pointInPolygon,
  polygonArea,
  simplifyPolygon,
  sortPanelsReadingOrder,
} from '../src/cutter/core/geometry.js';

test('polygonArea computes exact rectangle and triangle areas', () => {
  const rect = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 50 },
    { x: 0, y: 50 },
  ];
  assert.equal(polygonArea(rect), 5000);

  const tri = [
    { x: 0, y: 0 },
    { x: 40, y: 0 },
    { x: 0, y: 30 },
  ];
  assert.equal(polygonArea(tri), 600);
});

test('pointInPolygon handles slanted trapezoid', () => {
  const trap = [
    { x: 20, y: 10 },
    { x: 100, y: 10 },
    { x: 130, y: 90 },
    { x: 0, y: 90 },
  ];
  assert.equal(pointInPolygon({ x: 60, y: 50 }, trap), true);
  assert.equal(pointInPolygon({ x: 5, y: 20 }, trap), false);
});

test('simplifyPolygon reduces dense slanted trapezoid contour to 4 vertices', () => {
  // Interpolate points along a slanted trapezoid boundary
  const corners = [
    { x: 50, y: 20 },
    { x: 250, y: 40 },
    { x: 210, y: 220 },
    { x: 20, y: 200 },
  ];
  const dense = [];
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % corners.length];
    const steps = 20;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      dense.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  const simplified = simplifyPolygon(dense, 4);
  assert.equal(simplified.length, 4);
});

test('convexHull merges two separated quads into one hull covering the gap', () => {
  const q1 = [
    { x: 10, y: 10 },
    { x: 80, y: 10 },
    { x: 80, y: 90 },
    { x: 10, y: 90 },
  ];
  const q2 = [
    { x: 110, y: 20 },
    { x: 200, y: 20 },
    { x: 200, y: 100 },
    { x: 110, y: 100 },
  ];
  const hull = convexHull([...q1, ...q2]);
  assert.equal(pointInPolygon({ x: 95, y: 55 }, hull), true);
  assert.ok(hull.length >= 4 && hull.length <= 6);
});

test('expandPolygon expands outward and clamps to image bounds', () => {
  const rect = [
    { x: 10, y: 10 },
    { x: 90, y: 10 },
    { x: 90, y: 90 },
    { x: 10, y: 90 },
  ];
  const expanded = expandPolygon(rect, 15, 100, 100);
  assert.deepEqual(expanded, [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ]);
});

test('sortPanelsReadingOrder sorts RTL (manga) and LTR correctly', () => {
  const topLeft = {
    id: 'tl',
    points: [
      { x: 20, y: 20 },
      { x: 140, y: 20 },
      { x: 140, y: 140 },
      { x: 20, y: 140 },
    ],
  };
  const topRight = {
    id: 'tr',
    points: [
      { x: 160, y: 25 },
      { x: 280, y: 25 },
      { x: 280, y: 135 },
      { x: 160, y: 135 },
    ],
  };
  const bottom = {
    id: 'bot',
    points: [
      { x: 20, y: 180 },
      { x: 280, y: 180 },
      { x: 280, y: 300 },
      { x: 20, y: 300 },
    ],
  };

  const rtl = sortPanelsReadingOrder([topLeft, bottom, topRight], 'rtl').map((p) => p.id);
  assert.deepEqual(rtl, ['tr', 'tl', 'bot']);

  const ltr = sortPanelsReadingOrder([topRight, bottom, topLeft], 'ltr').map((p) => p.id);
  assert.deepEqual(ltr, ['tl', 'tr', 'bot']);
});
