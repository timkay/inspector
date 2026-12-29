import { GtkWebViewAdapter } from '../../../js/nicotine/webview-gtk.js';
import { inspectorCommand, shellQuote, read, update, cleanExecutableDefaults } from './integration.js';
import { desktopCommand, desktopGroup, desktopString } from '../../../js/nicotine/desktop-entry.js';
import { launch } from '../../../js/nicotine/process-linux.js';
import { File } from '../../../js/nicotine/file.js';
import { decodeImage } from './image-linux.js';
import { presentGtkWindow } from '../../../js/nicotine/gtk-activation.js';

export class Adapter extends GtkWebViewAdapter {
  decodeImage(bytes) { return decodeImage(bytes); }
  launch(arguments_) { launch(arguments_); }

  pickFile(app, folder) {
    if (this.picker) { presentGtkWindow(this.picker); return this.pickerResult; }
    const gtk = Native.library('libgtk-3.so.0'), glib = Native.library('libglib-2.0.so.0');
    const gobject = Native.library('libgobject-2.0.so.0');
    const dialog = gtk.ptr.gtk_file_chooser_dialog_new(folder ? 'Open Nicotine .app folder' : 'Open file', app.window, folder ? 2 : 0, null);
    gtk.ptr.gtk_dialog_add_button(dialog, 'Cancel', -6);
    gtk.ptr.gtk_dialog_add_button(dialog, 'Open', -3);
    // Keep the chooser independently movable, including on desktops that
    // attach modal-dialog windows to their owners.
    gtk.void.gtk_window_set_type_hint(dialog, 0);
    gtk.void.gtk_window_set_modal(dialog, true);
    gtk.void.gtk_window_set_destroy_with_parent(dialog, true);
    this.picker = dialog;
    this.pickerResult = new Promise((resolve, reject) => {
      const response = Native.callback.void(null, 0, null, (_dialog, code) => {
        try {
          const directory = gtk.ptr.gtk_file_chooser_get_current_folder(dialog);
          if (!Native.isNull(directory)) {
            try { app.rememberPickerDirectory(copyString(app, directory)); }
            finally { glib.void.g_free(directory); }
          }
          const pointer = code === -3 ? gtk.ptr.gtk_file_chooser_get_filename(dialog) : null;
          if (Native.isNull(pointer)) resolve(null);
          else {
            try { resolve(copyString(app, pointer)); }
            finally { glib.void.g_free(pointer); }
          }
        } catch (error) { reject(error); }
        finally { gtk.void.gtk_widget_destroy(dialog); }
      });
      const destroyed = Native.callback.void(null, null, () => {
        this.picker = null;
        this.pickerResult = null;
        resolve(null);
      });
      gobject.u64.g_signal_connect_data(dialog, 'response', response, null, undefined, 0);
      gobject.u64.g_signal_connect_data(dialog, 'destroy', destroyed, null, undefined, 0);
      if (app.pickerDirectory) gtk.gtk_file_chooser_set_current_folder(dialog, app.pickerDirectory);
      // Return to WebKit before waiting for the user; do not nest gtk_dialog_run().
      gtk.void.gtk_widget_show_all(dialog);
      presentGtkWindow(dialog);
    });
    return this.pickerResult;
  }

  integrations(app, change = null) {
    const home = app.environment('HOME');
    const data = app.environment('XDG_DATA_HOME') || home + '/.local/share';
    const config = app.environment('XDG_CONFIG_HOME') || home + '/.config';
    const desktop = `${data}/applications/com.thingcontrol.inspector.desktop`;
    const old = app.readText(desktop);
    const group = desktopGroup(old || '[Desktop Entry]\n');
    app.check(group, 'Invalid Inspector desktop entry');
    const scripts = ['nautilus', 'nemo'].map(manager => `${data}/${manager}/scripts/Inspect with Inspector`);
    for (const path of scripts) {
      const previous = path.replace(/Inspect with Inspector$/, 'Inspect with Nicotine');
      const contents = read(app, previous);
      if (!contents) continue;
      if (!read(app, path)) update(app, path, contents);
      app.check(app.libc.unlink(previous) === 0, 'Cannot migrate Inspector file-manager script');
    }
    const dolphin = `${data}/kio/servicemenus/nicotine-inspect.desktop`;
    let openWith = !!group.get('MimeType');
    let context = [...scripts, dolphin].some(path => !!read(app, path));
    if (change?.name === 'openWith') openWith = change.enabled;
    if (change?.name === 'context') context = change.enabled;
    const command = inspectorCommand();
    const exec = desktopString(desktopCommand(command));
    let icon = group.get('Icon');
    if (!icon) {
      const path = app.directory + '/icon.png';
      app.writeBytes(path, File.icon());
      icon = desktopString(path);
    }
    const mime = 'application/x-sharedlib;application/x-ms-dos-executable;application/vnd.microsoft.portable-executable;application/octet-stream;text/plain;application/json;text/csv;application/zip;application/gzip;application/x-tar;application/pdf;image/png;image/jpeg;image/gif;image/webp;image/svg+xml;audio/mpeg;audio/flac;audio/ogg;video/mp4;video/webm;application/vnd.sqlite3;';
    const entry = group.update({Type:'Application', Name:'Inspector', Exec:exec + (openWith ? ' %f' : ''),
      Icon:icon, Terminal:'false', Categories:group.get('Categories') || 'Development;Utility;',
      StartupWMClass:'com.thingcontrol.inspector', MimeType:openWith ? mime : null});
    let changed = update(app, desktop, entry);
    for (const path of [`${config}/mimeapps.list`, `${data}/applications/mimeapps.list`]) {
      const original = read(app, path);
      const cleaned = cleanExecutableDefaults(original);
      if (cleaned !== original) { app.writeText(path, cleaned); changed = true; }
    }
    for (const path of scripts) {
      if (context && (change?.name === 'context' || read(app, path))) {
        // File managers supply selected local files as separate arguments.
        update(app, path, '#!/bin/sh\nfor file do\n  ' + command.map(shellQuote).join(' ') + ' "$file" &\ndone\n');
        app.check(app.libc.chmod(path, 493) === 0, 'Cannot enable Inspector file-manager script');
      } else if (!context && read(app, path)) app.check(app.libc.unlink(path) === 0, 'Cannot remove Inspector script');
    }
    if (context && (change?.name === 'context' || read(app, dolphin))) {
      update(app, dolphin, `[Desktop Entry]\nType=Service\nMimeType=all/allfiles;\nActions=inspect;\nX-KDE-Priority=TopLevel\n[Desktop Action inspect]\nName=Inspect with Inspector\nIcon=${icon}\nExec=${exec} %f\n`);
      app.check(app.libc.chmod(dolphin, 493) === 0, 'Cannot enable Dolphin action');
    } else if (!context && read(app, dolphin)) app.check(app.libc.unlink(dolphin) === 0, 'Cannot remove Dolphin action');
    if (changed) launch(['update-desktop-database', `${data}/applications`]);
    return {openWith, context};
  }

  register(app) {
    this.integrations(app, {name:'openWith', enabled:true});
    return 'Added Inspector to Open With.';
  }
}

function copyString(app, pointer) {
  const length = Number(app.libc.u64.strlen(pointer));
  const buffer = new ArrayBuffer(length + 1);
  app.libc.ptr.memcpy(buffer, pointer, BigInt(length + 1));
  return decodeURIComponent([...new Uint8Array(buffer).subarray(0, length)].map(byte => '%' + byte.toString(16).padStart(2, '0')).join(''));
}
