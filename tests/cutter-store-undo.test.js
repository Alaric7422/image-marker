import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/cutter/state/store.js';

function makeRect(x0, y0, x1, y1) {
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

test('store.undo and store.redo revert both manually edited panels and accidental detection settings', () => {
  const store = createStore();

  const initialPanels = [
    { id: 'p1', points: makeRect(10, 10, 100, 100) },
    { id: 'p2', points: makeRect(120, 10, 220, 100) },
  ];

  store.addPages([
    {
      id: 'page-1',
      name: 'test.png',
      image: null,
      width: 300,
      height: 300,
      thumbUrl: null,
      rgba: null,
      panels: initialPanels,
    },
  ]);

  // User manually draws a 3rd custom panel
  store.addPanel(makeRect(10, 120, 220, 250));
  assert.equal(store.getActivePage().panels.length, 3);

  // User accidentally changes detection settings (gutterMode + sensitivity + borderColors)
  const preSnap = store.snapshotPanels({ restoreDetectionOptions: true });
  store.setDetectionOptions({ gutterMode: 'black', sensitivity: 80 });
  store.addBorderColor({ r: 200, g: 20, b: 20 });

  // Live re-detect overwrites panels with 1 wrong panel
  store.setPanels([{ id: 'wrong', points: makeRect(0, 0, 300, 300) }], {
    recordHistory: true,
    undoSnapshot: preSnap,
  });

  assert.equal(store.getActivePage().panels.length, 1);
  assert.equal(store.state.detectionOptions.gutterMode, 'black');
  assert.equal(store.state.detectionOptions.sensitivity, 80);
  assert.equal(store.state.detectionOptions.borderColors.length, 1);

  // 1-step Undo restores BOTH the 3 manual panels AND the original detectionOptions
  const undone = store.undo();
  assert.equal(undone, true);
  assert.equal(store.getActivePage().panels.length, 3);
  assert.equal(store.state.detectionOptions.gutterMode, 'auto');
  assert.equal(store.state.detectionOptions.sensitivity, 35);
  assert.equal(store.state.detectionOptions.borderColors.length, 0);

  // Redo re-applies the detection result & settings
  const redone = store.redo();
  assert.equal(redone, true);
  assert.equal(store.getActivePage().panels.length, 1);
  assert.equal(store.state.detectionOptions.gutterMode, 'black');
  assert.equal(store.state.detectionOptions.sensitivity, 80);
  assert.equal(store.state.detectionOptions.borderColors.length, 1);
});

test('store defaults readingOrder to ltr and clearActivePanels supports instant undo', () => {
  const store = createStore();
  assert.equal(store.state.detectionOptions.readingOrder, 'ltr');

  store.addPages([
    {
      id: 'page-1',
      name: 'test.png',
      image: null,
      width: 300,
      height: 300,
      thumbUrl: null,
      rgba: null,
      panels: [
        { id: 'p1', points: makeRect(10, 10, 100, 100) },
        { id: 'p2', points: makeRect(120, 10, 220, 100) },
      ],
    },
  ]);

  assert.equal(store.clearActivePanels(), true);
  assert.equal(store.getActivePage().panels.length, 0);
  assert.equal(store.clearActivePanels(), false);

  assert.equal(store.undo(), true);
  assert.equal(store.getActivePage().panels.length, 2);
});
