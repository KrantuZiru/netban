(async function () {
  const N = NetBan, Store = NetBanStore;
  const $ = (id) => document.getElementById(id);
  const target = location.hash.slice(1);
  const host = N.hostOf(target) || "";
  const s = await netbanApplyFont();
  const hit = N.matchBan(host, Store.allBanned(s)) || N.baseDomain(host);
  const why = Store.whyBanned(s, hit);

  $("domain").textContent = hit || "unknown site";
  document.title = "Banned: " + hit + " — NetBan";
  $("why").textContent = why
    ? "Reason: " + netbanReasonLabel(why.reason) + (why.source !== "you" ? " · from " + why.source : "")
    : "";
  $("url").textContent = target;

  $("back").addEventListener("click", () => {
    // Our page replaced the banned one, so step back past it.
    if (history.length > 1) history.back(); else window.close();
  });
  $("anyway").addEventListener("click", () => {
    if (!target) return;
    chrome.runtime.sendMessage({ type: "goAnyway", url: target, domain: host });
  });
  $("unban").addEventListener("click", async () => {
    await Store.unban(hit);
    // Make sure the worker has dropped the redirect rule before leaving.
    await chrome.runtime.sendMessage({ type: "sync" });
    location.replace(target);
  });
  if (!target) { $("anyway").disabled = true; $("unban").disabled = true; }
})();
