class CertificatesViewer extends FileViewer {
  id = 'Certificates';
  priority = 65;
  detect(file, h) {
    return (
      /^(pem|crt|cer|der|csr|certsigningrequest)$/.test(h.extension(file)) ||
      /^-----BEGIN (?:NEW )?CERTIFICATE(?: REQUEST)?-----/.test(h.ascii(file.bytes, 0, 50))
    );
  }
  inspect(file, h) {
    const source = h.ascii(file.bytes, 0, Math.min(file.size, 1048576));
    const labels = Array.from(source.matchAll(/-----BEGIN ([A-Z0-9 ]+)-----/g), (match) => match[1]);
    let bytes = file.bytes;
    if (labels.length) {
      const certificate = source.match(
        /-----BEGIN ((?:NEW )?CERTIFICATE(?: REQUEST)?)-----([A-Za-z0-9+/=\s]+)-----END \1-----/,
      );
      if (!certificate)
        return {
          type: 'PEM container',
          facts: {
            Blocks: labels.join(', '),
            Scope: 'Not an X.509 certificate; contents are available as raw text',
          },
        };
      bytes = Uint8Array.from(atob(certificate[2].replace(/\s/g, '')), (c) => c.charCodeAt(0));
    }
    let nodes = 0;
    function read(offset, end = bytes.length, depth = 0) {
      if (++nodes > 4096 || depth > 16 || offset + 2 > end)
        throw Error('Invalid or oversized ASN.1 structure');
      const tag = bytes[offset++];
      let length = bytes[offset++];
      if (length & 128) {
        const count = length & 127;
        if (!count || count > 4 || offset + count > end) throw Error('Unsupported ASN.1 length');
        length = 0;
        for (let i = 0; i < count; i++) length = length * 256 + bytes[offset++];
      }
      if (offset + length > end) throw Error('Truncated ASN.1 value');
      const node = { tag, start: offset, end: offset + length, children: [] };
      if (tag & 32) {
        let p = offset;
        while (p < node.end) {
          const child = read(p, node.end, depth + 1);
          node.children.push(child);
          p = child.end;
        }
      }
      return node;
    }
    function oid(node) {
      const values = [];
      let value = 0;
      for (const byte of bytes.subarray(node.start, node.end)) {
        value = value * 128 + (byte & 127);
        if (!(byte & 128)) {
          values.push(value);
          value = 0;
        }
      }
      const first = values.shift();
      return [
        first < 40 ? 0 : first < 80 ? 1 : 2,
        first < 40 ? first : first < 80 ? first - 40 : first - 80,
        ...values,
      ].join('.');
    }
    function text(node) {
      return new TextDecoder(node.tag === 30 ? 'utf-16be' : 'utf-8').decode(
        bytes.subarray(node.start, node.end),
      );
    }
    function name(node) {
      const labels = {
        '2.5.4.3': 'CN',
        '2.5.4.6': 'C',
        '2.5.4.7': 'L',
        '2.5.4.8': 'ST',
        '2.5.4.10': 'O',
        '2.5.4.11': 'OU',
        '1.2.840.113549.1.9.1': 'email',
      };
      const parts = [];
      for (const set of node.children)
        for (const pair of set.children) {
          if (pair.children.length < 2) continue;
          const id = oid(pair.children[0]);
          parts.push((labels[id] || id) + '=' + text(pair.children[1]));
        }
      return parts.join(', ');
    }
    function date(node) {
      let value = text(node);
      if (node.tag === 23) value = (Number(value.slice(0, 2)) >= 50 ? '19' : '20') + value;
      const match = value.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/);
      return match ? `${match[1]}-${match[2]}-${match[3]} ${match[4]}:${match[5]}:${match[6]} UTC` : value;
    }
    const root = read(0);
    if (root.tag !== 48 || root.children.length !== 3 || root.children[0].tag !== 48)
      throw Error('Not an X.509 certificate');
    const fields = root.children[0].children;
    if (labels.some(label => label.endsWith('CERTIFICATE REQUEST')) || /^(csr|certsigningrequest)$/.test(h.extension(file))) {
      if (fields[0]?.tag !== 2 || fields[1]?.tag !== 48 || fields[2]?.tag !== 48)
        throw Error('Invalid certificate signing request');
      return {type: 'Certificate signing request', facts: {
        Subject: name(fields[1]),
        'Public key algorithm OID': oid(fields[2].children[0].children[0]),
        'Signature algorithm OID': oid(root.children[1].children[0]),
        Validation: 'Request metadata only; signature and ownership have not been verified',
      }};
    }
    let p = fields[0]?.tag === 160 ? 1 : 0;
    const serial = fields[p++];
    p++;
    const issuer = fields[p++],
      validity = fields[p++],
      subject = fields[p++];
    if (!serial || !issuer || validity?.children.length !== 2 || !subject)
      throw Error('Incomplete X.509 certificate');
    const algorithm = root.children[1].children[0];
    return {
      type: 'X.509 certificate',
      facts: {
        Subject: name(subject),
        Issuer: name(issuer),
        'Not before': date(validity.children[0]),
        'Not after': date(validity.children[1]),
        'Serial number': Array.from(bytes.subarray(serial.start, serial.end), (b) =>
          b.toString(16).padStart(2, '0'),
        ).join(''),
        'Signature algorithm OID': algorithm ? oid(algorithm) : 'Unknown',
        'PEM blocks': labels.join(', ') || 'DER',
        Validation: 'Parsed metadata only; signature, chain, revocation and trust are not verified',
      },
    };
  }
}

registerInspectorViewer(new CertificatesViewer());
