/* Public OSE overlay mount (Atlas, 2026-12-28).
 * The public page still calls NMIntegratedLayers.mount, but
 * Integrated-Map-QA/integrated-layers-support.js was removed in an earlier cleanup.
 * This file mounts only the OSE water-diversion control, using the same card title
 * and NMOSEIntegrated.mount wiring that Part 20 uses. It does not restore the
 * formation, 3D, pressure, or other support cards from that removed module.
 */
(function (global) {
  "use strict";
  if (global.NMIntegratedLayers) return;
  global.NMIntegratedLayers = {
    mount(api) {
      const { L, map, panel, report, loadScript } = api;
      const oseRoot = document.createElement("details");
      oseRoot.className = "nm-integrated-card";
      const summary = document.createElement("summary");
      summary.textContent = "OSE water diversions";
      oseRoot.append(summary);
      panel.append(oseRoot);

      const picks = [];
      const enabled = new Map();
      function onOverlay(label, isOn, g) {
        if (isOn) enabled.set(label, g || enabled.get(label) || null);
        else enabled.delete(label);
        api.onLayers?.([...enabled.keys()]);
        global.NMClickPanelUI?.refresh?.();
      }
      function registerPicker(fn) { picks.push(fn); }
      function invalidate(owner) {
        const note = document.createElement("div");
        note.textContent = "The previously selected record is outside the current filter.";
        report(note, null);
      }
      function selectedReport(node, row) {
        report(node, row);
        if (row && typeof row === "object" && !row.source_id) {
          try { Object.defineProperty(row, "source_id", {value: "ose", configurable: true}); }
          catch (e) { /* The detail still names the OSE source when the row cannot be extended. */ }
        }
        global.NMPointDetails?.enrich?.(node, row);
      }
      const module = global.NMOSEIntegrated;
      if (!module) {
        const missing = document.createElement("div");
        missing.textContent = "Module unavailable. No locations are inferred.";
        oseRoot.append(missing);
      } else {
        module.mount({
          map,
          panel: oseRoot,
          L,
          report: (node, owner, record) => selectedReport(node, record || null),
          onOverlay,
          registerPicker,
          loadScript,
          onInvalidate: invalidate
        });
      }
      function pick(pt) {
        const all = picks.flatMap(fn => { try { return fn(pt) || []; } catch { return []; } });
        return all.map(hit => ({ ...hit, pointFeature: true }));
      }
      return {
        pick,
        mode: () => "map",
        activeSurface: () => null,
        gridSummary: () => {},
        clearOwner: () => {}
      };
    }
  };
})(window);
