import { inspectorCommand, shellQuote, read, update } from './integration.js';

const xml = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const plist = value => '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0">' + value + '</plist>\n';
const string = value => '<string>' + xml(value) + '</string>';
const key = (name, value) => '<key>' + name + '</key>' + value;
const dict = value => '<dict>' + value + '</dict>';

export function macIntegrations(app, change) {
  const home = app.environment('HOME');
  const viewer = `${home}/Applications/Inspector Viewer.app`;
  const workflow = `${home}/Library/Services/Inspect with Inspector.workflow`;
  const info = `${viewer}/Contents/Info.plist`, action = `${workflow}/Contents/document.wflow`;
  let openWith = change?.name === 'openWith' ? change.enabled : !!read(app, info);
  let context = change?.name === 'context' ? change.enabled : !!read(app, action);
  const command = inspectorCommand().map(shellQuote).join(' ');
  const objc = Native.library('/usr/lib/libobjc.A.dylib');
  const cls = name => Native.objc(objc.ptr.objc_getClass(name));
  const text = value => cls('NSString').ptr['stringWithUTF8String:'](value);
  const run = arguments_ => {
    const task = Native.objc(cls('NSTask').ptr.new()), args = Native.objc(cls('NSMutableArray').ptr.new());
    try {
      task.void['setLaunchPath:'](text(arguments_[0]));
      for (const argument of arguments_.slice(1)) args.void['addObject:'](text(argument));
      task.void['setArguments:'](args.ptr.self());
      app.check(task.u8['launchAndReturnError:'](null), 'Cannot update Finder integration');
      task.void.waitUntilExit();
      app.check(task.terminationStatus() === 0, 'Finder integration update failed');
    } finally { task.void.release(); args.void.release(); }
  };
  const lsregister = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';
  // Preserve existing registrations while migrating their visible names.
  const oldViewer = `${home}/Applications/Nicotine Inspector Viewer.app`;
  const oldWorkflow = `${home}/Library/Services/Inspect with Nicotine.workflow`;
  if (!read(app, info) && read(app, oldViewer + '/Contents/Info.plist')) {
    run([lsregister, '-u', oldViewer]);
    run(['/bin/mv', oldViewer, viewer]);
    openWith = change?.name === 'openWith' ? change.enabled : true;
  }
  if (!read(app, action) && read(app, oldWorkflow + '/Contents/document.wflow')) {
    run(['/bin/mv', oldWorkflow, workflow]);
    context = change?.name === 'context' ? change.enabled : true;
  }
  // Migrate the old app-bundle document registration to the removable viewer.
  // Only unregister Inspector bundles that actually declared document types.
  const services = Native.library('/System/Library/Frameworks/CoreServices.framework/CoreServices');
  const urls = services.ptr.LSCopyApplicationURLsForBundleIdentifier(text('com.thingcontrol.inspector'), null);
  if (!Native.isNull(urls)) {
    const list = Native.objc(urls);
    try {
      for (let index = 0n; index < list.u64.count(); index++) {
        const url = Native.objc(list.ptr['objectAtIndex:'](index));
        const path = Native.objc(url.ptr.path()).str.UTF8String();
        if (!read(app, path + '/Contents/Info.plist').includes('CFBundleDocumentTypes')) continue;
        if (change?.name !== 'openWith') openWith = true;
        run([lsregister, '-u', path]);
      }
    } finally { list.void.release(); }
  }
  if (openWith) {
    const script = `${viewer}/Contents/MacOS/inspect`;
    const changed = update(app, script, '#!/bin/sh\nexec ' + command + ' "$@"\n');
    app.check(app.libc.chmod(script, 493) === 0, 'Cannot enable Finder viewer');
    const metadata = dict(key('CFBundleIdentifier', string('com.thingcontrol.inspector.viewer')) +
      key('CFBundleName', string('Inspector')) + key('CFBundleExecutable', string('inspect')) +
      key('CFBundlePackageType', string('APPL')) +
      key('CFBundleDocumentTypes', '<array>' + dict(key('CFBundleTypeRole', string('Viewer')) +
        key('LSHandlerRank', string('Alternate')) + key('LSItemContentTypes', '<array>' + string('public.data') + string('public.content') + '</array>')) + '</array>'));
    if (update(app, info, plist(metadata)) || changed || change?.name === 'openWith') run([lsregister, '-f', viewer]);
  } else if (read(app, info)) {
    run([lsregister, '-u', viewer]);
    run(['/bin/rm', '-r', viewer]);
  }
  if (context) {
    const script = 'for file do\n  ' + command + ' "$file" &\ndone';
    const parameters = dict(key('COMMAND_STRING', string(script)) + key('inputMethod', '<integer>1</integer>') + key('shell', string('/bin/sh')));
    const shell = dict(key('ActionBundlePath', string('/System/Library/Automator/Run Shell Script.action')) +
      key('ActionName', string('Run Shell Script')) + key('ActionParameters', parameters) +
      key('BundleIdentifier', string('com.apple.RunShellScript')) + key('Class Name', string('RunShellScriptAction')) +
      key('AMAccepts', dict(key('Container', string('List')) + key('Types', '<array>' + string('com.apple.cocoa.path') + '</array>'))) +
      key('AMProvides', dict(key('Container', string('List')) + key('Types', '<array>' + string('com.apple.cocoa.string') + '</array>'))));
    const metadata = dict(key('serviceApplicationBundleID', string('com.apple.finder')) +
      key('serviceInputTypeIdentifier', string('com.apple.Automator.fileSystemObject')) +
      key('serviceOutputTypeIdentifier', string('com.apple.Automator.nothing')) +
      key('serviceProcessesInput', '<integer>0</integer>') + key('workflowTypeIdentifier', string('com.apple.Automator.servicesMenu')));
    update(app, action, plist(dict(key('actions', '<array>' + dict(key('action', shell)) + '</array>') + key('workflowMetaData', metadata))));
  } else if (read(app, action)) run(['/bin/rm', '-r', workflow]);
  return {openWith, context};
}
