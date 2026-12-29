import { appHeaderBarDocument } from '../../js/nicotine/app-header/header.js';
import { dismissDocument } from '../../js/nicotine/dismiss.js';
import { File } from '../../js/nicotine/file.js';
import { viewerSources } from './viewer-sources.js';

export function inspectorDocument(styledWindow = false) {
  // Native webviews accept an in-memory document. Inline only bundled UI assets;
  // inspected source never enters HTML or script markup.
  let html = new File('./index.html').text();
  html = appHeaderBarDocument(html, 'Inspector', {windowControls:styledWindow ? 'full' : false});
  html = html.replace('/* nicotine:style */', () => new File('./style.css').text());
  for (const name of ['reader', 'formats', 'layout', 'sizes', 'view']) {
    const source = new File(`./${name}.js`).text().replace(/<\/script/gi, '<\\/script');
    html = html.replace(`/* nicotine:${name} */`, () => source);
  }
  html = html.replace('/* nicotine:viewers */', () =>
    [new File('./vendor/marked/marked.umd.js').text(), ...viewerSources()].join('\n').replace(/<\/script/gi, '<\\/script'));
  return dismissDocument(html);
}
