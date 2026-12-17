/**
 * Collapsible right image sidebar for Image Marker mode.
 * Starts collapsed on both desktop and mobile viewports.
 */

function getOrCreateThumbDataUrl(entry) {
  if (entry._thumbDataUrl) return entry._thumbDataUrl;
  const img = entry.image;
  const maxDim = 148;
  const w = img?.naturalWidth || img?.width || 1;
  const h = img?.naturalHeight || img?.height || 1;
  const scale = Math.min(1, maxDim / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  let dataUrl = '';
  try {
    dataUrl = canvas.toDataURL('image/webp', 0.82);
  } catch {
    dataUrl = '';
  }
  if (!dataUrl || !dataUrl.startsWith('data:image/webp')) {
    dataUrl = canvas.toDataURL('image/png');
  }
  canvas.width = 0;
  canvas.height = 0;
  entry._thumbDataUrl = dataUrl;
  return dataUrl;
}

function countMarkersByMode(history) {
  let countA = 0;
  let countB = 0;
  if (Array.isArray(history)) {
    for (const m of history) {
      if (m.mode === 'A') countA++;
      else if (m.mode === 'B') countB++;
    }
  }
  return { countA, countB };
}

export function createMarkerSidebar({
  sidebarEl,
  backdropEl,
  toggleBtn,
  toggleArrowEl,
  toggleCountEl,
  listEl,
  headerCountEl,
  combineBtn,
  sendAllBtn,
  onSelect,
  onReorder,
  onDelete,
  onSendOneToCutter,
  onSendAllToCutter,
  onCombine,
}) {
  const narrowMedia = window.matchMedia('(max-width: 820px)');
  let open = false;
  let dragFromIndex = -1;

  function applyState() {
    sidebarEl.classList.toggle('collapsed', !open);
    toggleBtn.setAttribute('aria-expanded', String(open));
    toggleArrowEl.textContent = open ? '▶' : '◀';
    backdropEl.classList.toggle('hidden', !(open && narrowMedia.matches));
  }

  function setOpen(next) {
    open = Boolean(next);
    applyState();
  }

  function toggle() {
    setOpen(!open);
  }

  function closeIfNarrow() {
    if (narrowMedia.matches && open) {
      setOpen(false);
      return true;
    }
    return false;
  }

  narrowMedia.addEventListener('change', (e) => {
    if (e.matches && open) {
      setOpen(false);
    } else {
      applyState();
    }
  });

  toggleBtn.addEventListener('click', () => toggle());
  backdropEl.addEventListener('click', () => setOpen(false));
  combineBtn.addEventListener('click', () => onCombine?.());
  sendAllBtn.addEventListener('click', () => onSendAllToCutter?.());

  function clearDropIndicators() {
    listEl.querySelectorAll('.marker-image-card').forEach((c) => {
      c.classList.remove('drop-before', 'drop-after');
    });
  }

  function updateBadge(totalCount) {
    toggleCountEl.textContent = String(totalCount);
    toggleCountEl.classList.toggle('zero', totalCount === 0);
    headerCountEl.textContent = `${totalCount} รูป`;
    combineBtn.disabled = totalCount === 0;
    sendAllBtn.disabled = totalCount === 0;
  }

  function render(loadedImages, currentImageIndex) {
    const items = Array.isArray(loadedImages) ? loadedImages : [];
    updateBadge(items.length);
    listEl.innerHTML = '';

    if (items.length === 0) {
      listEl.innerHTML =
        '<div class="marker-empty-sidebar-msg">ยังไม่ได้เปิดรูปภาพ<br>กด Open / PDF, Paste หรือลากไฟล์มาวาง</div>';
      return;
    }

    items.forEach((entry, idx) => {
      const isSelected = idx === currentImageIndex;
      const card = document.createElement('div');
      card.className = `marker-image-card${isSelected ? ' selected' : ''}`;
      card.dataset.index = String(idx);
      card.draggable = true;

      const dragHandle = document.createElement('div');
      dragHandle.className = 'drag-handle';
      dragHandle.title = 'ลากเพื่อสลับลำดับ';
      dragHandle.textContent = '⋮⋮';

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'marker-thumb-wrap checkerboard';
      const thumbImg = document.createElement('img');
      thumbImg.className = 'marker-thumb-img';
      thumbImg.src = getOrCreateThumbDataUrl(entry);
      thumbImg.alt = entry.name || `Image ${idx + 1}`;
      thumbImg.draggable = false;
      thumbWrap.appendChild(thumbImg);

      const meta = document.createElement('div');
      meta.className = 'marker-card-meta';

      const titleRow = document.createElement('div');
      titleRow.className = 'marker-card-title-row';

      const badge = document.createElement('span');
      badge.className = 'marker-card-badge';
      badge.textContent = `${entry.isCombined ? '🧩 ' : ''}#${idx + 1}`;

      const dims = document.createElement('span');
      dims.className = 'marker-card-dims';
      const w = entry.image?.naturalWidth || 0;
      const h = entry.image?.naturalHeight || 0;
      dims.textContent = `${w}×${h}`;

      const countsWrap = document.createElement('span');
      countsWrap.className = 'marker-card-counts';
      const { countA, countB } = countMarkersByMode(entry.history);
      if (countA > 0) {
        const pillA = document.createElement('span');
        pillA.className = 'marker-count-pill pill-a';
        pillA.textContent = `A:${countA}`;
        countsWrap.appendChild(pillA);
      }
      if (countB > 0) {
        const pillB = document.createElement('span');
        pillB.className = 'marker-count-pill pill-b';
        pillB.textContent = `B:${countB}`;
        countsWrap.appendChild(pillB);
      }
      if (countA === 0 && countB === 0) {
        const zeroPill = document.createElement('span');
        zeroPill.className = 'marker-count-zero';
        zeroPill.textContent = '0 มาร์ก';
        countsWrap.appendChild(zeroPill);
      }

      titleRow.append(badge, dims, countsWrap);

      const nameEl = document.createElement('div');
      nameEl.className = 'marker-card-name';
      nameEl.textContent = entry.name || `Image ${idx + 1}`;
      nameEl.title = entry.name || '';

      const actions = document.createElement('div');
      actions.className = 'marker-card-actions';

      const btnSendCutter = document.createElement('button');
      btnSendCutter.type = 'button';
      btnSendCutter.className = 'btn-accent-soft';
      btnSendCutter.title = 'ส่งภาพต้นฉบับนี้ไปตัดช่อง (Panel Cutter)';
      btnSendCutter.textContent = '✂️ ส่งไป Cutter';
      btnSendCutter.addEventListener('click', (e) => {
        e.stopPropagation();
        onSendOneToCutter?.(idx);
      });

      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'btn-danger-soft';
      btnDel.title = 'ลบภาพนี้';
      btnDel.textContent = '✕';
      btnDel.addEventListener('click', (e) => {
        e.stopPropagation();
        onDelete?.(idx);
      });

      actions.append(btnSendCutter, btnDel);
      meta.append(titleRow, nameEl, actions);
      card.append(dragHandle, thumbWrap, meta);

      card.addEventListener('click', () => {
        onSelect?.(idx);
      });

      card.addEventListener('dragstart', (e) => {
        dragFromIndex = idx;
        card.classList.add('dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/x-marker-card-index', String(idx));
        }
      });

      card.addEventListener('dragover', (e) => {
        if (dragFromIndex === -1 || dragFromIndex === idx) return;
        if (e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        e.stopPropagation();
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
        if (e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        e.stopPropagation();
        const rect = card.getBoundingClientRect();
        const isBefore = e.clientY < rect.top + rect.height * 0.5;
        clearDropIndicators();
        if (dragFromIndex === -1 || dragFromIndex === idx) return;
        const desiredPos = isBefore ? idx : idx + 1;
        const toIndex = dragFromIndex < desiredPos ? desiredPos - 1 : desiredPos;
        const from = dragFromIndex;
        dragFromIndex = -1;
        if (from !== toIndex) {
          onReorder?.(from, toIndex);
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

  applyState();

  return {
    isOpen: () => open,
    setOpen,
    toggle,
    closeIfNarrow,
    render,
  };
}
