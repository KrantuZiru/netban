// NetBan service worker: keeps the direct-visit block rule in step with the ban list,
// grants per-tab "go anyway" passes, refreshes subscribed lists, shows the badge count.
importScripts("lib/domains.js", "lib/store.js");

const BLOCK_RULE_ID = 1;
const BLOCK_PAGE = chrome.runtime.getURL("blocked.html");

async function syncBlockRule() {
  const state = await NetBanStore.get();
  const domains = Array.from(NetBanStore.allBanned(state));
  const addRules = domains.length
    ? [{
        id: BLOCK_RULE_ID,
        priority: 1,
        action: { type: "redirect", redirect: { regexSubstitution: BLOCK_PAGE + "#\\1" } },
        condition: { regexFilter: "^(.*)$", requestDomains: domains, resourceTypes: ["main_frame"] },
      }]
    : [];
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [BLOCK_RULE_ID], addRules });
}

// --- per-tab passes -------------------------------------------------------
async function allowInTab(tabId, domain) {
  const { passes = {} } = await chrome.storage.session.get("passes");
  const existing = passes[tabId] || { id: 0, domains: [] };
  const all = Array.from(new Set(existing.domains.concat(domain)));
  const id = existing.id || 1000 + Math.floor(Math.random() * 1e6);
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: existing.id ? [existing.id] : [],
    addRules: [{
      id,
      priority: 2,
      action: { type: "allow" },
      condition: { requestDomains: all, tabIds: [tabId], resourceTypes: ["main_frame"] },
    }],
  });
  passes[tabId] = { id, domains: all };
  await chrome.storage.session.set({ passes });
}

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const { passes = {} } = await chrome.storage.session.get("passes");
  if (!passes[tabId]) return;
  await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [passes[tabId].id] });
  delete passes[tabId];
  await chrome.storage.session.set({ passes });
});

// --- subscriptions --------------------------------------------------------
async function refreshSubs() {
  const state = await NetBanStore.get();
  for (const sub of state.subs) {
    try {
      const res = await fetch(sub.url, { cache: "no-store", credentials: "omit" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const text = await res.text();
      const entries = NetBan.parseList(text);
      sub.entries = entries;
      sub.domains = entries.map((e) => e.domain);
      sub.fetched = Date.now();
      sub.error = entries.length ? "" : "No domains found in that file";
    } catch (e) {
      sub.error = String(e.message || e);
    }
  }
  // Re-read so we don't clobber a sub added/removed while fetching.
  const fresh = await NetBanStore.get();
  const byUrl = new Map(state.subs.map((s) => [s.url, s]));
  await chrome.storage.local.set({ subs: fresh.subs.map((s) => byUrl.get(s.url) || s) });
}

chrome.alarms.onAlarm.addListener((a) => { if (a.name === "refreshSubs") refreshSubs(); });

// --- lifecycle --------------------------------------------------------------
chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create("refreshSubs", { periodInMinutes: 24 * 60 });
  chrome.action.setBadgeBackgroundColor({ color: "#c85a00" });
  syncBlockRule();
});
chrome.runtime.onStartup.addListener(syncBlockRule);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.bans || changes.subs || changes.allowed)) syncBlockRule();
});

// --- messages ----------------------------------------------------------------
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    switch (msg.type) {
      case "count": {
        if (sender.tab) {
          chrome.action.setBadgeText({ tabId: sender.tab.id, text: msg.n ? String(msg.n) : "" });
        }
        return { ok: true };
      }
      case "goAnyway": {
        // From the block page: allow this domain in this tab, then load it.
        const tabId = sender.tab.id;
        await allowInTab(tabId, msg.domain);
        await chrome.tabs.update(tabId, { url: msg.url });
        return { ok: true };
      }
      case "openAnyway": {
        // Ctrl/Cmd-click on a banned link: open a background tab with a pass.
        const tab = await chrome.tabs.create({ url: "about:blank", active: !!msg.active, index: sender.tab ? sender.tab.index + 1 : undefined });
        await allowInTab(tab.id, msg.domain);
        await chrome.tabs.update(tab.id, { url: msg.url });
        return { ok: true };
      }
      case "sync":
        await syncBlockRule();
        return { ok: true };
      case "refreshSubs":
        await refreshSubs();
        return { ok: true };
      default:
        return { ok: false };
    }
  })().then(reply, (e) => reply({ ok: false, error: String(e) }));
  return true;
});
