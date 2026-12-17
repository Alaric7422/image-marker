/**
 * Crop, render, copy, and download polygonal manga panels.
 */

import { polygonBounds } from './geometry.js';

/**
 * Render a polygonal region from an image onto an offscreen canvas.
 * @param {HTMLImageElement|HTMLCanvasElement} image
 * @param {Array<{x:number, y:number}>} points
 * @param {{ background?: 'transparent'|'white'|'black' }} options
 * @returns {HTMLCanvasElement}
 */
export function renderPanelToCanvas(image, points, options = {}) {
  const { background = 'transparent' } = options;
  const imgW = image.naturalWidth || image.width;
  const imgH = image.naturalHeight || image.height;
  const b = polygonBounds(points);

  const x = Math.max(0, Math.floor(b.minX));
  const y = Math.max(0, Math.floor(b.minY));
  const maxX = Math.min(imgW, Math.ceil(b.maxX));
  const maxY = Math.min(imgH, Math.ceil(b.maxY));
  const w = Math.max(1, maxX - x);
  const h = Math.max(1, maxY - y);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (background === 'white') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
  } else if (background === 'black') {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
  }

  ctx.save();
  ctx.beginPath();
  points.forEach((pt, idx) => {
    const lx = pt.x - x;
    const ly = pt.y - y;
    if (idx === 0) ctx.moveTo(lx, ly);
    else ctx.lineTo(lx, ly);
  });
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(image, -x, -y);
  ctx.restore();

  return canvas;
}

/**
 * Convert a canvas into a Blob.
 * @param {HTMLCanvasElement} canvas
 * @param {'image/png'|'image/webp'} mimeType
 * @param {number} quality
 * @returns {Promise<Blob>}
 */
export function canvasToBlob(canvas, mimeType = 'image/png', quality = 0.92) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('ไม่สามารถสร้างไฟล์ภาพได้'));
      },
      mimeType,
      quality
    );
  });
}

/**
 * Copy a rendered panel canvas to the system clipboard as PNG.
 * @param {HTMLCanvasElement} canvas
 */
export async function copyCanvasToClipboard(canvas) {
  if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
    throw new Error('เบราว์เซอร์ไม่รองรับการคัดลอกภาพลงคลิปบอร์ด');
  }
  const blob = await canvasToBlob(canvas, 'image/png');
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}

/**
 * Trigger a browser download for a Blob.
 * @param {Blob} blob
 * @param {string} filename
 */
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Strip file extension and sanitize a base filename.
 */
export function stripExtension(name) {
  return (name || 'page').replace(/\.[^/.]+$/, '').replace(/[\\/:*?"<>|]/g, '_');
}

/**
 * Format exported panel filename (e.g. page01_panel_01.png).
 */
export function formatPanelFilename(pageName, panelIndex, mimeType = 'image/png') {
  const base = stripExtension(pageName);
  const num = String(panelIndex + 1).padStart(2, '0');
  const ext = mimeType === 'image/webp' ? 'webp' : 'png';
  return `${base}_panel_${num}.${ext}`;
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => reject(new Error('ไม่สามารถอ่านข้อมูลภาพได้'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Convert a rendered panel canvas into an image entry source suitable for ImageEditor.
 * @param {HTMLCanvasElement} canvas
 * @param {'image/png'|'image/webp'} mimeType
 * @param {number} quality
 * @returns {Promise<{ image: HTMLImageElement, mimeType: string, originalDataUrl: string|null, originalSize: number }>}
 */
export async function canvasToImageSource(canvas, mimeType = 'image/png', quality = 0.92) {
  const blob = await canvasToBlob(canvas, mimeType, quality);
  const url = URL.createObjectURL(blob);
  const image = await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('ไม่สามารถถอดรหัสภาพช่องที่ตัดได้'));
    };
    img.src = url;
  });
  const originalDataUrl = await blobToDataUrl(blob).catch(() => null);
  return {
    image,
    mimeType: blob.type || mimeType,
    originalDataUrl,
    originalSize: blob.size,
  };
}
