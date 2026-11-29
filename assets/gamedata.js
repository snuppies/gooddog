// Shop prices, item values and today's Auction market, as seen in the game by the
// site owner's helper extension and published here (data/game-data.json): everything
// once a day, and the Auction market within about 15 minutes of it changing.
// Same-origin file, no third-party requests.
(function (root) {
  "use strict";
  const HOUR = 3600 * 1000;
  // The market mood changes several times a day, so only call it current when it's recent.
  const FRESH_HOURS = 6;
  let promise = null;

  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

  function load(base, again) {
    if (!promise || again) {
      promise = fetch((base || "../") + "data/game-data.json", { cache: "no-cache" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
        .then((d) => wrap(d && d.format === 1 && Array.isArray(d.items) ? d : null));
    }
    return promise;
  }

  function wrap(d) {
    const data = d || { format: 1, updated: null, market: null, shops: {}, items: [], seeds: {} };
    const byName = new Map();
    const byImage = new Map();
    for (const it of data.items) {
      if (!byName.has(norm(it.name))) byName.set(norm(it.name), it);
      if (it.image && !byImage.has(it.image)) byImage.set(it.image, it);
    }
    return {
      data,
      empty: !data.items.length && !data.market,
      item: (name) => byName.get(norm(name)) || null,
      // "img/cosmetics/head/clothes_x.png" -> the item the game calls by that picture.
      byImage: (image) => byImage.get(String(image || "").replace(/^\/+/, "")) || null,
      shopName: (id) => (data.shops[id] && data.shops[id].name) || id,
      seedsFor: (crop) => data.seeds[String(crop || "").trim().toLowerCase()] || [],
      market: () => {
        const m = data.market;
        if (!m || !m.seen) return null;
        const age = Date.now() - Date.parse(m.seen);
        return Object.assign({}, m, { age, fresh: age < FRESH_HOURS * HOUR });
      },
      // Moods seen in the last day, oldest first: [{id, seen}].
      marketLog: () => (Array.isArray(data.marketLog) ? data.marketLog : [])
        .filter((e) => e && e.id && Date.now() - Date.parse(e.seen) < 24 * HOUR),
    };
  }

  function ago(iso) {
    const t = Date.parse(iso);
    if (!t) return "";
    const h = Math.round((Date.now() - t) / HOUR);
    if (h < 1) return "within the last hour";
    if (h < 36) return h + (h === 1 ? " hour ago" : " hours ago");
    const d = Math.round(h / 24);
    return d + " days ago";
  }

  // Check for a newer file every few minutes while the page is open and visible,
  // and call back when the market or data changed.
  function watch(base, cb, minutes) {
    let last = null;
    load(base).then((g) => { last = g; });
    const tick = () => {
      if (document.hidden || !last) return;
      load(base, true).then((g) => {
        const key = (x) => JSON.stringify([x.data.updated, x.data.market]);
        if (key(g) !== key(last)) { last = g; cb(g); }
      });
    };
    setInterval(tick, (minutes || 5) * 60 * 1000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });
  }

  // "9 AM" in the visitor's own time zone.
  function clock(iso) {
    try { return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); } catch (e) { return ""; }
  }

  root.GameData = { load, watch, ago, clock, norm, wrap, FRESH_HOURS };
})(typeof globalThis !== "undefined" ? globalThis : this);
