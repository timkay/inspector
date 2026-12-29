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
const zip = require('./zip.cjs');
(async () => {
  const malformed = ['AndroidManifest.xml', Buffer.from('invalid')];
  const apk = await inspector.open('sample.bin', zip([malformed, ['classes.dex',''], ['lib/x86/libdemo.so','']]));
  assert.equal(apk.kind, 'Android APK');
  const info = apk.files[0].inspection;
  assert.equal(info.facts['DEX files'], 1);
  assert.equal(info.facts.Architectures, 'x86');
  assert.match(info.facts.Manifest, /manifest|bounds/i);
  const duplicate = await inspector.open('duplicate.apk', zip([malformed, malformed]));
  assert.match(duplicate.files[0].inspection.facts.Warning, /Duplicate/);
  const plain = await inspector.open('other.apk', zip([['docs/AndroidManifest.xml','']]));
  assert.equal(plain.kind, 'ZIP archive');
  assert.ok(plain.files[0].inspection.facts['Filename warning']);
  for (const path of process.argv.slice(2)) {
    const model = await inspector.open(path, fs.readFileSync(path));
    assert.ok(model.android.Package);
    const wrapper = model.containers?.[0].model || model;
    if (wrapper.files[0].inspection.entries.some(item => item.name === 'assets/app.nic')) {
      assert.equal(model.kind, 'Nicotine APK');
      assert.ok(model.checks.every(check => check.valid));
      assert.equal(model.runtimeSize, model.inventory.filter(file => file.name.endsWith('/libnicotine.so'))
        .reduce((size, file) => size + file.size, 0));
    } else assert.equal(model.kind, 'Android APK');
    console.log(model.android.Package, model.android.Version, model.kind);
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
