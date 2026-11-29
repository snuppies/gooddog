# Good Dog (gooddog.cc): fan-made Dog Online helpers

A static site with small helper tools for Dog Online. No build step, no server:
plain HTML, CSS and JavaScript. Item and fishing data is read live from the public
dogonline.wiki API in the visitor's browser and cached for a day.

| Page | What it does |
| --- | --- |
| `/` | Home page listing the tools |
| `/temple/` | Temple of Dog tile solver (fewest clicks), with share links |
| `/bone/` | Golden Bone sliding-block solver (fewest moves, step-through), with share links |
| `/sell/` | Auction House sell prices: value × 0.7 × market, rounded up |
| `/monsters/` | Monster Guide: every Lonely Tower enemy (Category:Enemies, {{Enemy Info}}) with moves, drops, tips |
| `/fish/` | Fish finder: spot, bait, rod, time and weather for every catch on the wiki |
| `/shops/` | Shop prices: every shop's stock and prices, with today's Auction resale price |

Shared files: `assets/site.css` (look), `assets/wiki.js` (wiki client, sell formula, FishingRow parser)
and `assets/gamedata.js` (reads `data/game-data.json`).

## Game data (`data/game-data.json`)

Shop prices, exact item values, seeds and the Auction House market mood, as seen in the game.
The Dog Online Item Helper browser extension publishes this file once a day by committing it
to `main` with a GitHub token (see the extension's README). It contains only game-wide facts:
no inventory, counts, coins, notes, dog names or pages visited, and times are rounded to the hour.
The Sell prices, Shop prices and Item pages use it, and fall back to the wiki when it's empty.

Shape: `{ format: 1, updated, market: {id, label, seen}, shops: {id: {name, seen}},
items: [{name, image, value?, shops?: [{shop, price}]}], seeds: {crop: [seed names]} }`.

## Try it locally

    python3 -m http.server 8000

then open http://localhost:8000.

## Publish on GitHub Pages

1. Create a public GitHub repository and put these files at its root.
2. Settings → Pages → Build and deployment → Source: "Deploy from a branch", branch `main`, folder `/ (root)`.
3. The site appears at `https://<username>.github.io/<repo>/`.

## Custom domain

1. Buy the domain (Cloudflare Registrar charges at cost).
2. At the registrar's DNS, add A records for `@` pointing to
   185.199.108.153, 185.199.109.153, 185.199.110.153 and 185.199.111.153,
   and a CNAME record for `www` pointing to `<username>.github.io`.
   On Cloudflare, set these records to "DNS only" (grey cloud).
3. Repo Settings → Pages → Custom domain: enter the domain, then tick "Enforce HTTPS" once it is offered.

## Ground rules

Calculators and guides only. Dog Online's rules ban bots and automation, so no tool here
logs in to the game, clicks for you, or scrapes the game's servers. The game data file comes
from the site owner's own play (what the game already showed them, plus the helper's
optional, slow shop scan).
