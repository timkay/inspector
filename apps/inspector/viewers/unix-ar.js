class UnixArchiveViewer extends ArchivesViewer {
  id = 'Unix ar archive';
  priority = 105;
  detect(file, h) { return h.ascii(file.bytes, 0, 8) === '!<arch>\n'; }
  async inspectSource(source, h) {
    const entries = [];
    let p = 8, names = '';
    while (p < source.size) {
      if (p + 60 > source.size) throw Error('Truncated ar header');
      const header = await source.read(p, 60);
      if (h.ascii(header, 58, 2) !== '`\n') throw Error('Invalid ar header');
      const stored = Number(h.ascii(header, 48, 10).trim());
      let name = h.ascii(header, 0, 16).trim(), start = p + 60, size = stored;
      if (!Number.isSafeInteger(stored) || stored < 0 || start + stored > source.size)
        throw Error('Invalid ar member size');
      if (name === '//') {
        if (size > h.limit) throw Error('Oversized ar name table');
        names = h.ascii(await source.read(start, size), 0, size);
      } else if (name !== '/' && name !== '/SYM64/') {
        if (name.startsWith('#1/')) {
          const length = Number(name.slice(3));
          if (!Number.isSafeInteger(length) || length < 0 || length > size || length > 4096)
            throw Error('Invalid BSD ar filename');
          name = h.ascii(await source.read(start, length), 0, length).replace(/\0+$/, '');
          start += length; size -= length;
        } else if (/^\/\d+$/.test(name)) {
          const at = Number(name.slice(1));
          if (at >= names.length) throw Error('Invalid GNU ar filename offset');
          name = names.slice(at).split('\n')[0].replace(/\/$/, '');
        } else name = name.replace(/\/$/, '');
        const offset = start, length = size;
        entries.push({name, size, open: async () => {
          if (length > h.limit) throw Error('Entry exceeds the 32 MiB preview limit');
          return source.read(offset, length);
        }});
      }
      if (entries.length > 10000) throw Error('Too many ar entries');
      p += 60 + stored + stored % 2;
    }
    return this.result(entries);
  }
  inspect(file, h) {
    const entries = [];
    let names = '', p = 8;
    while (p < file.size) {
      if (p + 60 > file.size || h.ascii(file.bytes, p + 58, 2) !== '`\n') throw Error('Invalid ar header');
      const field = (at, length) => h.ascii(file.bytes, p + at, length).trim();
      const stored = Number(field(48, 10));
      let name = field(0, 16), start = p + 60, size = stored;
      if (!Number.isSafeInteger(stored) || stored < 0 || start + stored > file.size) throw Error('Invalid ar member size');
      if (name === '//') names = h.ascii(file.bytes, start, size);
      else if (name !== '/' && name !== '/SYM64/') {
        if (name.startsWith('#1/')) {
          const length = Number(name.slice(3));
          if (!Number.isSafeInteger(length) || length < 0 || length > size) throw Error('Invalid BSD ar filename');
          name = h.ascii(file.bytes, start, length).replace(/\0+$/, '');
          start += length; size -= length;
        } else if (/^\/\d+$/.test(name)) {
          const at = Number(name.slice(1));
          if (at >= names.length) throw Error('Invalid GNU ar filename offset');
          name = names.slice(at).split('\n')[0].replace(/\/$/, '');
        } else name = name.replace(/\/$/, '');
        const offset = start, length = size;
        entries.push({name, size, open: async () => {
          if (length > h.limit) throw Error('Entry exceeds the 32 MiB preview limit');
          return file.bytes.subarray(offset, offset + length);
        }});
      }
      if (entries.length > 10000) throw Error('Too many ar entries');
      p += 60 + stored + stored % 2;
    }
    return this.result(entries);
  }
  result(entries) {
    const debian = entries.some(entry => entry.name === 'debian-binary');
    return {type: debian ? 'Debian package' : this.id, entries, facts: {
      Members: entries.length, Support: 'Member browsing; compressed members use their own format viewers. Installation scripts are never run.',
    }};
  }
}
registerInspectorViewer(new UnixArchiveViewer());
