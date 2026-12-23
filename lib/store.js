// NetBan storage wrapper around chrome.storage.local.
// Keys: bans {domain:{reason,added}}, subs [{url,domains[],fetched,error}], allowed [domain], settings {newFont}
(function (root) {
  "use strict";
  const DEFAULTS = { bans: {}, subs: [], allowed: [], settings: { newFont: false } };

  async function get() {
    const s = await chrome.storage.local.get(DEFAULTS);
    return {
      bans: s.bans || {},
      subs: s.subs || [],
      allowed: s.allowed || [],
      settings: Object.assign({}, DEFAULTS.settings, s.settings),
    };
  }

  /** Every domain that currently blocks: own bans plus subscribed ones not allowed. */
  function allBanned(state) {
    const set = new Set(Object.keys(state.bans));
    const allowed = new Set(state.allowed);
    state.subs.forEach((sub) => (sub.domains || []).forEach((d) => { if (!allowed.has(d)) set.add(d); }));
    return set;
  }

  /** Where a banned domain comes from: {source:'you'|subUrl, reason}. */
  function whyBanned(state, domain) {
    if (state.bans[domain]) return { source: "you", reason: state.bans[domain].reason };
    for (const sub of state.subs) {
      const entry = (sub.entries || []).find((e) => e.domain === domain);
      if (entry) return { source: sub.url, reason: entry.reason };
    }
    return null;
  }

  async function ban(domain, reason) {
    const s = await get();
    s.bans[domain] = { reason: reason || "bad", added: s.bans[domain] ? s.bans[domain].added : Date.now() };
    await chrome.storage.local.set({ bans: s.bans, allowed: s.allowed.filter((d) => d !== domain) });
  }

  async function banMany(entries) {
    const s = await get();
    const now = Date.now();
    let added = 0;
    entries.forEach((e) => {
      if (!s.bans[e.domain]) added++;
      s.bans[e.domain] = { reason: e.reason || "bad", added: s.bans[e.domain] ? s.bans[e.domain].added : now };
    });
    const names = new Set(entries.map((e) => e.domain));
    await chrome.storage.local.set({ bans: s.bans, allowed: s.allowed.filter((d) => !names.has(d)) });
    return added;
  }

  /** Remove own ban; if a subscription also bans it, allow it locally. */
  async function unban(domain) {
    const s = await get();
    delete s.bans[domain];
    const inSub = s.subs.some((sub) => (sub.domains || []).indexOf(domain) >= 0);
    const allowed = inSub && s.allowed.indexOf(domain) < 0 ? s.allowed.concat(domain) : s.allowed;
    await chrome.storage.local.set({ bans: s.bans, allowed });
  }

  async function setReason(domain, reason) {
    const s = await get();
    if (!s.bans[domain]) return;
    s.bans[domain].reason = reason;
    await chrome.storage.local.set({ bans: s.bans });
  }

  async function addSub(url) {
    const s = await get();
    if (s.subs.some((x) => x.url === url)) return;
    s.subs.push({ url, domains: [], entries: [], fetched: 0, error: "" });
    await chrome.storage.local.set({ subs: s.subs });
  }

  async function removeSub(url) {
    const s = await get();
    await chrome.storage.local.set({ subs: s.subs.filter((x) => x.url !== url) });
  }

  async function setSettings(patch) {
    const s = await get();
    await chrome.storage.local.set({ settings: Object.assign(s.settings, patch) });
  }

  root.NetBanStore = { get, allBanned, whyBanned, ban, banMany, unban, setReason, addSub, removeSub, setSettings };
})(typeof globalThis !== "undefined" ? globalThis : this);
