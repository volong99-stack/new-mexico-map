/* Source update flag for a clicked point. The last pull is on the record. */
(() => {
  "use strict";
  function entry(sourceId) {
    const all = window.NM_SOURCE_FLAGS;
    if (!all || !all.sources || !sourceId) return null;
    return all.sources[sourceId] || null;
  }
  function show(parent, sourceId, record) {
    if (!parent) return null;
    const row = entry(sourceId);
    const updated = !!row && (row.disposition === "updated" || row.status === "UPDATED");
    const indexed = !!row && !updated && (row.disposition === "indexed" || row.status === "INDEXED");
    const flag = {
      sourceId: sourceId || "",
      disposition: row ? row.disposition || (updated ? "updated" : indexed ? "indexed" : "flagged") : "flagged",
      status: row ? row.status : "FLAGGED",
      reason: row ? row.reason || "" : "Source update flag: not recorded for this point.",
      vintage: row ? (row.vintage || row.retrieved || "No verified vintage is recorded") : "No verified vintage is recorded",
      checked: row ? row.checked || "" : "",
      updated,
      indexed
    };
    if (record && typeof record === "object") {
      try { Object.defineProperty(record, "sourceFlag", {value: flag, configurable: true}); }
      catch (e) { /* A frozen geometry property still shows the flag in the detail. */ }
    }
    const node = document.createElement("div");
    node.className = "nm-source-flag";
    node.dataset.sourceFlag = flag.sourceId;
    node.dataset.disposition = flag.disposition;
    const head = document.createElement("strong");
    head.textContent = updated
      ? "Source updated on the last run"
      : indexed
        ? "Source counted and indexed: not updated on the last run"
        : "Source flagged: not updated on the last run";
    node.append(head);
    const reason = document.createElement("span");
    reason.textContent = flag.reason;
    const vintage = document.createElement("span");
    vintage.textContent = "Last verified vintage: " + flag.vintage;
    node.append(reason, vintage);
    if (updated) {
      const counts = document.createElement("span");
      const added = row.added == null ? 0 : row.added;
      const backfilled = row.backfilled == null ? 0 : row.backfilled;
      const corrected = row.corrected == null ? 0 : row.corrected;
      counts.textContent = "Added " + added + ", backfilled " + backfilled + ", corrected " + corrected + ".";
      node.append(counts);
    } else if (indexed) {
      const counts = document.createElement("span");
      const sourceCount = row.sourceCount == null ? "not recorded" : row.sourceCount;
      const installedCount = row.installedCount == null ? "not recorded" : row.installedCount;
      const difference = row.difference == null ? "not recorded" : row.difference;
      const hash = row.indexHash || "not recorded";
      let text = "Source count " + sourceCount + ", installed count " + installedCount
        + ", difference " + difference + ". Index " + hash + ".";
      if (row.sourceNotInstalled == null || row.installedNotInSource == null) {
        text += " " + ((row.counts && row.counts.indexLimit) || "Individual missing keys were not estimated.");
      } else {
        text += " Source keys not installed: " + row.sourceNotInstalled
          + ". Installed keys not in the source: " + row.installedNotInSource + ".";
      }
      counts.textContent = text;
      node.append(counts);
    }
    parent.append(node);
    return node;
  }
  window.NMSourceFlag = {show, entry};
})();
