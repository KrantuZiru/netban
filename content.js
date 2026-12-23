// NetBan content script: strikes through + blocks links to banned sites everywhere,
// and adds BAN buttons / collapses banned results on search engines.
(function () {
  "use strict";
  if (window.__netban) return;
  window.__netban = true;

  const N = globalThis.NetBan;
  const Store = globalThis.NetBanStore;
  let state = null;
  let banned = new Set();
  let lastCount = -1;

  // ---- search engines --------------------------------------------------------
  // Each returns [{container, link}] for the organic results on the page.
  const host = location.hostname;
  const ENGINES = {
    google: {
      match: () => /(^|\.)google\.[a-z.]+$/.test(host) && location.pathname === "/search",
      results() {
        const root = document.querySelector("#rso") || document.querySelector("#search");
        if (!root) return [];
        const out = [];
        root.querySelectorAll("a[href] h3").forEach((h3) => {
          const link = h3.closest("a[href]");
          if (!link) return;
          let container = link.closest("div.MjjYud, div.g, div[data-hveid][data-ved]");
          if (!container || !root.contains(container)) {
            container = link;
            while (container.parentElement && container.parentElement !== root) container = container.parentElement;
          }
          out.push({ container, link, title: h3 });
        });
        return out;
      },
      // Google's result links are opaque /goto?url=<token> redirects, so read the site
      // from the green display URL ("https://www.pinterest.com › pin") instead.
      hostFor(link, container) {
        const cites = Array.from(link.querySelectorAll("cite")).concat(Array.from(container.querySelectorAll("cite")));
        for (const c of cites) {
          const t = (c.textContent || "").trim().split(/\s/)[0];
          const m = t.match(/^(?:https?:\/\/)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)/i);
          if (m) return N.hostOf("https://" + m[1]);
        }
        return null;
      },
      // Other links in a result block (sitelinks, thumbnails) that are also opaque redirects.
      opaque: (a) => /^\/(goto|url)\b/.test(a.getAttribute("href") || ""),
      // Next to the link, Google's flipped layout turns the pill upside down and its ⋮ menu covers it.
      // Inside the title it sits upright, after the title text.
      pillInto: (link, title) => (title && title !== link ? title : null),
    },
    bing: {
      match: () => /(^|\.)bing\.com$/.test(host) && location.pathname === "/search",
      results: () => Array.from(document.querySelectorAll("#b_results > li.b_algo")).map((c) => {
        const link = c.querySelector("h2 a[href]");
        return link && { container: c, link, title: link };
      }).filter(Boolean),
    },
    ddg: {
      match: () => /(^|\.)duckduckgo\.com$/.test(host),
      results: () => Array.from(document.querySelectorAll('article[data-testid="result"]')).map((c) => {
        const link = c.querySelector('a[data-testid="result-title-a"]');
        return link && { container: c.closest("li") || c, link, title: link };
      }).filter(Boolean),
    },
    brave: {
      match: () => host === "search.brave.com",
      results: () => Array.from(document.querySelectorAll('#results .snippet[data-type="web"]')).map((c) => {
        const link = c.querySelector('a[href^="http"]');
        return link && { container: c, link, title: c.querySelector(".title, .snippet-title") || link };
      }).filter(Boolean),
    },
    yahoo: {
      match: () => /(^|\.)search\.yahoo\.(com|co\.jp|[a-z.]+)$/.test(host),
      results: simple("div.algo", ".compTitle a[href], h3 a[href]", (c) => c.closest("li") || c),
    },
    yandex: {
      match: () => /(^|\.)(yandex|ya)\.[a-z.]+$/.test(host) && location.pathname.startsWith("/search"),
      results: simple("li.serp-item", "a.OrganicTitle-Link[href], h2 a[href]"),
    },
    baidu: {
      match: () => /(^|\.)baidu\.com$/.test(host) && location.pathname === "/s",
      results: simple("#content_left .c-container", "h3 a[href]"),
      // Baidu's links are opaque /link?url= redirects; the real address is in the container's mu attribute.
      hostFor(link, container) {
        const mu = container.getAttribute("mu") || "";
        const h = N.hostOf(mu);
        return h && !/(^|\.)baidu\.com$/.test(h) ? h : null;
      },
      opaque: (a) => /(^|\/\/)(www\.)?baidu\.com\/link\?/.test(a.href || ""),
    },
    ecosia: {
      match: () => /(^|\.)ecosia\.org$/.test(host) && location.pathname === "/search",
      results: simple('[data-test-id="mainline-result-web"]',
        'a[data-test-id="result-title"], [data-test-id="result-title"] a[href], a[data-test-id="result-link"]'),
    },
    startpage: {
      match: () => /(^|\.)startpage\.com$/.test(host),
      results: simple(".w-gl .result", "a.result-title[href], a.result-link[href]"),
    },
    kagi: {
      match: () => host === "kagi.com" && location.pathname === "/search",
      results: simple(".search-result, ._0_SRI", "a.__sri_title_link[href], h3 a[href], a[href^='http']"),
    },
  };

  /** Engine results from a container selector + title-link selector. */
  function simple(containerSel, linkSel, containerOf) {
    return () => Array.from(document.querySelectorAll(containerSel)).map((c) => {
      const link = c.querySelector(linkSel);
      return link && { container: containerOf ? containerOf(c) : c, link, title: link };
    }).filter(Boolean);
  }
  // __netbanTestEngine only exists on NetBan's own test pages.
  const engine = ENGINES[window.__netbanTestEngine] || Object.values(ENGINES).find((e) => e.match()) || null;

  // ---- helpers ----------------------------------------------------------------
  /** Real destination host of a link, using the search-engine hint when the href is opaque. */
  function hostOfLink(a) {
    if (a.dataset.netbanHost) return a.dataset.netbanHost;
    const href = a.href;
    if (!href || typeof href !== "string") return null; // SVG <a> has an object href
    if (engine && engine.opaque && engine.opaque(a)) {
      // An opaque redirect we couldn't resolve; unwrap /url?q= if it's the old style.
      const t = N.targetOf(href);
      return t !== href ? N.hostOf(t) : null;
    }
    return N.hostOf(N.targetOf(href));
  }
  function bannedDomainOf(a) {
    return N.matchBan(hostOfLink(a), banned);
  }

  function reasonText(domain) {
    const why = state && Store.whyBanned(state, domain);
    if (!why) return "";
    return why.reason === "paywall" ? "paywall" : "bad behaviour";
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  let toastTimer = 0;
  function toast(msg) {
    let t = document.getElementById("netban-toast");
    if (!t) {
      t = el("div", "netban-ui");
      t.id = "netban-toast";
      (document.body || document.documentElement).appendChild(t);
    }
    t.textContent = msg;
    t.classList.add("netban-show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("netban-show"), 2200);
  }

  function send(msg) {
    try { return chrome.runtime.sendMessage(msg).catch(() => {}); } catch (e) { return Promise.resolve(); }
  }

  // ---- link marking -------------------------------------------------------------
  function markLinks() {
    let n = 0;
    document.querySelectorAll("a[href]").forEach((a) => {
      if (a.closest(".netban-ui")) return;
      const d = bannedDomainOf(a);
      if (d) {
        n++;
        if (a.dataset.netban !== d) {
          a.classList.add("netban-banned");
          a.dataset.netban = d;
          a.title = "NetBan: " + d + " is banned (" + reasonText(d) + "). Ctrl+click to open anyway.";
        }
      } else if (a.dataset.netban) {
        a.classList.remove("netban-banned");
        delete a.dataset.netban;
        a.removeAttribute("title");
      }
    });
    return n;
  }

  // ---- search results -----------------------------------------------------------
  const pills = new WeakMap(); // result link -> its BAN pill
  const pillLinks = new WeakMap(); // BAN pill -> its result link

  function makePill(link) {
    const pill = el("button", "netban-ui netban-pill", "BAN");
    pill.type = "button";
    pill.title = "NetBan: ban this site";
    pills.set(link, pill);
    pillLinks.set(pill, link);
    return pill;
  }

  // The pill may sit inside the result's own link (Google), so swallow every pointer event on it
  // at the window, before the page's handlers or the link itself can act on it.
  ["pointerdown", "mousedown", "mouseup", "pointerup", "click", "auxclick", "dblclick"].forEach((t) =>
    window.addEventListener(t, (e) => {
      const pill = e.target && e.target.closest && e.target.closest(".netban-pill");
      if (!pill) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.type !== "click") return;
      const h = hostOfLink(pillLinks.get(pill));
      if (h) openReasonMenu(pill, N.baseDomain(h));
    }, true));

  function openReasonMenu(anchor, domain) {
    document.querySelectorAll(".netban-menu").forEach((m) => m.remove());
    const menu = el("div", "netban-ui netban-menu");
    menu.appendChild(el("div", "netban-menu-title", "Ban " + domain + " for:"));
    [["paywall", "Paywall"], ["bad", "Bad behaviour"]].forEach(([reason, label]) => {
      const b = el("button", "netban-menu-btn", label);
      b.type = "button";
      b.addEventListener("click", async (e) => {
        e.preventDefault();
        e.stopPropagation();
        menu.remove();
        await Store.ban(domain, reason);
        toast("Banned " + domain);
      }, true);
      menu.appendChild(b);
    });
    const r = anchor.getBoundingClientRect();
    menu.style.left = Math.max(4, r.left + window.scrollX) + "px";
    menu.style.top = r.bottom + window.scrollY + 4 + "px";
    document.body.appendChild(menu);
    setTimeout(() => {
      document.addEventListener("click", function close(ev) {
        if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener("click", close, true); }
      }, true);
    }, 0);
  }

  function makeBar(container, domain) {
    const bar = el("div", "netban-ui netban-bar");
    bar.appendChild(el("span", "netban-bar-label", "Banned: "));
    bar.appendChild(el("b", null, domain));
    const why = reasonText(domain);
    if (why) bar.appendChild(el("span", "netban-dim", " (" + why + ")"));
    const show = el("a", "netban-bar-link", "show");
    show.href = "#";
    show.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const shown = container.classList.toggle("netban-shown");
      show.textContent = shown ? "hide" : "show";
    }, true);
    const unban = el("a", "netban-bar-link", "unban");
    unban.href = "#";
    unban.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      await Store.unban(domain);
      toast("Unbanned " + domain);
    }, true);
    bar.append(" · ", show, " · ", unban);
    return bar;
  }

  function processResults() {
    if (!engine) return 0;
    let hidden = 0;
    const results = engine.results();
    // Group by container so a block with several results only collapses if all are banned.
    const groups = new Map();
    results.forEach((r) => {
      if (!groups.has(r.container)) groups.set(r.container, []);
      groups.get(r.container).push(r);
    });
    groups.forEach((items, container) => {
      if (engine.hostFor) {
        items.forEach((r) => {
          if (r.link.dataset.netbanHost) return;
          const h = engine.hostFor(r.link, container);
          if (!h) return;
          r.link.dataset.netbanHost = h;
          // Single-result block: its other opaque links go to the same site.
          if (items.length === 1 && engine.opaque) {
            container.querySelectorAll("a[href]").forEach((a) => {
              if (engine.opaque(a) && !a.dataset.netbanHost) a.dataset.netbanHost = h;
            });
          }
        });
      }
      items.forEach(({ link, title }) => {
        if (link.dataset.netbanPill) return;
        link.dataset.netbanPill = "1";
        const pill = makePill(link);
        const into = engine.pillInto && engine.pillInto(link, title);
        if (into) into.append(pill);
        else link.insertAdjacentElement("afterend", pill);
      });
      const domains = items.map((r) => bannedDomainOf(r.link));
      const allBanned = domains.length > 0 && domains.every((d) => d && d === domains[0]);
      const bar = container.querySelector(":scope > .netban-bar");
      if (allBanned) {
        hidden++;
        if (!bar || bar.dataset.domain !== domains[0]) {
          if (bar) bar.remove();
          const b = makeBar(container, domains[0]);
          b.dataset.domain = domains[0];
          container.prepend(b);
        }
        container.classList.add("netban-hidden");
      } else if (bar) {
        bar.remove();
        container.classList.remove("netban-hidden", "netban-shown");
      }
      // Hide the BAN pill on results that are already banned.
      items.forEach(({ link }, i) => {
        const pill = pills.get(link);
        // Also hide it when the destination can't be worked out (opaque link, no display URL).
        // Same for the engine's own cards (banning your search engine is never what you meant).
        if (pill && pill.classList.contains("netban-pill")) {
          const h = hostOfLink(link);
          pill.hidden = !!domains[i] || !h || N.baseDomain(h) === N.baseDomain(location.hostname);
        }
      });
    });
    return hidden;
  }

  // ---- scanning -------------------------------------------------------------------
  let scanQueued = false;
  function scan() {
    scanQueued = false;
    if (!state) return;
    observer.disconnect();
    try {
      const hidden = processResults();
      const links = markLinks();
      const count = engine ? hidden : links;
      if (count !== lastCount) {
        lastCount = count;
        send({ type: "count", n: count });
      }
    } finally {
      observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["href"] });
    }
  }
  function queueScan() {
    if (scanQueued) return;
    scanQueued = true;
    setTimeout(scan, 250);
  }
  const observer = new MutationObserver(queueScan);

  // ---- click blocking ---------------------------------------------------------------
  function onClick(e) {
    if (!state || banned.size === 0) return;
    const a = e.target && e.target.closest && e.target.closest("a[href]");
    if (!a || a.closest(".netban-ui")) return;
    const d = bannedDomainOf(a);
    if (!d) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type === "click" && (e.ctrlKey || e.metaKey)) {
      send({ type: "openAnyway", url: N.targetOf(a.href), domain: hostOfLink(a), active: e.shiftKey });
      toast("Opening " + d + " anyway (this once)");
      return;
    }
    toast("Blocked: " + d + " is banned. Ctrl+click to open anyway.");
  }
  ["click", "auxclick"].forEach((t) => window.addEventListener(t, onClick, true));
  // Stop Google/Bing from rewriting or pinging on mousedown for banned links.
  window.addEventListener("mousedown", (e) => {
    const a = e.target && e.target.closest && e.target.closest("a[data-netban]");
    if (a) e.stopImmediatePropagation();
  }, true);

  // ---- state ------------------------------------------------------------------------
  async function load() {
    state = await Store.get();
    banned = Store.allBanned(state);
    document.documentElement.classList.toggle("netban-on", true);
    queueScan();
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && (changes.bans || changes.subs || changes.allowed)) load();
  });
  load();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", queueScan);
})();
