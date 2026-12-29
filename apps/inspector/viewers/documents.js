class DocumentsViewer extends FileViewer {
  id = 'Documents and databases';
  priority = 60;
  detect(file, h) {
    const a = h.ascii(file.bytes, 0, 32);
    return (
      h.ascii(file.bytes, 0, 1024).includes('%PDF-') ||
      a.startsWith('SQLite format 3\0') ||
      a.startsWith('{\\rtf') ||
      /^(wOFF|wOF2|OTTO|true)/.test(a) || a.startsWith('\x00\x01\x00\x00') ||
      a.startsWith('BEGIN:VCALENDAR') || a.startsWith('BEGIN:VCARD')
    );
  }
  inspect(file, h) {
    const a = h.ascii(file.bytes, 0, 32),
      v = h.view(file),
      ext = h.extension(file),
      facts = {};
    if (a.startsWith('SQLite format 3\0')) {
      const size = v.getUint16(16);
      facts['Page size'] = size === 1 ? 65536 : size;
      facts['Pages in header'] = v.getUint32(28);
      facts['Schema cookie'] = v.getUint32(40);
      facts['Schema format'] = v.getUint32(44);
      facts.Encoding = { 1: 'UTF-8', 2: 'UTF-16LE', 3: 'UTF-16BE' }[v.getUint32(56)] || 'Unknown';
      facts['User version'] = v.getUint32(60);
      facts['Application ID'] = v.getUint32(68);
      facts['SQLite version number'] = v.getUint32(96);
      facts.Scope = 'Database header only; tables, queries, WAL and journal files are not read';
      return { type: 'SQLite database', facts };
    }
    const pdfOffset = h.ascii(file.bytes, 0, 1024).indexOf('%PDF-');
    if (pdfOffset >= 0) {
      const text = h.ascii(file.bytes, 0, Math.min(file.size, 4 * 1048576));
      facts.Version = h.ascii(file.bytes, pdfOffset + 5, 3);
      if (pdfOffset) facts['PDF header offset'] = pdfOffset;
      facts['Visible page objects'] = (text.match(/\/Type\s*\/Page\b/g) || []).length;
      facts.Encryption = /\/Encrypt\b/.test(text) ? 'Marker found' : 'No marker in scanned portion';
      facts['Active-content markers'] = /\/JavaScript\b|\/JS\b|\/Launch\b/.test(text)
        ? 'Present'
        : 'Not found in scanned portion';
      for (const key of ['Title', 'Author', 'Creator', 'Producer']) {
        const match = text.match(new RegExp('/' + key + '\\s*\\(([^)]{0,500})\\)'));
        if (match) facts[key] = match[1];
      }
      facts.Scope =
        'Raw metadata scan of first 4 MiB; compressed objects are not decoded, page count is not authoritative. No PDF scripts or pages are executed/rendered.';
      return { type: 'PDF document', extensions: ['pdf'], facts };
    }
    if (a.startsWith('{\\rtf'))
      return { type: 'RTF document', facts: { Scope: 'Raw RTF source; embedded objects are not activated' } };
    if (/^(wOFF|wOF2|OTTO|true)/.test(a) || a.startsWith('\x00\x01\x00\x00')) {
      const signature = a.slice(0, 4);
      facts.Signature = signature.replace(/[^\x20-\x7e]/g, '.');
      if (signature === 'wOFF' || signature === 'wOF2') {
        facts.Tables = v.getUint16(12);
        facts['Expanded font bytes'] = v.getUint32(16);
      } else {
        facts.Tables = v.getUint16(4);
        const count = v.getUint16(4);
        if (count > 4096 || 12 + count * 16 > file.size) throw Error('Invalid font directory');
        const tables = [];
        for (let i = 0; i < count; i++) {
          const p = 12 + i * 16;
          tables.push(h.ascii(file.bytes, p, 4));
        }
        facts['Table tags'] = tables.join(', ');
      }
      const format = {wOFF:'WOFF',wOF2:'WOFF2',OTTO:'OTF'}[signature] || 'TTF';
      return { type: format + ' font', extensions: [format.toLowerCase()], facts, font: true };
    }
    if (/^(pem|crt|cer|der)$/.test(ext)) {
      const text = h.ascii(file.bytes, 0, Math.min(file.size, 4096)),
        labels = Array.from(text.matchAll(/-----BEGIN ([A-Z0-9 ]+)-----/g), (match) => match[1]);
      return {
        type: labels.length ? 'PEM container' : 'DER / certificate data',
        facts: {
          'PEM labels': labels.join(', ') || 'None',
          Scope:
            'Container identification and bytes only; certificate fields, chain, expiry and trust are not validated',
        },
      };
    }
    const text = h.text(file);
    const fields = [];
    for (const line of text.split(/\r?\n/)) {
      const match = line.match(/^(SUMMARY|DTSTART|DTEND|FN|ORG|EMAIL|TEL)(?:;[^:]*)?:(.*)$/);
      if (match) fields.push(match[1] + ': ' + match[2]);
    }
    return {
      type: a.startsWith('BEGIN:VCALENDAR') ? 'iCalendar' : 'vCard',
      facts: { Scope: 'Text fields only; links and attachments are not opened' },
      text: fields.join('\n'),
    };
  }
  async render(file, info, container, h) {
    if (info.font && typeof FontFace !== 'undefined') {
      const font = new FontFace(
        'InspectorPreview' + Date.now(),
        file.bytes.buffer.slice(file.bytes.byteOffset, file.bytes.byteOffset + file.bytes.byteLength),
      );
      try {
        await font.load();
        document.fonts.add(font);
        const sample = h.node(
          'p',
          'The quick brown fox jumps over the lazy dog.\nABCDEFGHIJKLMNOPQRSTUVWXYZ\nabcdefghijklmnopqrstuvwxyz\n0123456789',
        );
        sample.style.fontFamily = '"' + font.family + '"';
        sample.style.fontSize = '30px';
        container.append(sample);
        return () => document.fonts.delete(font);
      } catch (_) {
        container.append(h.node('p', 'The web engine could not decode this font.'));
      }
    }
    if (info.text) container.append(h.node('pre', info.text));
  }
}

registerInspectorViewer(new DocumentsViewer());
