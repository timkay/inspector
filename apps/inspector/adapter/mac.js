import { macIntegrations } from './integration-mac.js';
import { MacWebViewAdapter } from '../../../js/nicotine/webview-macos.js';
import { decodeImage } from './image-mac.js';

export class Adapter extends MacWebViewAdapter {
  decodeImage(bytes) { return decodeImage(bytes); }
  profileIdentifier = '75A4E924-3B87-4BCA-9862-D05607207162';

  launch([program, ...arguments_]) {
    const objc = Native.library('/usr/lib/libobjc.A.dylib');
    const cls = name => Native.objc(objc.ptr.objc_getClass(name));
    const text = value => cls('NSString').ptr['stringWithUTF8String:'](value);
    const task = Native.objc(cls('NSTask').ptr.new());
    const args = Native.objc(cls('NSMutableArray').ptr.new());
    try {
      if (program.toLowerCase().endsWith('.app')) {
        task.void['setLaunchPath:'](text('/usr/bin/open'));
        args.void['addObject:'](text(program));
      } else {
        task.void['setLaunchPath:'](text(program));
      }
      for (const argument of arguments_) args.void['addObject:'](text(argument));
      task.void['setArguments:'](args.ptr.self());
      if (!task.u8['launchAndReturnError:'](null)) throw Error(`macOS could not start ${program}`);
    } finally { task.void.release(); args.void.release(); }
  }

  pickFile(app, folder) {
    const objc = Native.library('/usr/lib/libobjc.A.dylib');
    const cls = name => Native.objc(objc.ptr.objc_getClass(name));
    const panel = Native.objc(cls('NSOpenPanel').ptr.openPanel());
    panel.void['setCanChooseFiles:'](!folder);
    panel.void['setCanChooseDirectories:'](folder);
    panel.void['setTreatsFilePackagesAsDirectories:'](folder);
    panel.void['setAllowsMultipleSelection:'](false);
    if (app.pickerDirectory) {
      const path = cls('NSString').ptr['stringWithUTF8String:'](app.pickerDirectory);
      panel.void['setDirectoryURL:'](cls('NSURL').ptr['fileURLWithPath:'](path));
    }
    const response = panel.i64.runModal();
    const directory = panel.ptr.directoryURL();
    if (!Native.isNull(directory))
      app.rememberPickerDirectory(Native.objc(Native.objc(directory).ptr.path()).str.UTF8String());
    if (response !== 1n) return null;
    return Native.objc(Native.objc(panel.ptr.URL()).ptr.path()).str.UTF8String();
  }

  integrations(app, change = null) { return macIntegrations(app, change); }
  register(app) {
    this.integrations(app, {name:'openWith', enabled:true});
    return 'Added Inspector to Finder’s Open With menu.';
  }
}
