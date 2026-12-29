class IsoViewer extends ArchivesViewer {
  id = 'ISO 9660 disk image';
  priority = 105;
  detect(file, h) { return h.ascii(file.bytes, 32769, 5) === 'CD001'; }
  volume(bytes, h) {
    const v = h.view({bytes});
    if (bytes[0] !== 1 || h.ascii(bytes, 1, 5) !== 'CD001') throw Error('Primary ISO volume descriptor not found');
    const block = v.getUint16(128, true);
    if (block !== 2048) throw Error('Unsupported ISO block size');
    return {block, offset: v.getUint32(158, true) * block, length: v.getUint32(166, true), facts: {
      Volume: h.ascii(bytes, 40, 32).trim(), System: h.ascii(bytes, 8, 32).trim(),
      Publisher: h.ascii(bytes, 318, 128).trim(), Application: h.ascii(bytes, 574, 128).trim(),
      'Logical blocks': v.getUint32(80, true), 'Block bytes': block,
      Support: 'ISO 9660 names; Rock Ridge/Joliet names, symbolic links and multi-extent files are not decoded',
    }};
  }
  inspect(file, h) {
    let volume;
    for (let offset = 32768; offset + 2048 <= file.size && offset < 48 * 2048; offset += 2048) {
      if (file.bytes[offset] === 255) break;
      if (file.bytes[offset] === 1) { volume = this.volume(file.bytes.subarray(offset, offset + 2048), h); break; }
    }
    if (!volume) throw Error('Primary ISO volume descriptor not found');
    return {type: this.id, facts: volume.facts, entries: this.rootEntry(volume, {
      size: file.size, read: async (offset, length) => file.bytes.subarray(offset, offset + length),
    }, h)};
  }
  async inspectSource(source, h) {
    // Boot descriptors may precede the primary volume descriptor.
    for (let sector = 16; sector < 48; sector++) {
      const bytes = await source.read(sector * 2048, 2048);
      if (bytes[0] === 255) break;
      if (bytes[0] !== 1) continue;
      const volume = this.volume(bytes, h);
      return {type: this.id, facts: volume.facts, entries: this.rootEntry(volume, source, h)};
    }
    throw Error('Primary ISO volume descriptor not found');
  }
  rootEntry(volume, source, h) {
    const directory = (offset, length, name) => ({name, size: length, directory: true,
      children: async () => {
        if (length > h.limit || offset + length > source.size) throw Error('ISO directory exceeds preview bounds');
        const bytes = await source.read(offset, length), v = h.view({bytes}), entries = [];
        for (let p = 0; p < bytes.length;) {
          const record = bytes[p];
          if (!record) { p = (Math.floor(p / volume.block) + 1) * volume.block; continue; }
          if (record < 34 || p + record > bytes.length || 33 + bytes[p + 32] > record)
            throw Error('Invalid ISO directory record');
          const nameBytes = bytes.subarray(p + 33, p + 33 + bytes[p + 32]);
          if (!(nameBytes.length === 1 && nameBytes[0] <= 1)) {
            const childName = h.ascii(nameBytes, 0, nameBytes.length).replace(/;\d+$/, '');
            const start = v.getUint32(p + 2, true) * volume.block, size = v.getUint32(p + 10, true);
            const flags = bytes[p + 25];
            if (start + size > source.size) throw Error('ISO entry is out of bounds');
            entries.push(flags & 2 ? directory(start, size, childName + '/') : {name: childName, size,
              open: async () => {
                if (flags & 128) throw Error('Multi-extent ISO files are not supported');
                if (size > h.limit) throw Error('Entry exceeds the 32 MiB preview limit');
                return source.read(start, size);
              }});
          }
          if (entries.length > 10000) throw Error('Too many ISO directory entries');
          p += record;
        }
        return entries;
      }});
    return [directory(volume.offset, volume.length, 'Browse volume/')];
  }
}
registerInspectorViewer(new IsoViewer());
