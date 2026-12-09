const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const AIGCImeGuard = require('../AIGCSelectionRefiner/js/ime-guard');

function harness() {
  const clock = { t: 0, timers: [], id: 1 };
  const doc = {
    activeElement: null, visibilityState: 'visible', listeners: {},
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
    dispatch(type) { ((this.listeners[type]) || []).forEach(fn => fn({ type })); }
  };
  const win = {
    listeners: {},
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
    dispatch(type) { ((this.listeners[type]) || []).forEach(fn => fn({ type })); }
  };
  const guard = AIGCImeGuard.create({
    window: win,
    document: doc,
    now: () => clock.t,
    setTimeout(fn, ms) { const id = clock.id++; clock.timers.push({ id, at: clock.t + ms, fn }); return id; },
    clearTimeout(id) { clock.timers = clock.timers.filter(timer => timer.id !== id); }
  });
  function advance(ms) {
    clock.t += ms;
    for (let step = 0; step < 200; step += 1) {
      const due = clock.timers.filter(timer => timer.at <= clock.t).sort((a, b) => a.at - b.at);
      if (!due.length) return;
      const timer = due[0];
      clock.timers = clock.timers.filter(item => item !== timer);
      timer.fn();
    }
    throw new Error('timer loop');
  }
  return { guard, doc, win, advance };
}

function field(env) {
  const node = {
    tagName: 'TEXTAREA', value: '', selectionStart: 0, selectionEnd: 0,
    scrollTop: 0, disabled: false, offsetHeight: 10, listeners: {},
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
    dispatch(type, event) {
      (this.listeners[type] || []).forEach(fn => fn(Object.assign({ type, target: node, currentTarget: node }, event)));
    },
    focus() { env.doc.activeElement = node; },
    blur() { if (env.doc.activeElement === node) env.doc.activeElement = null; },
    setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; }
  };
  return node;
}

test('a 229 key that never composes rebuilds the input context instead of losing the caret', () => {
  const env = harness();
  const input = field(env);
  env.guard.bind(input);
  input.focus();
  input.value = 'dragon scale';
  input.selectionStart = 6;
  input.selectionEnd = 6;

  input.dispatch('keydown', { keyCode: 229 });
  env.advance(799);
  assert.equal(env.guard.stats().repairs, 0);

  env.advance(1);
  assert.equal(env.guard.stats().repairs, 1);
  assert.equal(env.doc.activeElement, input);
  assert.equal(input.value, 'dragon scale');
  assert.equal(input.selectionStart, 6);
});

test('a healthy composition or a landed character is left alone', () => {
  const env = harness();
  const input = field(env);
  env.guard.bind(input);
  input.focus();

  input.dispatch('keydown', { keyCode: 229 });
  input.dispatch('compositionstart');
  input.dispatch('compositionupdate', { data: 'long' });
  env.advance(5000);
  assert.equal(env.guard.stats().repairs, 0);

  const second = field(env);
  env.guard.bind(second);
  second.focus();
  second.dispatch('keydown', { keyCode: 229 });
  second.dispatch('input');
  env.advance(2000);
  assert.equal(env.guard.stats().repairs, 0);
});

test('returning to the panel reattaches the IME only when the window was left mid-edit', () => {
  const env = harness();
  const input = field(env);
  env.guard.bind(input);
  input.focus();
  input.value = 'forest';
  input.selectionStart = 6;

  env.win.dispatch('blur');
  assert.equal(env.guard.stats().suspect, true);
  env.win.dispatch('focus');
  env.advance(0);

  assert.equal(env.guard.stats().repairs, 1);
  assert.equal(input.value, 'forest');
  assert.equal(input.selectionStart, 6);
  assert.equal(env.doc.activeElement, input);
});

test('repairs are rate limited so a burst of keys cannot blink the field', () => {
  const env = harness();
  const input = field(env);
  env.guard.bind(input);
  input.focus();

  env.win.dispatch('blur');
  env.win.dispatch('focus');
  env.advance(0);
  env.advance(200);
  input.dispatch('keydown', { keyCode: 229 });
  env.advance(1000);
  assert.equal(env.guard.stats().repairs, 1);
});

test('binding the same field twice keeps one set of listeners', () => {
  const env = harness();
  const input = field(env);
  assert.equal(env.guard.bind(input), true);
  assert.equal(env.guard.bind(input), false);
  assert.equal(env.guard.stats().bindings, 1);
});

test('the panel loads the guard before main.js and requests the occlusion workarounds', () => {
  const root = path.join(__dirname, '../AIGCSelectionRefiner');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'js/main.js'), 'utf8');
  const manifest = fs.readFileSync(path.join(root, 'CSXS/manifest.xml'), 'utf8');
  assert.ok(html.indexOf('js/ime-guard.js') > -1);
  assert.ok(html.indexOf('js/ime-guard.js') < html.indexOf('js/main.js'));
  assert.match(main, /AIGCImeGuard\.create/);
  assert.match(manifest, /CalculateNativeWinOcclusion/);
  assert.match(manifest, /disable-backgrounding-occluded-windows/);
});