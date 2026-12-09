const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const F = require('../AIGCSelectionRefiner/js/favorites');

function tempDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'aigc-fav-')); }

test('moveItem reorders for drag and drop', () => {
  assert.deepEqual(F.moveItem(['a', 'b', 'c', 'd'], 0, 2), ['b', 'c', 'a', 'd']);
  assert.deepEqual(F.moveItem(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
  assert.deepEqual(F.moveItem(['a', 'b'], 0, 9), ['b', 'a']);
});

test('reference limit is 8 including selection', () => {
  assert.equal(F.referenceRoom(0, 8), 7);
  assert.equal(F.referenceRoom(7, 8), 0);
  assert.equal(F.referenceRoom(9, 8), 0);
});

test('store add/list/duplicate/move/rename/remove with image files', () => {
  const dir = tempDir();
  const store = F.createStore(dir, { fs, path });
  assert.deepEqual(store.list(), []);
  const a = store.add({ prompt: '细化材质', images: [{ name: 'x.png', buffer: Buffer.from('png'), previewBuffer: Buffer.from('t'), width: 2, height: 3 }] });
  const b = store.add({ prompt: '只有提示词', images: [] });
  assert.deepEqual(store.list().map(i => i.id), [b.id, a.id]);
  const read = store.readImages(a.id);
  assert.equal(read.images[0].buffer.toString(), 'png');
  assert.equal(read.images[0].thumbBuffer.toString(), 't');
  const c = store.duplicate(a.id);
  assert.notEqual(c.images[0].file, a.images[0].file);
  assert.equal(store.readImages(c.id).images[0].buffer.toString(), 'png');
  store.move(b.id, 2);
  assert.equal(store.list()[2].id, b.id);
  store.rename(a.id, '材质');
  assert.equal(store.get(a.id).name, '材质');
  store.remove(a.id);
  assert.equal(fs.existsSync(store.imagePath(a.images[0].file)), false);
  assert.equal(fs.existsSync(store.imagePath(c.images[0].file)), true);
  const other = tempDir();
  assert.equal(store.copyTo(other), 2);
  assert.equal(F.createStore(other, { fs, path }).readImages(c.id).images.length, 1);
});

test('corrupt index is not overwritten', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'favorites.json'), '{bad');
  const store = F.createStore(dir, { fs, path });
  assert.throws(() => store.add({ prompt: 'x', images: [] }));
  assert.equal(fs.readFileSync(path.join(dir, 'favorites.json'), 'utf8'), '{bad');
});

test('panel loads favorites module and default dir is in Documents', () => {
  const root = path.join(__dirname, '../AIGCSelectionRefiner');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'js/main.js'), 'utf8');
  assert.ok(html.indexOf('js/favorites.js') > -1 && html.indexOf('js/favorites.js') < html.indexOf('js/main.js'));
  assert.match(main, /MAX_REFERENCE_TOTAL = 8/);
  assert.match(main, /path\.join\(home, "Documents"\)/);
  assert.match(html, /id="parametersBox" class="layerBox/);
});