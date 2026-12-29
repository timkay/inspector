class ImagesViewer extends FileViewer {
  id = 'Images';
  priority = 90;
  detect(file, h) {
    const a = h.ascii(file.bytes, 0, 16);
    return (
      /^\x89PNG|^\xff\xd8\xff|^GIF8|^BM|^II\x2a\x00|^MM\x00\x2a/.test(a) ||
      a.startsWith('\x00\x00\x01\x00') ||
      a.slice(8, 12) === 'WEBP' ||
      /^(avif|avis|heic|heix)$/.test(a.slice(8, 12)) ||
      /^(?:\ufeff)?\s*(?:<\?xml[^>]*>\s*)?(?:<!--[^]*?-->\s*)?<svg[\s>]/i.test(new TextDecoder().decode(file.bytes.subarray(0, 4096)))
    );
  }
  inspect(file, h) {
    const a = h.ascii(file.bytes),
      v = h.view(file),
      facts = {};
    let type, mediaType;
    if (a.startsWith('\x89PNG')) {
      type = 'PNG';
      mediaType = 'image/png';
      facts.Width = v.getUint32(16);
      facts.Height = v.getUint32(20);
      facts['Bit depth'] = v.getUint8(24);
      facts['Color type'] = v.getUint8(25);
    } else if (a.startsWith('GIF8')) {
      type = 'GIF';
      mediaType = 'image/gif';
      facts.Width = v.getUint16(6, true);
      facts.Height = v.getUint16(8, true);
    } else if (a.startsWith('\xff\xd8')) {
      type = 'JPEG';
      mediaType = 'image/jpeg';
    } else if (a.startsWith('BM')) {
      type = 'BMP';
      mediaType = 'image/bmp';
      facts.Width = v.getInt32(18, true);
      facts.Height = Math.abs(v.getInt32(22, true));
      facts['Bits per pixel'] = v.getUint16(28, true);
    } else if (a.slice(8, 12) === 'WEBP') {
      type = 'WebP';
      mediaType = 'image/webp';
    } else if (a.startsWith('II') || a.startsWith('MM')) {
      type = 'TIFF';
      mediaType = 'image/tiff';
    } else if (a.startsWith('\x00\x00\x01')) {
      type = 'ICO';
      mediaType = 'image/x-icon';
      facts.Images = v.getUint16(4, true);
    } else if (/<svg[\s>]/i.test(h.ascii(file.bytes, 0, 4096))) {
      type = 'SVG';
      mediaType = 'image/svg+xml';
      facts.Preview = 'Rendered as an image; scripts and external resources are not enabled';
    } else {
      type = a.slice(8, 12).toUpperCase();
      mediaType = type.startsWith('AVI') ? 'image/avif' : 'image/heic';
    }
    Object.assign(facts, inspectImageMetadata(file, type, h));
    const extensions = {PNG:['png','apng'], GIF:['gif'], JPEG:['jpg','jpeg','jpe','jfif'],
      BMP:['bmp','dib'], WebP:['webp'], TIFF:['tif','tiff'], ICO:['ico'], SVG:['svg'],
      AVIF:['avif'], AVIS:['avif','avifs'], HEIC:['heic','heif'], HEIX:['heic','heif']}[type];
    return { type, mediaType, facts, extensions };
  }
}

registerInspectorViewer(new ImagesViewer());

