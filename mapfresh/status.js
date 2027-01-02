(() => {
  "use strict";
  const version = JSON.parse(document.getElementById("nm-version").textContent);
  const all = version.sources;
  const local = location.protocol === "file:";
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const fmt = text => typeof text === "string" && text.includes("T") && !isNaN(Date.parse(text))
    ? new Date(text).toISOString().replace("T", " ").slice(0, 19) + " UTC" : text || "Not recorded";
  const bar = el("button", null, "mf-open");
  bar.id = "dataFreshnessLine";
  bar.type = "button";
  bar.setAttribute("aria-haspopup", "dialog");
  const barTitle = el("strong", "Data freshness");
  const barDetail = el("span", "Checking sources in the background");
  bar.append(barTitle, barDetail);
  const host = document.querySelector("#side .nm-view-switcher") || document.querySelector("#side h1");
  host.after(bar);
  const box = el("dialog");
  box.id = "mf-panel";
  box.setAttribute("aria-labelledby", "mf-title");
  box.innerHTML = '<header><div><h2 id="mf-title">Data freshness</h2><p id="mf-summary"></p></div><button type="button" id="mf-close">Close</button></header>' +
    '<div id="mf-alert" role="status"></div><div id="mf-tools"><input type="search" placeholder="Find a source or layer" aria-label="Find a source or layer"><select aria-label="Filter by status"></select><span></span></div>' +
    '<div id="mf-scroll"><table><thead><tr><th>Source and layer</th><th>Installed vintage</th><th>Last check</th><th>Result</th></tr></thead><tbody></tbody></table></div>' +
    '<footer>Each tab keeps one data version. Reload to open a verified update. Times are in UTC.</footer>';
  const packaged = document.getElementById("nmPackagedLine");
  if (packaged) box.querySelector("footer").append(packaged);
  document.body.appendChild(box);
  const q = selector => box.querySelector(selector);
  const choices = ["All statuses", "UPDATED", "INDEXED", "FLAGGED", "STALE", "UNAVAILABLE", "UNVERIFIABLE", "FRESH", "Checking"];
  const known = new Set(choices.slice(1, 8));
  choices.forEach(label => q("select").add(new Option(label, label)));
  bar.onclick = () => { box.showModal(); render(); };
  q("#mf-close").onclick = () => box.close();
  q("input").oninput = q("select").onchange = () => { q("#mf-scroll").scrollTop = 0; render(); };
  let feed = {}, banner = "", failed = false, reload = "", generation = 0;
  const validTime = text => {
    if (typeof text !== "string" || !text.includes("T")) return false;
    const age = Date.now() - Date.parse(text);
    return Number.isFinite(age) && age >= -300000 && age <= 24 * 3600000;
  };
  function rowFor(s) {
    const row = feed.rows?.[s.id];
    if (row && known.has(row.status) && row.checked) {
      if (!validTime(row.checked)) return {status:"UNAVAILABLE", checked:row.checked,
        reason:"Source check is over 24 hours old or has an invalid timestamp."};
      return row;
    }
    if (s.kind === "manual") return {status:"UNVERIFIABLE", reason:s.reason, checked:null};
    if (failed || feed.complete) return {status:"UNAVAILABLE", reason:failed ? banner : "No current check result."};
    return {status:"Checking", reason:"Using the installed version."};
  }
  function render() {
    const list = all.map(s => [s, rowFor(s)]);
    const counts = {};
    for (const [, r] of list) counts[r.status] = 1 + (counts[r.status] || 0);
    const warning = counts.UNVERIFIABLE ? "Warning · " + counts.UNVERIFIABLE + " sources cannot be verified" : "";
    const hint = [counts.UPDATED && counts.UPDATED + " updated", counts.INDEXED && counts.INDEXED + " indexed",
      counts.FLAGGED && counts.FLAGGED + " flagged", counts.STALE && counts.STALE + " stale",
      counts.UNAVAILABLE && counts.UNAVAILABLE + " unavailable",
      counts.Checking && counts.Checking + " checking"].filter(Boolean).join(" · ");
    barTitle.textContent = "Data freshness" + (hint ? " · " + hint : " · " + list.length + " sources");
    const vintage = version.pins.wells?.vintage || all.find(s=>s.id==="wells")?.vintage || "unknown";
    const checked = feed.completed;
    barDetail.textContent = "Wells vintage · " + vintage.replace(/^Retrieved /,"") +
      " · Last check · " + (checked ? fmt(checked) : failed ? "unavailable" : "running");
    if (warning || reload) barDetail.textContent += " · " + (reload || warning);
    bar.title = banner || "View sources and revision details";
    if (failed && local) {
      barTitle.textContent = feed.partial ? "Data freshness · MLRS IDs only" : "Data freshness · Local check unavailable";
    }
    bar.classList.toggle("mf-warn", !!(warning || counts.FLAGGED || counts.STALE || counts.UNAVAILABLE || counts.INDEXED));
    if (!box.open) return;
    q("#mf-summary").textContent = (local ? "Local helper" : "Published checks") + " · " +
      choices.slice(1).filter(k => counts[k]).map(k => counts[k] + " " + k.toLowerCase()).join(" · ");
    q("#mf-alert").textContent = [reload, warning && warning + ". Their data may be out of date.", banner].filter(Boolean).join(" ");
    q("#mf-alert").hidden = !q("#mf-alert").textContent;
    const term = q("input").value.toLowerCase().trim();
    const chosen = q("select").value;
    const expanded = new Set([...q("tbody").querySelectorAll("details[open]")].map(d => d.closest("tr").dataset.source));
    const rows = document.createDocumentFragment();
    let total = 0;
    for (const [s, r] of list) {
      if (chosen !== choices[0] && r.status !== chosen) continue;
      if (![s.id, s.label, ...s.layers].join(" ").toLowerCase().includes(term)) continue;
      const tr = el("tr"), source = el("td"), installed = el("td"), result = el("td");
      tr.dataset.source = s.id;
      source.append(el("strong", s.label), el("small", s.layers.join(" · ")));
      const pin = version.pins[s.id] || {};
      const vintage = pin.vintage || s.vintage || "Vintage unknown";
      if (!vintage.startsWith("Retrieved ") || !s.retrieved) installed.append(el("span", vintage));
      const period = pin.period || s.period;
      if (period && !vintage.includes(period)) installed.append(el("small", "Period · " + period));
      if (pin.retrieved || s.retrieved || !s.vintage) installed.append(el("small", "Retrieved · " + fmt(pin.retrieved || s.retrieved)));
      const stamp = el("td", r.checked ? fmt(r.checked) : "No check yet");
      if (r.signal?.modified && !/^\d{14}/.test(r.signal.modified)) stamp.append(el("small", "Source modified · " + r.signal.modified));
      result.append(el("b", r.status, "mf-badge mf-" + r.status), el("small", r.reason || ""));
      const detail = el("details");
      const evidence = (label, value) => {
        if (value != null && value !== "") detail.append(el("small", label + " " + value));
      };
      const sig = r.signal || {};
      evidence("Source SHA-256", sig.sha256);
      evidence("Ordered IDs SHA-256", sig.idsSha256);
      evidence("Archive member SHA-256", sig.memberSha256);
      const n = sig.count ?? sig.rowCount;
      if (n != null) detail.append(el("small", n.toLocaleString() + " source records"));
      evidence("Source bytes", sig.bytes?.toLocaleString());
      if (sig.modified && /^\d{14}/.test(sig.modified)) {
        const t=String(sig.modified);
        evidence("FTP modified", t.slice(0,4)+"-"+t.slice(4,6)+"-"+t.slice(6,8)+" "+t.slice(8,10)+":"+t.slice(10,12)+":"+t.slice(12,14)+" UTC");
      }
      evidence("Installed projection SHA-256", s.projectionSha256);
      if (s.fileCount) detail.append(el("small", s.fileCount.toLocaleString() + (s.fileCount===1 ? " linked map file" : " linked map files")));
      if (s.installedCount != null) evidence("Installed layer records", s.installedCount.toLocaleString());
      const counts = Object.entries(r.counts || {});
      if (counts.length) {
        const files=counts.filter(([name]) => /\.[a-z0-9]+$/i.test(name)).length;
        if (files) detail.append(el("small", files + (files === 1 ? " file verified" : " files verified")));
        for (const [k, n] of counts) detail.append(el("small", k + " · " + n));
      }
      const installedSha = pin.sha256 || s.sha256, installedIds = pin.idsSha256 || s.idsSha256;
      if (installedSha !== sig.sha256) evidence("Installed source SHA-256", installedSha);
      if (installedIds !== sig.idsSha256) evidence("Installed IDs SHA-256", installedIds);
      if (n == null) evidence("Installed source records", pin.count ?? pin.rowCount ?? s.sourceCount ?? s.rowCount);
      if (!counts.length && pin.counts) for (const [k, value] of Object.entries(pin.counts)) evidence("Installed " + k, value);
      if (detail.childElementCount) {
        detail.prepend(el("summary", "Revision evidence"));
        detail.open = expanded.has(s.id);
        result.append(detail);
      }
      tr.append(source, installed, stamp, result);
      rows.append(tr);
      ++total;
    }
    q("tbody").replaceChildren(rows);
    q("#mf-tools span").textContent = total + " of " + list.length;
  }
  const pause = ms => new Promise(done => setTimeout(done, ms));
  const sourceIds = new Set(all.map(s => s.id));
  function ingest(data) {
    const updated = Object.values(data.rows || {}).some(r => r.status === "UPDATED");
    if (data.complete && !validTime(data.completed))
      throw Error("The check time is missing, in the future or over 24 hours old.");
    if (data.complete && Object.keys(data.rows || {}).length !== all.length)
      throw Error("The check does not cover all registered sources.");
    if (data.schema !== 1 || !data.rows || typeof data.complete !== "boolean" ||
        !/^[a-f0-9]{24}$/.test(data.active) || !/^[a-f0-9]{24}$/.test(data.base) ||
        (local ? data.base : data.active) !== version.id ||
        Object.keys(data.rows).some(k => !sourceIds.has(k)) ||
        (data.active !== data.base && (!updated || !data.complete ||
          all.some(s => !known.has(data.rows[s.id]?.status) || !validTime(data.rows[s.id]?.checked)))) ||
        (updated && data.active === data.base))
      throw Error("The check belongs to another map version. Reload to check this edition.");
    if (!local) {
      if (!data.complete) throw Error("The published check is incomplete.");
      banner = "Last runner check · " + fmt(data.completed) + ". This site reads a same-origin manifest.";
    }
    feed = data;
    // Keep new clicks in this open tab consistent with the completed check.
    // Vintage belongs to the version displayed here, even if a reload is offered.
    if (data.complete) {
      const sources = {};
      for (const s of all) {
        const r = data.rows[s.id], pin = version.pins[s.id] || {}, counts = r.counts || {};
        sources[s.id] = {...counts, ...r, added: counts.inserted,
          vintage: pin.vintage || s.vintage, retrieved: pin.retrieved || s.retrieved};
      }
      window.NM_SOURCE_FLAGS = {schema:1, run:data.run, checked:data.completed, sources};
    }
    reload = data.complete && data.active !== version.id && Object.values(data.rows).some(r => r.status === "UPDATED")
      ? "A verified version is available on reload." : "";
    render();
  }
  async function compareIds(pass) {
    if (!window.NMNationalCases) return;
    const rows = {};
    await Promise.allSettled(["leases","agreements","participating"].map(async slot => {
      const s = all.find(s => s.id === "mlrs_" + slot);
      const signal = await NMNationalCases.census(slot);
      const same = s.idsSha256 === signal.idsSha256 && s.sourceCount === signal.count;
      rows[s.id] = {signal, checked:new Date().toISOString(), status:same?"UNVERIFIABLE":"STALE",
        reason:same?"Live IDs match. Attributes and geometry require the full local check.":
          "Live IDs differ from the installed edition. The packaged layer remains in use."};
    }));
    if (pass !== generation || !Object.keys(rows).length) return;
    feed = {rows,partial:true,completed:new Date().toISOString()};
    banner = "Only New Mexico MLRS IDs were compared. " + banner;
    render();
  }
  async function check() {
    const pass = ++generation;
    try {
      if (!local) {
        const r = await fetch("mapfresh/status.json", {cache:"no-store", signal:AbortSignal.timeout(12000)});
        if (!r.ok) throw Error("No published freshness manifest is available.");
        const data = await r.json();
        if (pass === generation) ingest(data);
        return;
      }
      const settings = name => new Promise((ok, reject) => {
        const script = el("script");
        script.onload = () => ok(window[name === "local" ? "NMFreshLocal" : "NMFreshSession"]);
        script.onerror = () => reject(Error("The local helper is not configured."));
        script.src = "mapfresh/" + name + ".js?" + Date.now();
        document.head.appendChild(script);
      });
      let config;
      const request = async action => {
        const response = await fetch("http://127.0.0.1:" + config.port + "/" + action, {
          method:"POST", cache:"no-store", credentials:"omit", body:config.key,
          signal:AbortSignal.timeout(10000)
        });
        if (response.status === 409) throw Error("Map edition mismatch. Reload the active edition.");
        if (!response.ok) throw Error("Local helper could not check the installed version.");
        return response.json();
      };
      let data;
      for (let attempt = 0; attempt < 3; ++attempt) {
        try {
          if (!config) {
            const cfg = await settings("local");
            if (cfg?.schema !== 1 || cfg.port !== 49374) throw Error("Invalid check configuration.");
            const folder = decodeURIComponent(new URL(".", location.href).pathname).toLowerCase();
            const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(folder));
            const copy = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,"0")).join("");
            const ready = await fetch("http://127.0.0.1:" + cfg.port + "/ready/" + copy, {
              cache:"no-store", credentials:"omit", signal:AbortSignal.timeout(3000)
            });
            if (ready.status !== 204) throw Error("The checker is unavailable.");
            const key = await settings("session");
            delete window.NMFreshSession;
            config = {port:cfg.port, key};
          }
          if (!config || !/^[a-f0-9]{64}$/.test(config.key) || !Number.isInteger(config.port) ||
              config.port < 1024 || config.port > 65535) throw Error("Missing local helper settings.");
          data = await request("check/" + version.id);
          break;
        }
        catch (e) { if (attempt === 2 || config) throw e; await pause(1200); }
      }
      const id = data.run;
      if (!/^[a-f0-9]{24}$/.test(id)) throw Error("Invalid check session.");
      while (true) {
        if (pass !== generation) return;
        if (data.failure) throw Error(data.failure);
        if (id !== data.run) throw Error("The check session changed.");
        ingest(data);
        if (data.complete) break;
        await pause(2200);
        // Heavy layer loads can outlast a poll. Retry the same job without
        // submitting another check or replacing its last verified result.
        for (let retry = 0; ; ++retry) {
          if (pass !== generation) return;
          try {
            data = await request("state/" + id);
            break;
          } catch (err) {
            if (retry >= 2 || !["AbortError", "TimeoutError", "TypeError"].includes(err.name)) throw err;
            await pause(1000 * (retry + 1));
          }
        }
      }
    } catch (err) {
      if (pass !== generation) return;
      feed = {};
      failed = true;
      reload = "";
      banner = local ? "Open with Open New Mexico Map.pyw for full local checks. " + err.message :
        "Check unavailable. " + err.message;
      const saved = window.NM_SOURCE_FLAGS;
      if (local && saved && saved.sources && Object.keys(saved.sources).length) {
        const rows = {};
        for (const [id, flag] of Object.entries(saved.sources)) {
          rows[id] = {status: flag.status, reason: flag.reason, checked: flag.checked,
            counts: flag.counts || {}, signal: flag.signal || {}, disposition: flag.disposition};
        }
        feed = {rows, complete: false, completed: saved.checked, partial: true};
        failed = false;
        banner = "Last recorded pull " + fmt(saved.checked) +
          ". Open with the helper to run another pull. An indexed or flagged source was not updated.";
        render();
      }
      render();
      if (local && !(saved && saved.sources && Object.keys(saved.sources).length)) await compareIds(pass);
    }
  }
  render();
  check();
  window.addEventListener("pageshow", e => {
    if (!e.persisted) return;
    feed = {}; banner = reload = ""; failed = false;
    render();
    check();
  });
})();
