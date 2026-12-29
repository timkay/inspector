// Recognize additional containers even when no decoder is bundled. This is
// identification only; raw bytes and hashes remain available for every format.
class SignaturesViewer extends FileViewer {
  id = 'Recognized binary container';
  priority = 20;
  detect(file, h) {
    return Boolean(this.identify(file, h));
  }
  identify(file, h) {
    const a = h.ascii(file.bytes, 0, 16);
    if (a.startsWith('7z\xbc\xaf\x27\x1c')) return '7-Zip archive';
    if (a.startsWith('Rar!\x1a\x07')) return 'RAR archive';
    if (a.startsWith('BZh')) return 'Bzip2 compressed file';
    if (a.startsWith('\xfd7zXZ\0')) return 'XZ compressed file';
    if (a.startsWith('\x28\xb5\x2f\xfd')) return 'Zstandard compressed file';
    if (a.startsWith('\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1'))
      return 'OLE compound document (legacy Office / other)';
    if (a.startsWith('8BPS')) return 'Photoshop document';
    if (a.startsWith('dex\n')) return 'Android DEX bytecode';
    if (a.startsWith('bplist00')) return 'Apple binary property list';
    if (a.startsWith('\x89HDF\r\n\x1a\n')) return 'HDF5 scientific data';
    if (a.startsWith('PAR1')) return 'Apache Parquet data';
    if (a.startsWith('ARROW1')) return 'Apache Arrow data';
    if (a.startsWith('!<arch>\n')) return 'Unix ar archive / Debian package';
    if (a.startsWith('\x1f\x9d')) return 'Unix compress (LZW) file';
    if (/^ZOO [12]\./.test(a)) return 'Zoo archive';
    if (a.startsWith('\xf7\x02')) return 'TeX DVI document';
    if (a.startsWith('DIRC')) return 'Git index';
    if (h.ascii(file.bytes, 32769, 5) === 'CD001') return 'ISO 9660 disk image';
    return null;
  }
  inspect(file, h) {
    const type = this.identify(file, h), facts = {};
    if (type === 'Unix compress (LZW) file' && file.size >= 3) {
      facts['Maximum code width'] = file.bytes[2] & 31;
      facts['Block mode'] = Boolean(file.bytes[2] & 128);
    }
    if (type === 'TeX DVI document' && file.size >= 15) {
      const v = h.view(file), length = file.bytes[14];
      facts.Magnification = v.getUint32(10) / 1000;
      if (15 + length <= file.size) facts.Comment = h.ascii(file.bytes, 15, length);
    }
    if (type === 'Git index' && file.size >= 12) {
      facts.Version = h.view(file).getUint32(4); facts.Entries = h.view(file).getUint32(8);
    }
    return {
      type,
      extensions: {'7-Zip archive':['7z'], 'RAR archive':['rar'], 'Bzip2 compressed file':['bz2','bz','tbz','tbz2'],
        'XZ compressed file':['xz','txz'], 'Zstandard compressed file':['zst','zstd'],
        'Photoshop document':['psd','psb'], 'Android DEX bytecode':['dex'],
        'Apple binary property list':['plist'], 'Unix compress (LZW) file':['z'],
        'Zoo archive':['zoo'], 'TeX DVI document':['dvi']}[type],
      facts: {
        ...facts,
        Scope:
          'Signature identification only. This format has no specialized decoder yet; use Raw content for bytes.',
      },
    };
  }
}

registerInspectorViewer(new SignaturesViewer());
