import test from 'node:test';
import assert from 'node:assert/strict';
import { buildZipArchive, crc32 } from './zipBuilder';

test('crc32 matches standard IEEE 802.3 vector for "123456789"', () => {
  const bytes = new TextEncoder().encode('123456789');
  assert.equal(crc32(bytes), 0xcbf43926);
});

test('buildZipArchive generates valid PKZIP headers and embeds UTF-8 content', () => {
  const archive = buildZipArchive([
    { path: 'MonDashboard/App.xaml', content: '<Application />' },
    { path: 'MonDashboard/Models/AlertItem.cs', content: '// Alerte réseau à 90 °C' },
  ]);

  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);

  // Local file header signature PK\x03\x04
  assert.equal(view.getUint32(0, true), 0x04034b50);

  // End of Central Directory signature PK\x05\x06 at archive.length - 22
  const eocdOffset = archive.length - 22;
  assert.equal(view.getUint32(eocdOffset, true), 0x06054b50);
  // Total entries in EOCD
  assert.equal(view.getUint16(eocdOffset + 10, true), 2);

  // Central directory signature PK\x01\x02 at CD offset
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  assert.equal(view.getUint32(cdOffset, true), 0x02014b50);

  const decoded = new TextDecoder().decode(archive);
  assert.ok(decoded.includes('MonDashboard/App.xaml'));
  assert.ok(decoded.includes('Alerte réseau à 90 °C'));
});
