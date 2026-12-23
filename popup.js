(async function () {
  const N = NetBan, Store = NetBanStore;
  const $ = (id) => document.getElementById(id);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let url = (tab && tab.url) || "";
  // On our block page, the original URL is in the hash.
  const blockPage = chrome.runtime.getURL("blocked.html");
  if (url.startsWith(blockPage + "#")) url = url.slice(blockPage.length + 1);
  const host = N.hostOf(url);
  const domain = host ? N.baseDomain(host) : null;

  async function render() {
    const s = await netbanApplyFont();
    const set = Store.allBanned(s);
    $("total").textContent = set.size + " banned";
    if (!domain) {
      $("site").textContent = "Not a website";
      $("status").textContent = "NetBan works on http and https pages.";
      $("banRow").hidden = true; $("unbanRow").hidden = true;
      return;
    }
    const hit = N.matchBan(host, set);
    $("site").textContent = hit || domain;
    if (hit) {
      const why = Store.whyBanned(s, hit);
      const from = why && why.source !== "you" ? " · from a subscribed list" : "";
      $("status").textContent = "Banned (" + netbanReasonLabel(why && why.reason) + ")" + from;
      $("status").className = "banned";
      $("banRow").hidden = true; $("unbanRow").hidden = false;
      $("unban").dataset.domain = hit;
    } else {
      $("status").textContent = host !== domain ? "Covers " + domain + " and every subdomain" : "Not banned";
      $("status").className = "dim";
      $("banRow").hidden = false; $("unbanRow").hidden = true;
    }
    const badge = await chrome.action.getBadgeText({ tabId: tab.id });
    $("count").textContent = badge ? badge + " banned result" + (badge === "1" ? "" : "s") + "/links on this page" : "";
  }

  document.querySelectorAll("#banRow button").forEach((b) =>
    b.addEventListener("click", async () => { await Store.ban(domain, b.dataset.reason); render(); }));
  $("unban").addEventListener("click", async () => {
    await Store.unban($("unban").dataset.domain);
    // If we were sitting on the block page, take the user to the site.
    if (tab.url.startsWith(blockPage)) {
      await chrome.runtime.sendMessage({ type: "sync" });
      chrome.tabs.update(tab.id, { url });
    }
    render();
  });
  $("settings").addEventListener("click", (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); window.close(); });
  render();
})();
