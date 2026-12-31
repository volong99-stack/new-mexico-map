/* Classic browser legend. Visible rows come only from the model passed in. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.NMMapLegend = api;
  }
})(typeof window !== "undefined" ? window : typeof globalThis !== "undefined" ? globalThis : typeof global !== "undefined" ? global : this, function () {
  "use strict";

  function isBlankLabel(label) {
    if (label == null) return true;
    return String(label).replace(/^\s+|\s+$/g, "") === "";
  }

  function copyBreaks(breaks) {
    if (!Array.isArray(breaks)) return breaks;
    var copy = [];
    for (var i = 0; i < breaks.length; i++) {
      copy.push(breaks[i]);
    }
    return copy;
  }

  function copyEntry(entry) {
    var copy = { label: entry.label };
    if (Object.prototype.hasOwnProperty.call(entry, "color")) {
      copy.color = entry.color;
    }
    if (Object.prototype.hasOwnProperty.call(entry, "breaks")) {
      copy.breaks = copyBreaks(entry.breaks);
    }
    return copy;
  }

  function legendModel(layers) {
    var out = [];
    if (!Array.isArray(layers)) return { layers: out };
    for (var i = 0; i < layers.length; i++) {
      var layer = layers[i];
      if (!layer || layer.on !== true) continue;
      if (!Array.isArray(layer.entries) || layer.entries.length === 0) continue;
      var entries = [];
      for (var j = 0; j < layer.entries.length; j++) {
        var entry = layer.entries[j];
        if (!entry || isBlankLabel(entry.label)) continue;
        entries.push(copyEntry(entry));
      }
      if (entries.length === 0) continue;
      out.push({
        id: layer.id,
        title: layer.title,
        entries: entries
      });
    }
    return { layers: out };
  }

  function clearChildren(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
  }

  function findCard(container) {
    var kids = container.children;
    if (!kids) return null;
    for (var i = 0; i < kids.length; i++) {
      var kid = kids[i];
      if (kid && kid.classList && kid.classList.contains("legend-card")) return kid;
    }
    return null;
  }

  function entryText(entry) {
    var label = entry.label == null ? "" : String(entry.label);
    if (Array.isArray(entry.breaks) && entry.breaks.length > 0) {
      return label + " " + entry.breaks.join(", ");
    }
    return label;
  }

  function appendEntry(doc, parent, entry) {
    var row = doc.createElement("div");
    row.className = "legend-entry";
    if (entry && entry.color != null && String(entry.color) !== "") {
      var swatch = doc.createElement("span");
      swatch.className = "swatch";
      swatch.style.background = String(entry.color);
      row.appendChild(swatch);
    }
    var label = doc.createElement("span");
    label.className = "legend-label";
    label.textContent = entryText(entry || {});
    row.appendChild(label);
    parent.appendChild(row);
  }

  function appendLayer(doc, body, layer) {
    var block = doc.createElement("div");
    block.className = "legend-layer";
    var title = doc.createElement("div");
    title.className = "legend-layer-title";
    title.textContent = layer && layer.title != null ? String(layer.title) : "";
    block.appendChild(title);
    var entries = layer && Array.isArray(layer.entries) ? layer.entries : [];
    for (var i = 0; i < entries.length; i++) {
      appendEntry(doc, block, entries[i]);
    }
    body.appendChild(block);
  }

  function render(container, model) {
    if (container == null) return null;
    var doc = container.ownerDocument || (typeof document !== "undefined" ? document : null);
    if (!doc || typeof doc.createElement !== "function") return null;

    var card = findCard(container);
    if (!card) {
      card = doc.createElement("section");
      card.className = "legend-card";
      container.appendChild(card);
    } else {
      clearChildren(card);
    }

    var header = doc.createElement("header");
    header.className = "legend-header";
    header.appendChild(doc.createTextNode("Legend"));

    var button = doc.createElement("button");
    button.setAttribute("type", "button");
    button.setAttribute("data-no-drag", "");
    button.textContent = card.classList.contains("collapsed") ? "Show" : "Hide";
    button.addEventListener("click", function () {
      var collapsed = card.classList.toggle("collapsed");
      button.textContent = collapsed ? "Show" : "Hide";
    });
    header.appendChild(button);

    var body = doc.createElement("div");
    body.className = "legend-body";
    var layers = model && Array.isArray(model.layers) ? model.layers : [];
    for (var i = 0; i < layers.length; i++) {
      appendLayer(doc, body, layers[i]);
    }

    card.appendChild(header);
    card.appendChild(body);
    return { card: card, header: header, body: body };
  }

  return {
    legendModel: legendModel,
    render: render
  };
});
