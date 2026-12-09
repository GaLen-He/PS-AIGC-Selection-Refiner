(function (root) {
  "use strict";

  var STUCK_DELAY_MS = 800;
  var STUCK_COMPOSITION_MS = 6000;
  var REPAIR_GAP_MS = 1500;

  function nodeName(node) {
    return String((node && (node.tagName || node.nodeName)) || "").toLowerCase();
  }

  function isEditable(node) {
    if (!node) return false;
    var name = nodeName(node);
    return name === "input" || name === "textarea" || node.isContentEditable === true;
  }

  function readCaret(node) {
    var caret = { start: null, end: null, scrollTop: 0 };
    try {
      caret.scrollTop = node.scrollTop || 0;
      if (typeof node.selectionStart === "number") {
        caret.start = node.selectionStart;
        caret.end = node.selectionEnd;
      }
    } catch (error) {}
    return caret;
  }

  function restoreCaret(node, caret) {
    if (!caret) return;
    try {
      if (caret.start !== null && typeof node.setSelectionRange === "function") {
        node.setSelectionRange(caret.start, caret.end);
      }
      if (caret.scrollTop) node.scrollTop = caret.scrollTop;
    } catch (error) {}
  }

  function signature(node) {
    var value = "";
    var start = "";
    var end = "";
    try { value = String(node.value === undefined ? "" : node.value); } catch (error) {}
    try {
      if (typeof node.selectionStart === "number") {
        start = node.selectionStart;
        end = node.selectionEnd;
      }
    } catch (error) {}
    return value + "\u0000" + start + ":" + end;
  }

  function create(environment) {
    environment = environment || {};
    var doc = environment.document || (typeof document === "undefined" ? null : document);
    var win = environment.window || root || {};
    var now = environment.now || function () { return Date.now(); };
    var schedule = environment.setTimeout || function (fn, ms) { return win.setTimeout(fn, ms); };
    var cancel = environment.clearTimeout || function (id) {
      try { win.clearTimeout(id); } catch (error) {}
    };
    var state = {
      composing: false,
      compositionSince: 0,
      compositionAlive: false,
      probeId: null,
      probeField: null,
      probeSign: "",
      suspect: false,
      repairing: false,
      lastRepair: null,
      repairs: 0,
      bindings: 0
    };

    function clearProbe() {
      if (state.probeId !== null) cancel(state.probeId);
      state.probeId = null;
      state.probeField = null;
    }

    function repair(field, reason) {
      if (!field || !isEditable(field) || state.repairing) return false;
      if (doc && doc.activeElement !== field) return false;
      if (field.disabled === true) return false;
      var stamp = now();
      if (state.lastRepair !== null && stamp - state.lastRepair < REPAIR_GAP_MS) return false;
      state.lastRepair = stamp;
      state.repairs += 1;
      state.repairReason = reason || "unknown";
      state.suspect = false;
      state.composing = false;
      state.compositionAlive = false;
      clearProbe();
      state.repairing = true;
      var caret = readCaret(field);
      var toggle = field.disabled !== undefined;
      try { field.blur(); } catch (error) {}
      if (toggle) {
        try {
          field.disabled = true;
          if (typeof field.offsetHeight === "number") void field.offsetHeight;
        } catch (error) {}
      }
      schedule(function () {
        try {
          if (toggle) field.disabled = false;
          field.focus();
          restoreCaret(field, caret);
        } catch (error) {}
        state.repairing = false;
      }, 0);
      return true;
    }

    function armProbe(field) {
      clearProbe();
      state.probeField = field;
      state.probeSign = signature(field);
      var started = now();
      state.probeId = schedule(function () {
        state.probeId = null;
        var target = state.probeField;
        state.probeField = null;
        if (!target || state.composing || state.repairing) return;
        if (doc && doc.activeElement !== target) return;
        if (signature(target) !== state.probeSign) return;
        if (now() - started < STUCK_DELAY_MS) return;
        repair(target, "stuck");
      }, STUCK_DELAY_MS);
    }

    function onKeyDown(field, event) {
      if (state.repairing) return;
      var imeKey = !!(event && (event.keyCode === 229 || event.which === 229 || event.isComposing === true));
      if (!imeKey) {
        clearProbe();
        return;
      }
      if (state.composing) {
        if (!state.compositionAlive && now() - state.compositionSince >= STUCK_COMPOSITION_MS) repair(field, "composition");
        return;
      }
      armProbe(field);
    }

    function bind(field) {
      if (!isEditable(field) || typeof field.addEventListener !== "function") return false;
      if (field.__aigcImeGuard === true) return false;
      field.__aigcImeGuard = true;
      state.bindings += 1;
      field.addEventListener("compositionstart", function () {
        state.composing = true;
        state.compositionSince = now();
        state.compositionAlive = false;
        clearProbe();
      });
      field.addEventListener("compositionupdate", function () {
        state.compositionAlive = true;
      });
      field.addEventListener("compositionend", function () {
        state.composing = false;
        state.compositionAlive = false;
        clearProbe();
      });
      field.addEventListener("input", function () {
        state.suspect = false;
        clearProbe();
      });
      field.addEventListener("blur", function () {
        state.composing = false;
        state.compositionAlive = false;
        clearProbe();
      });
      field.addEventListener("focus", function () {
        if (state.suspect) repair(field, "focusin");
      });
      field.addEventListener("keydown", function (event) {
        onKeyDown(field, event);
      });
      field.addEventListener("mousedown", function () {
        if (!state.suspect) return;
        schedule(function () { repair(field, "click"); }, 0);
      });
      return true;
    }

    function onWindowBlur() {
      state.composing = false;
      state.compositionAlive = false;
      clearProbe();
      if (doc && isEditable(doc.activeElement)) state.suspect = true;
    }

    function onWindowFocus() {
      var field = doc && isEditable(doc.activeElement) ? doc.activeElement : null;
      if (field) repair(field, "activate");
    }

    if (win && typeof win.addEventListener === "function") {
      win.addEventListener("blur", onWindowBlur);
      win.addEventListener("focus", onWindowFocus);
    }
    if (doc && typeof doc.addEventListener === "function") {
      doc.addEventListener("visibilitychange", function () {
        if (doc.visibilityState && doc.visibilityState !== "visible") {
          state.suspect = true;
          clearProbe();
          return;
        }
        var field = isEditable(doc.activeElement) ? doc.activeElement : null;
        if (field) repair(field, "visible");
      });
    }

    return {
      bind: bind,
      repair: repair,
      reset: function () {
        clearProbe();
        state.composing = false;
        state.compositionAlive = false;
        state.suspect = false;
      },
      stats: function () {
        return { repairs: state.repairs, bindings: state.bindings, suspect: state.suspect,
          composing: state.composing, repairing: state.repairing, reason: state.repairReason || "" };
      }
    };
  }

  var api = { create: create, isEditable: isEditable };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.AIGCImeGuard = api;
})(typeof window !== "undefined" ? window : this);
