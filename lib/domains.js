// NetBan domain helpers. Pure functions, shared by content scripts, pages, the worker and tests.
(function (root) {
  "use strict";

  // Suffixes where the registrable domain has three labels (bbc.co.uk).
  const TWO_PART_SUFFIXES = new Set([
    "co.uk", "org.uk", "ac.uk", "gov.uk", "me.uk", "ltd.uk", "plc.uk", "net.uk",
    "com.au", "net.au", "org.au", "edu.au", "gov.au",
    "co.nz", "org.nz", "net.nz", "govt.nz",
    "co.jp", "ne.jp", "or.jp", "ac.jp",
    "co.kr", "or.kr", "co.in", "net.in", "org.in", "gov.in",
    "com.br", "net.br", "org.br", "gov.br",
    "com.mx", "com.ar", "com.co", "com.tr", "com.cn", "net.cn", "org.cn",
    "com.hk", "com.sg", "com.tw", "com.my", "com.ph", "com.pk", "com.ng",
    "co.za", "org.za", "co.il", "co.id", "or.id", "co.th", "in.th",
    "com.ua", "com.pl", "com.es", "com.pt", "com.ru", "com.vn", "com.eg", "com.sa",
  ]);

  // Hosting suffixes where every subdomain belongs to someone different.
  const MULTI_TENANT = new Set([
    "github.io", "gitlab.io", "blogspot.com", "wordpress.com", "substack.com",
    "tumblr.com", "netlify.app", "vercel.app", "pages.dev", "workers.dev",
    "herokuapp.com", "neocities.org", "web.app", "firebaseapp.com", "glitch.me",
    "wixsite.com", "weebly.com", "medium.com", "itch.io", "carrd.co", "notion.site",
  ]);

  function stripWww(host) {
    return host.replace(/^www\d*\./, "");
  }

  /** Lower-case hostname without www., or null for non-http(s)/invalid URLs. */
  function hostOf(url) {
    try {
      const u = new URL(url);
      if (u.protocol !== "http:" && u.protocol !== "https:") return null;
      const h = u.hostname.toLowerCase().replace(/\.$/, "");
      return h ? stripWww(h) : null;
    } catch (e) {
      return null;
    }
  }

  /** Unwrap search-engine redirect links to the real destination. */
  function targetOf(href) {
    try {
      const u = new URL(href);
      const h = u.hostname;
      if (/(^|\.)google\.[a-z.]+$/.test(h) && u.pathname === "/url") {
        return u.searchParams.get("q") || u.searchParams.get("url") || href;
      }
      if (/(^|\.)bing\.com$/.test(h) && u.pathname.startsWith("/ck/")) {
        const enc = u.searchParams.get("u");
        if (enc && enc.startsWith("a1")) {
          try {
            const b = enc.slice(2).replace(/-/g, "+").replace(/_/g, "/");
            const decoded = atob(b + "===".slice((b.length + 3) % 4));
            if (/^https?:\/\//.test(decoded)) return decoded;
          } catch (e) { /* fall through */ }
        }
      }
      if (/(^|\.)yahoo\.[a-z.]+$/.test(h) && u.pathname.indexOf("/RU=") >= 0) {
        // r.search.yahoo.com/_ylt=.../RU=https%3a%2f%2fsite.com%2f/RK=2/RS=...
        const m = u.pathname.match(/\/RU=([^/]+)\//);
        if (m) {
          try { return decodeURIComponent(m[1]); } catch (e) { /* fall through */ }
        }
      }
      if (/(^|\.)duckduckgo\.com$/.test(h) && u.pathname === "/l/") {
        return u.searchParams.get("uddg") || href;
      }
      return href;
    } catch (e) {
      return href;
    }
  }

  /** The domain a BAN click should cover: eTLD+1, or one label more on shared hosting. */
  function baseDomain(host) {
    host = stripWww(String(host || "").toLowerCase());
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.indexOf(".") < 0) return host;
    const parts = host.split(".");
    const last2 = parts.slice(-2).join(".");
    let keep = 2;
    if (TWO_PART_SUFFIXES.has(last2)) keep = 3;
    else if (MULTI_TENANT.has(last2)) keep = 3;
    return parts.slice(-keep).join(".");
  }

  /** Returns the banned domain covering host (itself or a parent), or null. */
  function matchBan(host, set) {
    if (!host || !set || set.size === 0) return null;
    let h = stripWww(host.toLowerCase());
    while (h) {
      if (set.has(h)) return h;
      const dot = h.indexOf(".");
      if (dot < 0) return null;
      h = h.slice(dot + 1);
    }
    return null;
  }

  /** Accepts "https://x.com/a", "www.x.com", "x.com" → "x.com"; junk → null. */
  function normalizeDomain(input) {
    let s = String(input || "").trim().toLowerCase();
    if (!s) return null;
    if (!/^[a-z]+:\/\//.test(s)) s = "http://" + s;
    const h = hostOf(s);
    if (!h || !/^[a-z0-9.-]+$/.test(h) || h.indexOf(".") < 0) return null;
    if (h.split(".").some((p) => !p || p.startsWith("-") || p.endsWith("-"))) return null;
    return h;
  }

  const REASONS = ["paywall", "bad"];

  /** "domain  # reason" lines → [{domain, reason}]. Unknown reasons become "bad". */
  function parseList(text) {
    const out = [];
    const seen = new Set();
    String(text || "").split(/\r?\n/).forEach((line) => {
      const t = line.trim();
      if (!t || t.startsWith("#") || t.startsWith("!")) return;
      const hash = t.indexOf("#");
      const left = (hash >= 0 ? t.slice(0, hash) : t).trim().split(/\s+/);
      // Tolerate hosts-file style lines ("0.0.0.0 example.com").
      const word = left.length > 1 && /^\d+\.\d+\.\d+\.\d+$/.test(left[0]) ? left[1] : left[0];
      const domain = normalizeDomain(word);
      if (!domain || seen.has(domain)) return;
      seen.add(domain);
      let reason = hash >= 0 ? t.slice(hash + 1).trim().toLowerCase() : "bad";
      if (REASONS.indexOf(reason) < 0) reason = "bad";
      out.push({ domain, reason });
    });
    return out;
  }

  function formatList(entries) {
    const lines = ["# NetBan list — one domain per line, '# paywall' or '# bad' after it"];
    entries
      .slice()
      .sort((a, b) => a.domain.localeCompare(b.domain))
      .forEach((e) => lines.push(e.domain + "  # " + (e.reason || "bad")));
    return lines.join("\n") + "\n";
  }

  root.NetBan = { hostOf, targetOf, baseDomain, matchBan, normalizeDomain, parseList, formatList, REASONS };
})(typeof globalThis !== "undefined" ? globalThis : this);
