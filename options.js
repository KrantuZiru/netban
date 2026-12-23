(function () {
  const N = NetBan, Store = NetBanStore;
  const $ = (id) => document.getElementById(id);
  let state = null;
  let msgTimer = 0;

  function say(text) {
    $("msg").textContent = text;
    clearTimeout(msgTimer);
    msgTimer = setTimeout(() => ($("msg").textContent = ""), 4000);
  }
  function el(tag, props, ...kids) {
    const e = Object.assign(document.createElement(tag), props || {});
    kids.forEach((k) => e.append(k));
    return e;
  }
  function shortUrl(u) {
    try { const x = new URL(u); return x.hostname + (x.pathname.length > 24 ? x.pathname.slice(0, 22) + "…" : x.pathname); } catch (e) { return u; }
  }

  function allRows() {
    const rows = [];
    Object.entries(state.bans).forEach(([domain, v]) => rows.push({ domain, reason: v.reason, source: "you", added: v.added }));
    const mine = new Set(Object.keys(state.bans));
    const allowed = new Set(state.allowed);
    state.subs.forEach((sub) => (sub.entries || []).forEach((e) => {
      if (mine.has(e.domain)) return;
      rows.push({ domain: e.domain, reason: e.reason, source: sub.url, added: sub.fetched, allowed: allowed.has(e.domain) });
    }));
    return rows;
  }

  function renderRows() {
    const q = $("filter").value.trim().toLowerCase();
    const show = $("show").value;
    const rows = allRows()
      .filter((r) => !q || r.domain.includes(q))
      .filter((r) => show === "all" || (show === "you" ? r.source === "you" : show === "subs" ? r.source !== "you" : r.reason === show))
      .sort((a, b) => (b.added || 0) - (a.added || 0) || a.domain.localeCompare(b.domain));
    const tbody = $("rows");
    tbody.replaceChildren();
    rows.forEach((r) => {
      let reasonCell;
      if (r.source === "you") {
        reasonCell = el("select", {});
        [["bad", "bad behaviour"], ["paywall", "paywall"]].forEach(([v, t]) => reasonCell.append(el("option", { value: v, textContent: t, selected: r.reason === v })));
        reasonCell.addEventListener("change", () => Store.setReason(r.domain, reasonCell.value));
      } else {
        reasonCell = el("span", { className: "tag " + r.reason, textContent: netbanReasonLabel(r.reason) });
      }
      const btn = r.allowed
        ? el("button", { textContent: "Ban again", onclick: () => Store.ban(r.domain, r.reason) })
        : el("button", { className: "danger", textContent: r.source === "you" ? "Unban" : "Allow for me", onclick: () => Store.unban(r.domain) });
      const dom = el("td", { className: "dom" }, r.allowed ? el("span", { className: "dim", textContent: r.domain + " (allowed)" }) : r.domain);
      tbody.append(el("tr", {},
        dom,
        el("td", {}, reasonCell),
        el("td", { className: "dim", textContent: r.source === "you" ? "you" : shortUrl(r.source), title: r.source }),
        el("td", { className: "dim", textContent: r.added ? new Date(r.added).toLocaleDateString() : "" }),
        el("td", { className: "act" }, btn)));
    });
    $("empty").hidden = rows.length > 0;
    $("hint").textContent = Store.allBanned(state).size + " sites banned";
  }

  function renderSubs() {
    const box = $("subs");
    box.replaceChildren();
    if (!state.subs.length) box.append(el("div", { className: "dim", textContent: "No subscriptions. Paste the link to a shared NetBan list (for example a raw GitHub file)." }));
    state.subs.forEach((sub) => {
      const info = sub.error
        ? el("span", { className: "err", textContent: sub.error })
        : el("span", { className: "dim", textContent: (sub.domains || []).length + " sites" + (sub.fetched ? " · updated " + new Date(sub.fetched).toLocaleString() : " · not fetched yet") });
      box.append(el("div", { className: "sub" },
        el("div", { className: "u", textContent: sub.url }),
        el("div", { className: "bar" }, info, el("span", { style: "flex:1" }),
          el("button", { className: "danger", textContent: "Remove", onclick: () => Store.removeSub(sub.url) }))));
    });
  }

  async function render() {
    state = await netbanApplyFont();
    $("newFont").checked = !!state.settings.newFont;
    renderRows();
    renderSubs();
  }

  $("filter").addEventListener("input", renderRows);
  $("show").addEventListener("change", renderRows);

  $("add").addEventListener("click", async () => {
    const text = $("paste").value;
    // Lines without their own "# reason" take the picker's reason.
    const fallback = $("pasteReason").value;
    const withReason = text.split(/\r?\n/).map((l) => (l.trim() && !l.includes("#") ? l + " # " + fallback : l)).join("\n");
    const entries = N.parseList(withReason);
    if (!entries.length) return say("No domains found in that text.");
    const added = await Store.banMany(entries);
    $("paste").value = "";
    say("Banned " + added + " new site" + (added === 1 ? "" : "s") + (entries.length > added ? " (" + (entries.length - added) + " updated)" : "") + ".");
  });

  $("export").addEventListener("click", () => {
    const entries = Object.entries(state.bans).map(([domain, v]) => ({ domain, reason: v.reason }));
    const blob = new Blob([N.formatList(entries)], { type: "text/plain" });
    const a = el("a", { href: URL.createObjectURL(blob), download: "netban-list.txt" });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $("import").addEventListener("click", () => $("file").click());
  $("file").addEventListener("change", async () => {
    const f = $("file").files[0];
    if (!f) return;
    const entries = N.parseList(await f.text());
    $("file").value = "";
    if (!entries.length) return say("That file has no domains in it.");
    const added = await Store.banMany(entries);
    say("Imported " + entries.length + " sites (" + added + " new).");
  });

  $("subAdd").addEventListener("click", async () => {
    const url = $("subUrl").value.trim();
    if (!/^https:\/\//i.test(url)) return say("Subscriptions need an https:// link.");
    await Store.addSub(url);
    $("subUrl").value = "";
    say("Fetching list…");
    await chrome.runtime.sendMessage({ type: "refreshSubs" });
    say("List updated.");
  });
  $("subRefresh").addEventListener("click", async () => {
    say("Refreshing…");
    await chrome.runtime.sendMessage({ type: "refreshSubs" });
    say("Lists refreshed.");
  });

  $("newFont").addEventListener("change", () => Store.setSettings({ newFont: $("newFont").checked }));

  chrome.storage.onChanged.addListener((c, area) => { if (area === "local") render(); });
  render();
})();
