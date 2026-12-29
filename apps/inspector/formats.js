// Only the Inspector's bundled viewer modules can register handlers here.
// Files under inspection are data and are never imported or evaluated.
const inspectorViewers = [];
class FileViewer {
  priority = 0;
  detect(file, helpers) { return false; }
  inspect(file, helpers) { return {type: this.id, facts: {}}; }
}
function registerInspectorViewer(viewer) {
  inspectorViewers.push(viewer);
}
function createFileInspector(reader) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const limit = 32 * 1048576;
  const helpers = {
    ascii(bytes, start = 0, length = 16) {
      return Array.from(bytes.subarray(start, start + length), (b) => String.fromCharCode(b)).join('');
    },
    view(file) {
      return new DataView(file.bytes.buffer, file.bytes.byteOffset, file.bytes.byteLength);
    },
    extension(file) {
      return file.name.split('.').pop().toLowerCase();
    },
    text(file) {
      return decoder.decode(file.bytes);
    },
    node(tag, text) {
      const node = document.createElement(tag);
      if (text !== undefined) node.textContent = text;
      return node;
    },
    facts(container, facts) {
      const list = helpers.node('dl');
      list.className = 'file-facts';
      for (const [key, value] of Object.entries(facts || {}))
        list.append(helpers.node('dt', key), helpers.node('dd', String(value)));
      container.append(list);
      return list;
    },
    hex(bytes) {
      const rows = [];
      for (let at = 0; at < Math.min(bytes.length, 65536); at += 16) {
        const row = bytes.subarray(at, at + 16);
        rows.push(
          at.toString(16).padStart(8, '0') +
            '  ' +
            Array.from(row, (b) => b.toString(16).padStart(2, '0'))
              .join(' ')
              .padEnd(47) +
            '  ' +
            Array.from(row, (b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join(''),
        );
      }
      if (bytes.length > 65536)
        rows.push('… Hex preview limited to the first 64 KiB. The hash covers the complete file.');
      return rows.join('\n');
    },
    async decompress(bytes, format, maximum = limit) {
      if (typeof DecompressionStream === 'undefined')
        throw new Error('This web engine does not support archive decompression.');
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format)).getReader();
      const chunks = [];
      let length = 0;
      try {
        for (;;) {
          const result = await stream.read();
          if (result.done) break;
          length += result.value.length;
          if (length > maximum) throw new Error('Expanded file exceeds the 32 MiB preview limit.');
          chunks.push(result.value);
        }
      } finally {
        await stream.cancel();
      }
      const output = new Uint8Array(length);
      let offset = 0;
      for (const chunk of chunks) {
        output.set(chunk, offset);
        offset += chunk.length;
      }
      return output;
    },
    limit,
  };
  function describe(file) {
    if (file.inspection) return file.inspection;
    file.bytes ||= new TextEncoder().encode(file.text || '');
    const candidates = [...inspectorViewers].sort((a, b) => (b.priority || 0) - (a.priority || 0));
    let viewer;
    let info;
    try {
      viewer = candidates.find((candidate) => candidate.detect(file, helpers));
      // A printing extension can identify damaged/unsupported input, but must
      // never override another format recognized from its actual contents.
      if (!viewer || viewer.priority <= 10)
        viewer = candidates.find(candidate => candidate.detectByName?.(file, helpers)) || viewer;
      info = viewer ? viewer.inspect(file, helpers) : { type: 'Binary file', facts: {} };
    } catch (error) {
      info = { type: viewer?.id || 'Unrecognized file', facts: { Error: 'Malformed or unsupported data: ' + error.message } };
    }
    file.inspection = { viewer, ...info };
    warnFilename(file);
    if (info.mediaType) file.mediaType = info.mediaType;
    if (file.text === undefined) {
      file.textTruncated = info.text !== undefined ? info.text.length > 524288 : file.bytes.length > 524288;
      try {
        const text = info.text !== undefined ? info.text.slice(0, 524288)
          : new TextDecoder('utf-8', {fatal: true}).decode(file.bytes.subarray(0, Math.min(file.bytes.length, 524288)), {stream: file.bytes.length > 524288});
        file.text = /[\x00-\x08\x0e-\x1f]/.test(text)
          ? helpers.hex(file.bytes)
          : text + (file.bytes.length > 524288 ? '\n… Text preview limited to 512 KiB.' : '');
      } catch (_) {
        file.text = helpers.hex(file.bytes);
      }
    }
    return file.inspection;
  }
  function warnFilename(file) {
    const info = file.inspection, extension = helpers.extension(file);
    if (info.extensions && file.name.includes('.') && !info.extensions.includes(extension))
      info.facts = {...info.facts, 'Filename warning':
        `The .${extension} extension does not match ${info.type} data. Decoded from its contents; the original file is unchanged.`};
    else if (info.type === 'Binary file' && /^(pdf|png|jpe?g|gif|zip|exe|mp4|wav|heic)$/.test(extension))
      info.facts['Filename warning'] = `The filename says .${extension}, but the contents are not recognized as that format. Showing raw bytes.`;
  }
  async function open(name, input, depth = 0) {
    const data = new Uint8Array(input);
    if (data.length > reader.MAX_FILE) throw new Error('File exceeds the 128 MiB inspection limit.');
    if (reader.isBundle(data)) return reader.inspectExecutable(name, data);
    const file = { name, size: data.length, offset: 0, bytes: data, hash: await reader.hash(data) };
    const info = describe(file);
    // A compressed archive can contain bytes resembling runtime asset records.
    // Inspect its members first; only native images contain readable engine assets.
    const runtimeAssets = info.nativeExecutable ? await reader.runtimeAssets(data) : [];
    const model = {
      name,
      kind: info.type,
      generic: true,
      manifest: {},
      entry: name,
      files: [file, ...runtimeAssets],
      checks: [],
      totalSize: data.length,
      sourceSize: data.length,
      runtimeSize: 0,
      metadataSize: 0,
      footerSize: 0,
      envelopeSize: 0,
      hash: file.hash,
    };
    if (info.type === 'Android APK') return inspectApk(model, reader);
    if (depth < 8 && ['Gzip', 'TAR archive', 'ZIP archive', 'Apple disk image'].includes(info.type)) {
      try {
        const entries = info.entries || await info.loadEntries?.();
        let child;
        if (entries?.length === 1) {
          child = await open(entries[0].name, await entries[0].open(), depth + 1);
        } else if (entries?.length) {
          const indexes = entries.filter(entry => /\.app\/Contents\/Resources\/(resource|modules)\.json$/.test(entry.name));
          const outer = indexes.reduce((shortest, entry) =>
            !shortest || entry.name.length < shortest.name.length ? entry : shortest, null);
          const prefix = outer?.name.slice(0, outer.name.lastIndexOf('.app/') + 5);
          if (outer && indexes.every(entry => entry.name.startsWith(prefix))) {
            const index = JSON.parse(new TextDecoder().decode(await outer.open()));
            if (index.files && index.entry) {
              const files = entries.filter(entry => entry.name.startsWith(prefix));
              let expanded = 0;
              const inputs = [];
              for (const entry of files) {
                const bytes = new Uint8Array(await entry.open());
                expanded += bytes.length;
                if (expanded > limit) throw Error('Application exceeds the 32 MiB preview limit.');
                inputs.push({name: entry.name, size: bytes.length, arrayBuffer: async () => bytes});
              }
              child = await reader.inspectFolder(prefix.slice(0, -1), inputs);
            }
          }
        }
        // Release archives may include a README, license or disk-image artwork
        // alongside one executable bundle. Inspect only plausible payloads and
        // promote only an unambiguous app; preserve the outer archive for browsing.
        if ((!child || child.generic) && entries?.length > 1) {
          const candidates = entries.filter(entry =>
            /(?:^|\/)[^./]+$/.test(entry.name) || /\.(?:run|exe|nic)$/i.test(entry.name) ||
            /\.app\/Contents\/MacOS\/[^/]+$/.test(entry.name));
          if (candidates.length <= 16) {
            let expanded = 0;
            const bundles = [];
            let complete = true;
            for (const entry of candidates) {
              if (Number.isFinite(entry.size) && entry.size > limit - expanded) { complete = false; break; }
              const bytes = new Uint8Array(await entry.open());
              expanded += bytes.length;
              if (expanded > limit) { complete = false; break; }
              if (reader.isBundle(bytes)) bundles.push(await reader.inspectExecutable(entry.name, bytes));
            }
            // Do not select an app if the scan stopped before checking every
            // candidate: another bundle might make the archive ambiguous.
            if (complete && bundles.length === 1)
              child = bundles[0];
          }
        }
        if (child && !child.generic) return {...child, name,
          containers: [{type: { 'TAR archive': 'Tar', 'ZIP archive': 'Zip', 'Apple disk image': 'DMG' }[info.type] || info.type,
            size: data.length, model}, ...(child.containers || [])]};
      } catch (error) {
        info.facts['Nicotine inspection'] = error.message;
      }
    }
    return model;
  }
  async function render(file, container, openChild) {
    const info = describe(file);
    helpers.facts(container, { Type: info.type, ...info.facts });
    if (info.facts?.Error) return;
    if (file.partial && !info.entries) return;
    if (info.viewer?.render) return info.viewer.render(file, info, container, { ...helpers, openChild });
    if (info.viewer) return;
    const strings =
      helpers.ascii(file.bytes, 0, Math.min(file.bytes.length, 65536)).match(/[\x20-\x7e]{6,}/g) || [];
    container.append(
      helpers.node(
        'p',
        'Printable strings from the first 64 KiB; switch to raw content for hexadecimal bytes.',
      ),
    );
    container.append(helpers.node('pre', strings.slice(0, 200).join('\n') || 'No printable strings found.'));
  }
  async function openSource(name, size, read) {
    if (!Number.isSafeInteger(size) || size < 0) throw Error('Invalid file size');
    const source = {size, read: async (offset, length) => {
      if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 ||
          length < 0 || length > limit || offset + length > size) throw Error('Invalid preview range');
      const bytes = new Uint8Array(await read(offset, length));
      if (bytes.length !== length) throw Error('Incomplete preview read');
      return bytes;
    }};
    if (size <= reader.MAX_FILE) {
      // The complete-file path retains bundle parsing and full-file hashes.
      const bytes = new Uint8Array(size);
      for (let at = 0; at < size; at += limit)
        bytes.set(await source.read(at, Math.min(limit, size - at)), at);
      return open(name, bytes);
    }
    const prefix = await source.read(0, Math.min(size, 65536));
    const file = {name, size: prefix.length, offset: 0, bytes: prefix, hash: 'Not computed (partial read)'};
    const info = describe(file);
    if (info.viewer?.inspectSource) {
      try { file.inspection = {viewer: info.viewer, ...await info.viewer.inspectSource(source, helpers)}; }
      catch (error) { file.inspection = {type: info.type, facts: {Error: error.message}}; }
    }
    file.size = size;
    warnFilename(file);
    file.partial = true;
    file.inspection.facts = {...file.inspection.facts,
      Inspection: 'Bounded reads; raw content shows the first 64 KiB. Full-file SHA-256 has not been computed.'};
    // Never send an incomplete image/media payload to a browser decoder.
    delete file.mediaType;
    const model = {name, kind: file.inspection.type, generic: true, partial: true, manifest: {},
      entry: name, files: [file], checks: [], totalSize: size, sourceSize: size,
      runtimeSize: 0, metadataSize: 0, footerSize: 0, envelopeSize: 0, hash: file.hash};
    return model.kind === 'Android APK' ? inspectApk(model, reader) : model;
  }
  return { open, openSource, describe, render, helpers };
}
