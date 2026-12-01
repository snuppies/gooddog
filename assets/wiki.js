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

  // Every FishingRow on the wiki, with the spot (page) it's on.
  async function loadFishing() {
    const spots = [];
    let cont = {};
    do {
      const r = await api(Object.assign({ action: "query", list: "embeddedin", eititle: "Template:FishingRow", einamespace: "0", eilimit: "max" }, cont));
      for (const p of (r.query && r.query.embeddedin) || []) spots.push(p.title);
      cont = r.continue || null;
    } while (cont);
    const rows = [];
    for (let i = 0; i < spots.length; i += 50) {
      const r = await api({ action: "query", prop: "revisions", rvprop: "content", rvslots: "main", titles: spots.slice(i, i + 50).join("|") });
      for (const page of (r.query && r.query.pages) || []) {
        if (!page.revisions) continue;
        for (const row of parseFishingRows(page.revisions[0].slots.main.content)) rows.push(Object.assign({ spot: page.title }, row));
      }
    }
    return { spots, rows };
  }

  // ---- Lonely Tower enemies ({{Enemy Info}} pages) -------------------------
  function cleanWiki(t, title) {
    return String(t || "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/\{\{\s*(stub|wip|under ?construction|construction|cleanup|incomplete|expand|needs[^|{}]*)\s*(\|[^{}]*)?\}\}/gi, "")
      .replace(/\{\{\s*[Ss]poiler\s*\|([^{}|]*)(?:\|[^{}]*)?\}\}/g, "\u0001$1\u0002")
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

  // Every field of the first {{Name|a=..|b=..}} template on a page.
  function templateFields(wikitext, name) {
    const body = templateBody(String(wikitext || "").replace(/<!--[\s\S]*?-->/g, ""), name);
    if (body == null) return null;
    const f = {};
    for (const part of splitTop(body)) {
      const i = part.indexOf("=");
      if (i > 0) f[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim();
    }
    return f;
  }

  // A Gachapon token page's prizes: {{TokensRow|item=Item X.png}} rows, grouped by the
  // === heading === above them (Songs, Backgrounds, ...). Returns [{ group, items: [{ name, file }] }].
  function parseTokenPrizes(wikitext) {
    const clean = String(wikitext || "").replace(/<!--[\s\S]*?-->/g, "");
    const groups = [];
    let group = null;
    const re = /^(={2,4})\s*([^=\n]+?)\s*\1\s*$|\{\{\s*TokensRow\s*\|([^{}]*)\}\}/gm;
    let m;
    while ((m = re.exec(clean))) {
      if (m[2] != null) { group = { group: cleanWiki(m[2]).trim(), items: [] }; continue; }
      const f = {};
      for (const part of m[3].split("|")) { const i = part.indexOf("="); if (i > 0) f[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim(); }
      const file = (f.item || "").replace(/^File:/i, "");
      const name = fileToName(file);
      if (!name) continue;
      if (!group) group = { group: "", items: [] };
      if (!groups.includes(group)) groups.push(group);
      if (!group.items.some((x) => norm(x.name) === norm(name))) group.items.push({ name, file });
    }
    // A lone group under a generic heading ("Gachapon", "Drops") needs no heading.
    if (groups.length === 1 && /^(gachapon|drops|gachapon (stock|drops)|prizes)$/i.test(groups[0].group)) groups[0].group = "";
    return groups.filter((g) => g.items.length);
  }

  // Lonely Tower numbers from an {{Item Info}}: type, damage, healing, cooldown and the
  // stats a dog needs. Returns null for items that aren't used in battle.
  function combatInfo(f) {
    if (!f) return null;
    const type = cleanWiki(f.combat_type || "").trim();
    const isCombat = /^(true|yes|1)$/i.test(String(f.is_combat || "").trim());
    if (!isCombat && (!type || /^none$/i.test(type))) return null;
    const n = (k) => num(f[k]);
    const rows = [];
    if (type && !/^none$/i.test(type)) rows.push(["Type", type]);
    if (n("damage") != null) rows.push(["Damage", String(n("damage"))]);
    const heal = n("hp_heal");
    if (heal != null) rows.push(["Heals", heal + " HP"]);
    if (n("max_hp") != null) rows.push(["Max HP", "+" + n("max_hp")]);
    const cd = n("cooldown_time");
    if (cd != null) rows.push(["Cooldown", cd === 0 ? "None" : cd + (cd === 1 ? " turn" : " turns")]);
    const needs = ["bravery", "coordination", "creativity", "nutrition", "hardiness"]
      .filter((s) => n("required_" + s) > 0)
      .map((s) => s[0].toUpperCase() + s.slice(1) + " " + n("required_" + s));
    if (needs.length) rows.push(["Needs", needs.join(", ")]);
    return rows.length ? { type, rows, cooldown: cd } : null;
  }

  // All Lonely Tower enemies (Category:Enemies), parsed. Shared by the monster and item pages.
  async function loadEnemies() {
    const pages = new Map();
    let cont = {};
    for (let guard = 0; cont && guard < 40; guard++) {
      const r = await api(Object.assign({ action: "query", generator: "categorymembers", gcmtitle: "Category:Enemies", gcmnamespace: "0", gcmlimit: "50",
        prop: "revisions", rvprop: "content", rvslots: "main" }, cont));
      for (const p of (r.query && r.query.pages) || []) {
        const old = pages.get(p.pageid);
        if (!old || (!old.revisions && p.revisions)) pages.set(p.pageid, p);
      }
      cont = r.continue || null;
    }
    const out = [];
    for (const p of pages.values()) {
      if (!p.revisions) continue;
      const e = parseEnemy(p.title, p.revisions[0].slots.main.content);
      if (e) out.push(e);
    }
    return out;
  }

  // Turn the wiki's rendered {{ItemObtainedBy}} tables into plain rows (never inserted as HTML).
  function parseObtained(html) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    doc.querySelectorAll("style, script, link, img, .mw-empty-elt").forEach((n) => n.remove());
    const tables = [];
    doc.querySelectorAll("table").forEach((t) => {
      let title = ""; const headerRows = [], rows = [];
      t.querySelectorAll("tr").forEach((tr) => {
        const tds = [...tr.querySelectorAll("td")], ths = [...tr.querySelectorAll("th")];
        if (tds.length) {
          const cells = tds.map((td) => {
            const a = [...td.querySelectorAll("a[href^='/wiki/']")].find((x) => !/^\/wiki\/File:/i.test(x.getAttribute("href")));
            let text = (td.textContent || "").replace(/\s+/g, " ").trim();
            if (!text && a) text = (a.getAttribute("title") || "").trim();
            return a ? { text, page: decodeURIComponent(a.getAttribute("href").replace(/^\/wiki\//, "")).replace(/_/g, " ") } : { text };
          }).filter((c) => c.text);
          if (cells.length) rows.push(cells);
        } else if (ths.length === 1 && ths[0].classList.contains("Table-Title")) title = ths[0].textContent.replace(/\s+/g, " ").trim();
        else if (ths.length) headerRows.push(ths.map((th) => th.textContent.replace(/\s+/g, " ").trim()));
      });
      if (!rows.length) return;
      const width = Math.max(...rows.map((r) => r.length)), last = headerRows[headerRows.length - 1] || [];
      tables.push({ title, headers: last.length === width ? last : [], rows });
    });
    return tables;
  }

  // Link to our own item page.
  function itemHref(name, base) { return (base || "../") + "item/#" + encodeURIComponent(name); }


  // Text that may hold spoiler markers (from cleanWiki) -> nodes with tap-to-reveal spoilers.
  function spoilerNodes(text) {
    const frag = document.createDocumentFragment();
    String(text || "").split(/(\u0001[^\u0002]*\u0002)/).forEach((part) => {
      if (!part) return;
      if (part[0] === "\u0001") frag.append(makeSpoiler(document.createTextNode(part.slice(1, -1)), true));
      else frag.append(part);
    });
    return frag;
  }
  function makeSpoiler(content, inline) {
    ensureSpoilerCss();
    if (inline) {
      const s = document.createElement("span");
      s.className = "gd-spoiler"; s.tabIndex = 0; s.setAttribute("role", "button");
      s.setAttribute("aria-label", "Spoiler, tap to reveal"); s.title = "Spoiler: tap to reveal";
      s.append(content);
      const reveal = () => { s.classList.add("shown"); s.removeAttribute("role"); s.removeAttribute("aria-label"); s.title = ""; };
      s.addEventListener("click", (e) => { if (!s.classList.contains("shown")) { e.preventDefault(); reveal(); } });
      s.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && !s.classList.contains("shown")) { e.preventDefault(); reveal(); } });
      return s;
    }
    const box = document.createElement("div"); box.className = "gd-spoiler-block";
    const btn = document.createElement("button"); btn.type = "button"; btn.className = "btn"; btn.textContent = "Show spoiler";
    const inner = document.createElement("div"); inner.hidden = true; inner.append(content);
    btn.addEventListener("click", () => { inner.hidden = !inner.hidden; btn.textContent = inner.hidden ? "Show spoiler" : "Hide spoiler"; });
    box.append(btn, inner);
    return box;
  }
  let spoilerCss = false;
  function ensureSpoilerCss() {
    if (spoilerCss || typeof document === "undefined") return;
    spoilerCss = true;
    const st = document.createElement("style");
    st.textContent = `.gd-spoiler { background: var(--fg, #eef1fb); color: transparent; border-radius: 4px; cursor: pointer; padding: 0 3px; transition: background .15s, color .15s; }
    .gd-spoiler * { visibility: hidden; }
    .gd-spoiler:hover:not(.shown) { background: var(--muted, #9aa5c4); }
    .gd-spoiler.shown { background: var(--panel-2, #262f4d); color: inherit; cursor: auto; }
    .gd-spoiler.shown * { visibility: visible; }
    .gd-spoiler-block { margin: 6px 0 10px; padding: 8px 10px; border: 1px dashed var(--line, #34406a); border-radius: 10px; }
    .gd-spoiler-block > div { margin-top: 8px; }`;
    document.head.append(st);
  }
  const plain = (t) => String(t || "").replace(/[\u0001\u0002]/g, "");

  // Auction House: sell = ceil(base value × 0.7 × market). Matches 320/320 live items.
  const MARKETS = [
    { id: "slump", label: "In a slump", mult: 0.9 },
    { id: "chugging", label: "Chugging along", mult: 1.0 },
    { id: "hot", label: "Looking hot", mult: 1.1 },
    { id: "hothot", label: "Hot hot hot", mult: 1.2 },
  ];
  function sellPrice(base, mult) { return Math.ceil(Math.round(base * 0.7 * mult * 1e6) / 1e6); }

  // ---- What a dog is wearing ------------------------------------------
  // The game names worn items only by picture file (img/cosmetics/<slot>/clothes_dappervest.png),
  // so match that against the wiki's list of cosmetics. Same logic as the browser extension.
  const SLOTS = [
    ["head", "Head"], ["eyes", "Eyes"], ["face", "Face"], ["ears", "Ears"], ["nose", "Nose"], ["neck", "Neck"],
    ["shirt", "Shirt"], ["dress", "Dress"], ["cape", "Back"], ["arms", "Held"], ["pants", "Pants"], ["shoes", "Shoes"],
  ];
  function slotLabel(slot) {
    const hit = SLOTS.find((s) => s[0] === slot);
    return hit ? hit[1] : slot ? slot.charAt(0).toUpperCase() + slot.slice(1) : "Other";
  }
  function slotOrder(slot) { const i = SLOTS.findIndex((s) => s[0] === slot); return i < 0 ? SLOTS.length : i; }
  function guessCosmeticName(image) {
    let base = String(image || "").split("/").pop().replace(/\.(png|gif|webp)$/i, "");
    base = base.replace(/^clothes_/i, "").replace(/_(floppy|pointy)(_?ears?)?$/i, "");
    const words = base.split(/[_\-\s]+/).filter(Boolean);
    return words.length ? words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ") : null;
  }
  // Picture file names squash, reorder and abbreviate words. Spell those out first.
  const WORD_FIX = { flowdress: "flower dress", innertube: "inner tube", truckhat: "trucker hat", snowhat: "snow hat", uglysweater: "ugly sweater", dinohood: "dino hood", teefish: "fish tee", shirtwhite: "white button-down shirt" };
  const FILLER = /^(wearing|clothes|item|floppy|pointy|floppyear|pointyear|floppyears|pointyears)$/;
  function guessWords(guess) {
    return String(guess || "").toLowerCase().split(/\s+/).flatMap((w) => (WORD_FIX[w] || w).split(/[\s-]+/)).filter((w) => w && !FILLER.test(w));
  }
  function nameScore(words, name) {
    const c = norm(name);
    let s = 0;
    for (const w of words) if (w.length >= 2 && c.includes(w)) s += w.length;
    return s - Math.abs(c.length - words.join("").length) * 0.1;
  }
  function matchCosmeticName(guess, names) {
    if (!guess || !Array.isArray(names) || !names.length) return null;
    const letters = (x) => norm(x).split("").sort().join("");
    const words = guessWords(guess);
    if (!words.length) return null;
    const variants = [words];
    if (words.length > 1 && /^(shoes?|shirt|pants|dress|hat|item|clothes)$/.test(words[0])) variants.push(words.slice(1));
    const pool = names.map((n) => ({ n, c: norm(n) }));
    for (const v of variants) { const hit = pool.find((p) => p.c === v.join("")); if (hit) return { title: hit.n, exact: true }; }
    for (const v of variants) {
      const l = letters(v.join(""));
      const hits = pool.filter((p) => p.c.length === l.length && letters(p.n) === l);
      if (hits.length === 1) return { title: hits[0].n, exact: true };
    }
    for (const v of variants) {
      const ws = v.map(norm).filter((w) => w.length >= 3);
      if (!ws.length) continue;
      const hits = pool.filter((p) => ws.every((w) => p.c.includes(w))).sort((a, b) => a.c.length - b.c.length);
      if (hits.length) return { title: hits[0].n, exact: false };
    }
    return null;
  }

  // Name one worn item. worn: { image, slot, x, y } from the lookup service.
  // index: [{ n, t, x, y, img }] (every wiki cosmetic with where its mannequin places it).
  // gameName(image): the game's own name for that picture, when the helper has seen it.
  // Order: the game's own name, an exact wiki name match, the wiki item worn in the same
  // slot at the same spot on the dog, then the closest wiki name.
  const GENERIC = /^(glasses|shades|goggles|shoes|boots|sneakers|hat|cap|shirt|tee|dress|skirt|pants|scarf|necklace|earrings?|collar|tie|mask|hair|wig|crown|bow|wings|tail|jacket|coat|suit|socks|gloves|ears)$/;
  const SLOT_TYPES = { arms: ["arms", "held"], cape: ["back", "cape", "tail", "wings"], nose: ["nose", "face"], pants: ["pants", "legs"] };
  function nameWornItem(worn, index, gameName) {
    const g = gameName && gameName(worn.image);
    if (g) return { title: g, how: "game" };
    const guess = guessCosmeticName(worn.image);
    const list = Array.isArray(index) ? index : [];
    const byName = new Map(list.map((e) => [e.n, e]));
    const m = matchCosmeticName(guess, list.map((e) => e.n));
    if (m && m.exact) return { title: m.title, how: "name", entry: byName.get(m.title) };
    if (typeof worn.x === "number" && typeof worn.y === "number") {
      let spot = list.filter((e) => e.x === worn.x && e.y === worn.y);
      const types = SLOT_TYPES[worn.slot] || [worn.slot];
      const sameSlot = spot.filter((e) => e.t && types.includes(e.t));
      // Only one wiki item of this kind sits exactly here: that's the one, whatever the
      // picture is called (clothes_dancemat.png is the Dance Games Mat).
      if (sameSlot.length === 1) return { title: sameSlot[0].n, how: "spot", entry: sameSlot[0] };
      if (sameSlot.length) spot = sameSlot;
      if (spot.length) {
        const words = guessWords(guess);
        const best = spot.slice().sort((a, b) => nameScore(words, b.n) - nameScore(words, a.n))[0];
        // Several items can sit at the same spot (all the newsboy caps, all the glasses), so
        // only trust a spot match when the picture's own distinctive words are in the name.
        const distinct = words.filter((w) => w.length >= 3 && !GENERIC.test(w));
        const c = norm(best.n);
        if (distinct.length ? distinct.every((w) => c.includes(w)) : spot.length === 1) return { title: best.n, how: "spot", entry: best };
      }
    }
    if (m) return { title: m.title, how: "close", entry: byName.get(m.title) };
    return null;
  }

  // Every page in Category:Cosmetics (about 1,000 titles, two requests, cached a day).
  async function loadCosmeticNames() {
    const names = [];
    let cont = null;
    for (let i = 0; i < 6; i++) {
      const p = { action: "query", list: "categorymembers", cmtitle: "Category:Cosmetics", cmnamespace: "0", cmlimit: "500" };
      if (cont) p.cmcontinue = cont;
      const r = await api(p);
      for (const m of (r.query && r.query.categorymembers) || []) names.push(m.title);
      cont = r.continue && r.continue.cmcontinue;
      if (!cont) break;
    }
    return names;
  }

  const api_ = { WIKI, api, pageUrl, fileUrl, num, field, norm, fileToName, splitList, parseFishingRows, loadFishing, parseEnemy, cleanWiki, spoilerNodes, makeSpoiler, plain, templateFields, loadEnemies, parseObtained, itemHref, parseTokenPrizes, combatInfo, MARKETS, sellPrice, SLOTS, slotLabel, slotOrder, guessCosmeticName, matchCosmeticName, nameWornItem, loadCosmeticNames };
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
