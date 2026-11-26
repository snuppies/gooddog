// Small read-only client for the public dogonline.wiki API (CORS is open).
// Runs in the visitor's browser; answers are cached in localStorage for a day.
(function (root) {
  "use strict";
  const WIKI = "https://dogonline.wiki";
  const API = WIKI + "/w/api.php";
  const TTL = 24 * 3600 * 1000;

  function cacheGet(key) {
    try { const v = JSON.parse(localStorage.getItem("dw:" + key)); if (v && Date.now() - v.at < TTL) return v.data; } catch (e) {}
    return null;
  }
  function cacheSet(key, data) {
    try { localStorage.setItem("dw:" + key, JSON.stringify({ at: Date.now(), data })); } catch (e) {}
  }

  async function api(params, { cache = true } = {}) {
    const qs = new URLSearchParams(Object.assign({ format: "json", formatversion: "2", origin: "*" }, params));
    const key = qs.toString();
    if (cache) { const hit = cacheGet(key); if (hit) return hit; }
    const res = await fetch(API + "?" + qs, { credentials: "omit" });
    if (!res.ok) throw new Error("The wiki answered " + res.status);
    const data = await res.json();
    if (data.error) throw new Error(data.error.info || "Wiki error");
    if (cache) cacheSet(key, data);
    return data;
  }

  function pageUrl(title) { return WIKI + "/wiki/" + encodeURIComponent(String(title).replace(/ /g, "_")); }
  function fileUrl(file) { return WIKI + "/wiki/Special:FilePath/" + encodeURIComponent(String(file).replace(/^File:/i, "").replace(/ /g, "_")); }

  function num(v) {
    if (v == null) return null;
    const m = String(v).replace(/,/g, "").match(/\d+(\.\d+)?/);
    return m ? Number(m[0]) : null;
  }
  function field(wikitext, name) {
    const clean = String(wikitext || "").replace(/<!--[\s\S]*?-->/g, "");
    const m = new RegExp("\\|\\s*" + name + "\\s*=([^|}\\n]*)", "i").exec(clean);
    return m ? m[1].trim() : null;
  }
  function norm(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, ""); }
  function fileToName(file) {
    return String(file || "").trim().replace(/^(File:)?Item[ _]/i, "").replace(/\.(png|gif|webp|jpg)$/i, "").replace(/_/g, " ").trim();
  }
  function splitList(v) { return String(v || "").split(",").map((x) => x.trim()).filter(Boolean); }

  // {{FishingRow|fish=Item X.png|bait=..|tool=..|timeofday=..|weather=..}} rows, in page order.
  function parseFishingRows(wikitext) {
    const clean = String(wikitext || "").replace(/<!--[\s\S]*?-->/g, "");
    const rows = [];
    for (const m of clean.matchAll(/\{\{\s*FishingRow\s*\|([^{}]*)\}\}/gi)) {
      const f = {};
      for (const part of m[1].split("|")) {
        const i = part.indexOf("=");
        if (i <= 0) continue;
        const k = part.slice(0, i).trim().toLowerCase();
        if (!(k in f)) f[k] = part.slice(i + 1).trim();
      }
      const name = fileToName(f.fish);
      if (!name) continue;
      rows.push({
        name, file: String(f.fish).replace(/^File:/i, ""),
        bait: fileToName(f.bait) || null, tool: fileToName(f.tool || f.rod) || null,
        timeOfDay: splitList(f.timeofday), weather: splitList(f.weather),
      });
    }
    return rows;
  }

  // Auction House: sell = ceil(base value × 0.7 × market). Matches 320/320 live items.
  const MARKETS = [
    { id: "slump", label: "In a slump", mult: 0.9 },
    { id: "chugging", label: "Chugging along", mult: 1.0 },
    { id: "hot", label: "Looking hot", mult: 1.1 },
    { id: "hothot", label: "Hot hot hot", mult: 1.2 },
  ];
  function sellPrice(base, mult) { return Math.ceil(Math.round(base * 0.7 * mult * 1e6) / 1e6); }

  const api_ = { WIKI, api, pageUrl, fileUrl, num, field, norm, fileToName, splitList, parseFishingRows, MARKETS, sellPrice };
  if (typeof module !== "undefined" && module.exports) module.exports = api_;
  else root.DogWiki = api_;
})(typeof globalThis !== "undefined" ? globalThis : this);

// Share links: put the board in the address bar and copy it.
(function (root) {
  "use strict";
  if (typeof document === "undefined") return;
  root.shareBoard = async function (hash, button) {
    history.replaceState(null, "", "#" + hash);
    const old = button.dataset.label || (button.dataset.label = button.textContent);
    try { await navigator.clipboard.writeText(location.href); button.textContent = "Link copied!"; }
    catch (e) { button.textContent = "Link is in the address bar"; }
    setTimeout(() => { button.textContent = old; }, 2200);
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
