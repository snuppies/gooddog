# Good Dog (gooddog.cc): fan-made Dog Online helpers

A static site with small helper tools for Dog Online. No build step, no server:
plain HTML, CSS and JavaScript. Item and fishing data is read live from the public
dogonline.wiki API in the visitor's browser and cached for a day.

| Page | What it does |
| --- | --- |
| `/` | Home page listing the tools |
| `/temple/` | Temple of Dog tile solver (fewest clicks), with share links |
| `/bone/` | Golden Bone sliding-block solver: "Click for today's puzzle!" loads the day's boards from `data/game-data.json` (`bone`, shared by the helper extension), one saved board each for Easy, Hard and Insane (or your own), fewest moves with an animated step-through, share links |
| `/sell/` | Auction House sell prices: value × 0.7 × market, rounded up |
| `/lookup/` | Fish, Monsters & Items: item lookup (`#item=Name`) on top, with drop-down lists below for the Fish finder (`#fish=…&spot=…`), Monster Guide (Category:Enemies, {{Enemy Info}}, `#monster=…`) and every item (`#items`). Old `/fish/`, `/monsters/` and `/item/` links redirect here |
| `/shops/` | Shop prices: every shop's stock and prices, with today's Auction resale price |
| `/suggest/` | Comments & suggestions: an anonymous note box (needs the lookup service and its two extra settings below). The owner reads notes at `/suggest/inbox/` with a password |
| `/dog/` | Outfit lookup: type a dog's ID number to see everything it's wearing (needs the lookup service below) |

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
logs in to the game, clicks for you, or crawls the game's servers. The one exception to
"the site never talks to the game" is the outfit lookup: when a visitor types a dog's number,
the lookup service reads that one dog's public page (two small requests, then cached for
15 minutes), and the Outfits page reads the game's Fashion Spotlight list (one request,
cached for an hour). It never logs in, never runs on a schedule, and never walks through dogs.
The game data file comes from the site owner's own play (what the game already showed
them, plus the helper's optional, slow shop scan).

## Outfit lookup service (Cloudflare Worker)

The game's dog pages are public, but browsers won't let gooddog.cc read them directly, so
`/dog/` asks a tiny Cloudflare Worker at `https://api.gooddog.cc`. The code is
[`worker/worker.js`](worker/worker.js). Set it up once:

1. Cloudflare dashboard → **Workers & Pages** → **Create** → **Create Worker**. Name it
   `gooddog-api` and press **Deploy** (it deploys a hello-world first).
2. Press **Edit code**, replace everything with the contents of `worker/worker.js`, and
   press **Deploy**.
3. In the Worker's **Settings** → **Domains & Routes** → **Add** → **Custom domain**, enter
   `api.gooddog.cc`. Cloudflare creates the DNS record and certificate for you (a minute or two).
4. Check it: open `https://api.gooddog.cc/dog/<number>`, using the number from any dog's
   page address on dogonline.net. You should see the dog's name and a `worn` list. Then try
   `https://gooddog.cc/dog/#<number>`.

The free Workers plan (100,000 requests a day) is plenty. Only gooddog.cc may call it
from a browser. To change what it answers, edit the code in the dashboard (or here, then
paste it again).

## Comments & suggestions box

`/suggest/` sends each note to the same Worker (`POST /suggest`), which keeps it in a
Cloudflare KV namespace. Notes are read and deleted at `/suggest/inbox/` (not linked
anywhere, hidden from search engines), which asks the Worker for them with a password.

What a note keeps: the words typed, the kind of note, and the hour it arrived. The Worker
never reads the visitor's IP address, browser or cookies and never writes logs. Spam brakes:
a hidden field that bots fill in, a minimum time on the page, 2,000 characters at most,
only gooddog.cc may send, and 200 notes a day for the whole site.

Set it up once (after the Worker above exists):

1. **Make the storage.** Cloudflare dashboard → **Storage & Databases** → **KV** →
   **Create** (or **Create instance**). Name it `gooddog-suggestions` and create it.
2. **Connect it to the Worker.** Workers & Pages → `gooddog-api` → **Settings** →
   **Bindings** → **Add binding** → **KV namespace**. Variable name: `SUGGESTIONS`
   (exactly like that). KV namespace: `gooddog-suggestions`. Save.
3. **Pick the inbox password.** Same **Settings** page → **Variables and Secrets** →
   **Add**. Type: **Secret**. Variable name: `INBOX_PASSWORD`. Value: a password of at
   least 12 characters that you don't use anywhere else. Save. (It lives only in
   Cloudflare; it is never written in this repository.)
4. **Update the code.** Press **Edit code**, replace everything with the latest
   `worker/worker.js`, and press **Deploy**.
5. **Keep it anonymous.** Under **Settings** → **Observability**, make sure **Workers Logs**
   is turned off (switch it off if it's on), so Cloudflare doesn't keep a log of each visit.
6. **Try it.** Send a note from `https://gooddog.cc/suggest/`, then open
   `https://gooddog.cc/suggest/inbox/`, type the password, and it should be there.

To change the password later, edit the `INBOX_PASSWORD` secret. You can also see the raw
notes in the dashboard under KV → `gooddog-suggestions` → **KV Pairs**. The free plan
(1,000 saves and 100,000 reads a day) is plenty.
