// FlashPrint containers are only partially documented. Expose validated embedded
// images and the GX toolpath; do not guess at the proprietary FPP model records.
class PrintingProjectsViewer extends ArchivesViewer {
  id = '3D printing project';
  priority = 115;
  detect(file, h) {
    const prefix = h.ascii(file.bytes, 0, 80);
    return prefix.startsWith('xgcode 1.0') || prefix.startsWith('#FlashPrint') ||
      new TextDecoder('utf-16le').decode(file.bytes.subarray(4,32)) === 'SketchUp Model';
  }
  inspect(file, h) {
    const bytes = file.bytes, view = h.view(file), prefix = h.ascii(bytes,0,64), entries = [];
    function child(name, at, length) {
      if (!Number.isSafeInteger(at) || !Number.isSafeInteger(length) || at < 0 || length < 1 || at+length > bytes.length)
        throw Error('Embedded project file is out of bounds');
      entries.push({name, size: length, open: async () => {
        if (length > h.limit) throw Error('Embedded file exceeds the 32 MiB preview limit');
        return bytes.subarray(at,at+length);
      }});
    }
    function bitmap(at) {
      if (at+54 > bytes.length || h.ascii(bytes,at,2) !== 'BM') throw Error('Missing project thumbnail bitmap');
      const length = view.getUint32(at+2,true), pixels = view.getUint32(at+10,true);
      if (length < 54 || pixels < 54 || pixels > length) throw Error('Invalid project thumbnail bitmap');
      child('thumbnail.bmp',at,length);
    }
    if (prefix.startsWith('xgcode 1.0')) {
      if (bytes.length < 58) throw Error('Truncated GX header');
      const thumbnail = view.getUint32(16,true), second = view.getUint32(20,true), code = view.getUint32(24,true);
      if (thumbnail < 58 || second <= thumbnail || code < second || code >= bytes.length) throw Error('Invalid GX embedded offsets');
      bitmap(thumbnail);
      if (thumbnail+entries[0].size > second) throw Error('GX bitmap overlaps next section');
      if (code > second) {
        if (h.ascii(bytes,second,8) === '\x89PNG\r\n\x1a\n') child('thumbnail.png',second,code-second);
        else child('preview-data.bin',second,code-second);
      }
      child('toolpath.gcode',code,bytes.length-code);
      return {type:'FlashForge GX toolpath', extensions:['gx'], entries, facts:{
        'Header version': 'xgcode 1.0', 'G-code offset':code, 'G-code bytes':bytes.length-code,
        Support:'Embedded thumbnails and G-code. Open the toolpath below for layers and paths; no printer commands are executed.'}};
    }
    if (prefix.startsWith('#FlashPrint')) {
      // Observed FlashPrint45 files reserve 64 bytes for text, followed by the
      // 64-bit bitmap length and a self-sized BMP at byte 72.
      if (bytes.length < 126) throw Error('Truncated FlashPrint project');
      bitmap(72);
      const declared = Number(view.getBigUint64(64,true));
      if (declared !== entries[0].size) throw Error('Unsupported FlashPrint thumbnail layout');
      return {type:'FlashPrint project', extensions:['fpp'], entries, facts:{
        Header:prefix.split('\0')[0], 'Thumbnail bytes':declared, 'Remaining project bytes':bytes.length-72-declared,
        Support:'Embedded thumbnail only. Proprietary object geometry, transforms and settings are not decoded.'}};
    }
    const version = new TextDecoder('utf-16le').decode(bytes.subarray(36,100)).match(/\{([^}]+)\}/)?.[1];
    return {type:'SketchUp model', extensions:['skp'], facts:{...(version ? {Version:version} : {}),
      Support:'Recognized binary model; proprietary geometry is not decoded. Raw bytes remain available.'}};
  }
  async render(file, info, container, h) {
    const image = info.entries?.find(entry => entry.name === 'thumbnail.png') || info.entries?.find(entry => entry.name === 'thumbnail.bmp');
    let url;
    if (image && image.size <= 4*1048576) {
      try {
        const bytes = await image.open(), picture = h.node('img');
        url = URL.createObjectURL(new Blob([bytes], {type:image.name.endsWith('.png') ? 'image/png' : 'image/bmp'}));
        picture.src = url; picture.alt = 'Embedded project preview'; picture.className = 'project-thumbnail';
        container.prepend(picture);
      } catch (error) { container.append(h.node('p', 'Thumbnail: '+error.message)); }
    }
    super.render(file,info,container,h);
    return () => { if (url) URL.revokeObjectURL(url); };
  }
}
registerInspectorViewer(new PrintingProjectsViewer());
