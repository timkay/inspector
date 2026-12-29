import { windowsCommandLine } from '../../../js/nicotine/windows-arguments.js';
import { inspectorCommand } from './integration.js';
import { Win32WebViewAdapter } from '../../../js/nicotine/webview2/adapter.js';
import { wide, wideText } from '../../../js/nicotine/text.js';
import { decodeImage } from './image-win.js';

export class Adapter extends Win32WebViewAdapter {
  decodeImage(bytes) { return decodeImage(bytes); }
  launch([program, ...arguments_]) {
    const result = Native.library('shell32.dll').i64.ShellExecuteW(null, wide('open'), wide(program), wide(windowsCommandLine(arguments_)), null, 1);
    if (result <= 32n) throw Error(`Windows could not start ${program} (${result})`);
  }

  pickFile(app, folder) {
    let directory = app.pickerDirectory;
    const selected = this.openFileDialog({
      title: folder ? 'Choose a Nicotine .app folder' : 'Open file',
      directory, folder, owner: app.window, onDirectory: path => { directory = path; },
    });
    app.rememberPickerDirectory(directory);
    return selected;
  }

  integrations(app, change = null) {
    const registry = Native.library('advapi32.dll'), root = -2147483647n; // HKCU
    const read = (key, name = '') => {
      const buffer = new ArrayBuffer(65536), size = new Uint32Array([buffer.byteLength]);
      const result = registry.RegGetValueW(root, wide(key), wide(name), 2, null, buffer, size.buffer);
      if (result === 2 || result === 3) return null;
      app.check(result === 0, `Cannot read Explorer integration (${result})`);
      return wideText(buffer);
    };
    const remove = key => {
      const result = registry.RegDeleteTreeW(root, wide(key));
      app.check(result === 0 || result === 2 || result === 3, `Cannot remove Explorer integration (${result})`);
    };
    const set = (key, name, value) => {
      if (read(key, name) === value) return;
      const data = wide(value);
      app.check(registry.RegSetKeyValueW(root, wide(key), wide(name), 1, data, data.byteLength) === 0, 'Cannot register Explorer integration');
    };
    const contextKey = 'Software\\Classes\\*\\shell\\NicotineInspect';
    const openKey = 'Software\\Classes\\Applications\\inspector-app.exe';
    let context = read(contextKey + '\\command') !== null;
    let openWith = read(openKey + '\\shell\\open\\command') !== null;
    if (change?.name === 'context') context = change.enabled;
    if (change?.name === 'openWith') openWith = change.enabled;
    const command = windowsCommandLine(inspectorCommand()) + ' "%1"';
    if (context) {
      set(contextKey, '', 'Inspect with Inspector');
      set(contextKey, 'Icon', nicotine.executable);
      set(contextKey + '\\command', '', command);
    } else remove(contextKey);
    if (openWith) {
      set(openKey, 'FriendlyAppName', 'Inspector');
      set(openKey + '\\shell\\open\\command', '', command);
    } else remove(openKey);
    // Only remove our own legacy .run default. Never alter another handler.
    const runKey = 'Software\\Classes\\.run';
    const handler = read(runKey);
    if (handler && /^(?:NicotineInspector|com\.nicotine\.inspector|Applications\\inspector-app\.exe)$/i.test(handler)) {
      const result = registry.RegDeleteKeyValueW(root, wide(runKey), wide(''));
      app.check(result === 0 || result === 2 || result === 3, 'Cannot remove Inspector .run default');
    }
    Native.library('shell32.dll').void.SHChangeNotify(0x8000000, 0, null, null);
    return {openWith, context};
  }

  register(app) {
    this.integrations(app, {name:'openWith', enabled:true});
    return 'Added Inspector to Open With.';
  }
}
