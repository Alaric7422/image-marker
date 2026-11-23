import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRowsFromSlots, computeJustifiedGridLayout } from '../combine-layout.js';

test('buildRowsFromSlots filters null/empty slots and drops empty rows', () => {
    const a = { id: 'a' };
    const b = { id: 'b' };
    const c = { id: 'c' };
    const rows = buildRowsFromSlots([a, null, b, null, null, null, c, null, null], 3, 3);
    assert.deepEqual(rows, [[a, b], [c]]);
});

test('2x1 unequal heights scales shorter image up proportionally without distortion', () => {
    const img1 = { width: 400, height: 200 }; // aspect 2.0 -> at h=600 becomes 1200x600
    const img2 = { width: 300, height: 600 }; // aspect 0.5 -> stays 300x600
    const layout = computeJustifiedGridLayout([[img1, img2]], { gap: 10, maxSide: 3840 });

    assert.equal(layout.width, 1510);
    assert.equal(layout.height, 600);
    assert.equal(layout.placements.length, 2);

    const [p1, p2] = layout.placements;
    assert.deepEqual({ x: p1.x, y: p1.y, width: p1.width, height: p1.height }, { x: 0, y: 0, width: 1200, height: 600 });
    assert.deepEqual({ x: p2.x, y: p2.y, width: p2.width, height: p2.height }, { x: 1210, y: 0, width: 300, height: 600 });
    assert.ok(Math.abs(p1.width / p1.height - img1.width / img1.height) < 0.01);
    assert.ok(Math.abs(p2.width / p2.height - img2.width / img2.height) < 0.01);
});

test('1x2 unequal widths scales narrower image up proportionally to match wider image', () => {
    const top = { width: 400, height: 300 };    // scaled 2x -> 800x600
    const bottom = { width: 800, height: 400 }; // stays 800x400
    const layout = computeJustifiedGridLayout([[top], [bottom]], { gap: 10, maxSide: 3840 });

    assert.equal(layout.width, 800);
    assert.equal(layout.height, 1010);
    const [pTop, pBottom] = layout.placements;
    assert.deepEqual({ x: pTop.x, y: pTop.y, width: pTop.width, height: pTop.height }, { x: 0, y: 0, width: 800, height: 600 });
    assert.deepEqual({ x: pBottom.x, y: pBottom.y, width: pBottom.width, height: pBottom.height }, { x: 0, y: 610, width: 800, height: 400 });
});

test('2x2 mixed aspect ratios justifies rows to equal width and preserves aspect ratios', () => {
    const r1a = { width: 400, height: 200 };
    const r1b = { width: 300, height: 600 };
    const r2a = { width: 500, height: 300 };
    const r2b = { width: 400, height: 400 };
    const layout = computeJustifiedGridLayout([[r1a, r1b], [r2a, r2b]], { gap: 0, maxSide: 3840 });

    const row1 = layout.placements.filter(p => p.row === 0);
    const row2 = layout.placements.filter(p => p.row === 1);

    assert.equal(row1[0].height, row1[1].height);
    assert.equal(row2[0].height, row2[1].height);
    assert.equal(row1[0].width + row1[1].width, layout.width);
    assert.equal(row2[0].width + row2[1].width, layout.width);
    assert.equal(row1[0].height + row2[0].height, layout.height);

    for (const p of layout.placements) {
        const expectedRatio = p.item.width / p.item.height;
        const actualRatio = p.width / p.height;
        assert.ok(Math.abs(actualRatio - expectedRatio) < 0.02, `aspect ratio mismatch: ${actualRatio} vs ${expectedRatio}`);
    }
});

test('3x1 and 2x2 with 1 empty slot (3 images) handle gaps and outer edges flush', () => {
    const imgs = [
        { width: 200, height: 100 },
        { width: 300, height: 300 },
        { width: 400, height: 200 },
    ];
    const layout3x1 = computeJustifiedGridLayout([imgs], { gap: 10, maxSide: 3840 });
    assert.equal(layout3x1.height, 300);
    // 200*3 + 10 + 300 + 10 + 400*1.5 = 600 + 10 + 300 + 10 + 600 = 1520
    assert.equal(layout3x1.width, 1520);

    const rows2x2Sparse = buildRowsFromSlots([imgs[0], imgs[1], imgs[2], null], 2, 2);
    const layoutSparse = computeJustifiedGridLayout(rows2x2Sparse, { gap: 10, maxSide: 3840 });
    assert.equal(layoutSparse.placements.length, 3);
    const bottomSingle = layoutSparse.placements[2];
    assert.equal(bottomSingle.width, layoutSparse.width);
    assert.equal(bottomSingle.y + bottomSingle.height, layoutSparse.height);
});

test('maxSide cap downscales oversized combined layouts proportionally', () => {
    const wide1 = { width: 3000, height: 1000 };
    const wide2 = { width: 3000, height: 1000 };
    const layout = computeJustifiedGridLayout([[wide1, wide2]], { gap: 20, maxSide: 3840 });

    assert.equal(layout.width, 3840);
    assert.ok(layout.height < 1000);
    const [p1, p2] = layout.placements;
    assert.equal(p2.x + p2.width, 3840);
    assert.ok(Math.abs(p1.width / p1.height - 3) < 0.02);
});

test('rejects empty selection and invalid dimensions', () => {
    assert.throws(() => computeJustifiedGridLayout([]), /at least one image/i);
    assert.throws(() => computeJustifiedGridLayout([[]]), /at least one image/i);
    assert.throws(() => computeJustifiedGridLayout([[{ width: 0, height: 100 }]]), /positive finite/i);
    assert.throws(() => computeJustifiedGridLayout([[{ width: 100, height: NaN }]]), /positive finite/i);
});
