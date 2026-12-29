class ArchivesViewer extends FileViewer {
  id = 'Archives';
  priority = 100;
  detect(file, h) {
    const signature = h.ascii(file.bytes, 0, 4);
    return (
      signature.startsWith('\x1f\x8b') ||
      h.ascii(file.bytes, 257, 5) === 'ustar'
    );
  }
  inspect(file, h) {
    const bytes = file.bytes,
      view = h.view(file),
      signature = h.ascii(bytes, 0, 4),
      entries = [];
    if (signature.startsWith('\x1f\x8b'))
      return {
        type: 'Gzip', extensions: ['gz','gzip','tgz','svgz'],
        facts: { Expansion: 'On demand, limited to 32 MiB' },
        entries: [
          {
            name: file.name.replace(/\.gz$/i, '') || 'expanded',
            size: null,
            open: () => h.decompress(bytes, 'gzip'),
          },
        ],
      };
    let p = 0;
    while (p + 512 <= bytes.length && bytes[p] !== 0) {
      const header = bytes.subarray(p, p + 512),
        field = (at, length) => h.ascii(header, at, length).split('\0')[0].trim();
      const size = parseInt(field(124, 12) || '0', 8),
        expected = parseInt(field(148, 8), 8);
      const actual = header.reduce(
        (sum, value, index) => sum + (index >= 148 && index < 156 ? 32 : value),
        0,
      );
      if (actual !== expected || !Number.isSafeInteger(size) || size < 0 || p + 512 + size > bytes.length)
        throw Error('Invalid TAR header or range');
      const name = [field(345, 155), field(0, 100)].filter(Boolean).join('/'),
        type = field(156, 1),
        start = p + 512;
      if (type === '' || type === '0')
        entries.push({
          name,
          size,
          open: async () => {
            if (size > h.limit) throw Error('Entry exceeds 32 MiB');
            return bytes.subarray(start, start + size);
          },
        });
      if (entries.length > 10000) throw Error('Too many archive entries');
      p += 512 + Math.ceil(size / 512) * 512;
    }
    return {
      type: 'TAR archive',
      facts: {
        'Regular files': entries.length,
        Support: 'USTAR regular files; links and extended-name records are not followed',
      },
      entries,
    };
  }
  render(file, info, container, h) {
    if (!info.entries) return;
    const search = h.node('input');
    search.type = 'search';
    search.placeholder = 'Filter archive entries…';
    search.setAttribute('aria-label', 'Filter archive entries');
    const list = h.node('div');
    container.append(search, list);
    let entries = info.entries;
    const parents = [];
    const back = h.node('button', 'Back to parent directory');
    back.hidden = true;
    container.insertBefore(back, list);
    back.onclick = () => { entries = parents.pop(); search.value = ''; back.hidden = !parents.length; render(); };
    function render() {
      list.replaceChildren();
      for (const entry of entries
        .filter((entry) => entry.name.toLowerCase().includes(search.value.toLowerCase()))
        .slice(0, 1000)) {
        const button = h.node(
          'button',
          entry.name + ' · ' + (entry.size === null ? 'compressed' : entry.size.toLocaleString() + ' bytes'),
        );
        button.className = 'archive-entry';
        button.onclick = async () => {
          button.disabled = true;
          try {
            if (entry.children) {
              const children = await entry.children();
              parents.push(entries); entries = children; search.value = ''; back.hidden = false; render();
            } else await h.openChild(entry.name, await entry.open());
          } catch (error) {
            const message = h.node('p', error.message);
            list.append(message);
          } finally {
            button.disabled = false;
          }
        };
        list.append(button);
      }
    }
    search.oninput = render;
    render();
    container.append(
      h.node(
        'p',
        'Up to 1,000 matching entries shown. Previewing stays in memory; nothing is extracted to disk.',
      ),
    );
  }
}

registerInspectorViewer(new ArchivesViewer());
