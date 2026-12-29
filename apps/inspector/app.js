import { WebViewWindow } from '../../js/nicotine/webview-window.js';
import { Adapter } from './adapter/adapter.js';
import { inspectorDocument } from './document.js';
import { readSelection, readRange, decodeImageRequest } from './io.js';
import { parsePath } from '../../js/node/path-parse.js';
import { openURL } from '../../js/nicotine/open-url.js';

class Inspector extends WebViewWindow {
  get argumentDefinitions() { return {...super.argumentDefinitions, register: {foreground: true}}; }

  constructor() {
    super({adapter: new Adapter(), id: 'inspector', identifier: 'com.thingcontrol.inspector',
      title: 'Inspector', url: 'https://nicotine.invalid/', page: () => {},
      documentHTML: '', decorated: true,
      chrome: ['linux', 'macos', 'windows'].includes(nicotine.platform) ? 'custom' : null});
    this.state.width = 1160;
    this.windowTitle = this.title;
    this.state.height = 760;
  }

  run() {
    this.documentHTML = inspectorDocument(this.styledWindow);
    if (this.options['self-test']) {
      this.check(!this.documentHTML.includes('/* nicotine:'), 'Inspector document has unresolved assets');
      this.check(this.documentHTML.includes('registerInspectorViewer'), 'Inspector viewers are missing');
      console.log('Inspector document and discovered viewer assets loaded');
      return;
    }
    this.prepare();
    this.settingsPath = `${this.directory}/inspection.json`;
    let saved = {};
    try { saved = JSON.parse(this.readText(this.settingsPath) || '{}') || {}; }
    catch (_) {}
    this.selection = typeof saved.path === 'string' ? saved.path : '';
    this.pickerDirectory = typeof saved.pickerDirectory === 'string' ? saved.pickerDirectory : parentDirectory(this.selection);
    const paths = this.operands;
    if (paths.length) {
      this.selection = paths[0];
      this.pickerDirectory = parentDirectory(this.selection) || this.pickerDirectory;
    }
    try { this.integrationState = this.adapter.integrations(this); }
    catch (error) { this.integrationError = String(error.message || error); }
    if (this.options['register']) {
      console.log(this.adapter.register(this));
      return;
    }
    return this.adapter.runWebView(this);
  }

  send(value) { this.evaluate(`window.inspectorReceive(${JSON.stringify(value)});`); }

  saveSelection() {
    this.writeText(this.settingsPath, JSON.stringify({path: this.selection, pickerDirectory: this.pickerDirectory}));
  }

  rememberPickerDirectory(path) {
    if (typeof path !== 'string' || !path || path === this.pickerDirectory) return;
    this.pickerDirectory = path;
    this.saveSelection();
  }

  openPath(path, rememberDirectory = true) {
    if (!path) return;
    try {
      if (rememberDirectory) this.rememberPickerDirectory(parentDirectory(path));
      const selection = this.adapter.readFile
        ? this.adapter.readFile(path, selected => readSelection(this, selected, path)) : readSelection(this, path);
      this.selection = path;
      this.selectionLaunchable = this.adapter.launchSupported !== false && selection.launchable;
      this.saveSelection();
      this.send({selection, launchable: this.selectionLaunchable});
    } catch (error) { this.selectionLaunchable = false; this.send({error: String(error.message || error), launchable: false}); }
  }

  async handleMessage(action) {
    // The bundled offline page has a small, fixed set of native operations.
    try {
      if (action.startsWith('open-url:')) { openURL(action.slice(9), this); return; }
      if (action.startsWith('decode-image:')) {
        this.send({image: decodeImageRequest(this.adapter, JSON.parse(action.slice(13)))});
        return;
      }
      if (action.startsWith('read-range:')) {
        const request = JSON.parse(action.slice(11));
        this.send({range:readRange(this, request)});
        return;
      }
      if (action === 'ready') { this.pageReady = true; this.send({integrations:this.integrationState, error:this.integrationError}); this.send({settings: {top: this.state.top, startup: this.login.enabled()}}); this.openPath(this.selection, false); }
      else if (action === 'open' || action === 'open-folder') {
        if (this.pickingFile) return;
        this.pickingFile = true;
        try { this.openPath(await this.adapter.pickFile(this, action === 'open-folder')); }
        finally { this.pickingFile = false; }
      }
      else if (action === 'launch') {
        this.check(this.selection && this.selectionLaunchable, 'The selected file is not a recognized application or executable.');
        if (/\.nic$/i.test(this.selection)) {
          const home = this.environment(nicotine.platform === 'windows' ? 'LOCALAPPDATA' : 'HOME');
          this.check(home, 'Cannot find the installed Nicotine runtime.');
          const runtime = nicotine.platform === 'windows'
            ? `${home}/Nicotine/bin/nicotine.exe` : `${home}/.local/bin/nicotine`;
          this.adapter.launch([runtime, this.selection]);
        } else this.adapter.launch([this.selection]);
      }
      else if (action.startsWith('integration:')) {
        const name = action.slice(12);
        this.check(['openWith', 'context'].includes(name), 'Unknown integration');
        const current = this.adapter.integrations(this);
        this.integrationState = this.adapter.integrations(this, {name, enabled:!current[name]});
        this.send({integrations:this.integrationState});
      }
      else if (action === 'register') this.send({notice: this.adapter.register(this)});
      else if (action === 'top') { this.state.top = !this.state.top; this.setTopmost(this.state.top); this.save(); this.send({settings: {top: this.state.top, startup: this.login.enabled()}}); }
      else if (action === 'startup') { this.login.set(!this.login.enabled()); this.send({settings: {top: this.state.top, startup: this.login.enabled()}}); }
      else if (action === 'quit') this.quit();
    } catch (error) { this.send({error: String(error.message || error)}); }
  }
}

function parentDirectory(path) {
  return parsePath(path, nicotine.platform === 'windows').dir;
}

new Inspector().start();
