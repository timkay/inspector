// Directory and entry reads share the same parser for memory and disk sources.
class ZipViewer extends ArchivesViewer {
  id = 'ZIP archive';
  priority = 110;
  detect(file, h) {
    return /^PK[\x03\x05\x07]/.test(h.ascii(file.bytes, 0, 4)) ||
      (h.ascii(file.bytes, 0, '#!/usr/bin/env python3\n'.length) === '#!/usr/bin/env python3\n' &&
        /PK[\x03\x05][\x04\x06]/.test(h.ascii(file.bytes, 23, 65536)));
  }
  render(file, info, container, h) {
    if (info.permissions) {
      const details = h.node('details');
      details.append(h.node('summary', 'Show requested permissions'));
      for (const name of info.permissions) details.append(h.node('div', name));
      container.append(details);
    }
    return super.render(file, info, container, h);
  }
  directory(tail, size, h) {
    const view = h.view({bytes: tail});
    let end = -1;
    for (let p = tail.length - 22; p >= 0; p--) {
      if (view.getUint32(p, true) !== 0x06054b50 ||
          p + 22 + view.getUint16(p + 20, true) > tail.length) continue;
      // A ZIP comment can contain another end-record signature. Prefer the
      // record immediately following its directory; allow intervening records.
      if (view.getUint32(p + 16, true) + view.getUint32(p + 12, true) === size - tail.length + p) {
        end = p;
        break;
      }
      if (end === -1) end = p;
    }
    if (end === -1) throw Error('ZIP directory is missing');
    if (view.getUint16(end + 4, true) || view.getUint16(end + 6, true) ||
        view.getUint16(end + 8, true) !== view.getUint16(end + 10, true))
      throw Error('Multi-volume ZIP is not supported');
    const count = view.getUint16(end + 10, true);
    const length = view.getUint32(end + 12, true), offset = view.getUint32(end + 16, true);
    if (count === 65535 || offset === 0xffffffff || length === 0xffffffff)
      throw Error('ZIP64 is not supported');
    if (length > h.limit || offset + length > size - tail.length + end)
      throw Error('Invalid or oversized ZIP directory');
    return {count, length, offset, trailing: tail.length - end - 22 - view.getUint16(end + 20, true)};
  }
  inspect(file, h) {
    const directory = this.directory(file.bytes.subarray(Math.max(0, file.size - 65557)), file.size, h);
    return this.entries(file.bytes.subarray(directory.offset, directory.offset + directory.length),
      directory, file.size, async (offset, length) => file.bytes.subarray(offset, offset + length), h);
  }
  async inspectSource(source, h) {
    const length = Math.min(source.size, 65557);
    const directory = this.directory(await source.read(source.size - length, length), source.size, h);
    return this.entries(await source.read(directory.offset, directory.length), directory,
      source.size, source.read, h);
  }
  entries(bytes, directory, size, read, h) {
    const view = h.view({bytes}), entries = [];
    let p = 0, total = 0;
    for (let index = 0; index < directory.count; index++) {
      if (p + 46 > bytes.length || view.getUint32(p, true) !== 0x02014b50)
        throw Error('Invalid ZIP entry');
      const flags = view.getUint16(p + 8, true), method = view.getUint16(p + 10, true);
      const crc = view.getUint32(p + 16, true), compressed = view.getUint32(p + 20, true);
      const expanded = view.getUint32(p + 24, true), nameLength = view.getUint16(p + 28, true);
      const extra = view.getUint16(p + 30, true), comment = view.getUint16(p + 32, true);
      const local = view.getUint32(p + 42, true);
      if (view.getUint16(p + 34, true)) throw Error('Multi-volume ZIP is not supported');
      if ([compressed, expanded, local].includes(0xffffffff)) throw Error('ZIP64 is not supported');
      if (p + 46 + nameLength + extra + comment > bytes.length) throw Error('Truncated ZIP name');
      const name = new TextDecoder(flags & 2048 ? 'utf-8' : 'windows-1252')
        .decode(bytes.subarray(p + 46, p + 46 + nameLength));
      total += expanded;
      const entry = {name, size: expanded, compressed, method, encrypted: Boolean(flags & 1)};
      entry.open = async () => {
        if (entry.encrypted) throw Error('Encrypted entries cannot be previewed.');
        if (expanded > h.limit || compressed > h.limit) throw Error('Entry exceeds the 32 MiB preview limit.');
        if (local + 30 > directory.offset) throw Error('Invalid local ZIP header');
        const header = h.view({bytes: await read(local, 30)});
        if (header.getUint32(0, true) !== 0x04034b50) throw Error('Invalid local ZIP header');
        const start = local + 30 + header.getUint16(26, true) + header.getUint16(28, true);
        if (start + compressed > directory.offset || start + compressed > size)
          throw Error('ZIP data is out of bounds');
        const input = await read(start, compressed);
        let output;
        if (method === 0) output = input;
        else if (method === 8) output = await h.decompress(input, 'deflate-raw', expanded);
        else throw Error('Unsupported ZIP compression method ' + method);
        if (output.length !== expanded) throw Error('ZIP expanded size mismatch');
        let checksum = 0xffffffff;
        for (const byte of output) {
          checksum ^= byte;
          for (let bit = 0; bit < 8; bit++) checksum = (checksum >>> 1) ^ (checksum & 1 ? 0xedb88320 : 0);
        }
        if ((checksum ^ 0xffffffff) >>> 0 !== crc) throw Error('ZIP CRC-32 mismatch');
        return output;
      };
      if (!name.endsWith('/')) entries.push(entry);
      p += 46 + nameLength + extra + comment;
    }
    if (entries.some(entry => entry.name === 'AndroidManifest.xml')) {
      const libraries = entries.filter(entry => /^lib\/[^/]+\/[^/]+\.so$/.test(entry.name));
      const abis = new Set(libraries.map(entry => entry.name.split('/')[1]));
      return {type:'Android APK', extensions:['apk'], entries, facts:{
        'DEX files':entries.filter(entry => /^classes\d*\.dex$/.test(entry.name)).length,
        'Native libraries':libraries.length, ...(abis.size ? {Architectures:[...abis].join(', ')} : {}),
        Entries:directory.count, 'Expanded bytes':total,
        ...(directory.trailing ? {'Archive warning':directory.trailing + ' trailing bytes'} : {}),
      }};
    }
    return {type: 'ZIP archive', extensions: ['zip','jar','war','ear','aab','epub','docx','xlsx','pptx','odt','ods','odp','vsix','whl','run'], entries, facts: {
      Entries: directory.count, 'Expanded bytes': total, 'Directory bytes': directory.length,
      ...(directory.trailing ? {'Archive warning': `${directory.trailing} trailing bytes after the ZIP directory/comment`} : {}),
      Support: 'Stored/Deflate; no encrypted, ZIP64 or multi-volume entries; legacy names use Windows-1252',
    }};
  }
}
registerInspectorViewer(new ZipViewer());
// Read selected root, SDK and permission attributes from Android binary XML.
// Resource references are not resolved. Never load code from the package.
function androidManifestFacts(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = offset => view.getUint16(offset, true);
  const u32 = offset => view.getUint32(offset, true);
  if (u16(0) !== 3 || u16(2) !== 8 || u32(4) !== bytes.length)
    throw Error('Expected a compiled Android manifest');
  const facts = {}, permissions = new Set();
  let string, budget = 1048576;
  for (let at = 8; at < bytes.length;) {
    const type = u16(at), header = u16(at + 2), end = at + u32(at + 4);
    if (header < 8 || end < at + header || end > bytes.length) throw Error('Invalid Android XML chunk');
    if (type === 1) {
      if (header < 28 || string) throw Error('Invalid Android string pool');
      const count = u32(at + 8), utf8 = u32(at + 16) & 256;
      const offsets = at + header, start = at + u32(at + 20);
      if (offsets + count * 4 > start || start > end) throw Error('Invalid Android string offsets');
      const decoder = new TextDecoder(utf8 ? 'utf-8' : 'utf-16le', {fatal:true});
      const cache = new Map();
      string = index => {
        if (index >= count) throw Error('Invalid Android string index');
        if (cache.has(index)) return cache.get(index);
        let p = start + u32(offsets + 4 * index), length;
        if (utf8) {
          p += bytes[p] & 128 ? 2 : 1; // Skip UTF-16 character count.
          length = bytes[p++];
          if (length & 128) length = (length & 127) * 256 + bytes[p++];
        } else {
          length = u16(p); p += 2;
          if (length & 32768) { length = (length & 32767) * 65536 + u16(p); p += 2; }
          length *= 2;
        }
        if (!Number.isInteger(length) || p + length > end || length > 8192 || (budget -= length) < 0)
          throw Error('Invalid or oversized Android manifest string');
        const value = decoder.decode(bytes.subarray(p, p + length));
        cache.set(index, value);
        return value;
      };
    } else if (type === 0x102) {
      const tag = at + header;
      if (!string || tag + 20 > end) throw Error('Invalid Android element');
      const name = string(u32(tag + 4));
      if (name === 'application') break;
      const labels = name === 'manifest' ? {package:'Package',versionName:'Version',versionCode:'Version code',split:'Split'} :
        name === 'uses-sdk' ? {minSdkVersion:'Minimum SDK',targetSdkVersion:'Target SDK'} : {};
      const first = tag + u16(tag + 8), width = u16(tag + 10), count = u16(tag + 12);
      if (first < tag + 20 || width < 20 || first + width * count > end) throw Error('Invalid Android attributes');
      for (let p = first; p < first + width * count; p += width) {
        const key = string(u32(p + 4)), kind = bytes[p + 15], data = u32(p + 16);
        if (kind !== 3 && kind !== 16 && kind !== 17) continue;
        const value = kind === 3 ? string(data) : data;
        if (Object.hasOwn(labels, key)) facts[labels[key]] = value;
        if (/^uses-permission(?:-sdk-23)?$/.test(name) && key === 'name') permissions.add(value);
      }
    }
    at = end;
  }
  if (permissions.size) {
    facts['Requested permissions'] = permissions.size;
    facts.Permissions = [...permissions].join(', ');
  }
  return facts;
}

