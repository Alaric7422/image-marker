import { buildRowsFromSlots, computeJustifiedGridLayout } from './combine-layout.js';

const MAX_GRID_DIM = 6;
const MAX_GAP_PX = 200;
const COMBINED_MAX_SIDE = 3840;
const PREVIEW_MAX_WIDTH = 540;
const PREVIEW_MAX_HEIGHT = 220;

function clampInt(value, min, max, fallback) {
    const parsed = parseInt(String(value), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
}

function truncateLabel(name, maxLen = 28) {
    if (name.length <= maxLen) return name;
    return name.slice(0, maxLen - 3) + '...';
}

function canvasToImage(canvas) {
    return new Promise((resolve, reject) => {
        canvas.toBlob(blob => {
            if (!blob) {
                reject(new Error('Could not generate the combined image.'));
                return;
            }
            const url = URL.createObjectURL(blob);
            const image = new Image();
            image.onload = () => {
                URL.revokeObjectURL(url);
                resolve(image);
            };
            image.onerror = () => {
                URL.revokeObjectURL(url);
                reject(new Error('Could not decode the generated combined image.'));
            };
            image.src = url;
        }, 'image/png');
    });
}

/**
 * Opens the Combine Images modal dialog and resolves with a new image entry source
 * (`{ name, image, mimeType: 'image/png', isCombined: true }`) or `null` if cancelled.
 *
 * @param {{ loadedImages: Array<any>, currentImageIndex: number, combinedCount?: number }} options
 * @returns {Promise<{ name: string, image: HTMLImageElement, mimeType: string, isCombined: boolean }|null>}
 */
export async function openCombineDialog({ loadedImages, currentImageIndex, combinedCount = 0 }) {
    if (!Array.isArray(loadedImages) || loadedImages.length === 0) {
        return null;
    }

    const dialog = document.getElementById('combineImagesDialog');
    const form = document.getElementById('combineForm');
    const presetsContainer = document.getElementById('combinePresets');
    const colsInput = document.getElementById('combineColsInput');
    const rowsInput = document.getElementById('combineRowsInput');
    const autoFillBtn = document.getElementById('combineAutoFillBtn');
    const slotsGrid = document.getElementById('combineSlotsGrid');
    const gapInput = document.getElementById('combineGapInput');
    const bgColorInput = document.getElementById('combineBgColorInput');
    const nameInput = document.getElementById('combineNameInput');
    const previewCanvas = document.getElementById('combinePreviewCanvas');
    const previewInfo = document.getElementById('combinePreviewInfo');
    const errorEl = document.getElementById('combineError');
    const cancelBtn = document.getElementById('combineCancelBtn');
    const confirmBtn = document.getElementById('combineConfirmBtn');

    const previousFocus = document.activeElement;
    const ac = new AbortController();
    const { signal } = ac;

    const startIdx =
        currentImageIndex >= 0 && currentImageIndex < loadedImages.length ? currentImageIndex : 0;
    const nextCombinedNum = combinedCount + 1;

    let cols = loadedImages.length >= 2 ? 2 : 1;
    let rowsCount = 1;
    let slots =
        loadedImages.length >= 2
            ? [startIdx, (startIdx + 1) % loadedImages.length]
            : [startIdx];
    let gap = 10;
    let backgroundColor = '#ffffff';
    let userEditedName = false;
    let isSubmitting = false;

    const getSuggestedName = () => `Combined_${cols}x${rowsCount}_${nextCombinedNum}`;

    const syncPresetButtons = () => {
        const presetButtons = presetsContainer.querySelectorAll('.combine-preset-btn');
        for (const btn of presetButtons) {
            const pCols = Number(btn.dataset.cols);
            const pRows = Number(btn.dataset.rows);
            btn.classList.toggle('active-preset', pCols === cols && pRows === rowsCount);
        }
    };

    const syncSuggestedName = () => {
        if (!userEditedName) {
            nameInput.value = getSuggestedName();
        }
        nameInput.placeholder = getSuggestedName();
    };

    const resizeSlots = (newCols, newRows) => {
        const newCount = newCols * newRows;
        const nextSlots = new Array(newCount).fill(null);
        const keepCount = Math.min(slots.length, newCount);
        for (let i = 0; i < keepCount; i++) {
            nextSlots[i] = slots[i];
        }

        if (newCount > slots.length) {
            const used = new Set(nextSlots.filter(idx => idx !== null));
            let cursor = 0;
            for (let i = slots.length; i < newCount; i++) {
                let picked = null;
                while (cursor < loadedImages.length) {
                    const candidate = (startIdx + cursor) % loadedImages.length;
                    cursor++;
                    if (!used.has(candidate)) {
                        picked = candidate;
                        used.add(candidate);
                        break;
                    }
                }
                nextSlots[i] = picked;
            }
        }
        slots = nextSlots;
    };

    const buildSlotItemsRows = () => {
        const slotItems = slots.map(idx => {
            if (idx === null || idx < 0 || idx >= loadedImages.length) return null;
            const entry = loadedImages[idx];
            return {
                index: idx,
                entry,
                width: entry.image.naturalWidth,
                height: entry.image.naturalHeight,
            };
        });
        return buildRowsFromSlots(slotItems, cols, rowsCount);
    };

    const renderPreview = () => {
        errorEl.textContent = '';
        const activeRows = buildSlotItemsRows();
        const pCtx = previewCanvas.getContext('2d');

        if (activeRows.length === 0) {
            previewCanvas.width = 300;
            previewCanvas.height = 120;
            pCtx.fillStyle = '#141517';
            pCtx.fillRect(0, 0, previewCanvas.width, previewCanvas.height);
            previewInfo.textContent = 'Select at least 1 image';
            confirmBtn.disabled = true;
            return;
        }

        const layout = computeJustifiedGridLayout(activeRows, { gap, maxSide: COMBINED_MAX_SIDE });
        const count = layout.placements.length;
        previewInfo.textContent = `Output: ${layout.width} × ${layout.height} px · ${count} image${count === 1 ? '' : 's'}`;
        confirmBtn.disabled = isSubmitting;

        const pScale = Math.min(1, PREVIEW_MAX_WIDTH / layout.width, PREVIEW_MAX_HEIGHT / layout.height);
        previewCanvas.width = Math.max(1, Math.round(layout.width * pScale));
        previewCanvas.height = Math.max(1, Math.round(layout.height * pScale));

        pCtx.fillStyle = backgroundColor;
        pCtx.fillRect(0, 0, previewCanvas.width, previewCanvas.height);
        pCtx.imageSmoothingEnabled = true;
        pCtx.imageSmoothingQuality = 'high';

        for (const p of layout.placements) {
            pCtx.drawImage(
                p.item.entry.image,
                p.x * pScale,
                p.y * pScale,
                p.width * pScale,
                p.height * pScale
            );
        }
    };

    const populateSlotSelect = (selectEl, selectedIdx) => {
        const emptyOpt = document.createElement('option');
        emptyOpt.value = '';
        emptyOpt.textContent = '— Empty —';
        selectEl.appendChild(emptyOpt);

        const normalGroup = document.createElement('optgroup');
        normalGroup.label = 'Images';
        const combinedGroup = document.createElement('optgroup');
        combinedGroup.label = 'Combined Images';

        let normalNum = 0;
        let combinedNum = 0;
        loadedImages.forEach((entry, realIdx) => {
            const opt = document.createElement('option');
            opt.value = String(realIdx);
            opt.title = entry.name;
            if (entry.isCombined) {
                combinedNum++;
                opt.textContent = `${combinedNum}. ${truncateLabel(entry.name)}`;
                combinedGroup.appendChild(opt);
            } else {
                normalNum++;
                opt.textContent = `${normalNum}. ${truncateLabel(entry.name)}`;
                normalGroup.appendChild(opt);
            }
        });

        if (normalGroup.children.length > 0) {
            selectEl.appendChild(normalGroup);
        }
        if (combinedGroup.children.length > 0) {
            selectEl.appendChild(combinedGroup);
        }

        selectEl.value = selectedIdx === null ? '' : String(selectedIdx);
    };

    const renderSlots = () => {
        slotsGrid.innerHTML = '';
        slotsGrid.style.gridTemplateColumns = `repeat(${cols}, minmax(130px, 1fr))`;

        slots.forEach((selectedIdx, slotIndex) => {
            const card = document.createElement('div');
            card.className = 'combine-slot-card';
            card.dataset.slotIndex = String(slotIndex);

            const header = document.createElement('div');
            header.className = 'combine-slot-header';

            const title = document.createElement('span');
            title.className = 'combine-slot-title';
            title.textContent = `#${slotIndex + 1}`;
            header.appendChild(title);

            const actions = document.createElement('div');
            actions.className = 'combine-slot-actions';

            const swapLeftBtn = document.createElement('button');
            swapLeftBtn.type = 'button';
            swapLeftBtn.textContent = '◀';
            swapLeftBtn.title = 'Swap with previous slot';
            swapLeftBtn.setAttribute('aria-label', `Swap slot ${slotIndex + 1} left`);
            swapLeftBtn.disabled = slotIndex === 0;
            swapLeftBtn.addEventListener('click', () => {
                const temp = slots[slotIndex - 1];
                slots[slotIndex - 1] = slots[slotIndex];
                slots[slotIndex] = temp;
                renderSlots();
                renderPreview();
            }, { signal });

            const swapRightBtn = document.createElement('button');
            swapRightBtn.type = 'button';
            swapRightBtn.textContent = '▶';
            swapRightBtn.title = 'Swap with next slot';
            swapRightBtn.setAttribute('aria-label', `Swap slot ${slotIndex + 1} right`);
            swapRightBtn.disabled = slotIndex === slots.length - 1;
            swapRightBtn.addEventListener('click', () => {
                const temp = slots[slotIndex + 1];
                slots[slotIndex + 1] = slots[slotIndex];
                slots[slotIndex] = temp;
                renderSlots();
                renderPreview();
            }, { signal });

            const clearBtn = document.createElement('button');
            clearBtn.type = 'button';
            clearBtn.textContent = '×';
            clearBtn.title = 'Clear slot';
            clearBtn.setAttribute('aria-label', `Clear slot ${slotIndex + 1}`);
            clearBtn.disabled = selectedIdx === null;
            clearBtn.addEventListener('click', () => {
                slots[slotIndex] = null;
                renderSlots();
                renderPreview();
            }, { signal });

            actions.append(swapLeftBtn, swapRightBtn, clearBtn);
            header.appendChild(actions);
            card.appendChild(header);

            const select = document.createElement('select');
            select.className = 'combine-slot-select';
            select.setAttribute('aria-label', `Image for slot ${slotIndex + 1}`);
            populateSlotSelect(select, selectedIdx);
            select.addEventListener('change', () => {
                slots[slotIndex] = select.value === '' ? null : parseInt(select.value, 10);
                renderSlots();
                renderPreview();
            }, { signal });
            card.appendChild(select);

            const dimsEl = document.createElement('div');
            dimsEl.className = 'combine-slot-dims';
            if (selectedIdx !== null && loadedImages[selectedIdx]) {
                const img = loadedImages[selectedIdx].image;
                dimsEl.textContent = `${img.naturalWidth} × ${img.naturalHeight} px`;
            } else {
                dimsEl.textContent = 'Empty';
            }
            card.appendChild(dimsEl);

            slotsGrid.appendChild(card);
        });
    };

    const setGridDimensions = (newCols, newRows) => {
        const clampedCols = clampInt(newCols, 1, MAX_GRID_DIM, cols);
        const clampedRows = clampInt(newRows, 1, MAX_GRID_DIM, rowsCount);
        cols = clampedCols;
        rowsCount = clampedRows;
        colsInput.value = String(cols);
        rowsInput.value = String(rowsCount);
        resizeSlots(cols, rowsCount);
        syncPresetButtons();
        syncSuggestedName();
        renderSlots();
        renderPreview();
    };

    // Initialize UI values
    colsInput.value = String(cols);
    rowsInput.value = String(rowsCount);
    gapInput.value = String(gap);
    bgColorInput.value = backgroundColor;
    syncPresetButtons();
    syncSuggestedName();
    renderSlots();
    renderPreview();

    dialog.showModal();
    confirmBtn.focus();

    try {
        return await new Promise(resolve => {
            const closeWith = value => resolve(value);

            const onCancel = event => {
                event.preventDefault();
                if (!isSubmitting) {
                    closeWith(null);
                }
            };

            dialog.addEventListener('cancel', onCancel, { signal });
            cancelBtn.addEventListener('click', onCancel, { signal });

            presetsContainer.addEventListener('click', event => {
                const btn = event.target.closest('.combine-preset-btn');
                if (!btn) return;
                setGridDimensions(Number(btn.dataset.cols), Number(btn.dataset.rows));
            }, { signal });

            colsInput.addEventListener('change', () => {
                setGridDimensions(colsInput.value, rowsCount);
            }, { signal });

            rowsInput.addEventListener('change', () => {
                setGridDimensions(cols, rowsInput.value);
            }, { signal });

            autoFillBtn.addEventListener('click', () => {
                const fillCount = Math.min(slots.length, loadedImages.length);
                const nextSlots = new Array(slots.length).fill(null);
                for (let i = 0; i < fillCount; i++) {
                    nextSlots[i] = (startIdx + i) % loadedImages.length;
                }
                slots = nextSlots;
                renderSlots();
                renderPreview();
            }, { signal });

            gapInput.addEventListener('input', () => {
                gap = clampInt(gapInput.value, 0, MAX_GAP_PX, 0);
                renderPreview();
            }, { signal });

            gapInput.addEventListener('change', () => {
                gap = clampInt(gapInput.value, 0, MAX_GAP_PX, 10);
                gapInput.value = String(gap);
                renderPreview();
            }, { signal });

            bgColorInput.addEventListener('input', () => {
                backgroundColor = bgColorInput.value || '#ffffff';
                renderPreview();
            }, { signal });

            nameInput.addEventListener('input', () => {
                userEditedName = nameInput.value.trim().length > 0;
            }, { signal });

            form.addEventListener('submit', async event => {
                event.preventDefault();
                if (isSubmitting) return;

                const activeRows = buildSlotItemsRows();
                if (activeRows.length === 0) {
                    errorEl.textContent = 'Select at least one image to combine.';
                    return;
                }

                isSubmitting = true;
                confirmBtn.disabled = true;
                errorEl.textContent = '';

                const offscreen = document.createElement('canvas');
                try {
                    const layout = computeJustifiedGridLayout(activeRows, {
                        gap,
                        maxSide: COMBINED_MAX_SIDE,
                    });
                    offscreen.width = layout.width;
                    offscreen.height = layout.height;
                    const ctx = offscreen.getContext('2d');
                    ctx.fillStyle = backgroundColor;
                    ctx.fillRect(0, 0, offscreen.width, offscreen.height);
                    ctx.imageSmoothingEnabled = true;
                    ctx.imageSmoothingQuality = 'high';

                    for (const p of layout.placements) {
                        ctx.drawImage(p.item.entry.image, p.x, p.y, p.width, p.height);
                    }

                    const image = await canvasToImage(offscreen);
                    const rawName = nameInput.value.trim() || getSuggestedName();
                    const finalName = /\.png$/i.test(rawName) ? rawName : `${rawName}.png`;

                    closeWith({
                        name: finalName,
                        image,
                        mimeType: 'image/png',
                        isCombined: true,
                    });
                } catch (err) {
                    errorEl.textContent = err.message || 'Failed to combine images.';
                    isSubmitting = false;
                    confirmBtn.disabled = false;
                } finally {
                    offscreen.width = 0;
                    offscreen.height = 0;
                }
            }, { signal });
        });
    } finally {
        ac.abort();
        if (dialog.open) {
            dialog.close();
        }
        if (previousFocus && typeof previousFocus.focus === 'function') {
            previousFocus.focus();
        }
    }
}
