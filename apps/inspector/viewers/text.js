class TextViewer extends FileViewer {
  id = 'Text and tables';
  priority = 10;
  detect(file, h) {
    if ((file.bytes[0] === 255 && file.bytes[1] === 254) ||
        (file.bytes[0] === 254 && file.bytes[1] === 255)) return true;
    if (
      /^(json|jsonl|csv|tsv|xml|html?|svg|ya?ml|md|txt|log|js|mjs|cjs|ts|tsx|jsx|py|rb|pl|lua|c|h|cpp|rs|go|sh|css|ini|toml|sql)$/.test(
        h.extension(file),
      )
    )
      return true;
    try {
      return !/[\x00-\x08\x0e-\x1f]/.test(
        new TextDecoder('utf-8', { fatal: true }).decode(file.bytes.subarray(0, 4096), {stream: file.bytes.length > 4096}),
      );
    } catch (_) {
      return false;
    }
  }
  inspect(file, h) {
    if (file.size > 16 * 1048576)
      return { type: 'Large text file', facts: { Preview: 'Raw preview only above 16 MiB' } };
    let encoding = file.bytes[0] === 255 && file.bytes[1] === 254 ? 'utf-16le'
      : file.bytes[0] === 254 && file.bytes[1] === 255 ? 'utf-16be' : 'utf-8';
    let text, fallback = false;
    try { text = new TextDecoder(encoding, {fatal: true}).decode(file.bytes); }
    catch (_) { encoding = 'windows-1252'; fallback = true; text = new TextDecoder(encoding).decode(file.bytes); }
    const ext = h.extension(file);
    const facts = { Encoding: encoding.toUpperCase(), Lines: text.split('\n').length, Characters: text.length };
    if (fallback) facts['Encoding warning'] = 'Not valid Unicode; displaying Windows-1252 as a best-effort legacy text preview';
    if (/^(png|jpe?g|gif|webp|heic|tiff?|pdf|zip|gz|exe|dll|mp[34]|wav|flac|iso)$/.test(ext))
      facts['Filename warning'] = `The .${ext} extension suggests binary data, but the contents appear to be text.`;
    if (ext === 'json' || /^[\s]*[\[{]/.test(text)) {
      try {
        const data = JSON.parse(text);
        return {
          type: 'JSON',
          facts: { ...facts, Root: Array.isArray(data) ? 'Array' : data === null ? 'null' : typeof data },
          data,
        };
      } catch (error) {
        if (ext === 'json') return { type: 'Invalid JSON', facts: { ...facts, Error: error.message } };
      }
    }
    if (ext === 'csv' || ext === 'tsv') {
      const separator = ext === 'csv' ? ',' : '\t';
      const rows = [];
      let row = [],
        cell = '',
        quoted = false,
        records = 0,
        columns = 0;
      function finishCell() {
        if (row.length < 200) row.push(cell.slice(0, 16384));
        cell = '';
      }
      function finishRow() {
        finishCell();
        columns = Math.max(columns, row.length);
        if (rows.length < 1001) rows.push(row);
        records++;
        row = [];
      }
      for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (char === '"') {
          if (quoted && text[i + 1] === '"') {
            cell += '"';
            i++;
          } else quoted = !quoted;
        } else if (!quoted && char === separator) finishCell();
        else if (!quoted && (char === '\n' || char === '\r')) {
          if (char === '\r' && text[i + 1] === '\n') i++;
          finishRow();
        } else if (cell.length < 16384) cell += char;
      }
      if (quoted) throw Error('Unterminated quoted field');
      if (cell || row.length) finishRow();
      return {
        type: ext.toUpperCase(),
        facts: {
          ...facts,
          Records: records,
          'Columns (up to 200)': columns,
          Preview: 'First 1,001 records; cells limited to 16 KiB',
        },
        rows,
      };
    }
    if (ext === 'xml' && typeof DOMParser !== 'undefined') {
      // XML is parsed as data, never attached to the document or executed.
      const document = new DOMParser().parseFromString(text, 'application/xml');
      const error = document.querySelector('parsererror');
      facts.Validation = error ? 'Invalid XML' : 'Well-formed XML';
      if (!error) facts.Root = document.documentElement.nodeName;
    }
    return { type: ext.toUpperCase() + ' text', facts, text };
  }
  render(file, info, container, h) {
    if (info.rows) {
      const table = h.node('table');
      for (const values of info.rows) {
        const row = h.node('tr');
        for (const value of values) row.append(h.node('td', value));
        table.append(row);
      }
      container.append(table);
      return;
    }
    if ('data' in info) {
      let nodes = 0;
      function branch(key, value, depth = 0) {
        if (++nodes > 2000 || depth > 16) return h.node('p', key + ': … display limit reached');
        if (value === null || typeof value !== 'object')
          return h.node('div', key + ': ' + JSON.stringify(value));
        const item = h.node('details'),
          entries = Object.entries(value);
        item.append(
          h.node('summary', key + ' · ' + entries.length + ' ' + (Array.isArray(value) ? 'items' : 'fields')),
        );
        // Build children only when expanded, and cap the total displayed nodes.
        item.addEventListener('toggle', () => {
          if (item.open && !item.dataset.loaded) {
            item.dataset.loaded = 'true';
            for (const [k, v] of entries.slice(0, 500)) {
              if (nodes >= 2000) break;
              item.append(branch(k, v, depth + 1));
            }
            if (entries.length > 500) item.append(h.node('p', '… first 500 entries shown'));
          }
        });
        return item;
      }
      const tree = branch('Root', info.data);
      container.append(tree);
      tree.open = true;
    } else container.append(h.node('pre', info.text?.slice(0, 524288) || file.text));
  }
}

registerInspectorViewer(new TextViewer());
