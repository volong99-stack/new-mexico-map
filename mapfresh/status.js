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
    '<div id="mf-scroll"><table><thead><tr><th>Source and layer</th><th>Installed data</th><th>Checked</th><th>Result</th></tr></thead><tbody></tbody></table></div>' +
    '<footer>Each tab keeps one data version. Reload to open a verified update. Times are in UTC.</footer>';
  const packaged = document.getElementById("nmPackagedLine");
  if (packaged) box.querySelector("footer").append(packaged);
  document.body.appendChild(box);
  const q = selector => box.querySelector(selector);
  const choices = ["All statuses", "FRESH", "UPDATED", "STALE", "UNAVAILABLE", "UNVERIFIABLE", "Checking"];
  choices.forEach(label => q("select").add(new Option(label, label)));
  bar.onclick = () => { box.showModal(); render(); };
  q("#mf-close").onclick = () => box.close();
  q("input").oninput = q("select").onchange = () => { q("#mf-scroll").scrollTop = 0; render(); };
  let feed = {}, banner = "", failed = false, reload = "";
  const validTime = text => {
    if (typeof text !== "string" || !text.includes("T")) return false;
    const age = Date.now() - Date.parse(text);
    return Number.isFinite(age) && age >= -300000 && age <= 24 * 3600000;
  };
  function rowFor(s) {
    const row = feed.rows?.[s.id];
    if (row && choices.slice(1, 6).includes(row.status) && row.checked) {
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
    const hint = [counts.STALE && counts.STALE + " stale", counts.UNAVAILABLE && counts.UNAVAILABLE + " unavailable",
      counts.UPDATED && counts.UPDATED + " updated", counts.Checking && counts.Checking + " checking"].filter(Boolean).join(" · ");
    barTitle.textContent = "Data freshness" + (hint ? " · " + hint : " · " + list.length + " sources");
    barDetail.textContent = [reload, warning, failed && banner].filter(Boolean).join(" · ") ||
      banner || "View check times and installed versions";
    bar.title = banner || "View sources and revision details";
    if (failed && local) {
      barTitle.textContent = "Data freshness \u00b7 Local check unavailable";
      barDetail.textContent = warning || "Open for local helper instructions";
    }
    bar.classList.toggle("mf-warn", !!(warning || counts.STALE || counts.UNAVAILABLE));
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
  function ingest(data) {
    if (data.schema !== 1 || !data.rows || ![data.active, data.base].includes(version.id))
      throw Error("The check belongs to another map version. Reload to check this edition.");
    if (!local) {
      if (!data.complete || !validTime(data.completed))
        throw Error("The published check is incomplete, missing or over 24 hours old.");
      banner = "Last runner check · " + fmt(data.completed) + ". This site reads a same-origin manifest.";
    }
    feed = data;
    reload = data.complete && data.active !== version.id && Object.values(data.rows).some(r => r.status === "UPDATED")
      ? "A verified version is available on reload." : "";
    render();
  }
  async function check() {
    try {
      if (!local) {
        const r = await fetch("mapfresh/status.json", {cache:"no-store", signal:AbortSignal.timeout(12000)});
        if (!r.ok) throw Error("No published freshness manifest is available.");
        ingest(await r.json());
        return;
      }
      const settings = () => new Promise((ok, reject) => {
        const script = el("script");
        script.onload = () => ok(window.NMFreshLocal);
        script.onerror = () => reject(Error("The local helper is not configured."));
        script.src = "mapfresh/local.js?" + Date.now();
        document.head.appendChild(script);
      });
      let config;
      const request = async action => {
        const response = await fetch("http://127.0.0.1:" + config.port + "/" + action, {
          method:"POST", cache:"no-store", credentials:"omit", body:config.key,
          signal:AbortSignal.timeout(10000)
        });
        if (!response.ok) throw Error("Local helper could not check the installed version.");
        return response.json();
      };
      let data;
      for (let attempt = 0; attempt < 3; ++attempt) {
        try {
          if (!config) config = await settings();
          if (!config || !/^[a-f0-9]{64}$/.test(config.key) || !Number.isInteger(config.port) ||
              config.port < 1024 || config.port > 65535) throw Error("Missing local helper settings.");
          data = await request("check");
          break;
        }
        catch (e) { if (attempt === 2) throw e; await pause(1200); }
      }
      const id = data.run;
      while (true) {
        if (data.failure) throw Error(data.failure);
        ingest(data);
        if (data.complete) break;
        await pause(2200);
        data = await request("state/" + id);
      }
    } catch (err) {
      feed = {};
      failed = true;
      reload = "";
      banner = local ? "Local check unavailable. Run mapfresh/Start checks.pyw and reload. " + err.message :
        "Check unavailable. " + err.message;
      render();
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
