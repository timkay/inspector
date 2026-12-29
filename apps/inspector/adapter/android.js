import {Java} from '../../../js/jni/java.js';
import {AndroidWebViewAdapter} from '../../../js/nicotine/android/webview.js';

const Picker = Java.type('org/nicotine/inspector/Picker');

export class Adapter extends AndroidWebViewAdapter {
  pickFile(app, folder) {
    if (folder) throw Error('Android Inspector imports individual documents; macOS .app folders are unavailable.');
    if (this.picking) return this.picking;
    if (!this.pickerCallback) this.pickerCallback = Java.callback((event, path, error) => {
      const resolve = this.resolvePicker, reject = this.rejectPicker;
      this.picking = null;
      this.resolvePicker = null;
      this.rejectPicker = null;
      if (error) reject?.(Error(error));
      else resolve?.(path);
    });
    this.picking = new Promise((resolve, reject) => {
      this.resolvePicker = resolve;
      this.rejectPicker = reject;
    });
    try { Picker.staticMethod('begin', '(Landroid/app/Activity;J)V')(this.activity, this.pickerCallback); }
    catch (error) {
      this.rejectPicker(error);
      const failed = this.picking;
      this.picking = null;
      this.resolvePicker = null;
      this.rejectPicker = null;
      return failed;
    }
    return this.picking;
  }

  integrations(app, change) {
    if (change) throw Error('Desktop file-manager integrations are unavailable on Android.');
    return {openWith:false, context:false};
  }
  register() { throw Error('Desktop file-manager registration is unavailable on Android.'); }
  launch() { throw Error('Android Inspector does not execute inspected files.'); }
  decodeImage() { throw Error('This image format is not supported by the Android WebView.'); }
  document(html) {
    return html.replace('</head>', `<style>
      #integration-openWith,#integration-context,#register,#top,#startup,#empty-folder{display:none!important}
      header{height:auto;flex-wrap:wrap}button,input{min-height:44px}
      .menu button,.file,#copy-path,td button{border:1px solid var(--line);background:var(--panel)}
      @media(max-width:650px){#workspace{flex-direction:column}#workspace>aside{width:100%;max-height:25vh}main{min-height:0}}
    </style></head>`);
  }
  close() {
    if (this.disposed) return;
    Picker.staticMethod('cancel', '()V')();
    if (this.pickerCallback) Java.releaseCallback(this.pickerCallback);
    this.rejectPicker?.(Error('Inspector closed while selecting a document.'));
    this.rejectPicker = null;
    this.picking = null;
    super.close();
  }
}
