function inspectorVersions(bundle) {
  const manifest = bundle.manifest || {};
  const entry = manifest.entry || bundle.entry || '';
  const app = manifest.components?.[entry.replace(/[^/]+$/, 'resource.json')];
  const label = value => value ? 'v' + String(value).replace(/^v/, '') : 'Not recorded';
  return [['Nicotine version', manifest.kind === 'source' && !/macOS/.test(bundle.kind || '') ? 'No runtime' : label(manifest.runtime_version)],
    ['App version', label(app?.version || manifest.version)]];
}

function inspectorVersionText(bundle) {
  return inspectorVersions(bundle).map(([name, value]) =>
    value === 'No runtime' ? value : name.replace(' version', '') + ' ' + value).join(' · ');
}

function inspectorPaneResize(sidebar, divider, workspace, savedWidth, saveWidth) {
  let desiredWidth = null;
  let drag = null;

  function limits() {
    const maximum = Math.max(140, Math.min(workspace.clientWidth * 0.65, workspace.clientWidth - 180));
    return {minimum: 140, maximum: Math.floor(maximum)};
  }

  function apply(width) {
    const {minimum, maximum} = limits();
    const clamped = Math.round(Math.max(minimum, Math.min(maximum, width)));
    sidebar.style.width = `${clamped}px`;
    divider.setAttribute('aria-valuemin', String(minimum));
    divider.setAttribute('aria-valuemax', String(maximum));
    divider.setAttribute('aria-valuenow', String(clamped));
    return clamped;
  }

  function restore() {
    if (sidebar.hidden) return;
    const saved = savedWidth();
    if (typeof saved === 'number' && Number.isFinite(saved) && saved > 0) desiredWidth = saved;
    if (desiredWidth === null) desiredWidth = sidebar.getBoundingClientRect().width;
    apply(desiredWidth);
  }

  divider.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    event.preventDefault();
    divider.focus({preventScroll: true});
    divider.setPointerCapture(event.pointerId);
    drag = {pointer: event.pointerId, x: event.clientX, width: sidebar.getBoundingClientRect().width};
    document.body.classList.add('resizing-pane');
  });
  divider.addEventListener('pointermove', event => {
    if (!drag || drag.pointer !== event.pointerId) return;
    desiredWidth = apply(drag.width + event.clientX - drag.x);
  });
  function finish(event) {
    if (!drag || drag.pointer !== event.pointerId) return;
    drag = null;
    document.body.classList.remove('resizing-pane');
    desiredWidth = sidebar.getBoundingClientRect().width;
    saveWidth(desiredWidth);
    if (divider.hasPointerCapture(event.pointerId)) divider.releasePointerCapture(event.pointerId);
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) divider.addEventListener(name, finish);
  divider.addEventListener('keydown', event => {
    const {minimum, maximum} = limits();
    const width = sidebar.getBoundingClientRect().width;
    const step = event.shiftKey ? 40 : 10;
    const values = {ArrowLeft: width - step, ArrowRight: width + step, Home: minimum, End: maximum};
    if (!(event.key in values)) return;
    event.preventDefault();
    desiredWidth = apply(values[event.key]);
    saveWidth(desiredWidth);
  });
  new ResizeObserver(() => {
    if (!sidebar.hidden && desiredWidth !== null) apply(desiredWidth);
  }).observe(workspace);
  return restore;
}
