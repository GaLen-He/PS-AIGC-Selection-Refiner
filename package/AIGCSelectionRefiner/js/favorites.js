(function (root) {
  "use strict";

  var INDEX_FILE = "favorites.json";
  var IMAGE_DIR = "images";
  var MAX_ITEMS = 200;

  function moveItem(list, from, to) {
    var copy = (list || []).slice();
    if (from < 0 || from >= copy.length) return copy;
    to = Math.max(0, Math.min(copy.length - 1, to));
    var item = copy.splice(from, 1)[0];
    copy.splice(to, 0, item);
    return copy;
  }

  function referenceRoom(count, maxTotal) {
    return Math.max(0, maxTotal - 1 - count);
  }

  function defaultName(prompt, count) {
    var text = String(prompt || "").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
    if (text) return text.length > 16 ? text.slice(0, 16) + "…" : text;
    return "收藏 " + ((count || 0) + 1);
  }

  function cleanName(name) {
    return String(name || "").replace(/[\r\n\t]+/g, " ").replace(/^\s+|\s+$/g, "").slice(0, 60);
  }

  function safeFile(name) {
    return typeof name === "string" && /^[A-Za-z0-9_.-]+$/.test(name) && name.indexOf("..") < 0 ? name : "";
  }

  function normalize(item) {
    if (!item || typeof item !== "object" || !item.id) return null;
    return {
      id: String(item.id),
      name: cleanName(item.name) || "未命名收藏",
      prompt: String(item.prompt || ""),
      createdAt: Number(item.createdAt) || 0,
      images: (Array.isArray(item.images) ? item.images : []).map(function (image) {
        var file = safeFile(image && image.file);
        if (!file) return null;
        return {
          file: file,
          thumb: safeFile(image.thumb),
          name: String(image.name || file),
          width: Number(image.width) || 0,
          height: Number(image.height) || 0
        };
      }).filter(Boolean)
    };
  }

  function newId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function createStore(dir, deps) {
    var fs = deps.fs;
    var path = deps.path;
    var indexPath = path.join(dir, INDEX_FILE);
    var imageDir = path.join(dir, IMAGE_DIR);

    function ensure() {
      fs.mkdirSync(imageDir, { recursive: true });
      var probe = path.join(dir, ".write-test-" + process.pid);
      fs.writeFileSync(probe, "");
      fs.unlinkSync(probe);
    }

    function list() {
      var data;
      if (!fs.existsSync(indexPath)) return [];
      try {
        data = JSON.parse(fs.readFileSync(indexPath, "utf8").replace(/^\uFEFF/, ""));
      } catch (error) {
        throw new Error("收藏夹文件无法读取，未做任何修改：" + indexPath);
      }
      var items = Array.isArray(data) ? data : data && data.items;
      if (!Array.isArray(items)) throw new Error("收藏夹文件格式不正确，未做任何修改：" + indexPath);
      return items.map(normalize).filter(Boolean);
    }

    function write(items) {
      fs.mkdirSync(imageDir, { recursive: true });
      var temp = indexPath + ".tmp";
      fs.writeFileSync(temp, JSON.stringify({ version: 1, items: items }, null, 2), "utf8");
      fs.renameSync(temp, indexPath);
    }

    function imagePath(file) {
      return path.join(imageDir, safeFile(file));
    }

    function find(items, id) {
      for (var index = 0; index < items.length; index += 1) if (items[index].id === id) return index;
      return -1;
    }

    function get(id) {
      var items = list();
      var index = find(items, id);
      return index < 0 ? null : items[index];
    }

    function unlinkImages(item) {
      (item.images || []).forEach(function (image) {
        [image.file, image.thumb].forEach(function (file) {
          if (!file) return;
          try { fs.unlinkSync(imagePath(file)); } catch (error) {}
        });
      });
    }

    function add(entry) {
      var items = list();
      if (items.length >= MAX_ITEMS) throw new Error("收藏最多 " + MAX_ITEMS + " 条，请先删除不用的收藏。");
      var id = newId();
      fs.mkdirSync(imageDir, { recursive: true });
      var item = {
        id: id,
        name: cleanName(entry.name) || defaultName(entry.prompt, items.length),
        prompt: String(entry.prompt || ""),
        createdAt: Date.now(),
        images: (entry.images || []).map(function (image, index) {
          var file = id + "-" + (index + 1) + ".png";
          var thumb = image.previewBuffer ? id + "-" + (index + 1) + "-thumb.png" : "";
          fs.writeFileSync(imagePath(file), image.buffer);
          if (thumb) fs.writeFileSync(imagePath(thumb), image.previewBuffer);
          return { file: file, thumb: thumb, name: String(image.name || file), width: image.width || 0, height: image.height || 0 };
        })
      };
      items.unshift(item);
      try { write(items); } catch (error) { unlinkImages(item); throw error; }
      return item;
    }

    function duplicate(id) {
      var items = list();
      var index = find(items, id);
      if (index < 0) throw new Error("收藏不存在，可能已被删除。");
      if (items.length >= MAX_ITEMS) throw new Error("收藏最多 " + MAX_ITEMS + " 条，请先删除不用的收藏。");
      var source = items[index];
      var copyId = newId();
      var copy = {
        id: copyId,
        name: cleanName(source.name + " 副本"),
        prompt: source.prompt,
        createdAt: Date.now(),
        images: source.images.map(function (image, number) {
          var file = copyId + "-" + (number + 1) + ".png";
          var thumb = image.thumb ? copyId + "-" + (number + 1) + "-thumb.png" : "";
          fs.copyFileSync(imagePath(image.file), imagePath(file));
          if (thumb) {
            try { fs.copyFileSync(imagePath(image.thumb), imagePath(thumb)); } catch (error) { thumb = ""; }
          }
          return { file: file, thumb: thumb, name: image.name, width: image.width, height: image.height };
        })
      };
      items.splice(index + 1, 0, copy);
      try { write(items); } catch (error) { unlinkImages(copy); throw error; }
      return copy;
    }

    function remove(id) {
      var items = list();
      var index = find(items, id);
      if (index < 0) return;
      var removed = items.splice(index, 1)[0];
      write(items);
      unlinkImages(removed);
    }

    function rename(id, name) {
      var items = list();
      var index = find(items, id);
      var value = cleanName(name);
      if (index < 0 || !value) return null;
      items[index].name = value;
      write(items);
      return items[index];
    }

    function move(id, toIndex) {
      var items = list();
      var index = find(items, id);
      if (index < 0 || index === toIndex) return;
      write(moveItem(items, index, toIndex));
    }

    function readImages(id) {
      var item = get(id);
      if (!item) throw new Error("收藏不存在，可能已被删除。");
      var result = { item: item, images: [], missing: 0 };
      item.images.forEach(function (image) {
        try {
          var thumbBuffer = null;
          var buffer = fs.readFileSync(imagePath(image.file));
          if (image.thumb) {
            try { thumbBuffer = fs.readFileSync(imagePath(image.thumb)); } catch (error) { thumbBuffer = null; }
          }
          result.images.push({ name: image.name, width: image.width, height: image.height, buffer: buffer, thumbBuffer: thumbBuffer });
        } catch (error) { result.missing += 1; }
      });
      return result;
    }

    function copyTo(targetDir) {
      var items = list();
      var target = createStore(targetDir, deps);
      if (target.list().length) throw new Error("目标收藏夹已有内容，未复制。");
      target.ensure();
      items.forEach(function (item) {
        item.images.forEach(function (image) {
          [image.file, image.thumb].forEach(function (file) {
            if (!file) return;
            try { fs.copyFileSync(imagePath(file), target.imagePath(file)); } catch (error) {}
          });
        });
      });
      target.write(items);
      return items.length;
    }

    return {
      dir: dir, ensure: ensure, list: list, write: write, get: get, add: add, duplicate: duplicate,
      remove: remove, rename: rename, move: move, readImages: readImages, imagePath: imagePath, copyTo: copyTo
    };
  }

  var api = {
    MAX_ITEMS: MAX_ITEMS, createStore: createStore, moveItem: moveItem,
    referenceRoom: referenceRoom, defaultName: defaultName
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.AIGCFavorites = api;
})(typeof window !== "undefined" ? window : this);
