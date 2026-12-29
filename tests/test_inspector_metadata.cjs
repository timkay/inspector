// Synthetic metadata fixtures contain no personal files or location data.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../apps/inspector');
const context = vm.createContext({TextDecoder, TextEncoder, Uint8Array, DataView, Blob,
  DecompressionStream, atob, crypto: require('node:crypto').webcrypto});
for (const name of ['reader.js', 'formats.js', ...fs.readdirSync(root + '/viewers').filter(n => /^[a-z0-9-]+\.js$/.test(n)).sort().map(n => 'viewers/' + n)])
  vm.runInContext(fs.readFileSync(root + '/' + name, 'utf8'), context, {filename:name});
const inspector = vm.runInContext('createFileInspector(createBundleReader())', context);
function exif(little) {
  const b = Buffer.alloc(400);
  b.write(little ? 'II' : 'MM');
  const u16 = (at,v) => little ? b.writeUInt16LE(v,at) : b.writeUInt16BE(v,at);
  const u32 = (at,v) => little ? b.writeUInt32LE(v,at) : b.writeUInt32BE(v,at);
  u16(2,42); u32(4,8); u16(8,4);
  function tag(at,id,type,count,value) {u16(at,id);u16(at+2,type);u32(at+4,count);u32(at+8,value);}
  tag(10,271,2,7,180); b.write('Camera\0',180);
  tag(22,274,3,1,0); u16(30,6);
  tag(34,34665,4,1,70); tag(46,34853,4,1,110);
  u16(70,2);tag(72,33434,5,1,200);u32(200,1);u32(204,125);
  tag(84,33437,5,1,208);u32(208,28);u32(212,10);
  u16(110,4);
  tag(112,1,2,2,0);b.write('N\0',120);
  tag(124,2,5,3,220);
  tag(136,3,2,2,0);b.write('W\0',144);
  tag(148,4,5,3,244);
  for (const [at,values] of [[220,[37,30,0]],[244,[122,15,0]]])
    values.forEach((v,i)=>{u32(at+i*8,v);u32(at+i*8+4,1);});
  return b;
}
function jpeg(exifBytes) {
  const data = Buffer.concat([Buffer.from('Exif\0\0'), exifBytes]), header = Buffer.alloc(4);
  header.writeUInt16BE(0xffe1);header.writeUInt16BE(data.length+2,2);
  return Buffer.concat([Buffer.from([255,216]),header,data,Buffer.from([255,217])]);
}
function pngChunk(type,data) {
  const header=Buffer.alloc(8); header.writeUInt32BE(data.length);header.write(type,4);
  return Buffer.concat([header,data,Buffer.alloc(4)]); // Metadata parser explicitly does not verify PNG CRC.
}
function png() {
  const ihdr=Buffer.alloc(13); ihdr.writeUInt32BE(1);ihdr.writeUInt32BE(1,4);ihdr[8]=8;ihdr[9]=2;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),pngChunk('IHDR',ihdr),
    pngChunk('tEXt',Buffer.from('Author\0Example')),pngChunk('eXIf',exif(true)),pngChunk('IEND',Buffer.alloc(0))]);
}
function webp() {
  const ex=exif(false),head=Buffer.alloc(20);head.write('RIFF');head.writeUInt32LE(12+ex.length,4);
  head.write('RIFF');head.write('WEBP',8);head.write('EXIF',12);head.writeUInt32LE(ex.length,16);
  return Buffer.concat([head,ex]);
}
(async()=>{
  for (const little of [true,false]) {
    const b=jpeg(exif(little));
    const info=(await inspector.open('camera.jpeg',b)).files[0].inspection;
    assert.equal(info.facts['EXIF · Camera make'],'Camera');
    assert.equal(info.facts['EXIF · Orientation'],'Rotated 90° clockwise');
    assert.equal(info.facts['EXIF · F number'],'f/2.8');
    assert.match(info.facts['EXIF · Exposure time'],/1\/125 s/);
    assert.equal(info.facts['GPS · Decimal coordinates'],'37.500000, -122.250000');
    const wrong=(await inspector.open('photo.heic',b)).files[0].inspection;
    assert.equal(wrong.type,'JPEG');assert.match(wrong.facts['Filename warning'],/\.heic.*JPEG/);
    const renamed=(await inspector.open('video.mp4',b)).files[0].inspection;
    assert.equal(renamed.type,'JPEG');assert(renamed.facts['Filename warning']);
  }
  const p=(await inspector.open('image.png',png())).files[0].inspection;
  assert.equal(p.facts['PNG · Author'],'Example');assert.equal(p.facts['EXIF · Camera make'],'Camera');
  const w=(await inspector.open('image.webp',webp())).files[0].inspection;
  assert.equal(w.facts['EXIF · Camera make'],'Camera');
  const t=(await inspector.open('image.tif',exif(true))).files[0].inspection;
  assert.equal(t.facts['EXIF · F number'],'f/2.8');
  const corrupt=exif(true);corrupt.writeUInt32LE(9999,18);
  const bad=(await inspector.open('bad.jpg',jpeg(corrupt))).files[0].inspection;
  assert.equal(bad.type,'JPEG');assert.match(bad.facts['EXIF warning'],/outside/);
  const cyclic=exif(true);cyclic.writeUInt32LE(8,54);
  assert.match((await inspector.open('cyclic.jpg',jpeg(cyclic))).files[0].inspection.facts['EXIF warning'],/Cyclic/);
  const text=Buffer.concat([Buffer.from([255,254]),Buffer.from('Hello\r\nWorld','utf16le')]);
  const utf=(await inspector.open('file.txt',text)).files[0];
  assert.equal(utf.inspection.facts.Encoding,'UTF-16LE');assert.equal(utf.text,'Hello\r\nWorld');
  const pdf=(await inspector.open('movie.mp4',Buffer.from('%PDF-1.7\n/Type /Page'))).files[0].inspection;
  assert.equal(pdf.type,'PDF document');assert(pdf.facts['Filename warning']);
  const svg=(await inspector.open('photo.jpg',Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).files[0].inspection;
  assert.equal(svg.type,'SVG');assert(svg.facts['Filename warning']);
  console.log('Inspector metadata: endian variants, camera/exposure/GPS, JPEG/PNG/TIFF/WebP, invalid offsets/cycles, UTF-16 and misleading extensions passed');
})().catch(e=>{console.error(e);process.exitCode=1});
