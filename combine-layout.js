/**
 * Pure Justified Grid layout computation for combining multiple images.
 * Scales smaller images up proportionally to match row height and row width
 * without distortion, cropping, or uneven outer edges.
 */

/**
 * Slices a flat slot list into non-empty rows of images.
 * @param {Array<any>} slots
 * @param {number} cols
 * @param {number} rowsCount
 * @returns {Array<Array<any>>}
 */
export function buildRowsFromSlots(slots, cols, rowsCount) {
    if (!Number.isInteger(cols) || cols < 1) {
        throw new Error('Columns must be a positive integer.');
    }
    if (!Number.isInteger(rowsCount) || rowsCount < 1) {
        throw new Error('Rows must be a positive integer.');
    }
    if (!Array.isArray(slots)) {
        throw new Error('Slots must be an array.');
    }

    const nonEmptyRows = [];
    for (let r = 0; r < rowsCount; r++) {
        const rowItems = [];
        for (let c = 0; c < cols; c++) {
            const item = slots[r * cols + c];
            if (item !== null && item !== undefined) {
                rowItems.push(item);
            }
        }
        if (rowItems.length > 0) {
            nonEmptyRows.push(rowItems);
        }
    }
    return nonEmptyRows;
}

/**
 * Computes justified grid dimensions and pixel placement rectangles.
 * @param {Array<Array<{width: number, height: number}>>} rows
 * @param {{gap?: number, maxSide?: number}} [options]
 * @returns {{width: number, height: number, scale: number, gap: number, placements: Array<{item: any, row: number, col: number, x: number, y: number, width: number, height: number}>}}
 */
export function computeJustifiedGridLayout(rows, { gap = 10, maxSide = 3840 } = {}) {
    if (!Array.isArray(rows)) {
        throw new Error('Rows must be an array.');
    }

    const activeRows = rows.filter(row => Array.isArray(row) && row.length > 0);
    if (activeRows.length === 0) {
        throw new Error('Select at least one image to combine.');
    }

    const safeGap = Math.max(0, Math.round(Number(gap) || 0));
    const safeMaxSide = Math.max(1, Math.round(Number(maxSide) || 3840));

    // Pass 1: Equalize heights within each row by scaling shorter images up.
    const rowCalcs = activeRows.map(row => {
        for (const item of row) {
            if (
                !item ||
                !Number.isFinite(item.width) ||
                !Number.isFinite(item.height) ||
                item.width <= 0 ||
                item.height <= 0
            ) {
                throw new Error('All selected images must have positive finite dimensions.');
            }
        }

        const rowBaseH = Math.max(...row.map(item => item.height));
        let contentW = 0;
        const scaledItems = row.map(item => {
            const scale = rowBaseH / item.height;
            const scaledW = item.width * scale;
            contentW += scaledW;
            return { original: item, scaledW, w: scaledW };
        });

        const gapW = (row.length - 1) * safeGap;
        const totalW = contentW + gapW;
        return { rowBaseH, contentW, gapW, totalW, items: scaledItems, finalRowH: rowBaseH };
    });

    // Pass 2: Justify every row to the widest row's total width (including gaps).
    const targetTotalW = Math.max(...rowCalcs.map(r => r.totalW));
    for (const rc of rowCalcs) {
        const availW = Math.max(1, targetTotalW - rc.gapW);
        const rowScale = availW / rc.contentW;
        rc.finalRowH = rc.rowBaseH * rowScale;
        for (const item of rc.items) {
            item.w = item.scaledW * rowScale;
        }
    }

    // Pass 3: Enforce maxSide cap while preserving proportions.
    const rawW = targetTotalW;
    const rawH =
        rowCalcs.reduce((sum, rc) => sum + rc.finalRowH, 0) +
        (rowCalcs.length - 1) * safeGap;
    const fitScale = Math.max(rawW, rawH) > safeMaxSide ? safeMaxSide / Math.max(rawW, rawH) : 1;

    const canvasWidth = Math.max(1, Math.round(rawW * fitScale));
    const canvasHeight = Math.max(1, Math.round(rawH * fitScale));
    const scaledGap = safeGap * fitScale;

    // Pass 4: Compute integer placement rectangles flush with outer edges.
    const placements = [];
    let cursorY = 0;
    for (let ri = 0; ri < rowCalcs.length; ri++) {
        const rc = rowCalcs[ri];
        const isLastRow = ri === rowCalcs.length - 1;
        const y = Math.round(cursorY);
        const rowBottom = isLastRow ? canvasHeight : Math.round(cursorY + rc.finalRowH * fitScale);
        const drawH = Math.max(1, rowBottom - y);

        let cursorX = 0;
        for (let ci = 0; ci < rc.items.length; ci++) {
            const item = rc.items[ci];
            const isLastCol = ci === rc.items.length - 1;
            const x = Math.round(cursorX);
            const cellRight = isLastCol ? canvasWidth : Math.round(cursorX + item.w * fitScale);
            const drawW = Math.max(1, cellRight - x);

            placements.push({
                item: item.original,
                row: ri,
                col: ci,
                x,
                y,
                width: drawW,
                height: drawH,
            });

            cursorX += item.w * fitScale + scaledGap;
        }

        cursorY += rc.finalRowH * fitScale + scaledGap;
    }

    return {
        width: canvasWidth,
        height: canvasHeight,
        scale: fitScale,
        gap: scaledGap,
        placements,
    };
}
