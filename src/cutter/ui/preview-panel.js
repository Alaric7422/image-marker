import {
  canvasToBlob,
  copyCanvasToClipboard,
  downloadBlob,
  formatPanelFilename,
  renderPanelToCanvas,
} from '../core/crop-exporter.js';
import { polygonBounds } from '../core/geometry.js';

export function createPreviewPanel({ listEl, countEl, store, onToast, onSendPanelToMarker }) {
  let renderTimer = null;
  let dragFromIndex = -1;

  function scheduleRender(immediate = false) {
    if (renderTimer) clearTimeout(renderTimer);
    if (immediate) {
      renderNow();
    } else {
      renderTimer = setTimeout(renderNow, 120);
    }
  }

  function clearDropIndicators() {
    listEl.querySelectorAll('.panel-card').forEach((c) => {
      c.classList.remove('drop-before', 'drop-after');
    });
  }

  function renderNow() {
    const page = store.getActivePage();
    listEl.innerHTML = '';

    if (!page) {
      countEl.textContent = '0 ช่อง';
      listEl.innerHTML = '<div class="empty-sidebar-msg">ยังไม่ได้เปิดภาพมังงะ</div>';
      return;
    }

    const total = page.panels.length;
    countEl.textContent = `${total} ช่อง`;

    if (total === 0) {
      listEl.innerHTML =
        '<div class="empty-sidebar-msg">ยังไม่มีกรอบช่อง<br>กด "ตรวจจับอัตโนมัติ" หรือใช้เครื่องมือวาดกรอบ</div>';
      return;
    }

    const { format, background } = store.state.exportOptions;

    page.panels.forEach((panel, idx) => {
      const isSelected = store.state.selectedPanelIds.has(panel.id);
      const card = document.createElement('div');
      card.className = `panel-card${isSelected ? ' selected' : ''}`;
      card.dataset.panelId = panel.id;
      card.dataset.index = String(idx);
      card.draggable = true;

      const dragHandle = document.createElement('div');
      dragHandle.className = 'drag-handle';
      dragHandle.title = 'ลากเพื่อสลับลำดับ';
      dragHandle.textContent = '⋮⋮';

      const thumbWrap = document.createElement('div');
      thumbWrap.className = `panel-thumb-wrap${background === 'transparent' ? ' checkerboard' : ''}`;

      const cropped = renderPanelToCanvas(page.image, panel.points, { background });
      cropped.className = 'panel-thumb-canvas';
      thumbWrap.appendChild(cropped);

      const meta = document.createElement('div');
      meta.className = 'panel-meta';

      const b = polygonBounds(panel.points);
      const w = Math.max(1, Math.round(b.width));
      const h = Math.max(1, Math.round(b.height));

      const titleRow = document.createElement('div');
      titleRow.className = 'panel-title-row';
      titleRow.innerHTML = `<span class="panel-badge">#${idx + 1}</span><span class="panel-dims">${w}×${h} px</span>`;

      const actions = document.createElement('div');
      actions.className = 'panel-actions';

      const btnUp = document.createElement('button');
      btnUp.type = 'button';
      btnUp.title = 'เลื่อนขึ้น';
      btnUp.textContent = '↑';
      btnUp.disabled = idx === 0;
      btnUp.addEventListener('click', (e) => {
        e.stopPropagation();
        store.reorderPanel(idx, idx - 1);
      });

      const btnDown = document.createElement('button');
      btnDown.type = 'button';
      btnDown.title = 'เลื่อนลง';
      btnDown.textContent = '↓';
      btnDown.disabled = idx === total - 1;
      btnDown.addEventListener('click', (e) => {
        e.stopPropagation();
        store.reorderPanel(idx, idx + 1);
      });

      const btnCopy = document.createElement('button');
      btnCopy.type = 'button';
      btnCopy.className = 'btn-accent-soft';
      btnCopy.title = 'คัดลอกภาพช่องนี้ (Ctrl+C)';
      btnCopy.textContent = 'คัดลอก';
      btnCopy.addEventListener('click', async (e) => {
        e.stopPropagation();
        try {
          const full = renderPanelToCanvas(page.image, panel.points, { background });
          await copyCanvasToClipboard(full);
          onToast?.(`คัดลอกช่อง #${idx + 1} แล้ว (Ctrl+V ไปวางใช้งานได้เลย)`, 'success');
        } catch (err) {
          onToast?.(err.message || 'คัดลอกไม่สำเร็จ', 'error');
        }
      });

      const btnSave = document.createElement('button');
      btnSave.type = 'button';
      btnSave.title = 'บันทึกช่องนี้เป็นไฟล์';
      btnSave.textContent = 'บันทึก';
      btnSave.addEventListener('click', async (e) => {
        e.stopPropagation();
        try {
          const full = renderPanelToCanvas(page.image, panel.points, { background });
          const blob = await canvasToBlob(full, format, 0.92);
          const filename = formatPanelFilename(page.name, idx, format);
          downloadBlob(blob, filename);
          onToast?.(`บันทึก ${filename} แล้ว`, 'success');
        } catch (err) {
          onToast?.(err.message || 'บันทึกไม่สำเร็จ', 'error');
        }
      });

      const btnSendMarker = document.createElement('button');
      btnSendMarker.type = 'button';
      btnSendMarker.className = 'btn-send-marker';
      btnSendMarker.title = 'ส่งช่องนี้เข้า Image Marker (อยู่หน้านี้ต่อ)';
      btnSendMarker.textContent = '→ Marker';
      btnSendMarker.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!onSendPanelToMarker || btnSendMarker.disabled) return;
        btnSendMarker.disabled = true;
        try {
          await onSendPanelToMarker(page, panel, idx);
        } catch (err) {
          onToast?.(err.message || 'ส่งเข้า Image Marker ไม่สำเร็จ', 'error');
        } finally {
          btnSendMarker.disabled = false;
        }
      });

      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'btn-danger-soft';
      btnDel.title = 'ลบช่องนี้';
      btnDel.textContent = '✕';
      btnDel.addEventListener('click', (e) => {
        e.stopPropagation();
        store.deletePanel(panel.id);
      });

      actions.append(btnUp, btnDown, btnSendMarker, btnCopy, btnSave, btnDel);
      meta.append(titleRow, actions);
      card.append(dragHandle, thumbWrap, meta);

      card.addEventListener('click', (e) => {
        store.selectPanel(panel.id, e.shiftKey);
      });

      // Drag & Drop Reorder
      card.addEventListener('dragstart', (e) => {
        dragFromIndex = idx;
        card.classList.add('dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', String(idx));
        }
      });

      card.addEventListener('dragover', (e) => {
        if (dragFromIndex === -1 || dragFromIndex === idx) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        clearDropIndicators();
        const rect = card.getBoundingClientRect();
        const isBefore = e.clientY < rect.top + rect.height * 0.5;
        card.classList.add(isBefore ? 'drop-before' : 'drop-after');
      });

      card.addEventListener('dragleave', (e) => {
        if (!card.contains(e.relatedTarget)) {
          card.classList.remove('drop-before', 'drop-after');
        }
      });

      card.addEventListener('drop', (e) => {
        e.preventDefault();
        const rect = card.getBoundingClientRect();
        const isBefore = e.clientY < rect.top + rect.height * 0.5;
        clearDropIndicators();
        if (dragFromIndex === -1 || dragFromIndex === idx) return;
        const desiredPos = isBefore ? idx : idx + 1;
        const toIndex = dragFromIndex < desiredPos ? desiredPos - 1 : desiredPos;
        const from = dragFromIndex;
        dragFromIndex = -1;
        if (from !== toIndex) {
          store.reorderPanel(from, toIndex);
        }
      });

      card.addEventListener('dragend', () => {
        dragFromIndex = -1;
        card.classList.remove('dragging');
        clearDropIndicators();
      });

      listEl.appendChild(card);
    });
  }

  return {
    scheduleRender,
    renderNow,
  };
}
