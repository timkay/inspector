import { IOSWebViewAdapter } from '../../../js/nicotine/ios/webview.js';
import { decodeImage } from './image-mac.js';
import { DocumentPicker } from '../../../js/nicotine/ios/document-picker.js';

export class Adapter extends IOSWebViewAdapter {
  launchSupported = false;
  decodeImage(bytes) { return decodeImage(bytes); }
  integrations() { return {openWith: false, context: false}; }
  document(html) {
    return html.replace('</head>', '<style>#launch,#integration-openWith,#integration-context,#top,#startup{display:none!important}header{flex-wrap:wrap}header .spacer{display:none}@media(max-width:600px){#app-title{display:none}}</style></head>');
  }
  runWebView(app) {
    this.documents = new DocumentPicker(this, app);
    try { app.selection = this.documents.restore(); }
    catch (error) { app.selection = ''; app.integrationError = error.message; }
    return super.runWebView(app);
  }
  pickFile(_app, folder) { return this.documents.pick(folder); }
  readFile(path, callback) { return this.documents.read(path, callback); }
  close() { this.documents?.close(); super.close(); }
}
