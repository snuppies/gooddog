// Site-wide search box in the header: tools, monsters, fish and items.
(function () {
  "use strict";
  const W = window.DogWiki;
  const header = document.querySelector("header.top");
  if (!W || !header) return;
  const ROOT = new URL("../", document.currentScript.src).href; // site root, wherever this page lives
  const TOOLS = [
    ["Temple Tile Solver", "temple/", "temple tiles puzzle lights"],
    ["Golden Bone Solver", "bone/", "golden bone rush hour sliding blocks"],
    ["Sell Price Calculator", "sell/", "sell price auction house market"],
    ["Fish Finder", "lookup/#fish", "fish fishing bait rod spot"],
    ["Monster Guide", "lookup/#monster", "monsters enemies lonely tower bosses"],
    ["Item Lookup", "lookup/", "items lookup drops"],
    ["Outfit Lookup", "dog/", "outfits dogs clothes wearing cosmetics fashion spotlight"],
    ["Torment Nexus Guide", "nexus/", "torment nexus guide strategy farm enemies lonely tower scythe donut sakura stick dogmatic seal"],
  ];
  // A dog's ID number ("12345", "#12345" or a dog page address) goes to the Outfit Lookup.
  function dogId(text) {
    const m = /^(?:#\s*|(?:https?:\/\/)?(?:www\.)?dogonline\.net\/dog\/)?(\d{1,9})\/?$/i.exec(String(text || "").trim());
    return m && Number(m[1]) > 0 ? String(Number(m[1])) : null;
  }
  const dogHref = (id) => ROOT + "dog/#" + id;

  const css = document.createElement("style");
  css.textContent = `
  .gsearch { position: relative; flex: 1 1 220px; max-width: 280px; }
  .gsearch input { padding: 7px 10px 7px 32px; font-size: 14px; border-radius: 99px; background: var(--panel); }
  .gsearch .mag { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); color: var(--muted); pointer-events: none; font-size: 14px; }
  .gresults { position: absolute; z-index: 30; top: calc(100% + 6px); left: 0; right: 0; min-width: 260px; max-height: 70vh; overflow: auto; list-style: none; margin: 0; padding: 6px;
    background: var(--panel-2); border: 1px solid var(--line); border-radius: 12px; box-shadow: 0 10px 30px rgba(0,0,0,.4); }
  .gresults .grp { font-size: 11.5px; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; padding: 6px 8px 2px; }
  .gresults a { display: flex; justify-content: space-between; gap: 10px; padding: 7px 9px; border-radius: 8px; color: var(--fg); text-decoration: none; font-size: 14px; }
  .gresults a span { color: var(--muted); font-size: 12px; }
  .gresults a:hover, .gresults a:focus-visible, .gresults a.active { background: var(--line); outline: none; }
  .gresults .none { padding: 8px 9px; color: var(--muted); font-size: 13.5px; }
  @media (max-width: 560px) { .gsearch { order: 3; flex-basis: 100%; max-width: none; } .gresults { right: 0; } }`;
  document.head.append(css);

  const form = document.createElement("form");
  form.className = "gsearch"; form.setAttribute("role", "search");
  form.innerHTML = '<span class="mag" aria-hidden="true">⌕</span><input type="search" autocomplete="off" placeholder="Search items, fish, dog IDs…" aria-label="Search the site"><ul class="gresults" hidden></ul>';
  header.append(form);
  const input = form.querySelector("input"), out = form.querySelector(".gresults");

  // Wiki titles are case-sensitive after the first letter, so try a couple of spellings.
  const titleCase = (t) => t.toLowerCase().replace(/\S+/g, (w) => w[0].toUpperCase() + w.slice(1));
  async function wikiTitles(text) {
    const res = await Promise.allSettled([
      ...[...new Set([text, titleCase(text)])].map((t) => W.api({ action: "query", list: "prefixsearch", pssearch: t, psnamespace: "0", pslimit: "10" })),
      W.api({ action: "query", list: "search", srsearch: text, srnamespace: "0", srlimit: "10", srprop: "" }),
    ]);
    const seen = new Set();
    for (const r of res) if (r.status === "fulfilled") {
      const q = r.value.query || {};
      for (const h of q.prefixsearch || q.search || []) seen.add(h.title);
    }
    return [...seen].slice(0, 12);
  }
  // Which of these pages are monsters or fish? (One request.)
  async function kinds(titles) {
    const kind = new Map();
    if (!titles.length) return kind;
    const r = await W.api({ action: "query", prop: "categories", clcategories: "Category:Enemies|Category:Fish", cllimit: "max", titles: titles.join("|") });
    for (const p of (r.query && r.query.pages) || []) {
      const cats = (p.categories || []).map((c) => c.title);
      kind.set(p.title, cats.includes("Category:Enemies") ? "monster" : cats.includes("Category:Fish") ? "fish" : "item");
    }
    return kind;
  }

  let seq = 0, timer = 0;
  input.addEventListener("input", () => {
    clearTimeout(timer);
    const text = input.value.trim();
    if (!text) { out.hidden = true; return; }
    timer = setTimeout(() => run(text), 220);
  });
  async function run(text) {
    const my = ++seq;
    const id = dogId(text);
    if (id) return drawDog(id);
    const n = W.norm(text);
    const low = text.toLowerCase();
    const tools = TOOLS.filter(([name, , words]) => W.norm(name).includes(n) || (low.length >= 3 && words.split(" ").some((w) => w.startsWith(low))));
    draw(tools, null);
    if (text.length < 2) return;
    try {
      const titles = await wikiTitles(text);
      if (my !== seq) return;
      const kind = await kinds(titles);
      if (my !== seq) return;
      const want = W.norm(text);
      titles.sort((a, b) => (W.norm(b) === want) - (W.norm(a) === want) || W.norm(b).startsWith(want) - W.norm(a).startsWith(want));
      draw(tools, titles.map((t) => [t, kind.get(t) || "item"]));
    } catch (e) { if (my === seq) draw(tools, []); }
  }
  function link(text, href, note) {
    const a = document.createElement("a"); a.href = href; a.textContent = text;
    if (note) { const s = document.createElement("span"); s.textContent = note; a.append(s); }
    const li = document.createElement("li"); li.append(a); return li;
  }
  function drawDog(id) {
    out.textContent = "";
    const grp = document.createElement("li"); grp.className = "grp"; grp.textContent = "Dogs"; out.append(grp);
    const li = link("Dog #" + id, dogHref(id), "Outfit Lookup"); li.firstChild.dataset.hit = "1"; out.append(li);
    out.hidden = false;
  }
  function draw(tools, hits) {
    out.textContent = "";
    const grp = (t) => { const li = document.createElement("li"); li.className = "grp"; li.textContent = t; out.append(li); };
    if (tools.length) { grp("Tools"); tools.forEach(([name, path]) => out.append(link(name, ROOT + path))); }
    if (hits === null) { const li = document.createElement("li"); li.className = "none"; li.textContent = "Searching the wiki…"; if (input.value.trim().length > 1) out.append(li); }
    else {
      const groups = { monster: ["Monsters", (t) => ROOT + "lookup/#monster=" + encodeURIComponent(t), "Monster Guide"],
        fish: ["Fish", (t) => ROOT + "lookup/#fish=" + encodeURIComponent(t), "Fish Finder"],
        item: ["Items & wiki pages", (t) => ROOT + "page/#" + encodeURIComponent(t), ""] };
      for (const k of ["monster", "fish", "item"]) {
        const list = hits.filter(([, kk]) => kk === k);
        if (!list.length) continue;
        grp(groups[k][0]); list.forEach(([t]) => { const li = link(t, groups[k][1](t), groups[k][2]); if (!out.querySelector("a[data-hit]") && W.norm(t) === W.norm(input.value)) li.firstChild.dataset.hit = "1"; out.append(li); });
      }
      if (!tools.length && !hits.length) { const li = document.createElement("li"); li.className = "none"; li.textContent = "Nothing found. Try another spelling."; out.append(li); }
    }
    out.hidden = !out.children.length;
  }

  // Enter opens the first result; arrows move through them; "/" focuses the box from anywhere.
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    // A dog number works even before the results box has caught up with the typing.
    const id = dogId(input.value);
    if (id) { clearTimeout(timer); location.href = dogHref(id); return; }
    // Prefer the best wiki match over a tool link.
    const a = out.querySelector("a[data-hit]") || out.querySelector("a");
    if (a) a.click();
  });
  form.addEventListener("keydown", (e) => {
    const links = [...out.querySelectorAll("a")];
    if (!links.length || !["ArrowDown", "ArrowUp"].includes(e.key)) { if (e.key === "Escape") { out.hidden = true; input.blur(); } return; }
    e.preventDefault();
    let i = links.indexOf(document.activeElement);
    i = e.key === "ArrowDown" ? Math.min(i + 1, links.length - 1) : i - 1;
    (i < 0 ? input : links[i]).focus();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) { e.preventDefault(); input.focus(); }
  });
  document.addEventListener("click", (e) => { if (!form.contains(e.target)) out.hidden = true; });
  input.addEventListener("focus", () => { if (out.children.length) out.hidden = false; });
  // Following a link to the page you're already on (only the #part changes) should still close the box.
  window.addEventListener("hashchange", () => { out.hidden = true; input.value = ""; input.blur(); });
})();
