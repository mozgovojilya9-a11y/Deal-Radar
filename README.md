# Deal Radar — Marktplaats deals inside a Telegram Mini App

Deal Radar scans configured Marktplaats categories near a Dutch postcode, estimates asking-price medians from observed listings, and publishes qualifying offers inside the app catalog. Telegram is used only to open the Mini App; no deal notifications are sent to Telegram chats.

## Architecture — no hosted database

- `bot.py` — Python scanner, model-aware filters, rolling price comparison, and JSON feed generation. It counts unique listing IDs and duplicate search hits separately. Listings without enough comparable prices are kept as review candidates without a fabricated discount.
- `retail_prices.json` — source-backed current-new-price references keyed by exact model group; references older than 45 days are ignored. This is a curated fallback cache, not a live web crawler. With neither Marktplaats comparables nor an exact fresh retail reference, a listing stays a candidate with no invented profit.
- `config.json` — postcode, 50 km radius, 40 product searches, price limits, discount thresholds, up to 5 result pages per query (up to 500 results), candidate review rules, and a 30-day maximum listing age.
- `.github/workflows/deals.yml` — scheduled scan every 10 minutes and manual dispatch.
- `deals-data` branch — stores `data/deals.json` as a single replaceable commit; the workflow creates the branch on its first run.
- `web/` — Next.js Mini App deployed from GitHub (Vercel and/or Netlify). `/api/deals` reads the GitHub JSON feed and caches it for one minute.
- Favorites and display filters are stored locally in each browser with `localStorage`.
- Rolling market comparison is stored in `state.db` and restored with GitHub Actions cache; cache eviction can reset price history.

Supabase is not used or required. Your laptop does not need to be running.

## GitHub Actions

Open **Actions → deals → Run workflow** to start a manual scan. The scanner needs no GitHub secrets: it reads Marktplaats and publishes the JSON feed. The workflow needs repository Contents read/write permission. It runs about every 10 minutes; GitHub may delay scheduled starts. Each category query scans up to 5 pages × 100 results, not every listing on the entire Marktplaats site. Listings older than 30 days are excluded.

## Free AI product matching

Deal Radar uses Google's Gemini API on its free tier for product identity checks and query planning. It does not call OpenAI or any paid AI API. If the Gemini free quota is unavailable, the scheduled scanner falls back to deterministic matching; it can also use local Ollama when configured. Price medians, resale estimates, fees and ROI are calculated by code, never invented by the model.

### Enable Gemini (recommended)

