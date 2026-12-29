// STL contains triangles, not units or a guarantee of a closed printable solid.
class StlViewer extends FileViewer {
  id = 'STL model';
  priority = 85;
  detect(file, h) {
    if (file.bytes.length >= 84 && 84 + h.view(file).getUint32(80, true) * 50 === file.size) return true;
    const prefix = h.ascii(file.bytes, 0, 512);
    return /^\s*solid(?:\s|$)/i.test(prefix) && /\b(?:facet|endsolid)\b/i.test(prefix);
  }
  detectByName(file, h) { return h.extension(file) === 'stl'; }
  inspect(file, h) {
    const view = h.view(file), binary = file.size >= 84 && 84 + view.getUint32(80, true) * 50 === file.size;
    const text = binary ? null : h.text(file);
    let count = binary ? view.getUint32(80, true) : 0;
    if (!binary) for (const facet of text.matchAll(/\bfacet\s+normal\b/gi)) count++;
    if (count > 2500000) throw Error('STL exceeds the 2.5-million-triangle inspection limit');
    const minimum = [Infinity, Infinity, Infinity], maximum = [-Infinity, -Infinity, -Infinity];
    const triangles = [], step = Math.max(1, Math.ceil(count / 12000));
    let seen = 0, area = 0, degenerate = 0;
    function triangle(values) {
      if (values.length !== 9 || !values.every(Number.isFinite)) throw Error('Invalid STL vertex');
      for (let i = 0; i < 9; i++) {
        minimum[i % 3] = Math.min(minimum[i % 3], values[i]);
        maximum[i % 3] = Math.max(maximum[i % 3], values[i]);
      }
      const u = values.slice(3, 6).map((v, i) => v - values[i]);
      const v = values.slice(6, 9).map((v, i) => v - values[i]);
      const cross = [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]];
      const size = Math.hypot(...cross) / 2;
      if (!Number.isFinite(size)) throw Error('STL coordinates exceed the measurement range');
      area += size;
      if (!size) degenerate++;
      if (seen++ % step === 0) triangles.push(values);
    }
    if (binary) {
      for (let at = 84; at < file.size; at += 50)
        triangle(Array.from({length: 9}, (_, i) => view.getFloat32(at + 12 + i * 4, true)));
    } else {
      // Validate facet structure, including missing/extra vertices and truncated files.
      let state = 'outside', values = [], solids = 0;
      const number = '[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?';
      const vertex = new RegExp('^vertex\\s+(' + number + ')\\s+(' + number + ')\\s+(' + number + ')$', 'i');
      const normal = new RegExp('^facet\\s+normal\\s+' + number + '\\s+' + number + '\\s+' + number + '$', 'i');
      for (const match of text.matchAll(/[^\r\n]+/g)) {
        const line = match[0].trim();
        if (!line) continue;
        if (state === 'outside' && /^solid(?:\s|$)/i.test(line)) { state = 'solid'; solids++; }
        else if (state === 'solid' && normal.test(line)) { state = 'loop'; values = []; }
        else if (state === 'loop' && /^outer\s+loop$/i.test(line)) state = 'vertices';
        else if (state === 'vertices' && vertex.test(line)) {
          values.push(...line.match(vertex).slice(1).map(Number));
          if (values.length > 9) throw Error('STL facet has more than three vertices');
        } else if (state === 'vertices' && /^endloop$/i.test(line)) { triangle(values); state = 'facet'; }
        else if (state === 'facet' && /^endfacet$/i.test(line)) state = 'solid';
        else if (state === 'solid' && /^endsolid(?:\s|$)/i.test(line)) state = 'outside';
        else throw Error('Invalid ASCII STL facet structure');
      }
      if (!solids || state !== 'outside' || seen !== count) throw Error('Incomplete ASCII STL');
    }
    const facts = {Encoding: binary ? 'Binary, little-endian' : 'ASCII', Triangles: seen,
      Units: 'Unspecified by STL; measurements are in model units',
      'Degenerate triangles': degenerate, 'Surface area': area.toLocaleString(undefined, {maximumFractionDigits: 4}) + ' units²',
      Validation: 'Finite coordinates and facet structure checked; manifoldness and watertightness not checked'};
    if (seen) {
      facts['Size (X × Y × Z)'] = maximum.map((v, i) => +(v - minimum[i]).toFixed(4)).join(' × ');
      facts.Minimum = minimum.map(v => +v.toFixed(4)).join(', ');
      facts.Maximum = maximum.map(v => +v.toFixed(4)).join(', ');
      facts.Preview = step > 1 ? `${triangles.length.toLocaleString()} sampled triangles; measurements use every triangle` : 'All triangles';
    }
    return {type: this.id, extensions: ['stl'], facts, triangles, minimum, maximum};
  }
  render(file, info, container, h) {
    if (!info.triangles.length) return;
    const section = h.node('section'), canvas = h.node('canvas'), controls = h.node('div');
    section.className = 'model-preview'; canvas.width = 800; canvas.height = 480;
    canvas.tabIndex = 0; canvas.setAttribute('aria-label', 'STL model. Drag or use arrow keys to rotate; scroll or use plus and minus to zoom.');
    const reset = h.node('button', 'Reset view'), wire = h.node('button', 'Wireframe');
    wire.setAttribute('aria-pressed', 'false');
    controls.append(reset, wire, h.node('span', 'Drag to rotate · scroll to zoom'));
    section.append(canvas, controls); container.prepend(section);
    const context = canvas.getContext('2d');
    const center = info.minimum.map((v, i) => (v + info.maximum[i]) / 2);
    const span = Math.max(...info.maximum.map((v, i) => v - info.minimum[i])) || 1;
    let yaw = -0.55, pitch = 0.65, zoom = 1, outline = false, drag = null;
    function draw() {
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      function project(v, at) {
        const x = (v[at] - center[0]) / span, y = (v[at+1] - center[1]) / span, z = (v[at+2] - center[2]) / span;
        const u = x*cy - y*sy, depth = x*sy + y*cy;
        return [400 + u*300*zoom, 240 + (depth*sp-z*cp)*300*zoom, depth*cp+z*sp];
      }
      const faces = info.triangles.map(v => [project(v, 0), project(v, 3), project(v, 6)]);
      faces.sort((a,b) => b.reduce((s,v) => s+v[2],0) - a.reduce((s,v) => s+v[2],0));
      context.fillStyle = '#101922'; context.fillRect(0, 0, 800, 480);
      for (const points of faces) {
        const [a,b,c] = points;
        const ux=b[0]-a[0], uy=b[1]-a[1], uz=(b[2]-a[2])*300*zoom;
        const vx=c[0]-a[0], vy=c[1]-a[1], vz=(c[2]-a[2])*300*zoom;
        const normal=[uy*vz-uz*vy, uz*vx-ux*vz, ux*vy-uy*vx];
        const light = Math.abs((normal[0]*0.25-normal[1]*0.4+normal[2]*0.85)/(Math.hypot(...normal)||1));
        context.beginPath(); context.moveTo(a[0],a[1]); context.lineTo(b[0],b[1]); context.lineTo(c[0],c[1]); context.closePath();
        context.fillStyle = `hsl(184 52% ${32+light*40}%)`; context.fill();
        if (outline) { context.strokeStyle = '#0b303b'; context.lineWidth = 0.5; context.stroke(); }
      }
    }
    canvas.onpointerdown = event => { if (event.button === 0) { drag = [event.clientX,event.clientY]; canvas.setPointerCapture(event.pointerId); canvas.focus(); } };
    canvas.onpointermove = event => {
      if (!drag) return;
      yaw += (event.clientX-drag[0])*0.01; pitch += (event.clientY-drag[1])*0.01;
      drag=[event.clientX,event.clientY]; draw();
    };
    canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = () => { drag = null; };
    canvas.onwheel = event => { event.preventDefault(); zoom = Math.min(8, Math.max(0.2, zoom*Math.exp(-event.deltaY*0.001))); draw(); };
    canvas.onkeydown = event => {
      if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','=','-'].includes(event.key)) return;
      event.preventDefault();
      if (event.key === 'ArrowLeft') yaw -= 0.1;
      else if (event.key === 'ArrowRight') yaw += 0.1;
      else if (event.key === 'ArrowUp') pitch -= 0.1;
      else if (event.key === 'ArrowDown') pitch += 0.1;
      else zoom = Math.min(8, Math.max(0.2, zoom*(event.key === '-' ? 0.9 : 1.1)));
      draw();
    };
    reset.onclick = () => { yaw=-0.55; pitch=0.65; zoom=1; draw(); };
    wire.onclick = () => { outline=!outline; wire.setAttribute('aria-pressed', String(outline)); draw(); };
    draw();
  }
}
registerInspectorViewer(new StlViewer());
