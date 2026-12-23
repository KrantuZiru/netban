// Minimal fake chrome.* for previewing NetBan pages/content script outside the extension.
// State lives in localStorage so pages share it. Messages are logged to window.__sent.
(function () {
  if (window.chrome && chrome.runtime && chrome.runtime.id) return;
  const KEY = "netban-shim";
  const listeners = [];
  const read = () => JSON.parse(localStorage.getItem(KEY) || "{}");
  window.__sent = [];
  window.chrome = {
    storage: {
      local: {
        async get(defaults) {
          const s = read();
          const out = {};
          Object.keys(defaults).forEach((k) => (out[k] = k in s ? s[k] : defaults[k]));
          return out;
        },
        async set(obj) {
          const s = read();
          const changes = {};
          Object.keys(obj).forEach((k) => { changes[k] = { oldValue: s[k], newValue: obj[k] }; s[k] = obj[k]; });
          localStorage.setItem(KEY, JSON.stringify(s));
          listeners.forEach((l) => l(changes, "local"));
        },
      },
      onChanged: { addListener: (f) => listeners.push(f) },
    },
    runtime: {
      getURL: (p) => location.origin + "/" + p,
      async sendMessage(m) { window.__sent.push(m); return { ok: true }; },
      openOptionsPage() { location.href = "/options.html"; },
    },
    tabs: {
      async query() { return [{ id: 1, index: 0, url: new URLSearchParams(location.search).get("tab") || "https://www.example.com/" }]; },
      async update() {},
    },
    action: { async getBadgeText() { return "3"; } },
  };
})();
