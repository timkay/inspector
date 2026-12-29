// Runs in the local webview. Inputs are bytes, never executable JavaScript.
function createBundleReader() {
  const MAX_FILE = 128 * 1024 * 1024;
  const MAX_SOURCE = 16 * 1024 * 1024;
  const decoder = new TextDecoder('utf-8', {fatal: true});
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  function check(condition, message) { if (!condition) throw new Error(message); }
  function safePath(name) {
    return typeof name === 'string' && name.length > 0 && !/[\\:\x00-\x1f]/.test(name)
      && name.split('/').every(part => part && part !== '.' && part !== '..');
  }
  function integer(value) { return Number.isSafeInteger(value) && value >= 0; }
  async function hash(bytes) {
    if (!globalThis.crypto?.subtle) return softwareHash(new Uint8Array(bytes));
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  }
  // Local WebView2 documents may have an opaque origin without WebCrypto.
  // SHA-256 fallback keeps inspection offline on those hosts.
  function softwareHash(bytes) {
    const constants = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
      0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
      0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
      0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
      0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
      0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
      0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
      0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
    const state = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
    const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
    padded.set(bytes); padded[bytes.length] = 0x80;
    const view = new DataView(padded.buffer), words = new Uint32Array(64);
    view.setUint32(padded.length - 8, Math.floor(bytes.length / 0x20000000));
    view.setUint32(padded.length - 4, bytes.length * 8);
    const rotate = (value, count) => value >>> count | value << (32 - count);
    for (let offset = 0; offset < padded.length; offset += 64) {
      for (let i = 0; i < 16; i++) words[i] = view.getUint32(offset + i * 4);
      for (let i = 16; i < 64; i++) {
        const x = words[i - 15], y = words[i - 2];
        words[i] = words[i - 16] + (rotate(x, 7) ^ rotate(x, 18) ^ x >>> 3) + words[i - 7] + (rotate(y, 17) ^ rotate(y, 19) ^ y >>> 10);
      }
      let [a,b,c,d,e,f,g,h] = state;
      for (let i = 0; i < 64; i++) {
        const first = (h + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) + ((e & f) ^ (~e & g)) + constants[i] + words[i]) >>> 0;
        const second = ((rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
        h=g; g=f; f=e; e=(d+first)>>>0; d=c; c=b; b=a; a=(first+second)>>>0;
      }
      [a,b,c,d,e,f,g,h].forEach((value, index) => { state[index] += value; });
    }
    return Array.from(state, value => value.toString(16).padStart(8, '0')).join('');
  }
  function text(bytes, label) {
    try { return decoder.decode(bytes); } catch (_) { throw new Error(`${label} is not valid UTF-8`); }
  }
  function json(bytes, label) {
    const value = JSON.parse(text(bytes, label));
    check(object(value), `${label} must be a JSON object`);
    return value;
  }
  function magicAt(bytes, end) {
    if (end < 24) return false;
    const magic = String.fromCharCode(...bytes.subarray(end - 8, end));
    return magic === 'NICOPK01' || magic === 'NICOPK02' || magic === 'NICOPK03' || magic === 'NICOPK04' || magic === 'NICOPK05';
  }
  function footerEnd(bytes) {
    if (magicAt(bytes, bytes.length)) return bytes.length;
    // Authenticode certificates follow the package on signed PE executables.
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.length > 64 && bytes[0] === 77 && bytes[1] === 90) {
      const pe = view.getUint32(60, true);
      if (pe <= bytes.length - 152 && view.getUint32(pe, true) === 0x4550) {
        const optional = pe + 24, kind = view.getUint16(optional, true);
        const directories = optional + (kind === 0x20b ? 112 : 96);
        const countOffset = optional + (kind === 0x20b ? 108 : 92);
        if ([0x10b, 0x20b].includes(kind) && directories + 40 <= bytes.length && view.getUint32(countOffset, true) > 4) {
          const certificate = view.getUint32(directories + 32, true);
          const length = view.getUint32(directories + 36, true);
          if (certificate > 0 && length >= 8 && certificate + length === bytes.length) {
            for (let padding = 0; padding < 8; padding++) {
              if (magicAt(bytes, certificate - padding) && bytes.subarray(certificate - padding, certificate).every(byte => byte === 0)) return certificate - padding;
            }
          }
        }
      }
    }
    throw new Error('No Nicotine package footer found. Open a packaged app, or choose a macOS .app folder. Extract ZIP files or mount DMGs first.');
  }
  async function inflate(bytes, size) {
    check(integer(size) && size <= MAX_FILE, 'Invalid expanded file size');
    check(typeof DecompressionStream === 'function', 'This web engine cannot decompress bundle files');
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
    const result = new Uint8Array(size);
    let offset = 0;
    try {
      for (;;) {
        const {done, value} = await stream.read();
        if (done) break;
        check(value.length <= size - offset, 'Expanded file exceeds its declared size');
        result.set(value, offset); offset += value.length;
      }
      check(offset === size, 'Expanded file length mismatch');
      return result;
    } catch (error) {
      throw new Error(`Invalid compressed file: ${error.message}`);
    } finally {
      try { await stream.cancel(); } catch (_) { /* Preserve the decoding error above. */ }
    }
  }
  async function runtimeAssets(binary) {
    const files = [], marker = [78, 73, 67, 65, 83, 48, 49, 10];
    for (let at = 0; at + 52 <= binary.length; at++) {
      if (binary[at] !== marker[0] || !marker.every((byte, i) => binary[at + i] === byte)) continue;
      const header = new DataView(binary.buffer, binary.byteOffset + at, 52);
      const names = header.getUint32(8, true), stored = header.getUint32(12, true), size = header.getUint32(16, true);
      if (!names || names > 4096 || size > MAX_SOURCE || stored > MAX_SOURCE || at + 52 + names + stored > binary.length) continue;
      const name = text(binary.subarray(at + 52, at + 52 + names), 'Runtime asset name');
      if (!safePath(name)) continue;
      const offset = at + 52 + names;
      const bytes = await inflate(binary.subarray(offset, offset + stored), size);
      const expectedHash = [...binary.subarray(at + 20, at + 52)].map(byte => byte.toString(16).padStart(2, '0')).join('');
      const actualHash = await hash(bytes);
      files.push({name: '@runtime/' + name, size, storedSize: stored, compression: 'zlib', offset,
        hash: actualHash, expectedHash, valid: actualHash === expectedHash, kind: 'asset',
        mediaType: 'text/plain', bytes, text: text(bytes, name), runtime: true});
      at = offset + stored - 1;
    }
    return files;
  }
  async function modules(payload, directory, recordLayout = false) {
    check(object(directory.files) && Object.keys(directory.files).length <= 10000, 'Invalid module directory');
    check(typeof directory.entry === 'string' && own(directory.files, directory.entry), 'Entry module is missing');
    const files = [];
    let expandedTotal = 0;
    for (const [name, item] of Object.entries(directory.files)) {
      check(safePath(name) && name !== 'manifest.json' && name !== 'resource.json', `Unsafe module path: ${name}`);
      check(object(item) && integer(item.offset) && integer(item.length) && item.offset + item.length <= payload.length,
        `Invalid byte range: ${name}`);
      expandedTotal += item.compression ? item.expanded_length : item.length;
      check(integer(expandedTotal) && expandedTotal <= MAX_FILE, 'Expanded files exceed the inspection limit');
      const stored = payload.subarray(item.offset, item.offset + item.length);
      check(item.compression === undefined || item.compression === 'zlib', 'Unsupported file compression');
      const bytes = item.compression ? await inflate(stored, item.expanded_length) : stored;
      const actualHash = await hash(bytes);
      files.push({name, size: bytes.length, storedSize: item.length, compression: item.compression, offset: item.offset, hash: actualHash,
        expectedHash: item.sha256, valid: actualHash === item.sha256, kind: item.kind || 'module', mediaType: item.media_type || '', bytes,
        text: item.kind === 'asset' && !/^(text\/|application\/(javascript|json|xml)|image\/svg\+xml)/.test(item.media_type || '')
          ? Array.from({length: Math.ceil(Math.min(bytes.length, 65536) / 16)}, (_, line) => `${(line * 16).toString(16).padStart(8, '0')}  ${Array.from(bytes.subarray(line * 16, line * 16 + 16), byte => byte.toString(16).padStart(2, '0')).join(' ')}`).join('\n') + (bytes.length > 65536 ? '\n… Hex preview limited to the first 64 KiB.' : '')
          : text(bytes, name)});
    }
    if (!recordLayout) {
      let end = 0;
      const ranges = new Set();
      for (const file of [...files].sort((a, b) => a.offset - b.offset || a.storedSize - b.storedSize)) {
        const range = `${file.offset}:${file.storedSize}`;
        if (ranges.has(range)) continue; // Identical component files share bytes.
        ranges.add(range);
        check(file.offset === end, 'Overlapping modules or unindexed source bytes');
        end += file.storedSize;
      }
      check(end === payload.length, 'Unindexed source bytes');
    }
    const aliases = directory.imports || {};
    check(object(aliases), 'Invalid import aliases');
    for (const [name, target] of Object.entries(aliases)) {
      const targets = object(target) ? Object.values(target) : [target];
      check(targets.length && targets.every(path => typeof path === 'string' && own(directory.files, path)), `Alias ${name} points to a missing module`);
    }
    return files;
  }
  async function recordArchive(bytes, end) {
    const footerSize = 56;
    check(end >= footerSize, 'Truncated record bundle footer');
    const footer = new DataView(bytes.buffer, bytes.byteOffset + end - footerSize, footerSize);
    const stored = Number(footer.getBigUint64(0, true)), expanded = Number(footer.getBigUint64(8, true));
    const payloadStart = end - footerSize - stored;
    const signatureSize = payloadStart >= 72 && [...'NICSIG01'].every((letter, index) =>
      bytes[payloadStart - 72 + index] === letter.charCodeAt(0)) ? 72 : 0;
    const runtimeSize = payloadStart - signatureSize;
    check(integer(stored) && stored > 0 && integer(expanded) && expanded > 0 && runtimeSize > 0 &&
      expanded <= 1032 * stored, 'Invalid record bundle sizes');
    check(expanded <= MAX_FILE, 'Expanded archive exceeds the 128 MiB inspection limit');
    const payload = await inflate(bytes.subarray(payloadStart, end - footerSize), expanded);
    const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
    const files = Object.create(null);
    let position = 0, metadataExpandedSize = 0, manifest;
    while (position < payload.length) {
      check(payload.length - position >= 8, 'Truncated file record');
      const contentLength = view.getUint32(position, true), metadataLength = view.getUint32(position + 4, true);
      const start = position + 8, stop = start + contentLength;
      check(metadataLength <= contentLength && stop <= payload.length, 'Invalid record range');
      const metadata = json(payload.subarray(start, start + metadataLength), 'Record metadata');
      const {name, ...attributes} = metadata;
      check(safePath(name) && !own(files, name), 'Unsafe or duplicate record path');
      const bootstrapName = name === '@nicotine/bootstrap.js';
      if (position === 0)
        check(bootstrapName && attributes.kind === 'bootstrap', 'First record must be the bootstrap');
      else check(!bootstrapName && attributes.kind !== 'bootstrap', 'Only the first record may be a bootstrap');
      const offset = start + metadataLength, length = contentLength - metadataLength;
      files[name] = {...attributes, offset, length};
      if (name === '@nicotine/bundle.json') manifest = json(payload.subarray(offset, stop), 'Bundle manifest');
      metadataExpandedSize += metadataLength + 8;
      position = stop;
    }
    check(manifest && manifest.format === 5, 'Missing record bundle manifest');
    manifest.files = files;
    manifest.source_sha256 = [...bytes.subarray(end - footerSize + 16, end - 8)]
      .map(byte => byte.toString(16).padStart(2, '0')).join('');
    return {payload, manifest, runtimeSize, stored, expanded, metadataExpandedSize, signatureSize};
  }
  async function inspectExecutable(name, input) {
    const bytes = new Uint8Array(input);
    check(bytes.length <= MAX_FILE, 'App exceeds the 128 MiB inspection limit');
    const end = footerEnd(bytes), version = bytes[end - 1] - 48;
    const footerSize = version === 5 ? 56 : version === 4 ? 32 : 24;
    check(end >= footerSize, 'Invalid or oversized package footer');
    const footer = new DataView(bytes.buffer, bytes.byteOffset + end - footerSize, footerSize);
    const sourceSize = Number(footer.getBigUint64(0, true));
    let metadataSize, metadataExpandedSize, directoryHeaderSize = 0, runtimeSize, payloadStart, manifest;
    check(integer(sourceSize) && sourceSize <= (version === 5 ? MAX_FILE : MAX_SOURCE), 'Invalid or oversized package footer');
    let recordData;
    if (version === 5) {
      recordData = await recordArchive(bytes, end);
      ({runtimeSize, manifest, metadataExpandedSize} = recordData);
      directoryHeaderSize = recordData.signatureSize;
      metadataSize = 0;
    } else if (version === 4) {
      metadataSize = Number(footer.getBigUint64(8, true));
      metadataExpandedSize = Number(footer.getBigUint64(16, true));
      check(integer(metadataSize) && metadataSize <= MAX_SOURCE && integer(metadataExpandedSize) && metadataExpandedSize <= MAX_SOURCE,
        'Invalid or oversized package directory');
      runtimeSize = end - footerSize - sourceSize - metadataSize - 1;
      check(runtimeSize > 0 && runtimeSize + 1 + metadataSize + sourceSize === end - footerSize,
        'Package byte ranges exceed the file');
      directoryHeaderSize = 1;
      const codec = bytes[runtimeSize];
      const stored = bytes.subarray(runtimeSize + 1, runtimeSize + 1 + metadataSize);
      let directoryBytes;
      if (codec === 0 && metadataSize === metadataExpandedSize) directoryBytes = stored;
      else if (codec === 1) directoryBytes = await inflate(stored, metadataExpandedSize);
      else throw new Error('Invalid directory compression marker');
      manifest = json(directoryBytes, 'Bundle directory');
      payloadStart = runtimeSize + 1 + metadataSize;
    } else {
      metadataSize = Number(footer.getBigUint64(8, true));
      metadataExpandedSize = metadataSize;
      check(integer(metadataSize) && metadataSize <= MAX_SOURCE, 'Invalid or oversized package footer');
      runtimeSize = end - footerSize - metadataSize - sourceSize;
      check(runtimeSize > 0, 'Package byte ranges exceed the file');
      manifest = json(bytes.subarray(runtimeSize + sourceSize, end - footerSize), 'Bundle directory');
      payloadStart = runtimeSize;
    }
    const payload = recordData ? recordData.payload : bytes.subarray(payloadStart, payloadStart + sourceSize);
    check(manifest.format === version && manifest.abi === '0.1', 'Unsupported bundle format or native ABI');
    const sourceHash = await hash(payload);
    const files = version >= 2 ? await modules(payload, manifest, version === 5) : [{name: 'main.js', size: payload.length,
      offset: 0, hash: sourceHash, expectedHash: manifest.source_sha256,
      valid: sourceHash === manifest.source_sha256, text: text(payload, 'main.js')}];
    if (recordData) for (const file of files) { file.compression = 'archive'; file.storedSize = null; }
    const runtimeHash = await hash(bytes.subarray(0, runtimeSize));
    const sourceOnly = manifest.kind === 'source';
    const developmentCompanion = sourceOnly && manifest.development === true &&
      typeof manifest.runtime_sha256 === 'string' && /^[a-f0-9]{64}$/.test(manifest.runtime_sha256);
    if (sourceOnly) check(/^#!\/usr\/bin\/env [A-Za-z][A-Za-z0-9_-]*\n$/.test(text(bytes.subarray(0, runtimeSize), 'Launcher')) &&
      (manifest.runtime_sha256 === null || developmentCompanion), 'Invalid source launcher');
    const engineAssets = sourceOnly ? [] : await runtimeAssets(bytes.subarray(0, runtimeSize));
    files.push(...engineAssets);
    return {name, kind: sourceOnly ? (manifest.platform === 'universal' ? 'Universal source bundle' : 'Platform source bundle') : 'Executable bundle', manifest, entry: manifest.entry || 'main.js', files,
      totalSize: bytes.length, runtimeSize: sourceOnly ? 0 : runtimeSize, launcherSize: sourceOnly ? runtimeSize : 0,
      sourceSize, expandedSize: recordData?.expanded, metadataSize, metadataExpandedSize, directoryHeaderSize, footerSize,
      envelopeSize: bytes.length - end, hash: await hash(bytes), runtimeHash, sourceHash,
      checks: [{name: developmentCompanion ? 'Development source launcher format' : sourceOnly ? 'Launcher SHA-256' : 'Runtime SHA-256',
        valid: developmentCompanion || runtimeHash === (sourceOnly ? manifest.launcher_sha256 : manifest.runtime_sha256)},
        {name: 'Source payload SHA-256', valid: sourceHash === manifest.source_sha256},
        {name: 'Module SHA-256 hashes', valid: files.every(file => file.valid)}]};
  }
  function folderComponent(manifest) {
    const componentPath = manifest.entry?.replace(/[^/]+$/, 'resource.json');
    return manifest.components?.[componentPath];
  }
  function folderRuntime(entries, manifest, title) {
    // Older downloads may have a shell launcher beside a separate nicotine engine.
    const executable = folderComponent(manifest)?.executable;
    const runtime = title ? entries.get('Contents/MacOS/' + title)
      : entries.get('Contents/MacOS/nicotine') ||
        (safePath(executable) && !executable.includes('/') && entries.get('Contents/MacOS/' + executable));
    check(runtime, 'Runtime is missing from Contents/MacOS');
    check(!runtime.symlink, 'Runtime must be a regular file, not a symbolic link');
    check(integer(runtime.size) && runtime.size <= MAX_FILE, 'Runtime exceeds the 128 MiB inspection limit');
    return runtime;
  }
  async function inspectFolder(name, inputs) {
    // Browser and archive paths include the selected folder; native paths are relative.
    const prefix = name + '/';
    const entries = new Map();
    for (const file of inputs) {
      const relative = file.name.startsWith(prefix) ? file.name.slice(prefix.length) : file.name;
      check(!entries.has(relative), 'Duplicate application file: ' + relative);
      entries.set(relative, file);
    }
    const index = entries.get('Contents/Resources/resource.json') || entries.get('Contents/Resources/modules.json');
    check(index, 'Not a Nicotine .app folder: Contents/Resources/resource.json is missing');
    check(index.size <= MAX_SOURCE, 'Module directory is too large');
    const directory = json(new Uint8Array(await index.arrayBuffer()), 'Module directory');
    check(object(directory.files), 'Invalid module directory');
    const title = folderComponent(directory)?.title;
    const titled = safePath(title) && !title.includes('/') && entries.get('Contents/Resources/' + title + '.nic');
    const companion = titled || entries.get('Contents/Resources/nicotine.nic');
    if (companion) {
      check(!companion.symlink, 'Companion bundle must be a regular file');
      check(integer(companion.size) && companion.size <= MAX_FILE, 'Companion bundle is too large');
      const source = await inspectExecutable(companion.name, new Uint8Array(await companion.arrayBuffer()));
      if (titled) check(folderComponent(source.manifest)?.title === title, 'Companion title differs from the app index');
      const runtime = folderRuntime(entries, source.manifest, titled ? title : undefined);
      const engineBytes = new Uint8Array(await runtime.arrayBuffer());
      const assets = await runtimeAssets(engineBytes);
      const files = [...source.files, ...assets];
      const runtimeHash = await hash(engineBytes);
      const totalSize = inputs.reduce((sum, file) => sum + file.size, 0);
      return {...source, name, kind:'macOS application folder', files,
        totalSize, resourceSize:totalSize - runtime.size - companion.size,
        runtimeSize:runtime.size, runtimeHash,
        checks:[...source.checks, ...(assets.length ?
          [{name:'Runtime asset SHA-256 hashes', valid:assets.every(asset => asset.valid)}] : []),
          ...(source.manifest.runtime_sha256 ?
          [{name:'Companion runtime SHA-256', valid:runtimeHash === source.manifest.runtime_sha256}] : [])],
        inventory:inputs.map(file => ({name:file.name, size:file.size, symlink:!!file.symlink}))};
    }
    let size = 0;
    for (const [name, item] of Object.entries(directory.files)) {
      check(safePath(name) && object(item) && integer(item.offset) && integer(item.length), 'Invalid module path or range');
      size = Math.max(size, item.offset + item.length);
      check(size <= MAX_SOURCE, 'Source payload exceeds 16 MiB');
    }
    const payload = new Uint8Array(size);
    const loadedRanges = new Set();
    for (const [name, item] of Object.entries(directory.files)) {
      const file = entries.get('Contents/Resources/' + name);
      check(file && file.size === item.length, `Missing or wrong-sized module: ${name}`);
      const bytes = new Uint8Array(await file.arrayBuffer());
      check(bytes.length === item.length, `Module size changed during inspection: ${name}`);
      const range = `${item.offset}:${item.length}`;
      if (loadedRanges.has(range)) {
        check(bytes.every((byte, index) => byte === payload[item.offset + index]),
          `Files in a shared range have different contents: ${name}`);
      } else {
        payload.set(bytes, item.offset);
        loadedRanges.add(range);
      }
    }
    const files = await modules(payload, directory);
    const runtime = folderRuntime(entries, directory);
    const appManifest = entries.get('Contents/Resources/manifest.json');
    check(!appManifest || appManifest.size <= MAX_SOURCE, 'App manifest is too large');
    const manifest = {...(appManifest ? json(new Uint8Array(await appManifest.arrayBuffer()), 'App manifest') : {}), ...directory};
    const engineBytes = new Uint8Array(await runtime.arrayBuffer());
    const runtimeHash = await hash(engineBytes);
    files.push(...await runtimeAssets(engineBytes));
    return {name, kind: 'macOS application folder', manifest, entry: directory.entry, files,
      totalSize: inputs.reduce((sum, file) => sum + file.size, 0), runtimeSize: runtime.size,
      sourceSize: size, metadataSize: index.size + (appManifest?.size || 0), footerSize: 0,
      envelopeSize: 0, runtimeHash, sourceHash: await hash(payload),
      checks: [{name: 'Module SHA-256 hashes', valid: files.every(file => file.valid)}],
      inventory: inputs.map(file => ({name: file.name, size: file.size, symlink:!!file.symlink}))};
  }
  function isBundle(bytes) { try { footerEnd(bytes); return true; } catch (_) { return false; } }
  return {inspectExecutable, inspectFolder, runtimeAssets, safePath, MAX_FILE, hash, isBundle};
}