async function inspectApk(model, reader) {
  const info = model.files[0].inspection;
  const manifests = info.entries.filter(entry => entry.name === 'AndroidManifest.xml');
  const bundles = info.entries.filter(entry => entry.name === 'assets/app.nic');
  if (manifests.length !== 1 || bundles.length > 1) {
    info.facts.Warning = 'Duplicate package entries';
    return model;
  }
  try {
    if (manifests[0].size > 4194304) throw Error('Manifest exceeds 4 MiB');
    model.android = androidManifestFacts(await manifests[0].open());
    const {Permissions, ...summary} = model.android;
    info.facts = {...summary, ...info.facts};
    info.permissions = Permissions?.split(', ');
  } catch (error) { info.facts.Manifest = error.message; }
  if (!bundles.length) return model;
  try {
    const bytes = await bundles[0].open();
    if (!reader.isBundle(bytes)) return model;
    const app = await reader.inspectExecutable(bundles[0].name, bytes);
    if (app.manifest.platform !== 'android' ||
        new TextDecoder().decode(bytes.subarray(0, app.runtimeSize)) !== 'Nicotine Android source bundle\n') return model;
    // Use logical member sizes just as for an application folder. APK size
    // and hash remain on the outer container, including ZIP overhead.
    const engines = info.entries.filter(entry => /^lib\/[^/]+\/libnicotine\.so$/.test(entry.name));
    const runtimeSize = engines.reduce((sum, entry) => sum + entry.size, 0);
    const totalSize = info.entries.reduce((sum, entry) => sum + entry.size, 0);
    const checks = app.checks.map(check => check.name === 'Runtime SHA-256'
      ? {...check, name:'Android source header SHA-256'} : check);
    return {...app, name:model.name, kind:'Nicotine APK', android:model.android,
      totalSize, runtimeSize, runtimeHash:undefined, checks,
      directoryHeaderSize:app.directoryHeaderSize + app.runtimeSize,
      resourceSize:totalSize - bytes.length - runtimeSize,
      inventory:info.entries.map(({name, size}) => ({name, size})),
      containers:[{type:'APK', size:model.totalSize, model}]};
  } catch (error) {
    info.facts['Nicotine inspection'] = error.message;
    return model;
  }
}
