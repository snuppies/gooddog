// Good Dog dog lookup: a tiny Cloudflare Worker.
//
// GET /dog/<id>           ->  { serial, name, breed, worn: [{ image, slot, x, y, name? }], layers: [{ image, x, y, z }] }
// GET /spotlight           ->  { dogs: [same shape as /dog] }  (the game's Fashion Spotlight, cached an hour)
// GET /cosmetics           ->  [{ n: wiki page name, t: slot type, x, y, img }]  (from dogonline.wiki)
// GET /img/cosmetics/...   ->  the game's own picture of a worn item
// GET /img/breeds/...      ->  the game's own picture of a dog's body (to draw the whole dog)
//
// The game's dog pages are public (no login), but the game doesn't let other
// websites read them from a browser, so this Worker reads one dog for the
// site when a visitor asks. It reads two things, both of which the game's own
// public dog page loads: the dog (dog.getState) and its picture layers
// (dog.render). Answers are cached for 15 minutes, so looking the same dog up
// again doesn't touch the game at all. It never logs in and keeps nothing.

const GAME = "https://dogonline.net";
const ALLOWED_ORIGINS = ["https://gooddog.cc", "https://www.gooddog.cc"];
const CACHE_SECONDS = 15 * 60;
const UA = "GoodDogFanSite/1.0 (+https://gooddog.cc/about/)";
const WIKI_API = "https://dogonline.wiki/w/api.php";
const INDEX_SECONDS = 24 * 3600;
const IMG_SECONDS = 7 * 24 * 3600;
const SPOTLIGHT_SECONDS = 3600;

