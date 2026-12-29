// Browser UI only. Inspected text is inserted with textContent, never innerHTML.
function startInspector(reader) {
  const inspector = createFileInspector(reader);
  const pendingRanges = new Map();
  const pendingImages = new Map();
  let rangeSequence = 0;
  const decode = value => Uint8Array.from(atob(value), character => character.charCodeAt(0));
  function readNativeRange(source, offset, length) {
    return new Promise((resolve, reject) => {
      const id = ++rangeSequence;
      const timer = setTimeout(() => { pendingRanges.delete(id); reject(Error('File read timed out')); }, 30000);
      pendingRanges.set(id, {resolve, reject, timer});
      native('read-range:' + JSON.stringify({source, offset, length, id}));
    });
  }
  function decodeNativeImage(bytes) {
    if (!(window.chrome?.webview || window.webkit?.messageHandlers?.windowAction))
      return Promise.reject(Error('A native image decoder is available only in the installed Inspector.'));
    if (bytes.length > 32 * 1048576) return Promise.reject(Error('Image exceeds the 32 MiB fallback input limit'));
    const parts = [];
    for (let at = 0; at < bytes.length; at += 8192)
      parts.push(String.fromCharCode(...bytes.subarray(at, at + 8192)));
    const encoded = btoa(parts.join(''));
    return new Promise((resolve, reject) => {
      const id = ++rangeSequence;
      const timer = setTimeout(() => { pendingImages.delete(id); reject(Error('Image decode timed out')); }, 30000);
      pendingImages.set(id, {resolve, reject, timer});
      native('decode-image:' + JSON.stringify({id, bytes: encoded}));
    });
  }
  let cleanupPreview = null, selectionEpoch = 0;
  const history = [], forward = [];
  const $ = id => document.getElementById(id);
  let bundle = null, selected = null, generation = 0, settings = {}, imageURL = null, headerIconURL = null, preview = false, launchable = false;
  const filter = $('filter'), categoryMenu = $('filter-categories'), categoryToggle = $('filter-toggle');
  const tree = $('tree'), fileRows = new Map();
  let fileCategory = '', activeCategory = -1;
  const filterableCategory = name => name !== 'Engine';
  function snapshot() { return {bundle, selected: selected?.name}; }
  function visit(value) {
    if (bundle) history.push(snapshot());
    if (history.length > 32) history.shift();
    forward.length = 0;
    renderBundle(value);
  }
  function navigate(from, to) {
    if (!from.length) return;
    ++generation; // A pending read must not replace the page just navigated to.
    to.push(snapshot());
    const page = from.pop();
    setLaunchable(false); // Native Launch refers to the latest selected disk path.
    renderBundle(page.bundle);
    const file = bundle.files.find(file => file.name === page.selected);
    if (file && file !== selected) select(file);
  }
  const preferences = (() => { try { return JSON.parse(localStorage.getItem('inspector-view') || '{}'); } catch (_) { return {}; } })();
  function savePreferences() { try { localStorage.setItem('inspector-view', JSON.stringify(preferences)); } catch (_) {} }
  const restorePaneWidth = inspectorPaneResize($('sidebar'), $('pane-divider'), $('workspace'),
    () => preferences.sidebarWidth, width => { preferences.sidebarWidth = width; savePreferences(); });
  const bytes = value => value < 1024 ? `${value} B` : value < 1048576 ? `${(value / 1024).toFixed(1)} KiB` : `${(value / 1048576).toFixed(2)} MiB`;
  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function categorySwatch(name) {
    const swatch = element('span', '', 'size-swatch');
    swatch.style.backgroundColor = inspectorSizeColors[name];
    swatch.setAttribute('aria-hidden', 'true');
    return swatch;
  }
  function sizePercentage(size, total) {
    if (!size || !total) return '0%';
    const percent = size / total * 100;
    return percent < 0.1 ? '<0.1%' : percent.toFixed(1) + '%';
  }
  function notice(message, error = false) {
    $('notice').hidden = false;
    $('notice').classList.toggle('error', error);
    $('notice').querySelector('span').textContent = message;
  }
  async function copyText(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      notice(`${label} copied.`);
    } catch (_) {
      // Local WebViews may not expose the async clipboard API.
      const area = element('textarea', text, 'clipboard-copy');
      area.readOnly = true;
      area.tabIndex = -1;
      const focused = document.activeElement;
      let copied = false;
      document.body.append(area);
      try {
        area.focus({preventScroll: true});
        area.select();
        copied = document.execCommand('copy');
      } catch (_) {
        copied = false;
      } finally {
        area.remove();
        focused?.focus({preventScroll: true});
      }
      notice(copied ? `${label} copied.` : `Select the ${label.toLowerCase()} and use your system Copy command.`, !copied);
    }
  }
  function native(action) {
    $('menu').hidden = true; $('menu-toggle').setAttribute('aria-expanded', 'false');
    if (window.chrome?.webview) window.chrome.webview.postMessage(action);
    else if (window.webkit?.messageHandlers?.windowAction) window.webkit.messageHandlers.windowAction.postMessage(action);
    else if (action === 'open') $('file-input').click();
    else if (action === 'open-folder') $('folder-input').click();
    else if (action !== 'ready') notice('This command is available in the installed Inspector app.');
  }
  function setLaunchable(value) {
    launchable = !!value;
    $('launch').disabled = !launchable;
    $('launch').title = launchable ? 'Launch the original inspected file' : 'Open a launchable application or executable to enable this button';
  }
  function details(open) { $('drawer').hidden = !open; $('details').setAttribute('aria-expanded', String(open)); }

  function highlightCategory(index) {
    if (activeCategory >= 0) categoryMenu.children[activeCategory]?.classList.remove('active');
    activeCategory = index;
    const option = categoryMenu.children[index];
    if (option) {
      option.classList.add('active');
      option.scrollIntoView({block: 'nearest'});
      filter.setAttribute('aria-activedescendant', option.id);
    } else filter.removeAttribute('aria-activedescendant');
  }

  function showCategories(open) {
    categoryMenu.hidden = !open;
    for (const control of [filter, categoryToggle]) control.setAttribute('aria-expanded', String(open));
    highlightCategory(open ? [...categoryMenu.children].findIndex(option => option.dataset.category === fileCategory) : -1);
  }

  function applyCategory(category) {
    fileCategory = category;
    filter.value = category;
    for (const option of categoryMenu.children) option.setAttribute('aria-selected', String(option.dataset.category === category));
    showCategories(false);
    renderTree();
  }

  function configureCategories() {
    showCategories(false);
    if (fileCategory) filter.value = '';
    fileCategory = '';
    categoryToggle.hidden = !!bundle.generic;
    categoryMenu.replaceChildren();
    if (bundle.generic) return;
    const sizes = new Map(inspectorSizeParts(bundle).parts);
    const total = [...sizes.values()].reduce((sum, size) => sum + size, 0);
    const names = new Set(['', ...sizes.keys()]);
    for (const file of bundle.files) {
      const name = inspectorFileCategory(file);
      names.add(name);
      if (!sizes.has(name)) sizes.set(name, 0);
    }
    if (bundle.totalSize > bundle.runtimeSize + bundle.sourceSize) names.add('Packaging and other resources');
    let index = 0;
    for (const name of names) {
      if (!filterableCategory(name)) continue;
      const option = element('div');
      if (name) {
        option.className = 'category-row';
        option.append(categorySwatch(name), element('span', name));
        if (sizes.has(name)) option.append(element('span', sizePercentage(sizes.get(name), total), 'size-figures'));
      } else option.textContent = 'All categories';
      option.id = 'file-category-' + index++;
      option.dataset.category = name;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', String(!name));
      option.onclick = () => { applyCategory(name); filter.focus(); filter.select(); };
      categoryMenu.append(option);
    }
  }

  function renderTree() {
    const largestFirst = preferences.directoryView === 'size';
    const query = fileCategory ? '' : filter.value.toLowerCase();
    tree.replaceChildren();
    fileRows.clear();
    const folders = new Map([['', tree]]);
    const files = [...bundle.files].sort((a, b) =>
      (largestFirst ? b.size - a.size : 0) || a.name.localeCompare(b.name));
    for (const file of files) {
      if (fileCategory ? inspectorFileCategory(file) !== fileCategory : !file.name.toLowerCase().includes(query)) continue;
      const parts = file.name.split('/'); let prefix = '';
      for (const part of largestFirst ? [] : parts.slice(0, -1)) {
        const parent = folders.get(prefix); prefix += part + '/';
        if (!folders.has(prefix)) {
          const folder = element('details', undefined, 'folder'); folder.open = true;
          folder.append(element('summary', part), element('div'));
          parent.append(folder); folders.set(prefix, folder.lastChild);
        }
      }
      const button = element('button', undefined, 'file');
      button.classList.toggle('bad', file.valid === false);
      button.title = file.name; button.dataset.path = file.name;
      button.append(element('span', parts.at(-1)), element('small', bytes(file.size)));
      button.onclick = () => select(file);
      folders.get(prefix).append(button);
      fileRows.set(file, button);
    }
    if (!tree.childElementCount) tree.append(element('p', fileCategory ? 'No files in this category' : 'No matching files', 'hint'));
    showCurrentFile();
  }

  function showCurrentFile() {
    tree.querySelector('[aria-current="true"]')?.removeAttribute('aria-current');
    const row = fileRows.get(selected);
    const filteredCurrent = $('filtered-current');
    filteredCurrent.hidden = !selected || !!row;
    if (!filteredCurrent.hidden) {
      const path = $('filtered-current-path');
      path.textContent = path.title = selected.name;
    }
    if (!row) return;
    row.setAttribute('aria-current', 'true');
    for (let folder = row.closest('details'); folder; folder = folder.parentElement.closest('details')) {
      folder.open = true;
    }
    row.scrollIntoView({block: 'nearest', inline: 'nearest'});
  }

  function showPreview() {
    const isImage = selected?.mediaType?.startsWith('image/') && !selected.previewFailed;
    $('image-mode').hidden = false;
    $('image-mode').textContent = preview ? 'Raw content' : 'Preview';
    $('image-mode').title = preview
      ? 'Show source text or hexadecimal bytes'
      : 'Show a formatted preview and file information without running the file';
    $('image-preview').hidden = !preview || !isImage;
    $('format-preview').hidden = !preview;
    $('source-scroll').hidden = preview;
    if (!preview) $('format-preview').querySelectorAll('audio,video').forEach(media => media.pause());
    for (const id of ['find', 'match-count', 'wrap', 'copy']) $(id).hidden = preview;
  }
  function prettyFormat() {
    const extension = (selected?.name || '').split('.').pop().toLowerCase();
    if (['json', 'geojson', 'ipynb', 'har'].includes(extension)) return 'json';
    if (['jsonl', 'ndjson'].includes(extension)) return 'jsonl';
    return null;
  }
  function prettyAvailable() { return !!prettyFormat() && !selected.partial && !selected.textTruncated && selected.size <= 1048576; }
  function formatJSON(text) {
    JSON.parse(text); // Validate without replacing original numbers, strings or duplicate keys.
    const tokens = text.match(/"(?:\\.|[^"\\])*"|[{}\[\],:]|[^\s{}\[\],:]+/g) || [];
    let output = '', depth = 0;
    const newline = () => { output += '\n' + '  '.repeat(depth); };
    for (let index = 0; index < tokens.length; index++) {
      const token = tokens[index];
      if (token === '{' || token === '[') {
        output += token;
        if (tokens[index + 1] !== (token === '{' ? '}' : ']')) { depth++; newline(); }
      } else if (token === '}' || token === ']') {
        if (tokens[index - 1] !== (token === '}' ? '{' : '[')) { depth--; newline(); }
        output += token;
      } else if (token === ',') { output += token; newline(); }
      else if (token === ':') output += ': ';
      else output += token;
    }
    return output;
  }
  function displayedText() {
    if (!preferences.pretty || !prettyAvailable()) return selected.text;
    if (selected.prettyText === undefined) {
      try {
        selected.prettyText = prettyFormat() === 'jsonl'
          ? selected.text.split(/\r?\n/).filter(line => line.trim()).map(formatJSON).join('\n')
          : formatJSON(selected.text);
      } catch (error) { selected.prettyText = selected.text; notice('Could not format JSON: ' + error.message, true); }
    }
    return selected.prettyText;
  }
  function renderCode() {
    if (!selected) return;
    closeSourceMenu();
    const code = $('code'); code.replaceChildren();
    const text = displayedText();
    const query = $('find').value;
    let count = 0;
    if (query) {
      const lower = text.toLowerCase(), needle = query.toLowerCase();
      let cursor = 0, match;
      while ((match = lower.indexOf(needle, cursor)) !== -1) {
        count++;
        // Bound DOM work; the original source remains complete and copyable.
        if (count <= 2000) { code.append(document.createTextNode(text.slice(cursor, match)), element('mark', text.slice(match, match + query.length))); }
        else { code.append(document.createTextNode(text.slice(cursor))); break; }
        cursor = match + query.length;
      }
      if (count <= 2000) code.append(document.createTextNode(text.slice(cursor)));
      $('match-count').textContent = count > 2000 ? '2000+' : String(count);
      code.querySelector('mark')?.scrollIntoView({block: 'center', inline: 'nearest'});
    } else {
      $('match-count').textContent = '';
      if (text.length > 250000) code.textContent = text;
      else {
        const tokens = /(\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b(?:import|export|from|class|extends|const|let|var|function|return|if|else|try|catch|finally|throw|new|for|while|async|await|true|false|null|undefined)\b|\b\d+(?:\.\d+)?n?\b)/g;
        let cursor = 0;
        for (const match of text.matchAll(tokens)) {
          code.append(document.createTextNode(text.slice(cursor, match.index)));
          const token = match[0];
          const kind = token.startsWith('/') ? 'comment' : /^["'`]/.test(token) ? 'string' : /^\d/.test(token) ? 'number' : 'keyword';
          code.append(element('span', token, 'token-' + kind)); cursor = match.index + token.length;
        }
        code.append(document.createTextNode(text.slice(cursor)));
      }
    }
    const data = !!prettyFormat(), wrap = !data && !!preferences.wrap;
    code.classList.toggle('wrap', wrap);
    $('gutter').hidden = wrap;
    $('gutter').textContent = Array.from({length: text.split('\n').length}, (_, index) => index + 1).join('\n');
    $('wrap').textContent = data ? preferences.pretty && prettyAvailable() ? 'Raw' : 'Pretty' : 'Wrap';
    $('wrap').disabled = data && !prettyAvailable();
    $('wrap').setAttribute('aria-pressed', String(data ? !!preferences.pretty && prettyAvailable() : wrap));
    $('wrap').title = data ? !prettyAvailable() ? 'Pretty formatting requires a complete JSON file up to 1 MiB'
      : preferences.pretty ? 'Show original JSON' : 'Format JSON for reading'
      : wrap ? 'Turn off line wrapping' : 'Wrap long lines to fit the view';
  }
  function pathAtOffset(offset) {
    if (!selected || offset === null) return null;
    const paths = /(?:\.{1,2}\/)[A-Za-z0-9_@+-][A-Za-z0-9._@+-]*(?:\/[A-Za-z0-9_@+-][A-Za-z0-9._@+-]*)*/g;
    for (const match of displayedText().matchAll(paths)) {
      if (offset < match.index - 1 || offset > match.index + match[0].length + 1) continue;
      const parts = selected.name.split('/'); parts.pop();
      for (const part of match[0].split('/')) {
        if (!part || part === '.') continue;
        if (part === '..') { if (!parts.length) return null; parts.pop(); }
        else parts.push(part);
      }
      const name = parts.join('/');
      const file = bundle.files.find(item => item.name === name);
      return file ? {file, path: match[0]} : null;
    }
    return null;
  }
  function sourceOffsetAtPoint(event) {
    let range = document.caretRangeFromPoint?.(event.clientX, event.clientY);
    if (!range) {
      const position = document.caretPositionFromPoint?.(event.clientX, event.clientY);
      if (position) { range = document.createRange(); range.setStart(position.offsetNode, position.offset); }
    }
    if (!range || !$('code').contains(range.startContainer)) return null;
    const walker = document.createTreeWalker($('code'), NodeFilter.SHOW_TEXT);
    let offset = 0, node;
    while ((node = walker.nextNode())) {
      if (node === range.startContainer) return offset + range.startOffset;
      offset += node.length;
    }
    return null;
  }
  function closeSourceMenu() { $('source-context-menu').hidden = true; }
  function select(file) {
    if (!file) return;
    const epoch = ++selectionEpoch;
    if (cleanupPreview) { cleanupPreview(); cleanupPreview = null; }
    const info = inspector.describe(file);
    selected = file;
    $('format-preview').replaceChildren();
    const target = $('format-preview');
    const panel = element('section'); target.append(panel);
    inspector.render(file, panel, async (name, bytes) => {
      if ((bundle.inspectionDepth || 0) >= 8) throw new Error('Nested inspection is limited to eight levels.');
      const child = await inspector.open(name, bytes);
      if (epoch !== selectionEpoch) return;
      child.inspectionDepth = (bundle.inspectionDepth || 0) + 1;
      setLaunchable(false);
      visit(child);
    }).then(cleanup => { if (epoch === selectionEpoch) cleanupPreview = cleanup || null; else if (cleanup) cleanup(); })
      .catch(error => { if (epoch === selectionEpoch) panel.append(element('p', error.message)); });
    if (imageURL) { URL.revokeObjectURL(imageURL); imageURL = null; }
    preview = !!info.viewer && !(info.type.endsWith(' text'));
    if (file.mediaType?.startsWith('image/')) {
      file.previewFailed = false;
      file.nativePreviewAttempted = false;
      const image = $('preview-image');
      imageURL = URL.createObjectURL(new Blob([file.bytes], {type: file.mediaType}));
      $('image-dimensions').textContent = file.mediaType;
      image.onload = () => { $('image-dimensions').textContent = `${image.naturalWidth} × ${image.naturalHeight} · ${bytes(file.size)} · ${file.mediaType}`; };
      image.onerror = async () => {
        if (epoch !== selectionEpoch) return;
        try {
          if (file.nativePreviewAttempted) throw Error('The web engine could not display the native preview');
          file.nativePreviewAttempted = true;
          $('image-dimensions').textContent = 'Trying the installed native image decoder…';
          const result = await decodeNativeImage(file.bytes);
          if (epoch !== selectionEpoch) return;
          let blob;
          if (result.png) blob = new Blob([decode(result.png)], {type: 'image/png'});
          else {
            const {width, height} = result, pixels = decode(result.pixels);
            if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 ||
                width * height > 8 * 1048576 || pixels.length !== width * height * 4)
              throw Error('Invalid native preview dimensions');
            const canvas = document.createElement('canvas');
            canvas.width = width; canvas.height = height;
            canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
            blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
            if (!blob) throw Error('Cannot create the image preview');
          }
          if (epoch !== selectionEpoch) return;
          URL.revokeObjectURL(imageURL);
          imageURL = URL.createObjectURL(blob); image.src = imageURL;
        } catch (error) {
          if (epoch !== selectionEpoch) return;
          file.previewFailed = true; showPreview();
          notice(`Image preview unavailable: ${error.message}. Metadata and original bytes remain available.`, true);
        }
      };
      image.src = imageURL;
    }
    showPreview();
    if (info.facts?.['Filename warning']) notice(info.facts['Filename warning'], true);
    preferences.selected = file.name; savePreferences();
    $('file-path').textContent = file.name;
    const lines = file.text.split('\n').length;
    $('code-meta').textContent = `${file.size.toLocaleString()} bytes expanded · ${file.compression === 'archive' ? 'shared compressed archive' : (file.storedSize ?? file.size).toLocaleString() + ' stored'} · ${lines.toLocaleString()} lines · ${file.runtime ? "engine" : "payload"} offset ${file.offset.toLocaleString()} · SHA-256 ${file.hash}${file.valid === false ? ' · HASH MISMATCH' : ''}`;
    if (file.partial) $('code-meta').textContent = `${file.size.toLocaleString()} bytes total · ${file.bytes.length.toLocaleString()} bytes in raw preview · full-file SHA-256 not computed`;
    $('gutter').textContent = Array.from({length: lines}, (_, index) => index + 1).join('\n');
    $('source-scroll').scrollTop = 0; $('source-scroll').scrollLeft = 0;
    showCurrentFile(); renderCode();
    $('status').textContent = file.name;
  }
  function showSizeBreakdown(scope = 'source') {
    if (!bundle || bundle.generic) return;
    const data = inspectorSizeParts(bundle, scope);
    const total = data.parts.reduce((sum, [, size]) => sum + size, 0);
    if (!total) return;
    $('size-title').textContent = {total: 'Total', source: 'Bundled files', expanded: 'Expanded archive'}[scope];
    $('size-basis').textContent = `${data.basis} · ${total.toLocaleString()} bytes total`;
    const pie = $('size-pie'), brush = pie.getContext('2d'), radius = pie.width / 2;
    brush.clearRect(0, 0, pie.width, pie.height);
    const minimumDegrees = 2;
    let remainingBytes = total, remainingDegrees = 360;
    // Reserve the minimum for the smallest slices first. The rest share the remaining arc by size.
    for (const size of data.parts.map(([, size]) => size).sort((a, b) => a - b)) {
      if (size * remainingDegrees / remainingBytes >= minimumDegrees) break;
      remainingDegrees -= minimumDegrees;
      remainingBytes -= size;
    }
    function filterByCategory(category) {
      applyCategory(category);
      $('size-dialog').close();
      filter.focus();
      filter.select();
    }
    let startDegrees = 0;
    const radians = degrees => (degrees - 90) * Math.PI / 180;
    const slices = [];
    $('size-legend').replaceChildren();
    data.parts.forEach(([name, size]) => {
      const color = inspectorSizeColors[name];
      brush.fillStyle = color;
      brush.beginPath();
      brush.moveTo(radius, radius);
      const endDegrees = startDegrees + Math.max(minimumDegrees, size * remainingDegrees / remainingBytes);
      brush.arc(radius, radius, radius, radians(startDegrees), radians(endDegrees), false);
      brush.closePath();
      brush.fill();
      startDegrees = endDegrees;
      slices.push({name, endDegrees});
      const row = element('li');
      const canFilter = filterableCategory(name);
      const legend = element(canFilter ? 'button' : 'span', undefined, 'size-category category-row');
      if (canFilter) {
        legend.type = 'button';
        legend.title = 'Filter files by ' + name;
        legend.onclick = () => filterByCategory(name);
      }
      legend.append(categorySwatch(name), element('span', name + ':'),
        element('span', `${bytes(size)} (${sizePercentage(size, total)})`, 'size-figures'));
      row.append(legend);
      $('size-legend').append(row);
    });
    const categoryAtPoint = event => {
      const bounds = pie.getBoundingClientRect();
      const x = 2 * (event.clientX - bounds.left) / bounds.width - 1;
      const y = 2 * (event.clientY - bounds.top) / bounds.height - 1;
      if (Math.hypot(x, y) > 1) return null;
      const angle = (Math.atan2(y, x) * 180 / Math.PI + 450) % 360;
      return (slices.find(slice => angle < slice.endDegrees) || slices.at(-1)).name;
    };
    pie.onpointermove = event => {
      const category = categoryAtPoint(event);
      pie.style.cursor = category && filterableCategory(category) ? 'pointer' : '';
    };
    pie.onclick = event => {
      const category = categoryAtPoint(event);
      if (category && filterableCategory(category)) filterByCategory(category);
    };
    $('size-pie').setAttribute('aria-label', data.parts.map(([name, size]) => `${name}: ${size.toLocaleString()} bytes`).join('; '));
    if (!$('size-dialog').open) $('size-dialog').showModal();
  }
  function renderBundle(value) {
    bundle = value;
    configureCategories();
    $('back').disabled = !history.length;
    $('forward').disabled = !forward.length;
    for (const id of ['empty', 'notice']) $(id).hidden = true;
    for (const id of ['overview', 'sidebar', 'pane-divider', 'editor']) $(id).hidden = false;
    restorePaneWidth();
    $('details').disabled = false;
    $('package-name').replaceChildren(document.createTextNode(bundle.name));
    if (headerIconURL) URL.revokeObjectURL(headerIconURL);
    headerIconURL = null;
    document.querySelector('.package-icon')?.remove();
    const icon = bundle.files?.find(file => file.name === bundle.manifest?.icon);
    if (icon?.bytes && icon.valid !== false && icon.bytes.byteLength <= 1048576 &&
        icon.bytes[0] === 137 && icon.bytes[1] === 80 && icon.bytes[2] === 78 && icon.bytes[3] === 71) {
      const image = document.createElement('img');
      image.className = 'package-icon'; image.alt = ''; image.width = 32; image.height = 32;
      headerIconURL = URL.createObjectURL(new Blob([icon.bytes], {type: 'image/png'}));
      image.src = headerIconURL;
      image.onerror = () => image.remove();
      $('package-name').before(image);
    }
    if (!bundle.generic) $('package-name').append(element('span', inspectorVersionText(bundle), 'package-versions'));
    const valid = bundle.checks.every(check => check.valid);
    $('integrity').textContent = bundle.partial ? 'Partial inspection · full-file hash not computed' : bundle.generic ? 'SHA-256 computed · no reference hash' : valid ? '✓ Indexed hashes match' : '⚠ Hash mismatch';
    $('integrity').classList.toggle('bad', !valid);
    $('stats').replaceChildren();
    // Count physical source lines, including comments and blank lines. Assets
    // such as images, documentation and JSON data are not application code.
    const sourceFiles = bundle.files.filter(file => !file.runtime &&
      /\.(?:[cm]?js|jsx|tsx?|rb|py|c|cc|cpp|h|hpp|html|css|qml|sh)$/i.test(file.name));
    const sourceLines = sourceFiles.reduce((total, file) => {
      if (!file.text) return total;
      const lines = file.text.split('\n').length - (file.text.endsWith('\n') ? 1 : 0);
      return total + lines;
    }, 0);
    const archiveLabel = bundle.expandedSize ? 'Expanded archive' : 'Directory';
    const containers = bundle.containers || [];
    const stats = bundle.generic ? [['Total', bytes(bundle.totalSize)], ['Type', bundle.kind]] : [
      ...containers.map(layer => [layer.type, bytes(layer.size)]),
      [bundle.kind === 'Nicotine APK' ? 'Unpacked' : 'Total', bytes(bundle.totalSize)],
      ['Engine', bytes(bundle.runtimeSize)], ['Bundled files', bytes(bundle.sourceSize)], [archiveLabel, bytes(bundle.expandedSize ?? bundle.metadataSize)],
      ...(bundle.inventory ? [['Bundle entries', bundle.inventory.length], ['Other resources', bytes(bundle.resourceSize || 0)]] : []),
      ['Files', bundle.files.length], ['Lines', sourceLines.toLocaleString()], ['Target', bundle.manifest.platform || (bundle.kind.includes('macOS') ? 'macOS' : 'Not declared')]];
    for (const [index, [label, value]] of stats.entries()) {
      const layer = containers[index];
      const scope = {'Total': 'total', 'Unpacked': 'total', 'Bundled files': 'source', 'Expanded archive': 'expanded'}[label];
      const clickable = !!layer || (!bundle.generic && !!scope);
      const stat = element(clickable ? 'button' : 'div', undefined, 'stat');
      if (layer) {
        // Each wrapper remains inspectable, including files outside the app.
        stat.title = 'Inspect container'; stat.setAttribute('aria-label', `${label}: ${value}. Inspect container`);
        stat.onclick = () => { setLaunchable(false); visit(layer.model); };
      } else if (clickable) { stat.title = 'Show size breakdown'; stat.setAttribute('aria-label', `${label}: ${value}. Show size breakdown`); stat.onclick = () => showSizeBreakdown(scope); }
      stat.append(element('strong', String(value)), document.createTextNode(label)); $('stats').append(stat);
    }
    for (const [part, size] of [['runtime', bundle.runtimeSize], ['source', bundle.sourceSize], ['meta', bundle.metadataSize + bundle.directoryHeaderSize + bundle.footerSize + (bundle.launcherSize || 0) + (bundle.resourceSize || 0)]]) $('bar-' + part).style.flexGrow = String(size);
    for (const part of ['runtime', 'source', 'meta']) {
      const bar = $('bar-' + part);
      const clickable = !bundle.generic && part === 'source';
      bar.tabIndex = clickable ? 0 : -1;
      if (clickable) bar.setAttribute('role', 'button');
      else bar.removeAttribute('role');
      bar.title = clickable ? 'Inspect source bundle sizes' : '';
      bar.setAttribute('aria-label', bar.title);
      bar.onclick = clickable ? () => showSizeBreakdown() : null;
      bar.onkeydown = clickable ? event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); bar.click(); } } : null;
    }
    $('checks').replaceChildren(...bundle.checks.map(check => element('div', (check.valid ? '✓ ' : '⚠ ') + check.name, 'check' + (check.valid ? '' : ' bad'))));
    const fields = [
      ['Container', bundle.kind], ...inspectorVersions(bundle),
      ['Format / ABI', `${bundle.manifest.format || 'Loose modules'} / ${bundle.manifest.abi || 'Not declared'}`],
      ['Entry', bundle.entry], ['Total bytes', bundle.totalSize.toLocaleString()],
      ['Engine bytes', bundle.runtimeSize.toLocaleString()], ['Bundled file bytes', bundle.sourceSize.toLocaleString()]
    ];
    if (bundle.expandedSize) {
      fields.push(['Archive bytes expanded', bundle.expandedSize.toLocaleString()],
        ['Record headers and metadata bytes expanded', bundle.metadataExpandedSize.toLocaleString()],
        ['Compression', 'One zlib stream for all file records']);
    } else {
      fields.push(['Directory bytes stored', bundle.metadataSize.toLocaleString()],
        ['Directory bytes expanded', (bundle.metadataExpandedSize ?? bundle.metadataSize).toLocaleString()],
        ['Directory marker bytes', bundle.directoryHeaderSize]);
    }
    fields.push(['Footer bytes', bundle.footerSize], ['Trailing signature envelope bytes', bundle.envelopeSize],
      ['File SHA-256', bundle.hash || 'Not a single file'], ...(bundle.runtimeHash ? [['Engine SHA-256', bundle.runtimeHash]] : []),
      ['Source SHA-256', bundle.sourceHash]);
    $('metadata').replaceChildren();
    if (bundle.launcherSize) {
      fields.push(['Launcher bytes', bundle.launcherSize]);
      fields.find(field => field[0] === 'Engine SHA-256')[0] = 'Launcher SHA-256';
    }
    if (bundle.generic) fields.splice(0, fields.length, ['Type', bundle.kind], ['Total bytes', bundle.totalSize.toLocaleString()], ['File SHA-256', bundle.hash]);
    if (bundle.android) fields.push(...Object.entries(bundle.android));
    if (containers.length) {
      fields.find(field => field[0] === 'File SHA-256')[0] = 'Payload SHA-256';
      for (const layer of containers) fields.push([`${layer.type} bytes`, layer.size.toLocaleString()],
        [`${layer.type} SHA-256`, layer.model.hash]);
    }
    for (const [key, value] of fields) $('metadata').append(element('dt', key), element('dd', String(value)));
    $('aliases').replaceChildren();
    for (const [alias, target] of Object.entries(bundle.manifest.imports || {})) {
      const targets = typeof target === 'string' ? [['', target]] : Object.entries(target);
      for (const [platform, path] of targets) {
        const button = element('button', `${alias}${platform ? ` (${platform})` : ''} → ${path}`);
        button.onclick = () => select(bundle.files.find(file => file.name === path)); $('aliases').append(button);
      }
    }
    if (!$('aliases').childElementCount) $('aliases').append(element('p', 'No import aliases', 'hint'));
    const tbody = $('directory-table').querySelector('tbody'); tbody.replaceChildren();
    for (const file of bundle.files) {
      const row = element('tr'), cell = element('td'), button = element('button', file.name);
      button.onclick = () => select(file); cell.append(button);
      row.append(cell, element('td', file.size.toLocaleString()), element('td', file.compression === 'archive' ? 'Shared archive' : (file.storedSize ?? file.size).toLocaleString()), element('td', file.offset.toLocaleString())); tbody.append(row);
    }
    $('raw-manifest').textContent = JSON.stringify(bundle.manifest, null, 2);
    const inventory = $('bundle-inventory');
    inventory.hidden = !bundle.inventory;
    const inventoryRows = inventory.querySelector('tbody');
    inventoryRows.replaceChildren();
    for (const file of bundle.inventory || []) {
      const row = element('tr');
      row.append(element('td', file.name), element('td', file.size.toLocaleString()),
        element('td', file.symlink ? 'Symbolic link' : 'File'));
      inventoryRows.append(row);
    }
    select(bundle.files.find(file => file.name === preferences.selected) || bundle.files.find(file => file.name === bundle.entry) || bundle.files[0]);
    renderTree();
    if (!valid) { details(true); notice('One or more hashes differ from the embedded directory. The source is still shown for inspection. Signing can also change executable bytes; publisher signatures are not verified here.', true); }
  }
  async function inspect(operation) {
    const ticket = ++generation;
    $('status').textContent = 'Reading and verifying…';
    try { const value = await operation(); if (ticket === generation) visit(value); }
    catch (error) { if (ticket === generation) { notice(String(error.message || error), true); $('status').textContent = 'Could not open file'; } }
  }
  async function openFiles(files, folder = false) {
    if (!files.length) return;
    setLaunchable(false);
    if (folder) return inspect(() => reader.inspectFolder(files[0].webkitRelativePath.split('/')[0], [...files].map(file => ({name: file.webkitRelativePath, size: file.size, arrayBuffer: () => file.arrayBuffer()}))));
    const file = files[0];
    return inspect(() => inspector.openSource(file.name, file.size,
      (offset, length) => file.slice(offset, offset + length).arrayBuffer()));
  }
  window.inspectorReceive = message => {
    if (message.image) {
      const reply = message.image, pending = pendingImages.get(reply.id);
      if (!pending) return;
      pendingImages.delete(reply.id); clearTimeout(pending.timer);
      if (reply.error) pending.reject(Error(reply.error));
      else pending.resolve(reply);
      return;
    }
    if (message.range) {
      const reply = message.range, pending = pendingRanges.get(reply.id);
      if (!pending) return;
      pendingRanges.delete(reply.id); clearTimeout(pending.timer);
      if (reply.error) pending.reject(Error(reply.error));
      else pending.resolve(decode(reply.bytes));
      return;
    }
    if (message.integrations) for (const name of ['openWith', 'context'])
      $('integration-' + name).setAttribute('aria-checked', String(!!message.integrations[name]));
    if (message.error) notice(message.error, true);
    if (message.notice) notice(message.notice);
    if (typeof message.launchable === 'boolean') setLaunchable(message.launchable);
    if (message.settings) {
      settings = message.settings;
      $('top').setAttribute('aria-checked', String(Boolean(settings.top)));
      $('startup').setAttribute('aria-checked', String(Boolean(settings.startup)));
    }
    if (message.selection) {
      const selection = message.selection;
      inspect(async () => {
        if (selection.source !== undefined) return inspector.openSource(selection.name, selection.size,
          (offset, length) => readNativeRange(selection.source, offset, length));
        if (selection.bytes !== undefined) return inspector.open(selection.name, decode(selection.bytes));
        const files = selection.files.map(file => { const bytes = decode(file.bytes); return {name: file.name, size:file.size ?? bytes.length, symlink:!!file.symlink, arrayBuffer: async () => bytes.buffer}; });
        return reader.inspectFolder(selection.name, files);
      });
    }
  };
  $('back').onclick = () => navigate(history, forward);
  $('forward').onclick = () => navigate(forward, history);
  $('open').onclick = $('empty-open').onclick = () => native('open');
  $('launch').onclick = () => { if (launchable) native('launch'); };
  $('empty-folder').onclick = () => native('open-folder');
  $('file-input').onchange = event => { openFiles(event.target.files); event.target.value = ''; };
  $('folder-input').onchange = event => { openFiles(event.target.files, true); event.target.value = ''; };
  $('details').onclick = () => details($('drawer').hidden);
  $('close-details').onclick = () => details(false);
  $('dismiss-notice').onclick = () => { $('notice').hidden = true; };
  $('menu-toggle').onclick = () => { $('menu').hidden = !$('menu').hidden; $('menu-toggle').setAttribute('aria-expanded', String(!$('menu').hidden)); };
  document.querySelectorAll('[data-action]').forEach(button => { button.onclick = () => native(button.dataset.action); });
  document.addEventListener('click', event => { if (!event.target.closest('#menu, #menu-toggle')) { $('menu').hidden = true; $('menu-toggle').setAttribute('aria-expanded', 'false'); } });
  function setDirectoryView(value) {
    preferences.directoryView = value;
    $('directory-tree').setAttribute('aria-pressed', String(value !== 'size'));
    $('directory-size').setAttribute('aria-pressed', String(value === 'size'));
    if (bundle) renderTree();
  }
  $('directory-tree').onclick = () => { setDirectoryView('tree'); savePreferences(); };
  $('directory-size').onclick = () => { setDirectoryView('size'); savePreferences(); };
  setDirectoryView(preferences.directoryView);
  filter.oninput = () => {
    fileCategory = '';
    for (const option of categoryMenu.children) option.setAttribute('aria-selected', String(!option.dataset.category));
    showCategories(false);
    renderTree();
  };
  categoryToggle.onclick = () => {
    const open = categoryMenu.hidden;
    filter.focus();
    showCategories(open);
  };
  filter.onkeydown = event => {
    if (categoryToggle.hidden) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (categoryMenu.hidden) {
        showCategories(true);
        if (event.key === 'ArrowUp') highlightCategory(categoryMenu.children.length - 1);
      } else {
        const count = categoryMenu.children.length;
        const step = event.key === 'ArrowDown' ? 1 : -1;
        highlightCategory((activeCategory + step + count) % count);
      }
    } else if (!categoryMenu.hidden && event.key === 'Enter') {
      event.preventDefault();
      applyCategory(categoryMenu.children[activeCategory].dataset.category);
      filter.select();
    } else if (!categoryMenu.hidden && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      showCategories(false);
    } else if (event.key === 'Tab') showCategories(false);
  };
  document.addEventListener('inspector-markdown-link', event => {
    const {href, source} = event.detail;
    if (/^https?:\/\//i.test(href)) { native('open-url:' + href); return; }
    const path = [];
    let target;
    try { target = decodeURIComponent(href.split(/[?#]/)[0]); }
    catch (_) { notice('Invalid Markdown link.', true); return; }
    for (const part of (source.replace(/[^/]*$/, '') + target).split('/')) {
      if (part === '..') { if (!path.length) { notice('Link leaves the inspected file tree.', true); return; } path.pop(); }
      else if (part && part !== '.') path.push(part);
    }
    const file = bundle?.files.find(file => file.name === path.join('/'));
    if (file) select(file);
    else notice('Linked file is not in this inspected file tree: ' + target);
  });
  $('find').oninput = renderCode;
  $('image-mode').onclick = () => { preview = !preview; showPreview(); };
  $('wrap').onclick = () => { const option = prettyFormat() ? 'pretty' : 'wrap'; preferences[option] = !preferences[option]; savePreferences(); renderCode(); };
  $('copy').onclick = () => { if (selected) copyText(displayedText(), 'Source'); };
  $('copy-path').onclick = () => { if (selected) copyText(selected.name, 'File path'); };
  $('code').addEventListener('contextmenu', event => {
    const reference = pathAtOffset(sourceOffsetAtPoint(event));
    if (!reference) { closeSourceMenu(); return; }
    event.preventDefault();
    const menu = $('source-context-menu'), action = $('open-source-reference');
    action.textContent = `Open ${reference.path}`;
    action.onclick = () => { closeSourceMenu(); select(reference.file); };
    menu.hidden = false;
    const bounds = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(event.clientX, innerWidth - bounds.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(event.clientY, innerHeight - bounds.height - 8))}px`;
  });
  document.addEventListener('pointerdown', event => {
    if (!event.target.closest('#source-context-menu')) closeSourceMenu();
    if (!categoryMenu.hidden && !event.target.closest('#file-filter')) showCategories(false);
  });
  document.addEventListener('scroll', closeSourceMenu, true);
  document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'o') { event.preventDefault(); native('open'); }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f' && bundle) { event.preventDefault(); $('find').focus(); $('find').select(); }
    if (event.key === 'Escape') { $('menu').hidden = true; closeSourceMenu(); }
  });
  document.addEventListener('dragover', event => { event.preventDefault(); document.body.classList.add('dragging'); });
  document.addEventListener('dragleave', event => { if (!event.relatedTarget) document.body.classList.remove('dragging'); });
  document.addEventListener('drop', event => { event.preventDefault(); document.body.classList.remove('dragging'); openFiles(event.dataTransfer.files); });
  native('ready');
}
