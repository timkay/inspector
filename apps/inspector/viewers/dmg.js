// Read UDIF zlib/raw blocks and HFS+ catalog data in memory. Never mount an
// inspected disk, follow symlinks, or execute code from its application folder.
class DiskImageViewer extends ArchivesViewer {
  id = 'Apple disk image';
  priority = 120;
  detect(file, h) {
    return file.bytes.length >= 512 && h.ascii(file.bytes, file.bytes.length - 512, 4) === 'koly';
  }
  inspect(file, h) {
    let entries;
    // Keep expansion lazy for ordinary disk images. Nicotine recognition and
    // the archive viewer share this promise instead of decompressing twice.
    return {type: this.id, extensions: ['dmg'], facts: {Support: 'UDIF raw/zlib blocks; HFS+ regular files, up to 32 MiB'},
      loadEntries: () => entries ||= this.readEntries(file.bytes, h)};
  }
  async render(file, info, container, h) {
    return super.render(file, {...info, entries: await info.loadEntries()}, container, h);
  }
  async readEntries(bytes, h) {
    const view = h.view({bytes}), footer = bytes.length - 512;
    const number = (data, offset) => {
      const value = Number(data.getBigUint64(offset));
      if (!Number.isSafeInteger(value) || value < 0) throw Error('Invalid disk image range');
      return value;
    };
    const xmlOffset = number(view, footer + 216), xmlLength = number(view, footer + 224);
    if (xmlLength > h.limit || xmlOffset + xmlLength > footer) throw Error('Invalid disk image directory');
    const xml = new TextDecoder().decode(bytes.subarray(xmlOffset, xmlOffset + xmlLength));
    const blockList = xml.match(/<key>blkx<\/key>\s*<array>([\s\S]*?)<\/array>/)?.[1];
    if (!blockList) throw Error('Disk image block directory is missing');
    const maps = [...blockList.matchAll(/<dict>([\s\S]*?)<\/dict>/g)];
    // Linux's DMG converter wraps a bare HFS+ volume as one unnamed whole-disk
    // map. Apple images identify their filesystem map with Apple_HFS. In both
    // cases hfsFiles validates the actual filesystem header after expansion.
    const partitions = maps.length === 1 ? maps : maps.filter(match => /Apple_HFS/.test(match[1]));
    if (partitions.length !== 1) throw Error('A single HFS+ partition is required');
    const encoded = partitions[0][1].match(/<key>Data<\/key>\s*<data>([\s\S]*?)<\/data>/)?.[1];
    if (!encoded) throw Error('Disk image partition map is missing');
    const map = Uint8Array.from(atob(encoded.replace(/\s/g, '')), character => character.charCodeAt(0));
    const blocks = h.view({bytes: map});
    if (map.length < 204 || h.ascii(map, 0, 4) !== 'mish') throw Error('Invalid disk image block map');
    const size = number(blocks, 16) * 512, dataOffset = number(view, footer + 24) + number(blocks, 24);
    const count = blocks.getUint32(200);
    if (!Number.isSafeInteger(size) || size > h.limit || count > 10000 || 204 + count * 40 > map.length)
      throw Error('Disk image partition exceeds the 32 MiB preview limit');
    const disk = new Uint8Array(size);
    let end = 0;
    for (let index = 0; index < count; index++) {
      const at = 204 + index * 40, type = blocks.getUint32(at);
      if (type === 0xffffffff || type === 0x7ffffffe) continue;
      const offset = number(blocks, at + 8) * 512, length = number(blocks, at + 16) * 512;
      const storedOffset = dataOffset + number(blocks, at + 24), storedLength = number(blocks, at + 32);
      if (!Number.isSafeInteger(offset + length) || offset < end || offset + length > size ||
          storedOffset + storedLength > xmlOffset) throw Error('Invalid disk image block range');
      if (type === 1 || type === 0x80000005) {
        const input = bytes.subarray(storedOffset, storedOffset + storedLength);
        const output = type === 1 ? input : await h.decompress(input, 'deflate', length);
        if (output.length !== length) throw Error('Disk image expanded size mismatch');
        disk.set(output, offset);
      } else if (type !== 0 && type !== 2) throw Error('Unsupported disk image compression');
      end = offset + length;
    }
    if (end !== size) throw Error('Incomplete disk image partition');
    return this.hfsFiles(disk, h, number);
  }
  hfsFiles(disk, h, number) {
    const view = h.view({bytes: disk});
    if (disk.length < 1536 || !['H+', 'HX'].includes(h.ascii(disk, 1024, 2)))
      throw Error('The disk image does not contain HFS+');
    const blockSize = view.getUint32(1064);
    if (blockSize < 512 || blockSize > h.limit || blockSize & (blockSize - 1)) throw Error('Invalid HFS+ block size');
    function fork(source, offset) {
      if (offset + 80 > source.length) throw Error('Truncated HFS+ fork');
      const descriptor = h.view({bytes: source});
      const size = number(descriptor, offset), extents = [];
      if (size > h.limit) throw Error('HFS+ file exceeds the 32 MiB preview limit');
      let covered = 0;
      for (let index = 0; index < 8; index++) {
        const at = offset + 16 + index * 8, start = descriptor.getUint32(at) * blockSize;
        const length = descriptor.getUint32(at + 4) * blockSize;
        if (start + length > disk.length) throw Error('Invalid HFS+ extent');
        extents.push({start, length}); covered += length;
      }
      if (covered < size) throw Error('HFS+ overflow extents are not supported');
      return {size, open: async () => {
        const output = new Uint8Array(size);
        let at = 0;
        for (const extent of extents) {
          const length = Math.min(extent.length, size - at);
          output.set(disk.subarray(extent.start, extent.start + length), at); at += length;
        }
        return output;
      }};
    }
    // Catalog fork in the volume header; traverse only leaf links, not keys
    // supplied as filesystem paths. Regular data forks use inline extents.
    return fork(disk, 1024 + 272).open().then(catalog => {
      const tree = h.view({bytes: catalog});
      if (catalog.length < 40) throw Error('Truncated HFS+ catalog');
      const nodeSize = tree.getUint16(32), directories = new Map([[1, {parent: 0, name: ''}]]), files = [];
      if (nodeSize < 512 || nodeSize > 32768 || nodeSize > catalog.length) throw Error('Invalid HFS+ catalog node');
      let leaf = tree.getUint32(24);
      const visited = new Set();
      while (leaf) {
        const base = leaf * nodeSize;
        if (visited.has(leaf) || base + nodeSize > catalog.length) throw Error('Invalid HFS+ leaf chain');
        visited.add(leaf);
        if (tree.getInt8(base + 8) !== -1) throw Error('Expected HFS+ catalog leaf');
        const count = tree.getUint16(base + 10);
        if (14 + (count + 1) * 2 > nodeSize) throw Error('Invalid HFS+ record count');
        for (let index = 0; index < count; index++) {
          const start = tree.getUint16(base + nodeSize - 2 * (index + 1));
          const stop = tree.getUint16(base + nodeSize - 2 * (index + 2));
          if (start < 14 || stop <= start || stop > nodeSize - 2 * (count + 1)) throw Error('Invalid HFS+ record range');
          const at = base + start, keyLength = tree.getUint16(at), nameLength = tree.getUint16(at + 6);
          const data = at + 2 + keyLength;
          if (keyLength < 6 || nameLength * 2 + 6 > keyLength || data + 2 > base + stop)
            throw Error('Invalid HFS+ catalog key');
          const name = new TextDecoder('utf-16be', {fatal: true}).decode(catalog.subarray(at + 8, at + 8 + nameLength * 2));
          const parent = tree.getUint32(at + 2), type = tree.getInt16(data);
          // HFS+ reserves this NUL-prefixed directory for hard-link metadata.
          // Its contents are not regular application files or followed links.
          const privateDirectory = type === 1 && name === '\0\0\0\0HFS+ Private Data';
          if (/[\/\x00]/.test(name) && !privateDirectory) throw Error('Invalid HFS+ filename');
          if (type === 1 || type === 2) {
            if (data + (type === 1 ? 88 : 248) > base + stop) throw Error('Truncated HFS+ catalog record');
            if (type === 1) directories.set(tree.getUint32(data + 8), {parent, name});
            else if ((tree.getUint16(data + 42) & 0xf000) === 0x8000)
              files.push({parent, name, ...fork(catalog, data + 88)});
          }
          if (directories.size + files.length > 10000) throw Error('Too many HFS+ files');
        }
        leaf = tree.getUint32(base);
      }
      // Fork descriptors in catalog records refer to disk extents, while the
      // record bytes themselves reside in the catalog's own data fork.
      return files.flatMap(file => {
        let parent = file.parent, parts = [file.name];
        const ancestors = new Set();
        while (parent !== 1) {
          if (ancestors.has(parent) || !directories.has(parent)) throw Error('Invalid HFS+ parent chain');
          ancestors.add(parent);
          const directory = directories.get(parent); parts.unshift(directory.name); parent = directory.parent;
          if (directory.name === '\0\0\0\0HFS+ Private Data') return [];
        }
        return [{...file, name: parts.join('/')}];
      });
    });
  }
}
registerInspectorViewer(new DiskImageViewer());
