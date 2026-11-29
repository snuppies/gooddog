// Good Dog dog lookup: a tiny Cloudflare Worker.
//
// GET /dog/<id>  ->  { serial, name, breed, worn: [{ image, slot }] }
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
  const worn = [];
  for (const l of Array.isArray(layers) ? layers : []) {
    const m = l && typeof l.image === "string" && /^cosmetics\/([a-z0-9_-]+)\/[\w\-.]+\.(png|gif|webp)$/i.exec(l.image);
    if (m) worn.push({ image: "img/" + l.image, slot: m[1].toLowerCase() });
  }
  return {
    serial: typeof dog.serial === "number" ? dog.serial : Number(id),
    name: typeof dog.name === "string" ? dog.name.slice(0, 80) : null,
    breed: typeof dog.breedName === "string" ? dog.breedName.slice(0, 80) : null,
    worn,
  };
}

export default {
  async fetch(req, env, ctx) {
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: Object.assign({ "Access-Control-Allow-Methods": "GET", "Access-Control-Max-Age": "86400" }, cors(req)) });
    }
    if (req.method !== "GET") return json(req, 405, { error: "Only GET." });
    const url = new URL(req.url);
    const m = /^\/dog\/(\d{1,9})\/?$/.exec(url.pathname);
    if (!m) return json(req, 404, { error: "Use /dog/<number>." });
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
