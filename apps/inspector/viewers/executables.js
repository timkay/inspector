class ExecutablesViewer extends FileViewer {
  id = 'Executable';
  priority = 80;
  detect(file, h) {
    const a = h.ascii(file.bytes, 0, 4);
    return (
      a.startsWith('MZ') ||
      a === '\x7fELF' ||
      a === '\0asm' ||
      [
        '\xfe\xed\xfa\xce',
        '\xce\xfa\xed\xfe',
        '\xfe\xed\xfa\xcf',
        '\xcf\xfa\xed\xfe',
        '\xca\xfe\xba\xbe',
      ].includes(a)
    );
  }
  inspect(file, h) {
    const v = h.view(file),
      a = h.ascii(file.bytes, 0, 4),
      facts = {},
      sections = [];
    if (a.startsWith('MZ')) {
      if (file.size < 28) throw Error('Truncated DOS executable header');
      const header = file.size >= 64 ? v.getUint32(60, true) : 0;
      if (header < 64 || header + 24 > file.size || v.getUint32(header, true) !== 0x4550) {
        const signature = header >= 64 && header + 2 <= file.size ? h.ascii(file.bytes, header, 2) : '';
        return {type: signature === 'NE' ? 'Windows/OS2 NE executable' : ['LE','LX'].includes(signature)
          ? 'OS/2 linear executable' : 'DOS MZ executable', extensions: ['exe','dll','com','scr','bin'], facts: {
          'Header bytes': v.getUint16(8, true) * 16, Relocations: v.getUint16(6, true),
          'Minimum extra memory (paragraphs)': v.getUint16(10, true),
          Scope: 'Legacy executable header; code is not executed',
        }};
      }
      const pe = v.getUint32(60, true);
      if (pe + 24 > file.size || v.getUint32(pe, true) !== 0x4550) throw Error('Invalid PE header');
      const machine = v.getUint16(pe + 4, true),
        count = v.getUint16(pe + 6, true),
        optional = v.getUint16(pe + 20, true);
      facts.Architecture = { 332: 'x86', 34404: 'x86-64', 43620: 'ARM64' }[machine] || 'Machine ' + machine;
      facts.Sections = count;
      facts['Timestamp field'] = v.getUint32(pe + 8, true);
      facts['Optional header bytes'] = optional;
      if (count > 1024 || pe + 24 + optional + count * 40 > file.size)
        throw Error('Invalid PE section table');
      for (let i = 0; i < count; i++) {
        const p = pe + 24 + optional + i * 40;
        sections.push([
          h.ascii(file.bytes, p, 8).split('\0')[0],
          v.getUint32(p + 20, true),
          v.getUint32(p + 16, true),
        ]);
      }
      facts['Signature verification'] = 'Not performed';
      return { type: 'Windows PE executable/library', extensions: ['exe','dll','sys','ocx','cpl','scr','drv','pyd','run','bin'], nativeExecutable: true, facts, sections };
    }
    if (a === '\x7fELF') {
      const wide = v.getUint8(4) === 2,
        little = v.getUint8(5) === 1;
      const machine = v.getUint16(18, little);
      facts.Architecture =
        { 3: 'x86', 62: 'x86-64', 40: 'ARM', 183: 'ARM64', 243: 'RISC-V' }[machine] || 'Machine ' + machine;
      facts.Width = wide ? '64-bit' : '32-bit';
      facts.Endianness = little ? 'Little' : 'Big';
      facts['Object type'] = v.getUint16(16, little);
      const offset = Number(wide ? v.getBigUint64(40, little) : v.getUint32(32, little));
      const stride = v.getUint16(wide ? 58 : 46, little),
        count = v.getUint16(wide ? 60 : 48, little),
        names = v.getUint16(wide ? 62 : 50, little);
      if (count > 10000 || stride < (wide ? 64 : 40) || offset + stride * count > file.size)
        throw Error('Invalid ELF section table');
      function range(index) {
        const p = offset + stride * index;
        return [
          Number(wide ? v.getBigUint64(p + 24, little) : v.getUint32(p + 16, little)),
          Number(wide ? v.getBigUint64(p + 32, little) : v.getUint32(p + 20, little)),
        ];
      }
      const [nameOffset, nameSize] = names < count ? range(names) : [0, 0];
      for (let i = 0; i < count; i++) {
        const p = offset + i * stride,
          start = v.getUint32(p, little),
          range_ = range(i);
        const name =
          start < nameSize
            ? h.ascii(file.bytes, nameOffset + start, Math.min(128, nameSize - start)).split('\0')[0]
            : '#' + i;
        sections.push([name, ...range_]);
      }
      facts.Sections = count;
      return { type: 'ELF executable/library', nativeExecutable: true, facts, sections };
    }
    if (a === '\0asm') {
      facts.Version = v.getUint32(4, true);
      return { type: 'WebAssembly module', facts: { ...facts, Execution: 'Never instantiated' } };
    }
    if (a === '\xca\xfe\xba\xbe') {
      facts.Architectures = v.getUint32(4);
      return {
        type: 'Universal Mach-O / CAFEBABE container',
        nativeExecutable: true,
        facts: { ...facts, Note: 'CAFEBABE is also used by Java class files; header inspection only' },
      };
    }
    const little = a.charCodeAt(0) !== 254;
    facts['CPU type'] = '0x' + v.getUint32(4, little).toString(16);
    facts['File type'] = v.getUint32(12, little);
    facts['Load commands'] = v.getUint32(16, little);
    return { type: 'Mach-O executable/library', nativeExecutable: true, facts };
  }
  render(file, info, container, h) {
    if (info.sections) {
      const table = h.node('table');
      const header = h.node('tr');
      for (const title of ['Section', 'File offset', 'Bytes']) header.append(h.node('th', title));
      table.append(header);
      for (const values of info.sections) {
        const row = h.node('tr');
        for (const value of values) row.append(h.node('td', String(value)));
        table.append(row);
      }
      container.append(table);
    }
    container.append(
      h.node(
        'p',
        'Header and section inspection only. Imports, exports and publisher signatures are not validated. The executable is never loaded.',
      ),
    );
  }
}

registerInspectorViewer(new ExecutablesViewer());
