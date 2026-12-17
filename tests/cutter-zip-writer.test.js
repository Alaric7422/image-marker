import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32, createZipBytes } from '../src/cutter/core/zip-writer.js';

test('crc32 matches standard IEEE test vector "123456789"', () => {
  const bytes = new TextEncoder().encode('123456789');
  assert.equal(crc32(bytes), 0xcbf43926);
});

test('createZipBytes produces valid PKZIP headers and EOCD for multiple entries', () => {
  const enc = new TextEncoder();
  const entries = [
    { name: 'panel_01.png', data: enc.encode('FAKEPNG1') },
    { name: 'panel_02.png', data: enc.encode('FAKEPNG222') },
  ];
  const zip = createZipBytes(entries);
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);

  // Local file header signature PK\x03\x04 at offset 0
  assert.equal(view.getUint32(0, true), 0x04034b50);

  // End of Central Directory signature PK\x05\x06 at length - 22
  const eocdOffset = zip.length - 22;
  assert.equal(view.getUint32(eocdOffset, true), 0x06054b50);
  assert.equal(view.getUint16(eocdOffset + 8, true), 2);
  assert.equal(view.getUint16(eocdOffset + 10, true), 2);

  // Filenames appear inside archive
  const asText = new TextDecoder().decode(zip);
  assert.ok(asText.includes('panel_01.png'));
  assert.ok(asText.includes('panel_02.png'));
});
