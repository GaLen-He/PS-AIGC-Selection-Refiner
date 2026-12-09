(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.AIGCImageAlign = api;
}(this, function () {
  function toGray(rgba, width, height) {
    var gray = new Float32Array(width * height);
    var mask = new Uint8Array(width * height);
    var opaque = true;
    for (var index = 0; index < gray.length; index += 1) {
      var offset = index * 4;
      gray[index] = rgba[offset] * 0.299 + rgba[offset + 1] * 0.587 + rgba[offset + 2] * 0.114;
      mask[index] = rgba[offset + 3] > 128 ? 1 : 0;
      if (rgba[offset + 3] < 250) opaque = false;
    }
    return { width: width, height: height, gray: gray, mask: mask, opaque: opaque };
  }

  function half(image) {
    var width = Math.max(1, Math.floor(image.width / 2));
    var height = Math.max(1, Math.floor(image.height / 2));
    var gray = new Float32Array(width * height);
    var mask = new Uint8Array(width * height);
    for (var y = 0; y < height; y += 1) {
      for (var x = 0; x < width; x += 1) {
        var sum = 0;
        var valid = 0;
        for (var oy = 0; oy < 2; oy += 1) {
          for (var ox = 0; ox < 2; ox += 1) {
            var source = Math.min(image.height - 1, y * 2 + oy) * image.width + Math.min(image.width - 1, x * 2 + ox);
            sum += image.gray[source];
            valid += image.mask[source];
          }
        }
        gray[y * width + x] = sum / 4;
        mask[y * width + x] = valid >= 3 ? 1 : 0;
      }
    }
    return { width: width, height: height, gray: gray, mask: mask };
  }

  function score(ref, cur, scale, dx, dy, step) {
    var cx = (ref.width - 1) / 2;
    var cy = (ref.height - 1) / 2;
    var count = 0;
    var total = 0;
    var sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
    for (var y = 0; y < ref.height; y += step) {
      var sy = scale * (y - cy) + cy + dy;
      var y0 = Math.floor(sy);
      for (var x = 0; x < ref.width; x += step) {
        var refIndex = y * ref.width + x;
        if (!ref.mask[refIndex]) continue;
        total += 1;
        if (y0 < 0 || y0 + 1 >= cur.height) continue;
        var sx = scale * (x - cx) + cx + dx;
        var x0 = Math.floor(sx);
        if (x0 < 0 || x0 + 1 >= cur.width) continue;
        var base = y0 * cur.width + x0;
        if (!cur.mask[base]) continue;
        var fx = sx - x0;
        var fy = sy - y0;
        var top = cur.gray[base] + (cur.gray[base + 1] - cur.gray[base]) * fx;
        var bottom = cur.gray[base + cur.width] + (cur.gray[base + cur.width + 1] - cur.gray[base + cur.width]) * fx;
        var b = top + (bottom - top) * fy;
        var a = ref.gray[refIndex];
        count += 1;
        sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b;
      }
    }
    if (count < 64 || count < total * 0.5) return -1;
    var va = saa - sa * sa / count;
    var vb = sbb - sb * sb / count;
    if (va <= 1e-6 || vb <= 1e-6) return -1;
    return (sab - sa * sb / count) / Math.sqrt(va * vb);
  }

  function search(ref, cur, center, shiftRange, shiftStep, scaleRange, scaleStep, step) {
    var best = { scale: center.scale, dx: center.dx, dy: center.dy, score: -2, xi: 0, yi: 0 };
    var scales = Math.round(scaleRange / scaleStep);
    var shifts = Math.round(shiftRange / shiftStep);
    for (var si = -scales; si <= scales; si += 1) {
      var scale = center.scale + si * scaleStep;
      for (var yi = -shifts; yi <= shifts; yi += 1) {
        for (var xi = -shifts; xi <= shifts; xi += 1) {
          var dx = center.dx + xi * shiftStep;
          var dy = center.dy + yi * shiftStep;
          var value = score(ref, cur, scale, dx, dy, step);
          if (value - 0.0005 * Math.sqrt(xi * xi + yi * yi) > best.score - 0.0005 * Math.sqrt(best.xi * best.xi + best.yi * best.yi)) best = { scale: scale, dx: dx, dy: dy, score: value, xi: xi, yi: yi };
        }
      }
    }
    return best;
  }

  function parabola(minus, middle, plus) {
    var denominator = minus - 2 * middle + plus;
    if (!(denominator < -1e-9)) return 0;
    return Math.max(-0.5, Math.min(0.5, (minus - plus) / (2 * denominator)));
  }

  function estimate(ref, cur, options) {
    options = options || {};
    var maxShift = options.maxShift || 0.03;
    var maxScale = options.maxScale || 0.04;
    var refs = [ref];
    var curs = [cur];
    while (Math.max(refs[0].width, refs[0].height) > 96) {
      refs.unshift(half(refs[0]));
      curs.unshift(half(curs[0]));
    }
    var coarse = refs[0];
    var range = Math.max(2, Math.ceil(Math.max(coarse.width, coarse.height) * maxShift));
    var best = search(coarse, curs[0], { scale: 1, dx: 0, dy: 0 }, range, 1, maxScale, 0.01, 1);
    var scaleStep = 0.01;
    for (var level = 1; level < refs.length; level += 1) {
      var fx = refs[level].width / refs[level - 1].width;
      var fy = refs[level].height / refs[level - 1].height;
      scaleStep /= 2;
      var sampleStep = Math.max(1, Math.round(Math.max(refs[level].width, refs[level].height) / 160));
      best = search(refs[level], curs[level], { scale: best.scale, dx: best.dx * fx, dy: best.dy * fy }, 1.5, 0.5, scaleStep, scaleStep, sampleStep);
    }
    var finest = refs[refs.length - 1];
    var finestCur = curs[curs.length - 1];
    var step = Math.max(1, Math.round(Math.max(finest.width, finest.height) / 200));
    var at = function (dx, dy) { return score(finest, finestCur, best.scale, dx, dy, step); };
    var middle = at(best.dx, best.dy);
    var dx = best.dx + 0.5 * parabola(at(best.dx - 0.5, best.dy), middle, at(best.dx + 0.5, best.dy));
    var dy = best.dy + 0.5 * parabola(at(best.dx, best.dy - 0.5), middle, at(best.dx, best.dy + 0.5));
    return {
      dx: dx / finest.width, dy: dy / finest.height, scale: best.scale,
      score: at(dx, dy), baseScore: at(0, 0) > -1 ? score(finest, finestCur, 1, 0, 0, step) : -1
    };
  }

  function accept(result, width, height) {
    if (!result || !(result.score >= 0.45)) return false;
    if (!(result.score > result.baseScore + 0.002)) return false;
    var pixels = Math.max(Math.abs(result.dx * width), Math.abs(result.dy * height), Math.abs(result.scale - 1) * Math.max(width, height) / 2);
    return pixels >= 0.4;
  }

  function placement(result, width, height) {
    var cx = (width - 1) / 2;
    var cy = (height - 1) / 2;
    var dx = result.dx * width;
    var dy = result.dy * height;
    return {
      left: cx - (cx + dx) / result.scale, top: cy - (cy + dy) / result.scale,
      width: width / result.scale, height: height / result.scale
    };
  }

  return { toGray: toGray, estimate: estimate, accept: accept, placement: placement, score: score };
}));