1. Create or open a Gemini API key in [Google AI Studio](https://aistudio.google.com/app/apikey).
2. Make sure the Google Cloud project is on the **Free** usage tier and has no active Cloud Billing account linked. The free tier has per-model request and token limits; it is not unlimited.
3. In **GitHub → Deal-Radar → Settings → Secrets and variables → Actions**, add a repository secret named `GEMINI_API_KEY`.
4. In **Vercel → Project → Settings → Environment Variables**, add `GEMINI_API_KEY` and set its value to the same key. Keep it server-side; never add a `NEXT_PUBLIC_` prefix.
5. Redeploy the Vercel project after adding the variable. The GitHub scanner will pick up the secret on its next scheduled run.

The default model is `gemini-3.5-flash-lite`. The scheduled scanner reviews at most four new/changed listings per category per run and caches results by listing text to conserve the free quota. The manual research report uses Gemini only when the Vercel environment variable is configured.

### Optional local fallback on macOS

If the Gemini free quota is temporarily exhausted, you can run a local model with Ollama instead. Install [Ollama](https://ollama.com/download), then run:

```bash
ollama pull qwen2.5:3b
bash scripts/run_local_radar.sh
```

For automatic local scans every 15 minutes while your Mac is logged in and Ollama is running:

```bash
bash scripts/install_macos_schedule.sh
```

The local scanner stores its review cache and SQLite database under `~/Library/Application Support/DealRadar`. It publishes only the resulting JSON feed to the existing `deals-data` branch.

### Cost and privacy

Gemini free tier provides limited free model requests. Google states that content submitted on the unpaid tier may be used to improve its products, so only public listing titles/descriptions and product search terms should be sent; do not send personal or confidential information. If a billing account is linked, paid usage may be charged. Check the project's tier and usage in Google AI Studio.

## Vercel

Set Root Directory to `web`, Framework to Next.js, Production Branch to `main`. Add this server-only Production Environment Variable:

- `TELEGRAM_TOKEN` — validates signed Telegram Mini App `initData`; it is not used by the scanner.

Optional: `DEALS_FEED_URL` can override the public raw GitHub URL to `data/deals.json`.

No Supabase variables are needed.

## Public website

The marketing site lives in the same Next.js app, next to the Mini App:

- `/` — the existing Mini App (unchanged; this is the URL BotFather opens).
- `/nl/...` (default) and `/en/...` — the public website: home, how it works, features, categories, about, FAQ, contact, privacy and terms. Dutch and English texts live in `web/lib/site/dictionaries/`.
- Live data (hero deals, scanner numbers, demo catalogue, category counts) comes from the same public `deals.json` feed as `/api/deals`; pages are regenerated at most every 5 minutes. Reserved, inactive and older-than-30-days listings are never shown.
- Contact details and branding: `web/site-config.ts`. Empty fields are hidden on the site.
- Contact form: `POST /api/contact` with server-side validation, honeypot, fill-time and link-spam checks, a per-instance rate limit (5/hour per IP) and delivery to Telegram (`CONTACT_TELEGRAM_CHAT_ID`) and/or email via Resend (`RESEND_API_KEY`, `CONTACT_FROM_EMAIL`). Without a configured channel it answers "unavailable" — it never pretends to send.
- SEO: per-page titles and descriptions, canonical URLs, `hreflang` alternates, Open Graph/X cards with a generated image, `sitemap.xml`, `robots.txt` and schema.org data (WebSite, WebApplication, BreadcrumbList, FAQPage). Set `NEXT_PUBLIC_SITE_URL` once a custom domain is connected.

Checks: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.

## Telegram Mini App

Use BotFather `/setmenubutton` to point the bot menu button at the Vercel Production URL. Telegram opens the Mini App; deal cards are shown inside the app, not sent as chat messages.

## Local development

Requirements: Python 3.9+ and Node.js 24+.

```bash
python -m unittest discover -s tests
python bot.py --dry
cd web
npm install
npm run typecheck
npm run build
npm run dev
```

## Subscription (Paddle on the web and in the apps, Telegram Stars in Telegram)

Everything is paid; there is no free trial. The first month is half price, once per buyer.

| Where | Month | First month | Year | Seller keeps |
|---|---|---|---|---|
| Website, desktop and Android apps — **Paddle** | €20, renews | €10 (−50% discount on the first transaction) | €200, renews (2 months free) | ≈ 92% (Paddle: 5% + $0.50; Paddle is the merchant of record and handles VAT) |
| Telegram Mini App — **Stars** | 1,000 ⭐, renews every 30 days | 500 ⭐, one-time, 30 days | 10,000 ⭐, one-time, 365 days | ≈ 55–60% |

Telegram requires Stars for digital goods sold inside a Mini App, so Telegram users pay in Stars; Paddle buyers can
also use their subscription inside the Mini App by signing in with their receipt.

- **No accounts, no e-mails sent by us.** After Paddle checkout the paid transaction gives the device a signed session
  cookie (`/api/paddle/claim`). On another device the buyer signs in with their e-mail plus the invoice number from
  Paddle's receipt (`/api/paddle/restore`). Paddle's customer portal (`/api/paddle/portal`) handles payment method,
  invoices and cancellation.
- **Who paid:** Paddle subscription status (cached 10 minutes in Upstash, checked again before locking anyone out;
  past-due keeps access 3 days) and the bot's Star transactions. `web/lib/subscription.ts` combines both.
- **Protected data:** without access the catalogue returns counts only; search, analytics and the AI advisor answer 402.
  With `FEED_KEY` the published feed is sealed. The public website shows deals at least 48 hours old.
- **EU consumer rules:** the buyer ticks that the service starts immediately (right of withdrawal lapses) before a plan
  can be chosen.

### Switching it on

The paywall stays **off** until all steps are done; until then the app is free as before.

1. Create a Paddle account (individuals are accepted; Paddle reviews the product first). Start in **sandbox**.
2. In Vercel set `PADDLE_API_KEY` (server API key), `PADDLE_CLIENT_TOKEN` (client-side token), `PADDLE_ENV`
   (`sandbox`, later `production`), `SESSION_SECRET` (any long random string), and connect **Upstash Redis** (free).
3. Redeploy, then open `https://<app>/api/paddle/setup?key=<CRON_SECRET>` once: it creates the product, the €20 and
   €200 prices and the first-month discount, and remembers their ids. Running it again changes nothing.
4. In Paddle add the app's domain to the approved checkout domains, make a sandbox test purchase, then repeat
   steps 2–3 with production keys and `PADDLE_ENV=production`.
5. For Stars: `TELEGRAM_TOKEN` and once `https://<app>/api/telegram/setup?key=<CRON_SECRET>` (webhook, `/terms`,
   `/paysupport`).
6. Switch on: Vercel `PAYWALL_ENABLED=1` (redeploy). Optional: `FEED_KEY` in Vercel and GitHub to seal the feed, and
   GitHub variable `PAYWALL_ENABLED=1` so Stars subscribers get Telegram alerts.

## Radar quality: clean model names, deal score, price drops

**Clean model names.** Seller wording is removed from a listing title before it is searched or matched
(`stripSellerNoise` in `web/lib/product-identity.ts`): battery health, OS version, condition, trade-in and warranty
remarks, price talk, colours and "+ extras". `iPhone 14 Plus 128GB Accu 86% iOS 27.0 Zwart | Nette Staat` is searched
and matched as `iPhone 14 Plus 128GB`. Every used-goods source retries once with a shorter name when it returns
fewer than three rows. A title that names only a brand and a product type ("Tissot horloge") gets no market value.

**Empty results are retried soon.** A valuation that found a market value is cached for `external_market.cache_hours`
(72 h). One that found none is cached for `empty_cache_hours` (6 h), doubling after every further miss up to the long
cache. Raising `RESEARCH_RULES` in `bot.py` sends every earlier empty result back to the queue at once.

**Deal score 0–100** (`deal_score` in `bot.py`, mirrored by `web/lib/score.ts`, both checked against
`score_fixtures.json`): profit 30, ROI 20, evidence 25, liquidity 10, freshness 15, minus risk penalties (warnings,
single-site evidence). Best / Good / Watchlist are decided by the existing rules; the score orders deals
inside a tier, is the "По баллу сделки" sort, and is broken down in the listing card.

**Price drops.** `listing_prices` keeps every asking price a listing had (additive migration). The feed carries
`previous_price`, `price_dropped_at` and `price_history`; the catalogue has a "Цена снижена" filter, and a Best/Good
deal whose price went down after its last Telegram alert is announced once more.

## Deal Radar 2.0

**Pipeline** (`bot.py`): 1) all categories fetched concurrently (3 workers, shared rate limiter ~3 req/s to Marktplaats,
retry with back-off) → 2) de-duplication by listing id → 3) fast filters (model, accessory, price type, reserved,
lots, date, risk) → 4) cheap pre-filter: listings far below current Marktplaats asking prices get the external price
check first → 5) model/condition matching → 6) independent market value (shops, refurbishers, Vinted, Kleinanzeigen;
24 h cache, history kept) → 7) profit after negotiation, fees and costs → 8) Best / Good / Watchlist / Rejected.
Liveness/reserved re-checks run in parallel (4 workers). Every run is stored in `scan_runs`; the feed carries the
processing funnel, run history, market price changes and a sample of rejected listings with reasons.

