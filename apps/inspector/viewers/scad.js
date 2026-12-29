class ScadViewer extends FileViewer {
  id = 'OpenSCAD source';
  priority = 30;
  detect(file, h) { return h.extension(file) === 'scad'; }
  inspect(file, h) {
    const text = h.text(file);
    // Remove comments while preserving strings. This is a source outline, not
    // an OpenSCAD evaluator; imports/includes never cause filesystem reads.
    const source = text.replace(/"(?:\\.|[^"\\])*"|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g,
      token => token.startsWith('"') ? token : ' ');
    const outsideStrings = source.replace(/"(?:\\.|[^"\\])*"/g, '""');
    const declarations = [...outsideStrings.matchAll(/\b(module|function)\s+([A-Za-z_$][\w$]*)\s*\(/g)].map(m => m[1]+' '+m[2]);
    const includes = [...outsideStrings.matchAll(/\b(include|use)\s*<([^>]+)>/g)].map(m => m[1]+' <'+m[2]+'>');
    const imports = [];
    for (const match of source.matchAll(/\b(import|surface)\s*\(\s*(?:file\s*=\s*)?"((?:\\.|[^"\\])*)"|"(?:\\.|[^"\\])*"/g))
      if (match[1]) imports.push(match[1]+' '+match[2]);
    return {type:this.id, extensions:['scad'], text, facts:{
      Lines:text.split('\n').length, Declarations:declarations.slice(0,200).join('\n') || 'None found',
      'Referenced files': [...includes,...imports].slice(0,200).join('\n') || 'No literal references found',
      Inspection:'Source outline only; expressions are not evaluated and referenced files are not loaded'}};
  }
  render(file, info, container, h) { container.append(h.node('pre', info.text.slice(0,524288))); }
}
registerInspectorViewer(new ScadViewer());
