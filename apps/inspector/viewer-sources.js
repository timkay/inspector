import { File } from '../../js/nicotine/file.js';
import { utf8, wide, wideText } from '../../js/nicotine/text.js';

// Discover only trusted viewer source beside the Inspector, never in an input
// archive or inspected application. Bundles retain each original source file.
export function viewerSources() {
  let names;
  if (nicotine.packaged) {
    const directory = File.directory();
    const prefix = directory.entry.replace(/[^/]+$/, '') + 'viewers/';
    names = Object.keys(directory.files)
      .filter((name) => name.startsWith(prefix))
      .map((name) => name.slice(prefix.length));
  } else {
    const path = nicotine.entry.replace(/[^/\\]+$/, '') + 'viewers';
    names = listDirectory(path);
  }
  return names
    .filter((name) => /^[a-z0-9-]+\.js$/.test(name))
    .sort()
    .map((name) => new File('./viewers/' + name).text());
}

function listDirectory(path) {
  const names = [];
  if (nicotine.platform === 'windows') {
    const kernel = Native.library('kernel32.dll');
    const data = new ArrayBuffer(592); // WIN32_FIND_DATAW; filename at byte 44.
    const handle = kernel.ptr.FindFirstFileW(wide(path + '/*.js'), data);
    if (Native.address(handle) === 0xffffffffffffffffn) throw Error('Cannot list Inspector viewers');
    try {
      do {
        names.push(wideText(data.slice(44, 564)));
      } while (kernel.FindNextFileW(handle, data));
    } finally {
      kernel.FindClose(handle);
    }
  } else {
    const libc = Native.library(['macos', 'ios'].includes(nicotine.platform) ? '/usr/lib/libSystem.B.dylib' : 'libc.so.6');
    const directory = libc.ptr.opendir(path);
    if (Native.isNull(directory)) throw Error('Cannot list Inspector viewers');
    try {
      for (;;) {
        const entry = libc.ptr.readdir(directory);
        if (Native.isNull(entry)) break;
        // Native 64-bit dirent layouts differ between Darwin and Linux.
        const name = Native.pointer(Native.address(entry) + (['macos', 'ios'].includes(nicotine.platform) ? 21n : 19n));
        const size = Number(libc.u64.strlen(name));
        const buffer = new ArrayBuffer(size);
        libc.ptr.memcpy(buffer, name, BigInt(size));
        names.push(utf8(buffer));
      }
    } finally {
      libc.closedir(directory);
    }
  }
  return names;
}
