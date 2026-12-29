// A checksum list is data. Reading it never opens or executes the named files.
class ChecksumsViewer extends FileViewer {
  id = 'Checksums';
  priority = 50;

  detect(file, h) {
    return /(?:^|\/)(?:SHA(?:1|224|256|384|512)SUMS|MD5SUMS)(?:\.txt)?$/i.test(file.name)
      || /^(sha1|sha224|sha256|sha384|sha512|md5|sfv)$/.test(h.extension(file));
  }

  inspect(file, h) {
    const algorithms = {8: 'CRC-32', 32: 'MD5', 40: 'SHA-1', 56: 'SHA-224',
      64: 'SHA-256', 96: 'SHA-384', 128: 'SHA-512'};
    const rows = [], invalid = [];
    const lines = h.text(file).split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim() || /^\s*[;#]/.test(line)) continue;
      const gnu = line.match(/^([a-f\d]+) [ *](.+)$/i);
      const bsd = line.match(/^(MD5|SHA\d+) \((.*)\) = ([a-f\d]+)$/i);
      const sfv = line.match(/^(.+)\s+([a-f\d]{8})$/i);
      const single = line.trim().match(/^[a-f\d]+$/i);
      const digest = gnu?.[1] || bsd?.[3] || sfv?.[2] || single?.[0];
      const name = gnu?.[2] || bsd?.[2] || sfv?.[1] || '(digest only)';
      const algorithm = digest && algorithms[digest.length];
      if (!algorithm || (bsd && bsd[1].toUpperCase() !== algorithm.replace('-', ''))) {
        if (invalid.length < 20) invalid.push(i + 1);
        continue;
      }
      rows.push({name, algorithm, digest: digest.toLowerCase()});
    }
    return {type: 'Checksum list', rows, facts: {
      Entries: rows.length,
      Algorithms: [...new Set(rows.map(row => row.algorithm))].join(', ') || 'None recognized',
      Verification: 'Listed digests only; referenced files have not been verified.',
      ...(invalid.length ? {'Unrecognized lines (first 20)': invalid.join(', ')} : {}),
    }};
  }

  render(file, info, container, h) {
    const table = h.node('table');
    const header = h.node('tr');
    for (const title of ['File', 'Algorithm', 'Digest']) header.append(h.node('th', title));
    table.append(header);
    for (const item of info.rows.slice(0, 2000)) {
      const row = h.node('tr');
      for (const value of [item.name, item.algorithm, item.digest]) row.append(h.node('td', value));
      table.append(row);
    }
    container.append(table);
    if (info.rows.length > 2000) container.append(h.node('p', 'Showing the first 2,000 entries.'));
  }
}

registerInspectorViewer(new ChecksumsViewer());
