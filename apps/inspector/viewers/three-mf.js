class ThreeMfViewer extends ArchivesViewer {
  id = '3MF';
  priority = 112;
  detect(file, h) {
    if (h.ascii(file.bytes,0,4) === 'PK\x03\x04') {
      try {
        const info = new ZipViewer().inspect(file,h);
        return this.isPackage(info);
      } catch (_) { return false; }
    }
    const prefix = h.ascii(file.bytes,0,4096);
    return /<model\b/.test(prefix) && /schemas\.microsoft\.com\/3dmanufacturing\/core\//.test(prefix);
  }
  isPackage(info) {
    return info.entries.some(entry => entry.name === '[Content_Types].xml') &&
      info.entries.some(entry => /^3D\/.*\.model$/i.test(entry.name));
  }
  inspect(file, h) {
    if (h.ascii(file.bytes,0,2) === 'PK') return this.packageInfo(new ZipViewer().inspect(file,h));
    const text = h.text(file);
    const facts = this.modelFacts(text);
    return {type:'3MF model XML', extensions:['model','xml'], facts, text};
  }
  async inspectSource(source, h) { return this.packageInfo(await new ZipViewer().inspectSource(source,h)); }
  packageInfo(info) {
    return {...info, type:'3MF package', extensions:['3mf'], facts:{...info.facts,
      'Model parts':info.entries.filter(entry => /\.model$/i.test(entry.name)).length,
      Toolpaths:info.entries.filter(entry => /\.(?:gcode|gco)$/i.test(entry.name)).length,
      Images:info.entries.filter(entry => /\.(?:png|jpe?g)$/i.test(entry.name)).length,
      Inspection:'Package contents and embedded previews; model parts are inspected separately. Assembly transforms and materials are not rendered.'}};
  }
  modelFacts(text) {
    // Read a bounded descriptive subset. The browser additionally checks XML
    // well-formedness; no XML nodes are attached to the page or fetched.
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error('3MF declarations/entities are not supported');
    const clean = text.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g,'');
    const unescape = value => value.replace(/&(?:amp|lt|gt|quot|apos);/g, entity =>
      ({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'"})[entity]);
    const attribute = (tag,name) => unescape(tag.match(new RegExp('\\b'+name+'\\s*=\\s*["\x27]([^"\x27]*)["\x27]'))?.[1] || '');
    const model = clean.match(/<model\b[^>]*>/)?.[0];
    if (!model) throw Error('Missing 3MF model element');
    const facts = {Units:attribute(model,'unit') || 'millimeter',
      Objects:(clean.match(/<object\b/g)||[]).length,
      Vertices:(clean.match(/<vertex\b/g)||[]).length,
      Triangles:(clean.match(/<triangle\b/g)||[]).length,
      Components:(clean.match(/<component\b/g)||[]).length,
      'Build items':(clean.match(/<item\b/g)||[]).length};
    for (const m of clean.matchAll(/<metadata\b([^>]*)>([^<]*)<\/metadata>/g)) {
      const name = attribute(m[1],'name');
      if (name && m[2].trim() && Object.keys(facts).length < 100) facts['Metadata · '+name] = unescape(m[2]).slice(0,2048);
    }
    if (typeof DOMParser !== 'undefined') {
      const xml = new DOMParser().parseFromString(text,'application/xml');
      if (xml.getElementsByTagName('parsererror').length) throw Error('Malformed 3MF XML');
      facts.XML = 'Well-formed';
    } else facts.XML = 'Descriptive scan; XML validation requires the web engine';
    return facts;
  }
  async render(file, info, container, h) {
    if (!info.entries) { container.append(h.node('pre',info.text.slice(0,524288))); return; }
    const urls = [];
    const preview = h.node('section'); container.prepend(preview);
    const model = info.entries.find(entry => entry.name.toLowerCase() === '3d/3dmodel.model');
    if (model && model.size <= 4*1048576) {
      try { h.facts(preview,this.modelFacts(new TextDecoder('utf-8',{fatal:true}).decode(await model.open()))); }
      catch (error) { preview.append(h.node('p','Model metadata: '+error.message)); }
    }
    const image = info.entries.find(entry => /(?:^|\/)(?:thumbnail|plate_1)\.png$/i.test(entry.name));
    if (image && image.size <= 4*1048576) {
      try {
        const bytes = await image.open(), picture = h.node('img');
        const url = URL.createObjectURL(new Blob([bytes],{type:'image/png'})); urls.push(url);
        picture.src = url; picture.alt = 'Embedded slicer preview'; picture.className = 'project-thumbnail';
        preview.prepend(picture);
      } catch (error) { preview.append(h.node('p','Thumbnail: '+error.message)); }
    }
    super.render(file,info,container,h);
    return () => urls.forEach(url => URL.revokeObjectURL(url));
  }
}
registerInspectorViewer(new ThreeMfViewer());
