const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../apps/inspector');
class Element {
  constructor(tag, text) { this.tag = tag; this.text = text; this.children = []; this.style = {}; }
  append(...nodes) { this.children.push(...nodes); }
}
const events = [];
const context = vm.createContext({FileViewer:class {}, registerInspectorViewer:viewer => { context.viewer = viewer; },
  document:{dispatchEvent:event => events.push(event)}, CustomEvent:class { constructor(type, init) { this.type=type; this.detail=init.detail; } }});
for (const file of ['vendor/marked/marked.umd.js', 'viewers/markdown.js'])
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context);
const text = '# Heading\n\n**Bold** and *emphasis*.\n\n- [x] Task\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n```js\nalert(1)\n```\n\n<script>alert(1)</script>\n\n![image](https://example.com/tracker.png)\n\n[bad](javascript:alert(1)) [good](https://example.com) [relative](other.md)';
const helpers = {extension:()=>'md',text:()=>text,node:(tag,text)=>new Element(tag,text)};
const file = {name:'docs/readme.md',size:Buffer.byteLength(text)};
assert(context.viewer.detect(file,helpers));
const info = context.viewer.inspect(file,helpers);
assert.equal(info.type,'Markdown');
const container = new Element('section'); context.viewer.render(file,info,container,helpers);
function flatten(node) { return [node,...node.children.flatMap(flatten)]; }
const nodes = flatten(container), tags = nodes.map(node=>node.tag);
for (const tag of ['h1','strong','em','ul','input','table','pre','code','a']) assert(tags.includes(tag),tag);
for (const tag of ['script','img','iframe']) assert(!tags.includes(tag),tag);
assert(nodes.some(node=>node.text?.includes('<script>')),'HTML must remain literal');
assert(!nodes.some(node=>node.tag==='a' && node.href.startsWith('javascript:')));
const link=nodes.find(node=>node.href==='https://example.com');
link.onclick({preventDefault(){}});
assert.equal(events[0].detail.href,'https://example.com');
assert.equal(context.viewer.inspect({...file,size:524289},helpers).type,'Markdown text');
console.log('Markdown formatting, inert HTML/images, safe links and size limit passed');
