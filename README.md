# NetBan

Ban badly behaving and paywalled websites yourself, one click at a time. Nothing is banned automatically: you click **BAN** next to a search result, or in the toolbar popup on the site itself, and pick a reason (paywall or bad behaviour). From then on, banned sites are:

- **collapsed in search results** to a one-line "Banned: x · show · unban" bar on Google, Bing, Yahoo, Yandex, DuckDuckGo, Baidu, Brave Search, Ecosia, Startpage and Kagi
- **struck through in red on every page**, and clicking those links does nothing (Ctrl+click opens one anyway, in a new tab)
- **blocked when visited directly** (typed address, bookmark, redirect) with a "This site is banned" page offering *Go anyway (this tab)* or *Unban*

A ban covers the site and all its subdomains (`pinterest.com` also covers `uk.pinterest.com`). Shared-hosting sites like `someone.github.io` or `x.substack.com` are banned one subdomain at a time.

## Install (Chrome, Edge, Brave)
1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and pick this `netban` folder.
4. Pin NetBan to the toolbar.

## Using it
- **BAN pill** next to each search result → choose *Paywall* or *Bad behaviour*.
- **Toolbar popup** → ban or unban the site you're on.
- **Settings** (popup → Settings): search the list, change reasons, paste many sites, import/export, and subscribe to shared lists.

## List format (export, import, subscriptions)
Plain text, one site per line, reason after `#`:

```
# NetBan list
pinterest.com  # bad
wsj.com  # paywall
```

Hosts-file lines (`0.0.0.0 example.com`) and full links are accepted too.

**Community lists:** put a file in this format somewhere public (for example a GitHub repo) and others can paste its raw link into *Subscribed lists*. It's re-fetched daily. Anyone can *Allow for me* a site from a list without affecting the list.

## Privacy
Everything is stored locally in the browser. The only network requests NetBan makes are fetching subscribed-list URLs you add.

## Tests
`tests/test.html` runs the domain-matching tests. Open it through a local web server, e.g. `python -m http.server` in this folder, then visit `/tests/test.html`. `tests/links.html` + `tests/chrome-shim.js` preview the content script outside the extension.

## Known limits
- Google's result links are now opaque redirects, so NetBan reads the site from the green display URL under each title. A result without one gets no BAN pill (ban it from the popup instead).
- Baidu links are opaque too; NetBan reads the real address from each result's `mu` attribute.
- Kagi needs a login, so its selectors haven't been checked on a live page.
- Search engines change their layout occasionally; the per-engine selectors live at the top of `content.js`.

## License

MIT, see [LICENSE](LICENSE).
