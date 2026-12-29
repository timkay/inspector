class MediaViewer extends FileViewer {
  id = 'Audio and video';
  priority = 70;
  detect(file, h) {
    return (
      /^(fLaC|OggS|ID3)/.test(h.ascii(file.bytes)) ||
      (h.ascii(file.bytes, 0, 4) === 'RIFF' && /^(WAVE|AVI )$/.test(h.ascii(file.bytes, 8, 4))) ||
      h.ascii(file.bytes, 4, 4) === 'ftyp' ||
      h.ascii(file.bytes, 0, 4) === '\x1a\x45\xdf\xa3'
    );
  }
  inspect(file, h) {
    const ext = h.extension(file),
      a = h.ascii(file.bytes),
      facts = {},
      v = h.view(file);
    let format = ext.toUpperCase(),
      mediaType = {
        mp3: 'audio/mpeg',
        wav: 'audio/wav',
        flac: 'audio/flac',
        ogg: 'audio/ogg',
        opus: 'audio/ogg',
        m4a: 'audio/mp4',
        mp4: 'video/mp4',
        m4v: 'video/mp4',
        webm: 'video/webm',
        mov: 'video/quicktime',
        avi: 'video/x-msvideo',
        aac: 'audio/aac',
      }[ext];
    if (a.slice(4, 8) === 'ftyp') {
      const brand = a.slice(8, 12);
      format = brand === 'qt  ' ? 'MOV' : brand.startsWith('M4A') ? 'M4A' : 'MP4';
      mediaType = {MOV:'video/quicktime',M4A:'audio/mp4',MP4:'video/mp4'}[format];
      facts['Container brand'] = brand;
    }
    if (a.startsWith('\x1a\x45\xdf\xa3')) {
      format = h.ascii(file.bytes, 0, Math.min(file.size, 4096)).includes('webm') ? 'WebM' : 'Matroska';
      mediaType = format === 'WebM' ? 'video/webm' : 'video/x-matroska';
    }
    if (a.slice(8, 12) === 'AVI ') { format = 'AVI'; mediaType = 'video/x-msvideo'; }
    if (a.slice(8, 12) === 'WAVE') {
      format = 'WAV';
      mediaType = 'audio/wav';
      for (let p = 12; p + 8 <= file.size; ) {
        const size = v.getUint32(p + 4, true);
        if (size > file.size - p - 8) throw Error('Invalid WAV chunk');
        if (h.ascii(file.bytes, p, 4) === 'fmt ' && size >= 16) {
          facts['Format code'] = v.getUint16(p + 8, true);
          facts.Channels = v.getUint16(p + 10, true);
          facts['Sample rate'] = v.getUint32(p + 12, true) + ' Hz';
          facts['Bits per sample'] = v.getUint16(p + 22, true);
        }
        p += 8 + size + (size % 2);
      }
    }
    if (a.startsWith('fLaC')) {
      format = 'FLAC';
      mediaType = 'audio/flac';
    }
    if (a.startsWith('ID3')) {
      format = 'MP3';
      mediaType = 'audio/mpeg';
      facts['ID3 version'] = '2.' + v.getUint8(3);
    }
    if (a.startsWith('OggS')) {
      format = 'Ogg';
      mediaType = 'audio/ogg';
    }
    const extensions = {WAV:['wav'],FLAC:['flac'],MP3:['mp3'],Ogg:['ogg','opus','oga','ogv'],
      MP4:['mp4','m4v','m4a'],MOV:['mov','qt'],M4A:['m4a','mp4'],WebM:['webm'],Matroska:['mkv','mka'],AVI:['avi']}[format];
    return { type: format + ' media', mediaType: mediaType || 'application/octet-stream', facts, extensions };
  }
  render(file, info, container, h) {
    const media = h.node(info.mediaType.startsWith('video/') ? 'video' : 'audio');
    media.controls = true;
    media.preload = 'metadata';
    const url = URL.createObjectURL(new Blob([file.bytes], { type: info.mediaType }));
    media.src = url;
    const status = h.node('p', 'Playback and codec support depend on the installed web engine.');
    container.append(media, status);
    media.onloadedmetadata = () => {
      status.textContent = Number.isFinite(media.duration)
        ? 'Duration: ' + media.duration.toFixed(2) + ' seconds'
        : 'Duration unavailable';
      if (media.videoWidth) status.textContent += ' · ' + media.videoWidth + ' × ' + media.videoHeight;
    };
    media.onerror = () => {
      status.textContent =
        'This web engine cannot decode this media. Metadata and raw bytes remain available.';
    };
    return () => {
      media.pause();
      media.removeAttribute('src');
      media.load();
      URL.revokeObjectURL(url);
    };
  }
}

registerInspectorViewer(new MediaViewer());
