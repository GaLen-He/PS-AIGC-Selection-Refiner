const test = require('node:test');
const assert = require('node:assert');
const align = require('../AIGCSelectionRefiner/js/image-align.js');

function pattern(x, y) {
  return 128 + 50 * Math.sin(x / 9) * Math.cos(y / 13) + 40 * Math.sin((x + 2 * y) / 23) + ((Math.floor(x / 37) + Math.floor(y / 29)) % 2 ? 25 : -25);
}

function render(width, height, dx, dy, scale) {
  const data = new Uint8ClampedArray(width * height * 4);
  const cx = (width - 1) / 2, cy = (height - 1) / 2;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const sx = (x - cx - dx) / scale + cx;
      const sy = (y - cy - dy) / scale + cy;
      const value = pattern(sx, sy);
      const offset = (y * width + x) * 4;
      data[offset] = data[offset + 1] = data[offset + 2] = value;
      data[offset + 3] = 255;
    }
  }
  return align.toGray(data, width, height);
}

test('estimates translation of a few pixels', () => {
  const ref = render(400, 300, 0, 0, 1);
  const cur = render(400, 300, 4, -3, 1);
  const result = align.estimate(ref, cur);
  assert.ok(Math.abs(result.dx * 400 - 4) < 0.6, String(result.dx * 400));
  assert.ok(Math.abs(result.dy * 300 + 3) < 0.6, String(result.dy * 300));
  assert.ok(align.accept(result, 400, 300));
});

test('estimates small scale changes', () => {
  const ref = render(360, 360, 0, 0, 1);
  const cur = render(360, 360, 2, 1, 1.02);
  const result = align.estimate(ref, cur);
  assert.ok(Math.abs(result.scale - 1.02) < 0.006, String(result.scale));
  assert.ok(Math.abs(result.dx * 360 - 2) < 1.2);
});

test('aligned images are left untouched', () => {
  const ref = render(300, 200, 0, 0, 1);
  const result = align.estimate(ref, render(300, 200, 0, 0, 1));
  assert.equal(align.accept(result, 300, 200), false);
});

test('unrelated content is not moved', () => {
  const ref = render(300, 200, 0, 0, 1);
  const data = new Uint8ClampedArray(300 * 200 * 4);
  for (let index = 0; index < data.length; index += 4) {
    data[index] = data[index + 1] = data[index + 2] = (index * 7919) % 251;
    data[index + 3] = 255;
  }
  assert.equal(align.accept(align.estimate(ref, align.toGray(data, 300, 200)), 300, 200), false);
});

test('placement undoes the detected transform', () => {
  const place = align.placement({ dx: 4 / 400, dy: -3 / 300, scale: 1 }, 400, 300);
  assert.ok(Math.abs(place.left + 4) < 1e-9 && Math.abs(place.top - 3) < 1e-9);
  assert.equal(place.width, 400);
});