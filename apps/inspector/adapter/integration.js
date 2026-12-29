// File-manager integration belongs to Inspector, not the runtime.
import { applicationCommand } from '../../../js/nicotine/process.js';

export function inspectorCommand() {
  return applicationCommand();
}
export const shellQuote = value => "'" + value.replaceAll("'", "'\\''") + "'";
export function read(app, path) {
  try { return app.readText(path); } catch (_) { return ''; }
}
export function update(app, path, contents) {
  if (read(app, path) === contents) return false;
  app.mkdir(path.replace(/[/\\][^/\\]+$/, ''));
  app.writeText(path, contents);
  return true;
}
// Remove only Inspector from executable defaults; preserve other applications
// and all unrelated MIME preferences, including their order.
export function cleanExecutableDefaults(text) {
  let section = '';
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  return text.split(/\r?\n/).map(line => {
    if (line.startsWith('[')) section = line;
    if (!['[Default Applications]', '[Added Associations]'].includes(section)) return line;
    const match = line.match(/^(application\/(?:x-executable|x-pie-executable|x-extension-run))=(.*)$/);
    if (!match) return line;
    if (!match[2].split(';').includes('com.thingcontrol.inspector.desktop')) return line;
    const others = match[2].split(';').filter(name => name && name !== 'com.thingcontrol.inspector.desktop');
    return others.length ? match[1] + '=' + others.join(';') + ';' : '';
  }).join(newline);
}
