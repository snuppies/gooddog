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

  // ---- Lonely Tower enemies ({{Enemy Info}} pages) -------------------------
  function cleanWiki(t, title) {
    return String(t || "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<ref[^>]*\/>|<ref[^>]*>[\s\S]*?<\/ref>/gi, "")
      .replace(/\{\{PAGENAME\}\}/g, title || "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/?(p|div|span|small|big|b|i|u|center)\b[^>]*>/gi, "")
      .replace(/\[\[(?:File|Image):[^\]]*\]\]/gi, "")
      .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, "$2")
      .replace(/\[\[([^\]]*)\]\]/g, "$1")
      .replace(/'''(.*?)'''/g, "$1").replace(/''(.*?)''/g, "$1")
      .replace(/&nbsp;/g, " ")
      .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  function templateBody(text, name) {
    const i = text.search(new RegExp("\\{\\{\\s*" + name + "\\s*\\|", "i"));
    if (i < 0) return null;
    let depth = 0;
    for (let j = i; j < text.length - 1; j++) {
      if (text[j] === "{" && text[j + 1] === "{") { depth++; j++; }
      else if (text[j] === "}" && text[j + 1] === "}") { depth--; j++; if (depth === 0) return text.slice(text.indexOf("|", i) + 1, j - 1); }
    }
    return null;
  }
  // Split template arguments on | that isn't inside {{ }} or [[ ]].
  function splitTop(body) {
    const out = []; let depth = 0, cur = "";
    for (let j = 0; j < body.length; j++) {
      const two = body.slice(j, j + 2);
      if (two === "{{" || two === "[[") { depth++; cur += two; j++; continue; }
      if ((two === "}}" || two === "]]") && depth > 0) { depth--; cur += two; j++; continue; }
      if (body[j] === "|" && depth === 0) { out.push(cur); cur = ""; continue; }
      cur += body[j];
    }
    out.push(cur);
    return out;
  }
  function tableCell(s) {
    s = s.replace(/^\s*\|/, "");
    const m = /^\s*style\s*=\s*"[^"]*"\s*\|/.exec(s);
    return (m ? s.slice(m[0].length) : s).trim();
  }
  function parseEnemy(title, wikitext) {
    const text = String(wikitext || "").replace(/<!--[\s\S]*?-->/g, "");
    const body = templateBody(text, "Enemy Info");
    if (body == null) return null;
    const f = {};
    for (const part of splitTop(body)) {
      const i = part.indexOf("=");
      if (i > 0) f[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim();
    }
    const desc = cleanWiki(f.description, title);
    const enemy = {
      name: title,
      image: cleanWiki(f.image, title).replace(/^File:/i, ""),
      alt: cleanWiki(f.alt, title),
      description: /^none$/i.test(desc) ? "" : desc,
      type: cleanWiki(f.type, title),
      hp: num(f.hp),
      bravery: num(f.bravery),
      locations: cleanWiki(f.locations, title).split(/\n|,/).map((x) => x.trim()).filter(Boolean),
      boss: /^(true|yes|1)$/i.test(String(f.is_boss || "").trim()) || /\[\[\s*Category:Bosses\s*\]\]/i.test(text),
      drops: [], moves: [], strategy: "",
    };
    for (const m of text.matchAll(/\{\{\s*DropsRow\s*\|([^{}]*)\}\}/gi)) {
      const d = {};
      for (const part of m[1].split("|")) { const i = part.indexOf("="); if (i > 0) d[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim(); }
      if (d.item) enemy.drops.push({ item: d.item, rarity: d.rarity || "" });
    }
    const at = text.search(/Enemy Moves/i);
    if (at >= 0) {
      const end = text.indexOf("\n|}", at);
      for (const row of text.slice(at, end > 0 ? end : undefined).split(/\n\|-/)) {
        const k = row.indexOf("||");
        if (k < 0) continue;
        const say = cleanWiki(tableCell(row.slice(0, k)), title).replace(/^"([\s\S]*)"$/, "$1");
        const effect = cleanWiki(tableCell(row.slice(k + 2)), title);
        if (say) enemy.moves.push({ say, effect: effect === "-" ? "" : effect });
      }
    }
    const strat = /==\s*Strateg(?:y|ies)\s*==([\s\S]*?)(?=\n==[^=]|\[\[\s*Category:|$)/i.exec(text);
    if (strat) enemy.strategy = cleanWiki(strat[1], title);
    return enemy;
  }

  // Auction House: sell = ceil(base value × 0.7 × market). Matches 320/320 live items.
  const MARKETS = [
    { id: "slump", label: "In a slump", mult: 0.9 },
    { id: "chugging", label: "Chugging along", mult: 1.0 },
    { id: "hot", label: "Looking hot", mult: 1.1 },
    { id: "hothot", label: "Hot hot hot", mult: 1.2 },
  ];
  function sellPrice(base, mult) { return Math.ceil(Math.round(base * 0.7 * mult * 1e6) / 1e6); }

  const api_ = { WIKI, api, pageUrl, fileUrl, num, field, norm, fileToName, splitList, parseFishingRows, parseEnemy, cleanWiki, MARKETS, sellPrice };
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
