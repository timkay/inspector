import { base64, decodeBase64Quartets } from '../../js/base64.js';
export { base64 };
import { parsePath } from '../../js/node/path-parse.js';
import { File } from '../../js/nicotine/file.js';
import {Adapter as FileSystem} from './adapter/files.js';
import { wide } from '../../js/nicotine/text.js';

const windows = nicotine.platform === 'windows';
const libc = Native.library(windows ? 'ucrtbase.dll' : ['macos', 'ios'].includes(nicotine.platform) ? '/usr/lib/libSystem.B.dylib' : nicotine.platform === 'android' ? 'libc.so' : 'libc.so.6');

// Reopen for each bounded read; switching selections leaves no open handles.
function diskRange(path, request, expectedSize) {
  const file = windows ? libc.ptr._wfopen(wide(path), wide('rb')) : libc.ptr.fopen(path, 'rb');
  if (Native.isNull(file)) throw Error('Cannot read selected file');
  try {
    const seek = (position, origin) => windows ? libc._fseeki64(file, BigInt(position), origin) : libc.fseek(file, BigInt(position), origin);
    if (seek(0, 2)) throw Error('Cannot seek selected file');
    const size = Number(windows ? libc.i64._ftelli64(file) : libc.i64.ftell(file));
    if (!Number.isSafeInteger(size) || size < 0) throw Error('Invalid file size');
    if (!request) return size;
    if (size !== expectedSize) throw Error('File size changed; reopen it');
    const {offset, length} = request;
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 ||
        length < 0 || length > 32 * 1048576 || offset + length > size) throw Error('Invalid file range');
    if (seek(offset, 0)) throw Error('Cannot seek selected file');
    const buffer = new ArrayBuffer(length);
    if (Number(libc.u64.fread(buffer, 1n, BigInt(length), file)) !== length) throw Error('Incomplete file read');
    return buffer;
  } finally { libc.fclose(file); }
}

export function readRange(app, request) {
  try {
    if (!app.rangeSource || request.source !== app.rangeSource.id) throw Error('This file is no longer selected');
    const {path, size} = app.rangeSource;
    const read = selected => diskRange(selected, request, size);
    const bytes = app.adapter?.readFile ? app.adapter.readFile(path, read) : read(path);
    return {id: request.id, bytes: base64(bytes)};
  } catch (error) { return {id: request.id, error: error.message}; }
}

function launchable(app, path, input) {
  if (nicotine.platform === 'android') return false;
  const lower = path.toLowerCase();
  if (lower.endsWith('.app')) return nicotine.platform === 'macos';
  const bytes = new Uint8Array(input);
  const ascii = (offset, count) => String.fromCharCode(...bytes.subarray(offset, offset + count));
  const footer = bytes.length >= 24 && ['NICOPK02', 'NICOPK03', 'NICOPK04', 'NICOPK05'].includes(ascii(bytes.length - 8, 8));
  if (lower.endsWith('.nic')) return footer;
  if (lower.endsWith('.com')) return nicotine.platform === 'windows';
  if (nicotine.platform === 'linux' && ascii(0, 4) === '\x7fELF' && bytes.length >= 20) {
    const little = bytes[5] === 1;
    const type = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(16, little);
    return type === 2 || type === 3;
  }
  if (nicotine.platform === 'windows' && (lower.endsWith('.exe') || ascii(0, 2) === 'MZ') && bytes.length >= 64) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const header = view.getUint32(60, true);
    return header + 24 <= bytes.length && view.getUint32(header, true) === 0x4550
      && !(view.getUint16(header + 22, true) & 0x2000);
  }
  const magic = ascii(0, 4);
  if (nicotine.platform === 'macos' && ['\xfe\xed\xfa\xce', '\xce\xfa\xed\xfe', '\xfe\xed\xfa\xcf', '\xcf\xfa\xed\xfe'].includes(magic) && bytes.length >= 16) {
    const little = magic === '\xce\xfa\xed\xfe' || magic === '\xcf\xfa\xed\xfe';
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(12, little) === 2;
  }
  return false;
}


export function decodeImageRequest(adapter, request) {
  try {
    const encoded = request.bytes;
    if (typeof encoded !== 'string' || encoded.length > 44739244 || encoded.length % 4 ||
        /[^A-Za-z0-9+/=]/.test(encoded)) throw Error('Invalid or oversized image preview request');
    const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0;
    if (encoded.slice(0, encoded.length - padding).includes('=')) throw Error('Invalid image encoding');
    const length = encoded.length / 4 * 3 - padding;
    if (length < 1 || length > 32 * 1048576) throw Error('Image exceeds the 32 MiB fallback input limit');
    const bytes = decodeBase64Quartets(encoded);
    const result = adapter.decodeImage(bytes.buffer);
    return {id: request.id, width: result.width, height: result.height,
      ...(result.png ? {png: base64(result.png)} : {pixels: base64(result.pixels)})};
  } catch (error) { return {id: request.id, error: String(error.message || error)}; }
}

// Inventory every bundle file without following links or executing any content.
export function readSelection(app, path, originalPath = path) {
  const selection = inspectPath(app, path);
  if (selection.size !== undefined) {
    const id = app.rangeSequence = (app.rangeSequence || 0) + 1;
    app.rangeSource = {id, path:originalPath, size:selection.size};
    selection.source = id;
  } else app.rangeSource = null;
  return selection;
}

function inspectPath(app, path) {
  const {base, root} = parsePath(path, windows);
  const name = base || root;
  // Android imports individual SAF documents; its file adapter deliberately
  // has no desktop directory traversal. Darwin and desktop selections can be folders.
  const filesystem = nicotine.platform === 'android' ? null : new FileSystem();
  if (!filesystem?.metadata(path, false)?.directory) {
    const size = diskRange(path);
    if (size > 128 * 1048576) return {name, size, launchable:false};
    const bytes = File.open(path).bytes();
    return {name, bytes: base64(bytes), launchable: launchable(app, path, bytes)};
  }
  const files = [];
  let total = 0, entries = 0;
  function walk(directory, depth = 0) {
    app.check(depth <= 64, 'Application directory nesting exceeds 64 levels');
    for (const name of filesystem.list(path + (directory ? '/' + directory : ''))) {
      if (name === '.' || name === '..') continue;
      app.check(++entries <= 10000, 'Application contains more than 10000 entries');
      app.check(!/[\\/\x00-\x1f]/.test(name), 'Unsafe bundle entry name');
      const relative = directory ? directory + '/' + name : name;
      const metadata = filesystem.metadata(path + '/' + relative, false);
      app.check(metadata, 'Bundle entry disappeared: ' + relative);
      // Count links themselves; never follow a link outside the selected app
      // or duplicate the adjacent companion through its executable-side link.
      if (metadata.directory && !metadata.symlink) { walk(relative, depth + 1); continue; }
      app.check(metadata.regular || metadata.symlink, 'Unsupported bundle entry: ' + relative);
      const size = Number(metadata.size);
      app.check(Number.isSafeInteger(size) && size >= 0, 'Invalid bundle entry size');
      total += size;
      app.check(total <= 128 * 1048576, 'Application exceeds 128 MiB');
      const bytes = metadata.symlink ? new ArrayBuffer(0) : File.open(path + '/' + relative).bytes(size);
      app.check(metadata.symlink || bytes.byteLength === size, 'Bundle entry changed while reading: ' + relative);
      files.push({name:relative, size, symlink:metadata.symlink, bytes:base64(bytes)});
    }
  }
  walk('');
  return {name, files, launchable:nicotine.platform === 'macos' && name.toLowerCase().endsWith('.app')};
}