function cors(req) {
  const origin = req.headers.get("Origin");
  const h = { Vary: "Origin" };
  if (origin && ALLOWED_ORIGINS.includes(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
}

function json(req, status, body, extra) {
  return new Response(JSON.stringify(body), {
    status,
    headers: Object.assign({ "Content-Type": "application/json; charset=utf-8" }, cors(req), extra || {}),
  });
}

function trpcUrl(proc, input) {
  return GAME + "/api/trpc/" + proc + "?batch=1&input=" + encodeURIComponent(JSON.stringify({ 0: input }));
}

async function trpc(proc, input) {
  const res = await fetch(trpcUrl(proc, input), { headers: { "User-Agent": UA, Accept: "application/json" } });
  if (!res.ok) throw new Error("game answered " + res.status);
  const body = await res.json();
  const entry = Array.isArray(body) ? body[0] : body;
  if (!entry || !entry.result || !entry.result.data) throw new Error("unexpected answer from the game");
  const d = entry.result.data;
  return d && typeof d === "object" && "json" in d ? d.json : d;
}

// Only what the page needs: name, breed and worn items. No stats, owner or gallery.
async function lookup(id) {
  const state = await trpc("dog.getState", { json: { id: String(id) } });
  const dog = state && state.dog;
  if (!dog || !dog.uuid) return null;
  const layers = await trpc("dog.render", {
    json: { dogUUID: dog.uuid, breedId: null, cosmeticIds: null },
    meta: { values: { breedId: ["undefined"], cosmeticIds: ["undefined"] }, v: 1 },
  });
  const worn = wornFrom(layers);
  // The dog's public page often lists items with their real names (gallery, item bank).
  // Use those to name worn items exactly.
  nameFrom(state, worn);

  return {
    serial: typeof dog.serial === "number" ? dog.serial : Number(id),
    name: typeof dog.name === "string" ? dog.name.slice(0, 80) : null,
    breed: typeof dog.breedName === "string" ? dog.breedName.slice(0, 80) : null,
    worn,
    layers: pictureFrom(layers),
  };
}

// The game's picture layers -> the worn items (skips the dog's own body and face).
function wornFrom(layers) {
  const worn = [];
  for (const l of Array.isArray(layers) ? layers : []) {
    const m = l && typeof l.image === "string" && /^cosmetics\/([a-z0-9_-]+)\/[\w\-.]+\.(png|gif|webp)$/i.exec(l.image);
    if (!m) continue;
    const o = l.origin || {};
    worn.push({
      image: "img/" + l.image,
      slot: m[1].toLowerCase(),
      x: typeof o.x === "number" ? o.x : null,
      y: typeof o.y === "number" ? o.y : null,
    });
  }
  return worn;
}

// The game's picture layers, as the game itself stacks them on a 320 × 320 square:
// each picture at its natural size, its top-left corner at (x, y), higher z on top.
// The same answer we already read for the worn list, so drawing the dog costs the
// game nothing extra. Only body and clothing pictures pass.
const LAYER_IMAGE = /^(?:breeds|cosmetics)\/(?:[a-z0-9_-]+\/)?[\w\-.]+\.(?:png|gif|webp)$/i;
function pictureFrom(layers) {
  const out = [];
  for (const l of Array.isArray(layers) ? layers.slice(0, 40) : []) {
    if (!l || typeof l.image !== "string" || l.image.includes("..") || !LAYER_IMAGE.test(l.image)) continue;
    const o = l.origin || {};
    out.push({
      image: "img/" + l.image,
      x: typeof o.x === "number" ? o.x : 0,
      y: typeof o.y === "number" ? o.y : 0,
      z: typeof l.zIndex === "number" ? l.zIndex : 0,
    });
  }
  return out;
}

function nameFrom(state, worn) {
  const names = {};
  (function collect(v, depth) {
    if (!v || typeof v !== "object" || depth > 6) return;
    if (Array.isArray(v)) return v.forEach((x) => collect(x, depth + 1));
    if (typeof v.image === "string" && typeof v.name === "string") {
      const img = v.image.replace(/^\/+/, "");
      const key = img.startsWith("img/") ? img : "img/" + img;
      if (/^img\/cosmetics\//.test(key)) names[key] = v.name.slice(0, 80);
    }
    for (const k of Object.keys(v)) if (v[k] && typeof v[k] === "object") collect(v[k], depth + 1);
  })(state, 0);
  for (const w of worn) if (names[w.image]) w.name = names[w.image];
}

// The dogs in the Fashion Spotlight on the game's home page, with what they're wearing.
async function spotlight() {
  const list = await trpc("topDogs.spotlightDogs", { json: null, meta: { values: ["undefined"], v: 1 } });
  const dogs = [];
  for (const d of Array.isArray(list) ? list.slice(0, 12) : []) {
    if (!d || typeof d.serial !== "number") continue;
    dogs.push({
      serial: d.serial,
      name: typeof d.name === "string" ? d.name.slice(0, 80) : null,
      breed: typeof d.breedName === "string" ? d.breedName.slice(0, 80) : null,
      worn: wornFrom(d.layers),
      layers: pictureFrom(d.layers),
    });
  }
  return { dogs, checkedAt: new Date().toISOString() };
}

// Every cosmetic on the wiki with its slot and where the wiki's mannequin places it.
// The mannequin's left/top are the same numbers the game uses to place the item on
// a dog, so the page can match a worn picture to its wiki page even when the file
// name and the item name look nothing alike.
function templateField(text, field) {
  const m = new RegExp("\\|\\s*" + field + "\\s*=((?:\\{\\{[^{}]*\\}\\}|[^|{}\\n])*)", "i").exec(text);
  return m ? m[1].trim() : null;
}

// The text inside {{Name ...}}, allowing templates nested inside it.
function templateBody(text, name) {
  const start = text.search(new RegExp("\\{\\{\\s*" + name + "\\s*\\|", "i"));
  if (start < 0) return null;
  let depth = 0;
  for (let i = start; i < text.length - 1; i++) {
    if (text[i] === "{" && text[i + 1] === "{") { depth++; i++; }
    else if (text[i] === "}" && text[i + 1] === "}") { depth--; i++; if (!depth) return text.slice(start + 2, i - 1); }
  }
  return null;
}

async function wikiIndex() {
  const out = [];
  let cont = {};
  for (let i = 0; i < 40; i++) {
    const params = new URLSearchParams(Object.assign({
      action: "query", format: "json", formatversion: "2",
      generator: "categorymembers", gcmtitle: "Category:Cosmetics", gcmnamespace: "0", gcmlimit: "50",
      prop: "revisions", rvprop: "content", rvslots: "main",
    }, cont));
    const res = await fetch(WIKI_API + "?" + params, { headers: { "User-Agent": UA } });
    if (!res.ok) throw new Error("wiki answered " + res.status);
    const r = await res.json();
    for (const p of (r.query && r.query.pages) || []) {
      const rev = p.revisions && p.revisions[0];
      const text = rev ? String((rev.slots && rev.slots.main && rev.slots.main.content) || "").replace(/<!--[\s\S]*?-->/g, "") : "";
      const man = templateBody(text, "Mannequin");
      const num = (v) => (v != null && /^-?\d+$/.test(v) ? Number(v) : null);
      const type = (templateField(text, "cosmetic_type") || "").toLowerCase().split("/")[0].trim() || null;
      const img = (templateField(text, "image") || "").replace(/\{\{\s*PAGENAME\s*\}\}/gi, p.title).replace(/^File:/i, "") || null;
      out.push({ n: p.title, t: type, x: man ? num(templateField(man, "left")) : null, y: man ? num(templateField(man, "top")) : null, img });
    }
    if (!r.continue) break;
    cont = r.continue;
  }
  return out;
}

async function cached(req, ctx, path, seconds, make) {
  const url = new URL(req.url);
  const cache = caches.default;
  const key = new Request(url.origin + path, { method: "GET" });
  const hit = await cache.match(key);
  if (hit) return { status: hit.status, text: await hit.text(), hit: true };
  const { status, body } = await make();
  const text = JSON.stringify(body);
  if (status === 200 || status === 404) {
    ctx.waitUntil(cache.put(key, new Response(text, { status, headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=" + seconds } })));
  }
  return { status, text, hit: false };
}

async function gameImage(req, ctx, path) {
  const cache = caches.default;
  const key = new Request(new URL(req.url).origin + path, { method: "GET" });
  const hit = await cache.match(key);
  if (hit) return hit;
  const res = await fetch(GAME + path, { headers: { "User-Agent": UA } });
  const type = res.headers.get("Content-Type") || "";
  if (!res.ok || !/^image\//.test(type)) return new Response("Not found", { status: 404 });
  const out = new Response(res.body, { headers: { "Content-Type": type, "Cache-Control": "public, max-age=" + IMG_SECONDS } });
  ctx.waitUntil(cache.put(key, out.clone()));
  return out;
}

export default {
  async fetch(req, env, ctx) {
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: Object.assign({ "Access-Control-Allow-Methods": "GET", "Access-Control-Max-Age": "86400" }, cors(req)) });
    }
    if (req.method !== "GET") return json(req, 405, { error: "Only GET." });
    const url = new URL(req.url);

    // Pictures of worn items and dog bodies, so the page can show the items and the whole dog.
    if (/^\/img\//.test(url.pathname) && LAYER_IMAGE.test(url.pathname.slice(5)) && !url.pathname.includes("..")) {
      try {
        return await gameImage(req, ctx, url.pathname);
      } catch (e) {
        return new Response("Couldn't reach Dog Online", { status: 502 });
      }
    }

    if (url.pathname === "/cosmetics" || url.pathname === "/cosmetics/") {
      try {
        const r = await cached(req, ctx, "/cosmetics", INDEX_SECONDS, async () => ({ status: 200, body: await wikiIndex() }));
        return new Response(r.text, { status: r.status, headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=3600", "X-Cache": r.hit ? "HIT" : "MISS" }, cors(req)) });
      } catch (e) {
        return json(req, 502, { error: "Couldn't reach the wiki just now." });
      }
    }

    if (url.pathname === "/spotlight" || url.pathname === "/spotlight/") {
      try {
        const r = await cached(req, ctx, "/spotlight", SPOTLIGHT_SECONDS, async () => ({ status: 200, body: await spotlight() }));
        return new Response(r.text, { status: r.status, headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=600", "X-Cache": r.hit ? "HIT" : "MISS" }, cors(req)) });
      } catch (e) {
        return json(req, 502, { error: "Couldn't reach Dog Online just now." });
      }
    }

    const m = /^\/dog\/(\d{1,9})\/?$/.exec(url.pathname);
    if (!m) return json(req, 404, { error: "Use /dog/<number>, /spotlight, /cosmetics, /img/cosmetics/… or /img/breeds/…" });
    const id = String(Number(m[1]));

    const cache = caches.default;
    const key = new Request(url.origin + "/dog/" + id, { method: "GET" });
    const hit = await cache.match(key);
    if (hit) {
      const body = await hit.text();
      return new Response(body, { status: hit.status, headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "X-Cache": "HIT" }, cors(req)) });
    }

    let status = 200;
    let body;
    try {
      const dog = await lookup(id);
      if (dog) body = Object.assign(dog, { checkedAt: new Date().toISOString() });
      else {
        status = 404;
        body = { error: "No dog with that number." };
      }
    } catch (e) {
      return json(req, 502, { error: "Couldn't reach Dog Online just now. Try again in a minute." });
    }
    const text = JSON.stringify(body);
    ctx.waitUntil(
      cache.put(key, new Response(text, { status, headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=" + CACHE_SECONDS } }))
    );
    return new Response(text, { status, headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "X-Cache": "MISS", "Cache-Control": "public, max-age=300" }, cors(req)) });
  },
};