Measured on the same 6 categories against live Marktplaats (external research off in both runs): **291 s → 107 s
(−63 %)**, same number of listings (3216 / 3215; the listing-id sets differ only by live churn).

**Categories:** Best deals (high confidence: ≥6 independent used offers from ≥2 sites), Good deals (confirmed profit,
medium confidence or smaller margin), Watchlist (no independent value yet, too little data, wide price spread,
or a price suspiciously far below market), Rejected (shown in Analytics with the reason).

### Free services used (budget €0)

| Service | Use | Free limit |
|---|---|---|
| GitHub Actions | scanner runs, feed branch | free for public repositories |
| Vercel Hobby | Mini App + API | Hobby plan limits; cron on Hobby is daily only |
| Marktplaats public search API | candidate listings | rate-limited by us to ~3 req/s |
| Kleinanzeigen, Vinted, Refurbed, Coolblue, MediaMarkt, Alternate, beslist.nl | independent prices (public pages) | plain HTTP, no keys |
| PDOK Locatieserver | geocoding | free Dutch government API |
| Tavily (optional) | web search for the AI advisor | 1,000 searches/month, no card |
| Gemini API (existing key) | advisor wording, optional Google search | free-tier quota |
| cron-job.org (optional) | calls `/api/cron/scan` every 10 min | free |

