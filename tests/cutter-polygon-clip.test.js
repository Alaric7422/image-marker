import test from 'node:test';
import assert from 'node:assert/strict';
import { pointInPolygon, polygonArea } from '../src/cutter/core/geometry.js';
import {
  resolvePanelCollisions,
  splitPolygonByPolyline,
  subtractPolygons,
} from '../src/cutter/core/polygon-clip.js';

function makeRect(x0, y0, x1, y1) {
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

test('subtractPolygons carves concave notch when Panel 1 pokes into Panel 2 edge', () => {
  const panel2 = makeRect(200, 0, 400, 300); // 200x300 = 60000
  const panel1 = makeRect(100, 100, 260, 200); // Overlaps 60x100 = 6000

  const dodged = subtractPolygons(panel2, [panel1]);
  assert.ok(dodged);
  assert.equal(Math.round(polygonArea(dodged)), 54000);
  // Poked area inside Panel 1 should NOT be inside Panel 2
  assert.equal(pointInPolygon({ x: 230, y: 150 }, dodged), false);
  // Remaining upper/lower parts of Panel 2 remain inside
  assert.equal(pointInPolygon({ x: 230, y: 50 }, dodged), true);
  assert.equal(pointInPolygon({ x: 230, y: 250 }, dodged), true);
});

test('resolvePanelCollisions dodges on overlap and restores basePoints when pulled back', () => {
  const p1Base = makeRect(0, 50, 150, 250);
  const p2Base = makeRect(170, 0, 370, 300); // area = 60000

  const panels = [
    { id: 'p1', points: p1Base.map((p) => ({ ...p })), basePoints: p1Base.map((p) => ({ ...p })), editSeq: 0 },
    { id: 'p2', points: p2Base.map((p) => ({ ...p })), basePoints: p2Base.map((p) => ({ ...p })), editSeq: 0 },
  ];

  // Expand p1 rightward into p2's territory
  const p1Expanded = makeRect(0, 50, 230, 250);
  panels[0].points = p1Expanded.map((p) => ({ ...p }));
  panels[0].basePoints = p1Expanded.map((p) => ({ ...p }));
  panels[0].editSeq = 1;

  resolvePanelCollisions(panels);

  // p1 keeps its full expanded shape; p2 dodges (area reduced by 60x200 = 12000 -> 48000)
  assert.equal(Math.round(polygonArea(panels[0].points)), 46000);
  assert.equal(Math.round(polygonArea(panels[1].points)), 48000);
  assert.equal(pointInPolygon({ x: 200, y: 150 }, panels[1].points), false);

  // Pull p1 back out of p2's territory
  const p1Retracted = makeRect(0, 50, 150, 250);
  panels[0].points = p1Retracted.map((p) => ({ ...p }));
  panels[0].basePoints = p1Retracted.map((p) => ({ ...p }));
  panels[0].editSeq = 2;

  resolvePanelCollisions(panels);

  // p2 automatically recovers its exact original basePoints shape (area = 60000)
  assert.equal(Math.round(polygonArea(panels[1].points)), 60000);
  assert.equal(panels[1].points.length, 4);
  assert.equal(pointInPolygon({ x: 200, y: 150 }, panels[1].points), true);
});

test('splitPolygonByPolyline splits rectangle with slanted straight line at 0px flush gap', () => {
  const rect = makeRect(0, 0, 200, 300); // area = 60000
  const pieces = splitPolygonByPolyline(rect, [
    { x: 0, y: 120 },
    { x: 200, y: 180 },
  ]);

  assert.ok(pieces);
  assert.equal(pieces.length, 2);
  const totalArea = polygonArea(pieces[0]) + polygonArea(pieces[1]);
  assert.ok(Math.abs(totalArea - 60000) <= 5, `expected flush sum ~60000, got ${totalArea}`);
  assert.equal(pointInPolygon({ x: 100, y: 50 }, pieces[0]) || pointInPolygon({ x: 100, y: 50 }, pieces[1]), true);
  assert.equal(pointInPolygon({ x: 100, y: 250 }, pieces[0]) || pointInPolygon({ x: 100, y: 250 }, pieces[1]), true);
});

test('splitPolygonByPolyline splits polygon with kinked 3-point polyline around bubble', () => {
  const rect = makeRect(0, 0, 300, 200); // area = 60000
  const pieces = splitPolygonByPolyline(rect, [
    { x: 150, y: 0 },
    { x: 200, y: 100 },
    { x: 150, y: 200 },
  ]);

  assert.ok(pieces);
  assert.equal(pieces.length, 2);
  const totalArea = polygonArea(pieces[0]) + polygonArea(pieces[1]);
  assert.ok(Math.abs(totalArea - 60000) <= 5, `expected flush sum ~60000, got ${totalArea}`);
  // Kink point (175, 100) should belong to the left piece, not right piece
  const inLeft = pointInPolygon({ x: 175, y: 100 }, pieces[0]);
  const inRight = pointInPolygon({ x: 175, y: 100 }, pieces[1]);
  assert.notEqual(inLeft, inRight);
});

test('splitPolygonByPolyline returns null for partial cut that does not cross polygon', () => {
  const rect = makeRect(0, 0, 200, 200);
  const pieces = splitPolygonByPolyline(rect, [
    { x: 0, y: 100 },
    { x: 100, y: 100 },
  ]);
  assert.equal(pieces, null);
});