// TIFF directories underpin EXIF in JPEG, TIFF, PNG and WebP. Offsets are
// relative to this byte slice, never to the containing file or the filesystem.
function inspectExif(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const little = bytes[0] === 73 && bytes[1] === 73;
  if (!(little || (bytes[0] === 77 && bytes[1] === 77)) || bytes.length < 8 || view.getUint16(2, little) !== 42)
    throw Error('Invalid TIFF/EXIF header');
  const labels = {
    256:'Image width', 257:'Image height', 258:'Bits per sample', 259:'Compression',
    270:'Description', 271:'Camera make', 272:'Camera model', 274:'Orientation',
    282:'X resolution', 283:'Y resolution', 296:'Resolution unit', 305:'Software',
    306:'Modified time', 315:'Artist', 33432:'Copyright', 33434:'Exposure time',
    33437:'F number', 34850:'Exposure program', 34855:'ISO', 36864:'EXIF version',
    36867:'Captured time', 36868:'Digitized time', 36880:'Time zone',
    36881:'Capture time zone', 36882:'Digitized time zone', 37377:'Shutter speed (APEX)',
    37378:'Aperture (APEX)', 37379:'Brightness (APEX)', 37380:'Exposure bias',
    37381:'Maximum aperture (APEX)', 37382:'Subject distance', 37383:'Metering mode',
    37384:'Light source', 37385:'Flash', 37386:'Focal length', 37510:'User comment',
    37521:'Capture subseconds', 40960:'FlashPix version', 40961:'Color space',
    40962:'Pixel width', 40963:'Pixel height', 41495:'Sensing method',
    41986:'Exposure mode', 41987:'White balance', 41988:'Digital zoom ratio',
    41989:'35mm focal length', 41990:'Scene capture type', 42016:'Image unique ID',
    42032:'Camera owner', 42033:'Body serial number', 42034:'Lens specification',
    42035:'Lens make', 42036:'Lens model', 42037:'Lens serial number',
  };
  const gpsLabels = {0:'Version',1:'Latitude reference',2:'Latitude',3:'Longitude reference',
    4:'Longitude',5:'Altitude reference',6:'Altitude',7:'UTC time',8:'Satellites',
    9:'Status',10:'Measure mode',11:'Precision',12:'Speed reference',13:'Speed',
    16:'Direction reference',17:'Direction',18:'Map datum',29:'UTC date',31:'Position error'};
  const widths = {1:1,2:1,3:2,4:4,5:8,6:1,7:1,8:2,9:4,10:8,11:4,12:8,129:1};
  const facts = {}, gps = {}, seen = new Set();
  let tags = 0;
  function value(type, count, at) {
    if (type === 2 || type === 129)
      return new TextDecoder(type === 129 ? 'utf-8' : 'windows-1252').decode(bytes.subarray(at, at + Math.min(count, 4096))).replace(/\0+$/, '');
    const result = [];
    for (let i = 0; i < Math.min(count, 32); i++) {
      const p = at + i * widths[type];
      if (type === 5 || type === 10) {
        const get = type === 5 ? 'getUint32' : 'getInt32';
        const denominator = view[get](p + 4, little);
        result.push(denominator ? view[get](p, little) / denominator : null);
      } else {
        const get = {1:'getUint8',3:'getUint16',4:'getUint32',6:'getInt8',7:'getUint8',
          8:'getInt16',9:'getInt32',11:'getFloat32',12:'getFloat64'}[type];
        result.push(view[get](p, little));
      }
    }
    return result.length === 1 ? result[0] : result;
  }
  function directory(offset, group, depth = 0) {
    if (!offset) return;
    if (depth > 8 || seen.size >= 16 || seen.has(offset)) throw Error('Cyclic or oversized EXIF directories');
    seen.add(offset);
    if (offset + 2 > bytes.length) throw Error('EXIF directory outside metadata');
    const count = view.getUint16(offset, little);
    if ((tags += count) > 4096 || offset + 2 + count * 12 + 4 > bytes.length) throw Error('Invalid EXIF directory size');
    for (let i = 0; i < count; i++) {
      const p = offset + 2 + i * 12, tag = view.getUint16(p, little), type = view.getUint16(p + 2, little);
      const count = view.getUint32(p + 4, little), width = widths[type];
      if (!width || !count) continue;
      const length = count * width, at = length <= 4 ? p + 8 : view.getUint32(p + 8, little);
      if (at + length > bytes.length) throw Error('EXIF value outside metadata');
      const v = value(type, count, at);
      if ([34665,34853,40965].includes(tag) && type === 4 && count === 1) {
        directory(v, tag === 34853 ? 'GPS' : tag === 40965 ? 'Interop' : 'EXIF', depth + 1);
        continue;
      }
      const label = (group === 'GPS' ? gpsLabels : labels)[tag];
      if (group === 'GPS') gps[tag] = v;
      if (!label) continue;
      let text = Array.isArray(v) ? v.join(', ') : String(v);
      if (group !== 'GPS') {
        if (tag === 274) text = ({1:'Normal',2:'Mirrored horizontally',3:'Rotated 180°',4:'Mirrored vertically',
          5:'Transposed',6:'Rotated 90° clockwise',7:'Transverse',8:'Rotated 90° counterclockwise'})[v] || text;
        if (tag === 33434 && typeof v === 'number') text = v > 0 && v < 1 ? `1/${Math.round(1/v)} s (${v} s)` : `${v} s`;
        if (tag === 33437) text = 'f/' + v;
        if (tag === 37386 || tag === 41989) text += ' mm';
        if (tag === 37385) text += (v & 1) ? ' (fired)' : ' (did not fire)';
        if (tag === 37510 && length >= 8) {
          const encoding = String.fromCharCode(...bytes.subarray(at, at + 8));
          if (encoding.startsWith('ASCII')) text = new TextDecoder().decode(bytes.subarray(at + 8, at + Math.min(length, 4096))).replace(/\0+$/, '');
        }
      }
      facts[group + ' · ' + label] = text;
    }
    directory(view.getUint32(offset + 2 + count * 12, little), 'Thumbnail', depth + 1);
  }
  directory(view.getUint32(4, little), 'EXIF');
  function coordinate(parts, ref, positive, negative, max) {
    if (!Array.isArray(parts) || parts.length !== 3 || !parts.every(Number.isFinite) ||
        ![positive, negative].includes(ref) || parts.some(v => v < 0) || parts[1] >= 60 || parts[2] >= 60) return null;
    const result = parts[0] + parts[1] / 60 + parts[2] / 3600;
    return result <= max ? result * (ref === negative ? -1 : 1) : null;
  }
  const latitude = coordinate(gps[2], gps[1], 'N', 'S', 90), longitude = coordinate(gps[4], gps[3], 'E', 'W', 180);
  if (latitude !== null && longitude !== null) facts['GPS · Decimal coordinates'] = `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;
  if (Number.isFinite(gps[6])) facts['GPS · Altitude'] = ((gps[5] === 1 ? -1 : 1) * gps[6]) + ' m';
  facts['EXIF · Parsed tags'] = tags;
  return facts;
}

function inspectImageMetadata(file, type, h) {
  const bytes = file.bytes, view = h.view(file), facts = {};
  function exif(data) {
    try { Object.assign(facts, inspectExif(data)); }
    catch (error) { facts['EXIF warning'] = error.message; }
  }
  function text(label, data, encoding = 'utf-8') {
    facts[label] = new TextDecoder(encoding).decode(data.subarray(0, 8192)).replace(/\0+$/, '') + (data.length > 8192 ? '…' : '');
  }
  if (type === 'TIFF') exif(bytes);
  if (type === 'JPEG') {
    for (let p = 2, segments = 0; p + 1 < bytes.length && segments++ < 4096;) {
      if (bytes[p++] !== 255) break;
      while (bytes[p] === 255) p++;
      const marker = bytes[p++];
      if (marker === 0xda || marker === 0xd9) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (p + 2 > bytes.length) { facts['Metadata warning'] = 'Truncated JPEG marker'; break; }
      const length = view.getUint16(p), start = p + 2;
      if (length < 2 || p + length > bytes.length) { facts['Metadata warning'] = 'Invalid JPEG segment length'; break; }
      const data = bytes.subarray(start, p + length);
      if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker) && data.length >= 6) {
        const d = h.view({bytes:data});
        facts.Width = d.getUint16(3); facts.Height = d.getUint16(1);
        facts.Components = data[5]; facts['Bit depth'] = data[0];
      }
      if (marker === 0xe1 && h.ascii(data, 0, 6) === 'Exif\0\0') exif(data.subarray(6));
      else if (marker === 0xe1 && h.ascii(data, 0, 29) === 'http://ns.adobe.com/xap/1.0/\0') text('XMP packet', data.subarray(29));
      else if (marker === 0xe2 && h.ascii(data, 0, 12) === 'ICC_PROFILE\0') facts['ICC profile'] = 'Present (embedded color profile)';
      else if (marker === 0xfe) text('JPEG comment', data, 'windows-1252');
      else if (marker === 0xe0 && h.ascii(data, 0, 5) === 'JFIF\0' && data.length >= 12) {
        const d = h.view({bytes:data});
        facts['JFIF density'] = `${d.getUint16(8)} × ${d.getUint16(10)} ` + ({0:'pixel aspect',1:'dpi',2:'dots/cm'}[data[7]] || 'unknown units');
      }
      p += length;
    }
  }
  if (type === 'PNG') {
    const chunks = {};
    for (let p = 8, count = 0; p + 12 <= bytes.length && count++ < 100000;) {
      const size = view.getUint32(p), kind = h.ascii(bytes, p + 4, 4), start = p + 8;
      if (size > bytes.length - p - 12) { facts['Metadata warning'] = 'PNG chunk is out of bounds'; break; }
      chunks[kind] = (chunks[kind] || 0) + 1;
      const data = bytes.subarray(start, start + size);
      if (kind === 'eXIf') exif(data);
      else if (kind === 'tEXt') {
        const end = data.indexOf(0);
        if (end > 0 && end <= 79) text('PNG · ' + h.ascii(data, 0, end), data.subarray(end + 1), 'windows-1252');
      } else if (kind === 'iTXt') {
        const end = data.indexOf(0);
        if (end > 0 && end <= 79 && end + 3 <= size) {
          const languageEnd = data.indexOf(0, end + 3), translatedEnd = data.indexOf(0, languageEnd + 1);
          if (languageEnd >= 0 && translatedEnd >= 0) {
            if (data[end + 1] === 0) text('PNG · ' + h.ascii(data, 0, end), data.subarray(translatedEnd + 1));
            else facts['PNG compressed text'] = 'Present; not expanded';
          }
        }
      } else if (kind === 'pHYs' && size === 9)
        facts['PNG pixel density'] = `${view.getUint32(start)} × ${view.getUint32(start + 4)} ` + (data[8] === 1 ? 'pixels/metre' : 'pixel aspect');
      else if (kind === 'tIME' && size === 7)
        facts['PNG modified time (UTC)'] = `${view.getUint16(start)}-${[...data.subarray(2,4)].map(v=>String(v).padStart(2,'0')).join('-')} ${[...data.subarray(4)].map(v=>String(v).padStart(2,'0')).join(':')}`;
      else if (kind === 'acTL' && size === 8) { facts['Animation frames'] = view.getUint32(start); facts['Animation plays'] = view.getUint32(start + 4); }
      else if (kind === 'iCCP') facts['ICC profile'] = 'Present (compressed)';
      else if (kind === 'zTXt') facts['PNG compressed text'] = 'Present; not expanded';
      p += size + 12;
      if (kind === 'IEND') break;
    }
    facts['PNG chunks'] = Object.entries(chunks).map(([name,count])=>count>1?`${name} × ${count}`:name).join(', ');
    facts['PNG CRC verification'] = 'Not performed';
  }
  if (type === 'WebP') {
    for (let p = 12, count = 0; p + 8 <= bytes.length && count++ < 100000;) {
      const kind = h.ascii(bytes, p, 4), size = view.getUint32(p + 4, true), start = p + 8;
      if (size > bytes.length - start) { facts['Metadata warning'] = 'WebP chunk is out of bounds'; break; }
      const data = bytes.subarray(start, start + size);
      if (kind === 'EXIF') exif(h.ascii(data, 0, 6) === 'Exif\0\0' ? data.subarray(6) : data);
      if (kind === 'XMP ') text('XMP packet', data);
      if (kind === 'ICCP') facts['ICC profile'] = 'Present';
      if (kind === 'VP8X' && size >= 10) {
        facts.Width = 1 + data[4] + (data[5] << 8) + (data[6] << 16);
        facts.Height = 1 + data[7] + (data[8] << 8) + (data[9] << 16);
        facts.Animation = data[0] & 2 ? 'Yes' : 'No';
      }
      p += 8 + size + size % 2;
    }
  }
  return facts;
}
