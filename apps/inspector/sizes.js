// Keep a category recognizable when its rank changes between breakdowns.
// Vary lightness as well as hue so small neighboring wedges stay distinct.
const inspectorSizeColors = {
  'Engine': '#3967ab',
  'Packaging and other resources': '#ff9e42',
  'Shared framework': '#00896b',
  'App code and resources': '#a655b6',
  'Archive metadata': '#acc74c',
  'Bootstrap source': '#87552f',
  'App assets': '#f78ea8',
  'Shared adapter': '#647487',
  'Linux GTK adapter/support': '#d74f39',
  'Linux adapter/support': '#59c7db',
  'Linux Qt adapter/support': '#d9b232',
  'Linux X11 adapter/support': '#40582b',
  'Linux Wayland adapter/support': '#b1a5ed',
  'macOS adapter/support': '#9a2756',
  'Windows adapter/support': '#346570',
  'Android adapter/support': '#79ae77',
  'iOS adapter/support': '#c49480',
};

const inspectorAdapterCategories = {
  x11:'Linux X11', wayland:'Linux Wayland', gtk:'Linux GTK', qt:'Linux Qt', linux:'Linux',
  mac:'macOS', macos:'macOS', cocoa:'macOS', win32:'Windows', webview2:'Windows',
  win:'Windows', windows:'Windows', android:'Android', ios:'iOS',
};

function inspectorFileCategory(file) {
  if (file.runtime) return 'Engine';
  const name = file.name;
  if (name === '@nicotine/bundle.json') return 'Archive metadata';
  if (/(?:^|\/)bootstrap\.[^/]+$/.test(name)) return 'Bootstrap source';
  const adapter = name.match(/(?:^|[\/._-])(linux|gtk|qt|x11|wayland|macos|mac|cocoa|windows|win|win32|webview2|android|ios)(?=[\/._-]|$)/i)?.[1]?.toLowerCase();
  if (adapter) return inspectorAdapterCategories[adapter] + ' adapter/support';
  if (name.startsWith('js/')) return 'Shared framework';
  if (/\/adapter\//.test(name)) return 'Shared adapter';
  if (/\.(?:png|jpg|jpeg|gif|ico|icns|svg|woff2?|ttf|mp3|wav)$/i.test(name)) return 'App assets';
  return 'App code and resources';
}

// Bundled files and Total use stored bytes. Expanded archive uses decoded bytes.
function inspectorSizeParts(bundle, scope = 'source') {
  const groups = new Map(), seen = new Set();
  const expanded = scope === 'expanded';
  for (const file of bundle.files) {
    if (file.runtime) continue;
    // Shared payload ranges can have multiple names; count physical bytes once.
    const identity = file.offset === undefined ? file.name : `${file.offset}:${file.size}`;
    if (seen.has(identity)) continue;
    seen.add(identity);
    const group = inspectorFileCategory(file);
    const size = expanded ? file.size : file.storedSize ?? file.size;
    groups.set(group, (groups.get(group) || 0) + size);
  }
  let basis = expanded ? 'Expanded archive bytes, including record headers' : 'Stored bytes';
  if (bundle.expandedSize) {
    const fileBytes = [...groups.values()].reduce((sum, size) => sum + size, 0);
    const headers = bundle.expandedSize - fileBytes;
    if (headers > 0) groups.set('Archive metadata', (groups.get('Archive metadata') || 0) + headers);
    if (!expanded) {
      // Format 5 stores a single deflate stream. Attribute its exact length by
      // expanded category weight, rounding cumulative boundaries to whole bytes.
      let weight = 0, assigned = 0;
      for (const [name, size] of groups) {
        weight += size;
        const end = Math.round(weight / bundle.expandedSize * bundle.sourceSize);
        groups.set(name, end - assigned);
        assigned = end;
      }
      basis = 'Stored bytes · category sizes estimated';
    }
  }
  const parts = [...groups].filter(([, size]) => size > 0).sort((a, b) => b[1] - a[1]);
  if (scope === 'total') {
    const leading = [];
    if (bundle.runtimeSize) leading.push(['Engine', bundle.runtimeSize]);
    const other = bundle.totalSize - bundle.runtimeSize - bundle.sourceSize;
    if (other > 0) leading.push(['Packaging and other resources', other]);
    return {basis, parts: leading.concat(parts)};
  }
  return {basis, parts};
}