No paid APIs, databases or libraries are required. eBay, Back Market, Amazon and Tweakers block automated requests
and are not scraped by circumventing protection.

### Environment variables (Vercel, all optional except TELEGRAM_TOKEN)

`TELEGRAM_TOKEN`, `GEMINI_API_KEY`, `TAVILY_API_KEY`, and for 10-minute scans: `CRON_SECRET` (≥16 random characters)
+ `GITHUB_DISPATCH_TOKEN` (fine-grained token, this repo, Actions: read & write). Then create a free cron job that
calls `https://<app>/api/cron/scan?key=<CRON_SECRET>` every 10 minutes. No SQL migrations are needed: the scanner
database (SQLite, cached by GitHub Actions) migrates itself additively.

## Market value v7: new price, Marktplaats in the same condition, used prices abroad (December 2026)

Every listing is valued **for its own condition** ("Nieuw", "Zo goed als nieuw", "Gebruikt", "Refurbished") from
three anchors (`market_estimate` in `bot.py`): the new price in Dutch shops (two shops or the brand's own shop),
other Marktplaats listings of the same model in the same condition (the scanner's database, last 21 days, fixed
prices including those open to bids (MIN_BID), no bundles such as "+ 2 controllers", no reserved listings; the median of all conditions times a learned condition factor when fewer than five
match), and used offers on other European platforms. Markets that agree within 30% are averaged; when they disagree
the lower one counts. A used value never exceeds the new price for that condition (0.92 / 0.85 / 0.78). Queries
without model groups never compare Marktplaats listings (they may be other models). This replaces the v6 rule
below that Marktplaats is never a source of market value.

**Search**: the Marktplaats search returns 30 listings per page (it used to stop after the first page). Each term
runs a newest-first pass (up to 5 pages, while listings are younger than 48 h) and a cheapest-first pass, both from
the category's minimum price; after the first page the search stays in the main Marktplaats category. Listings
filed under accessory categories (cases, games, chargers, parts) and "Gezocht" ads are rejected.

## v6: independent market value and reserved listings

**Marktplaats is the source of candidates, never of market value.** The scanner uses Marktplaats for the
seller's price, description, photos and link. The market value comes from independent sources found by
`web/scripts/market-cli.ts` (run by `bot.py` through Node 24):

| Segment | Sources that work with plain requests |
|---|---|
| New | Coolblue, MediaMarkt, bol.com, beslist.nl (aggregates many shops), official shops and other pages found through Brave/Bing/DuckDuckGo/Yahoo |
| Used | Kleinanzeigen.de and other used platforms found through web search |
| Refurbished | Refurbed.nl, MediaMarkt refurbished offers, other refurbishers found through web search |

eBay (incl. sold listings), Back Market, Amazon.nl and Tweakers Pricewatch block automated requests or require a
consent wall; they are **not** scraped by circumventing protection. They are used only when a search engine returns a
page that opens normally.

**Market value** = median of ≥3 exact-model used offers outside Marktplaats/2dehands (outliers, accessories, bundles
and other generations removed). Confidence: *high* (≥6 offers from ≥2 sites, spread ≤60%), *medium* (≥3), *low*
(1–2, no value), *none*. New and refurbished medians are stored separately. Without enough independent prices the
listing stays a candidate: Marktplaats is never used as a fallback. Valuations are re-checked after 24 h; an older
valuation is marked stale and not used for a status. Every valuation and every offer URL is appended to
`external_valuations` / `external_offers` (history, nothing overwritten).

**Reserved listings** ("Gereserveerd") are detected from the Marktplaats API flag `reserved` and, for listings not
returned by the current search, from the listing page (`"isReserved":true`, the price label `Gereserveerd`, the
analytics field `"ap":"Gereserveerd"`). Words in the title or description are ignored. Reserved listings are
removed from the catalogue and every count, their state is kept in `evaluations` and `status_history`, and they come
back automatically if the reservation is cancelled.

## What changed in v5 (scanner, AI advisor, settings)

### AI advisor (`web/lib/advisor.ts`, `web/lib/market-research.ts`)
- Real web research on every question: Brave, Bing, DuckDuckGo (HTML and Lite), Yahoo and Bing RSS with automatic failover and cool-down after rate limits; optional Brave Search API (`BRAVE_SEARCH_API_KEY`) and Google Custom Search (`GOOGLE_CSE_KEY`, `GOOGLE_CSE_CX`).
- Independent of search engines: the official Marktplaats/2dehands search API and the Coolblue/MediaMarkt search pages.
- Result pages are opened (manual, validated redirects) and prices are extracted from JSON-LD `Product`/`Offer`/`AggregateOffer`, microdata, `product:price` meta tags and, only on product pages, the visible price after the heading. Formats like `€419`, `EUR419.00`, `419 EUR`, `1.299,00`, `419,-` are parsed; non-EUR currencies are rejected.
- Every offer is matched to the exact model (`web/lib/product-identity.ts`): exact / variant / similar / accessory / mismatch. Generations, storage, screen size, editions (Slim/Pro/Digital), bundles and article codes are never merged.
- New retail, used (marketplaces) and refurbished prices are kept in separate segments; outliers and implausible prices are removed.
- The scanner estimate (`market_price`, `market_median_price`, `market_samples`, `market_confidence`, `price_reference_type`, `market_sources`) is always passed to the advisor and shown as "Оценка Deal Radar", never as a shop price.
- All amounts are computed by code; Gemini only phrases a short answer and risks, and any sentence with an amount not present in the data is removed.
- Each product has its own temporary chat: switching or closing the card destroys it, in-flight requests are aborted, late answers are ignored. Nothing is stored.

### Scanner (`bot.py`)
- Comparable listings are stored with URL, condition, city, coordinates and price type (additive migration, no data is deleted), so `market_sources` contains real Marktplaats links behind every estimate.
- Lifecycle: `evaluations` table with priority re-check queue, exponential back-off when data is missing, lease against parallel processing, liveness check (HTTP 404/410 = sold/removed) for listings missing from search, PDOK geocoding for older records without coordinates.
- MIN_BID is an ordinary asking price with bidding switched on: such listings are deals and comparables like fixed prices; a bid above the asking price replaces it in the profit. Auctions ("Veiling") and lots ("2x …") are not single-item deals; generic accessory detection for device categories; wide price spread blocks a verified deal.
- 11 new categories (Galaxy S, MacBook, iPad, Switch, Xbox Series, Steam Deck, Apple Watch, AirPods Pro 2, Sony FE lenses, Dyson, Sonos).
- New metrics: found, evaluated, new, rejected, candidates, awaiting re-check, promoted, demoted, removed, technical errors.

### Settings (all applied server-side by `/api/deals`)
Location (GPS with permission or city/postcode via PDOK, `/api/location`), radius 5–150 km or the whole country (haversine on listing coordinates), min/max price with no hidden cap, minimum discount, profit and ROI, categories, new/used, exact model only, profit or distance priority. Settings are stored per device and never touch favourites or scanner history.

### Tests
```bash
python -m unittest discover -s tests          # scanner, lifecycle, migration
cd web && npm test                             # identity, prices, economics, advisor, settings, /api/deals
```

## Features

- Actual Marktplaats listings with photos, asking price, estimated market price, discount, location, and risk flags.
- Three offer tiers: strong verified deals, good-value deals, and candidates awaiting comparable market data.
- Scan analytics distinguish raw result rows, unique listings, duplicate matches, and reasons for rejection.
- Model-specific matching for drones, microphones, headphones, and Michael Kors bags/backpacks.
- Direct Marktplaats link on every card.
- Filters for category, price range, minimum discount, and distance.
- Catalog refresh every 2 minutes and when the app returns to the foreground.
- Local favorites and display preferences.
- **Condition factors.** Learned over all categories and per category (sealed LEGO asks far more than a built set). The category factor converts Marktplaats prices only; used prices abroad take the general factor. Three or more opened items of the same model outweigh the converted average.
- **Worst case and demand.** `profit_low` is the profit at the cheap quarter of comparable listings; a "strong" deal must not lose money there. `demand` is the share of a model's listings already reserved; `fastMovers` in the feed lists the models buyers take fastest (overview and Analytics).
- **Seller tenure.** Every would-be Best/Good listing is opened first. Sellers with fewer than `authenticity.min_seller_age_days` (90) on Marktplaats never enter the catalogue; when the page cannot be read the listing waits without an alert. The page also gives the whole description (the search cuts it at 200 characters), bids and reservation status.
- **Deal zones.** `search.zone_requests` searches per run look for one model inside its deal band (0.42–0.82 of the typical price), newest first, longest unseen first. Listings found this way are marked `biased` and do not count towards the typical price while enough others exist.
- **Cheap items.** `profitability.price_tiers` ask fewer euros and a higher return below €400 (mirrored in `web/lib/economics.ts`).
- Server-validated Telegram Mini App authentication.
- No Supabase and no dependency on your laptop remaining online.

The catalog contains only real Marktplaats listings; no demo listings are generated. The homepage ranks verified strong deals first and good-value deals next. Listings without enough comparable evidence remain visible in a separate review-candidate section and are never presented as verified savings. Product-specific model groups are not allowed to fall back to broad category medians. The scanner reviews up to 500 results per configured query within 50 km and accepts listings published within the previous 30 days; this is a broad search, not an exhaustive crawl of all Marktplaats listings. Market-price estimates use asking prices, not completed sales. Inspect the item, seller history, and safe payment options before buying.


Profit estimates reserve 5% against the observed Marktplaats median, 4% for buyer negotiation, 2% for selling costs (private sales on Marktplaats are free) and €10 in fixed costs by default. Each category has a minimum net-profit and ROI requirement. Market estimates use asking prices rather than completed sales; profit is not guaranteed. Inspect each item and seller before purchase.

## Редактирование дизайна

Стили приложения — `web/app/(app)/globals.css`, сайта — `web/app/(site)/site.css`. Интерфейс приложения — `web/app/(app)/page.tsx` и `web/app/(app)/components/`.

## Telegram notifications

The scanner sends new Best and Good deals to Telegram once, and again only if a deal is upgraded.
Without these two GitHub repository secrets it simply does not send anything:

- `TELEGRAM_TOKEN`: the bot token.
- `TELEGRAM_CHAT_ID`: your chat id, shown in the app under the settings icon.

`notifications` in `config.json` sets the minimum profit, the categories and the limit per run.
The first run sends one confirmation message instead of the whole catalog.
