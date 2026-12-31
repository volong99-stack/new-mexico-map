/* NMPaneDrag — classic pointer-drag for a positioned pane.
   Plain <script> global (NMPaneDrag) and CommonJS (module.exports).
   No panel content. Position is written only on the pane element. */
(function (root) {
  'use strict';

  var INTERACTIVE_TAGS = {
    button: true,
    input: true,
    select: true,
    textarea: true,
    a: true,
    label: true
  };

  function lookupAttr(attrs, name) {
    if (!attrs || typeof attrs !== 'object') return undefined;
    if (Object.prototype.hasOwnProperty.call(attrs, name)) return attrs[name];
    var keys = Object.keys(attrs);
    var want = name.toLowerCase();
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].toLowerCase() === want) return attrs[keys[i]];
    }
    return undefined;
  }

  function matchesInteractive(tag, attrs) {
    var t = String(tag == null ? '' : tag).toLowerCase();
    if (INTERACTIVE_TAGS[t]) return true;
    var editable = lookupAttr(attrs, 'contenteditable');
    if (editable != null) {
      var flag = String(editable).toLowerCase();
      if (flag === 'true' || flag === '') return true;
    }
    if (lookupAttr(attrs, 'data-no-drag') !== undefined) return true;
    return false;
  }

  function isFakeNode(node) {
    if (!node || typeof node !== 'object') return false;
    return Object.prototype.hasOwnProperty.call(node, 'tag')
      || Object.prototype.hasOwnProperty.call(node, 'attrs')
      || Object.prototype.hasOwnProperty.call(node, 'parent');
  }

  function nodeTag(node) {
    if (!node) return '';
    if (isFakeNode(node)) return node.tag == null ? '' : node.tag;
    return node.tagName == null ? '' : node.tagName;
  }

  function nodeAttrs(node) {
    if (!node) return {};
    if (isFakeNode(node)) return node.attrs || {};
    if (node.attributes && typeof node.attributes.length === 'number') {
      var attrs = {};
      for (var i = 0; i < node.attributes.length; i++) {
        var a = node.attributes[i];
        if (a && a.name) attrs[a.name] = a.value;
      }
      return attrs;
    }
    return {};
  }

  function nodeParent(node) {
    if (!node) return null;
    if (isFakeNode(node)) return node.parent || null;
    return node.parentElement || null;
  }

  /* Pure parent walk. Fake shape is {tag, attrs, parent}. DOM elements also work. */
  function eventStartsDrag(target, handle) {
    var node = target;
    if (node && !isFakeNode(node) && node.nodeType === 3 && node.parentElement) {
      node = node.parentElement;
    }
    var guard = 0;
    while (node && guard++ < 1000) {
      if (matchesInteractive(nodeTag(node), nodeAttrs(node))) return false;
      if (node === handle) return true;
      node = nodeParent(node);
    }
    return false;
  }

  /* Keep rect fully inside view. Oversized on an axis pins that axis to the view origin. */
  function clampToViewport(rect, view) {
    var x = rect && typeof rect.x === 'number' ? rect.x : 0;
    var y = rect && typeof rect.y === 'number' ? rect.y : 0;
    var w = rect && typeof rect.w === 'number' ? rect.w : 0;
    var h = rect && typeof rect.h === 'number' ? rect.h : 0;
    var vx = view && typeof view.x === 'number' ? view.x : 0;
    var vy = view && typeof view.y === 'number' ? view.y : 0;
    var vw = view && typeof view.w === 'number' ? view.w : 0;
    var vh = view && typeof view.h === 'number' ? view.h : 0;
    var nx;
    var ny;
    if (w > vw) nx = vx;
    else nx = Math.min(Math.max(x, vx), vx + vw - w);
    if (h > vh) ny = vy;
    else ny = Math.min(Math.max(y, vy), vy + vh - h);
    return { x: nx, y: ny };
  }

  function pxNumber(value, fallback) {
    if (value == null || value === '' || value === 'auto') return fallback;
    var n = parseFloat(value);
    return n === n ? n : fallback;
  }

  function readViewport(opts) {
    var v = null;
    if (opts && typeof opts.getViewport === 'function') v = opts.getViewport();
    if (!v) {
      return {
        x: 0,
        y: 0,
        w: window.innerWidth,
        h: window.innerHeight
      };
    }
    return {
      x: typeof v.x === 'number' ? v.x : 0,
      y: typeof v.y === 'number' ? v.y : 0,
      w: typeof v.w === 'number' ? v.w : window.innerWidth,
      h: typeof v.h === 'number' ? v.h : window.innerHeight
    };
  }

  /* Browser-only. left/top stay on the pane after pointerup until the next drag. */
  function attachDrag(pane, handle, opts) {
    if (!pane || !handle || typeof handle.addEventListener !== 'function') {
      return function () {};
    }
    if (typeof window === 'undefined') return function () {};

    var drag = null;

    function ensureAbsolute() {
      var position = '';
      if (window.getComputedStyle) {
        position = window.getComputedStyle(pane).position || '';
      } else if (pane.style) {
        position = pane.style.position || '';
      }
      if (!position || position === 'static') {
        var left = pane.offsetLeft || 0;
        var top = pane.offsetTop || 0;
        pane.style.position = 'absolute';
        if (!pane.style.left || pane.style.left === 'auto') pane.style.left = left + 'px';
        if (!pane.style.top || pane.style.top === 'auto') pane.style.top = top + 'px';
      }
    }

    function onPointerDown(e) {
      if (!e || !eventStartsDrag(e.target, handle)) return;
      if (e.isPrimary === false) return;
      if (typeof e.button === 'number' && e.button !== 0) return;

      ensureAbsolute();
      var rect = pane.getBoundingClientRect();
      drag = {
        pointerId: e.pointerId,
        originClientX: e.clientX,
        originClientY: e.clientY,
        originViewX: rect.left,
        originViewY: rect.top,
        originLeft: pxNumber(pane.style.left, pane.offsetLeft || rect.left),
        originTop: pxNumber(pane.style.top, pane.offsetTop || rect.top)
      };

      if (typeof handle.setPointerCapture === 'function' && e.pointerId != null) {
        try { handle.setPointerCapture(e.pointerId); } catch (err) { /* already released */ }
      }
      if (typeof e.preventDefault === 'function') e.preventDefault();
    }

    function onPointerMove(e) {
      if (!drag || !e) return;
      if (e.pointerId != null && drag.pointerId != null && e.pointerId !== drag.pointerId) return;

      var rect = pane.getBoundingClientRect();
      var viewX = drag.originViewX + (e.clientX - drag.originClientX);
      var viewY = drag.originViewY + (e.clientY - drag.originClientY);
      var clamped = clampToViewport(
        { x: viewX, y: viewY, w: rect.width, h: rect.height },
        readViewport(opts)
      );
      /* Delta from the pointer-down viewport position keeps the pane's own
         left/top coordinate space (offset parent), not a child's. */
      pane.style.left = (drag.originLeft + (clamped.x - drag.originViewX)) + 'px';
      pane.style.top = (drag.originTop + (clamped.y - drag.originViewY)) + 'px';
    }

    function onPointerUp(e) {
      if (!drag) return;
      if (e && e.pointerId != null && drag.pointerId != null && e.pointerId !== drag.pointerId) return;
      if (e && typeof handle.releasePointerCapture === 'function' && e.pointerId != null) {
        try { handle.releasePointerCapture(e.pointerId); } catch (err) { /* not captured */ }
      }
      drag = null;
      /* left/top remain on pane.style until a later drag overwrites them. */
    }

    handle.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);

    return function detach() {
      drag = null;
      handle.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }

  const api = {
    eventStartsDrag: eventStartsDrag,
    matchesInteractive: matchesInteractive,
    clampToViewport: clampToViewport,
    attachDrag: attachDrag
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.NMPaneDrag = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
