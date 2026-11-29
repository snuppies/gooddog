// Shop prices, item values and today's Auction market, as seen in the game by the
// site owner's helper extension and published here once a day (data/game-data.json).
// Same-origin file, no third-party requests.
(function (root) {
  "use strict";
  const HOUR = 3600 * 1000;
  let promise = null;

  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

  function load(base) {
    if (!promise) {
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
      // The market changes from day to day, so only call it "today's" when it's recent.
      market: () => {
        const m = data.market;
        if (!m || !m.seen) return null;
        const age = Date.now() - Date.parse(m.seen);
        return Object.assign({}, m, { age, fresh: age < 30 * HOUR });
      },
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

  root.GameData = { load, ago, norm, wrap };
})(typeof globalThis !== "undefined" ? globalThis : this);
