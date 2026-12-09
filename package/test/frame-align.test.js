const test = require("node:test");
const assert = require("node:assert");
const frame = require("../AIGCSelectionRefiner/js/selection-frame.js");

const ratios = { name: "AspectRatio", options: ["1:1", "4:3", "3:4", "16:9", "9:16"] };

test("frame uses integer content rect", () => {
  const resolved = frame.resolve({ AspectRatio: frame.ORIGINAL }, ratios, 1333, 1001, 0);
  const f = resolved.frame;
  assert.ok(f, "near-ratio selections are still framed");
  for (const key of ["width", "height", "left", "top", "contentWidth", "contentHeight"]) assert.ok(Number.isInteger(f[key]), key);
});

test("restore maps platform-resized output back to the exact content rect", () => {
  const f = frame.resolve({ AspectRatio: frame.ORIGINAL }, ratios, 3000, 1800, { x: 0.05, y: 0 }).frame;
  const outW = Math.round(f.width * 0.43 / 16) * 16;
  const outH = Math.round(f.height * 0.43 / 16) * 16;
  const crop = frame.crop(f, outW, outH);
  assert.ok(Math.abs(crop.left / outW - f.left / f.width) < 1e-9);
  assert.ok(Math.abs(crop.top / outH - f.top / f.height) < 1e-9);
  assert.ok(Math.abs(crop.width / outW - f.contentWidth / f.width) < 1e-9);
  assert.ok(Math.abs(crop.height / outH - f.contentHeight / f.height) < 1e-9);
});

test("fixed ratio without margin is framed when selection ratio differs", () => {
  const resolved = frame.resolve({ AspectRatio: "16:9" }, ratios, 1000, 1000, 0);
  assert.ok(resolved.frame);
  assert.ok(Math.abs(resolved.frame.width / resolved.frame.height - 16 / 9) < 0.01);
  assert.strictEqual(resolved.frame.contentWidth / resolved.frame.contentHeight, 1);
});