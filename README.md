# IPL 2027 Auction Hub

**Complete Player Database & Auction Analysis** for the *TATA IPL 2027 Auction List* dated 3 December 2026 — all **282 players**, **39 auction sets**, **10 countries**.

React 19 · Vite · TypeScript · Tailwind CSS 4 · Framer Motion · Recharts · Lucide · React Router (hash routing) · LocalStorage.

## Run it

Requires Node.js 20+.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build -> dist/
npm run preview    # serve the production build
npm run validate   # check the auction + retention data against the official figures
npm run lint       # oxlint
```

`dist/` is fully static and uses hash routes (`/#/sets/AL1`), so it works on any static host (Netlify, Vercel, GitHub Pages, S3) with no rewrite rules.

## Pages

| Route | Page |
|---|---|
| `/#/` | Dashboard — 10 live stat tiles, 5 charts, headliners, set order, price brackets |
| `/#/players` `/batters` `/all-rounders` `/wicketkeepers` `/bowlers` `/fast-bowlers` `/spin-bowlers` `/capped` `/uncapped` `/associate` | Player lists with search, 11 filters, sorting, cards/table view, CSV, print |
| `/#/sets`, `/#/sets/:code` | All 39 sets in PDF order (or grouped by category) and per-set detail |
| `/#/prices`, `/#/prices/:lakh` | Base-price analysis; brackets are discovered from the data |
| `/#/featured` | Marquee / Featured players (transparent rule — see below) |
| `/#/analytics` | 11 interactive charts (Indian vs overseas, pace vs spin, LHB vs RHB, IPL 2026 teams, states, ages…) |
| `/#/compare` | Compare 2–3 players; export as PNG |
| `/#/shortlist` | Personal watchlist (LocalStorage), role filter, CSV, compare |
| `/#/player/:id` | Full-page player profile (also available as a modal from any card) |
| `/#/present/set/:code`, `/present/price/:lakh`, `/present/featured/1` | Full-screen presentation views for recording (← / → to step, Esc to exit) |
| `/#/franchises` | All ten franchises after the 2027 retentions: remaining purse, retained / overseas counts, available slots and overseas slots, player salaries vs retention deduction, sources |
| `/#/franchises/:code` | One franchise (e.g. `/#/franchises/MI`): its retained players with search, sort and CSV export |
| `/#/retained` | All 184 retained players with search, franchise / Indian-overseas / traded filters, CSV (`?team=SRH` deep-links a franchise) |
| `/#/data-report` | Live data-validation report (auction list **and** 2027 retentions) |

**Video-friendly:** every page has a *Full screen* button that hides navigation and enters browser full screen. Animations follow the OS “reduce motion” setting. Every chart has a table view.

## Data

* `data-source/TATA_IPL_2027_Auction_List_3rd_December.pdf` — the source PDF.
* `src/data/players.ts` — the generated dataset (one typed `Player` per PDF row). **Do not edit by hand.**
* Blank PDF cells are stored as `null` and shown as “— (blank in PDF)”, never as 0.
* Rows were extracted by **cell coordinates** (the PDF table's column borders), not by reading text order, so a blank Test-caps cell can never shift an ODI value into the wrong column.

Regenerate (requires `pip install pdfplumber`):

```bash
python3 scripts/extract_pdf.py data-source/TATA_IPL_2027_Auction_List_3rd_December.pdf data-source/extracted_rows.json
```

```bash
python3 scripts/build_dataset.py data-source/extracted_rows.json data-source/players.json src/data/players.ts
```

### 2027 retentions and franchise purses

Retained players are a **separate dataset**. They are not in the 282-player auction list and are never merged with it.

| File | What it is |
|---|---|
| `data-source/TATA_IPL_2027_Retained_Player_List.pdf` | Official retention PDF (iplt20.com, retrieved 4 Dec 2026) |
| `scripts/extract_retentions.py` | Reads the PDF by cell coordinates and **refuses to write output** unless every franchise reproduces the PDF's own footer (players, overseas, total salary) |
| `data-source/retentions.json` | Generated: 184 retained players + each franchise's PDF footer |
| `data-source/franchises-2027.json` | **Hand-curated** official figures: retention announcement table, auction-overview purses, sources with URLs and dates, documented discrepancies, manual-review decisions |
| `scripts/build_retention_data.py` | Turns both JSON files into `src/data/retentions.ts` and `src/data/franchises.ts` (do not hand-edit those) |
| `src/lib/retentions.ts` | Per-franchise and league totals, **recalculated from the individual player rows** |
| `scripts/validate-data.mjs` | `npm run validate`: all data checks (see VALIDATION_REPORT.md) |

Regenerate (requires `pip install pdfplumber` for the first step only):

```bash
python scripts/extract_retentions.py data-source/TATA_IPL_2027_Retained_Player_List.pdf data-source/retentions.json
python scripts/build_retention_data.py data-source/retentions.json data-source/franchises-2027.json src/data
npm run validate
```

**Money is always an integer number of lakh** (100 lakh = ₹1 crore). Three amounts are stored separately and never mixed:
* **Player salary**: each retained player's salary from the PDF (total ₹988.55 Cr = 98,855 lakh).
* **Retention deduction**: an extra amount the PDF lists only for CSK (₹2 Cr), DC (₹5.5 Cr) and KKR (₹6 Cr), total ₹13.50 Cr. It is *not* part of any salary. The article's "Total Money Spent" = salaries + deduction = ₹1,002.05 Cr.
* **Remaining purse**: the active figure from the official auction overview page.

Retained-only records contain only what the PDF prints (name, franchise, overseas `*`, traded `(T)`, salary). No DOB, role, country or previous franchise is invented.

**Known source discrepancy (documented, not "fixed"):** Mumbai Indians' remaining purse is **₹30.25 Cr** on the auction overview page (the active figure, confirmed by the project owner) but ₹32.60 Cr in the retention PDF and article. As a result, the ten active purses total ₹295.60 Cr, ₹2.35 Cr less than the announcement's ₹297.95 Cr. No other team is adjusted. The validator reports this gap and fails only if it stops matching the documented discrepancy.

**Manual review:** retained *Kuldeep Yadav* (LSG) and auction-list *#168 Kuldip Yadav* are kept as two separate people unless an authoritative source shows otherwise.

To update a figure when an official source changes: edit `data-source/franchises-2027.json` (with the new source and date), re-run `build_retention_data.py`, then `npm run validate`.

### Planned backend
Supabase (PostgreSQL, email-OTP auth, Realtime) hosted with Netlify is the agreed direction. Nothing is connected yet. The proposed tables are in [`docs/SUPABASE_SCHEMA_PROPOSAL.md`](docs/SUPABASE_SCHEMA_PROPOSAL.md).

### Derived fields (clearly labelled in the UI)
* **Set category** (e.g. "Uncapped Fast Bowlers") — from the set-code prefix: BA, AL, WK, FA, SP; leading `U` = uncapped. The PDF prints codes only.
* **Bowling category / type** — from the exact PDF bowling text: Right-arm Fast, Left-arm Fast, Fast Medium, Medium Fast (pace); Leg Spin, Off Spin, Left-arm Orthodox, Left-arm Unorthodox (spin). Players with no bowling style stay uncategorised.
* **Fast / Spin Bowlers pages** — Specialism `BOWLER` plus a pace / spin bowling style.

### Featured (“marquee”) players
The PDF designates **no** marquee players, so the app never calls anyone an official marquee player. The *Featured* page uses a reproducible rule on PDF numbers only (`src/lib/marquee.ts`):
* **Tier 1 · Headliners** — Capped, ₹2 Cr reserve, and ≥ 50 international caps or ≥ 25 IPL appearances.
* **Tier 2 · Proven experience** — any other capped player with ≥ 150 international caps or ≥ 100 IPL appearances.

The page also lists the suggested research candidates and whether each qualifies (e.g. Gerald Coetzee: 39 caps, 14 IPL apps — below both thresholds).

## Player photographs

**38 verified player photographs are bundled** (`public/images/players/`). `src/data/photos.json` has **282** entries (one per auction player), of which **38** are `verified: true` with a matching image file; the others record why no photo was accepted. The remaining 244 auction players show a clean initials placeholder rather than an unverified image. (Retained players have their own photo process; see *Retained-player photos* below.) To look for more photos, run on any machine with internet access:

```bash
python3 scripts/fetch-photos.py
```

Then rebuild. The script:
1. searches Wikipedia for the player;
2. accepts a match **only if the Wikidata date of birth equals the PDF date of birth** (day precision) — this rules out namesakes;
3. downloads **only freely licensed Wikimedia Commons** images (500 px) to `public/images/players/<id>.jpg`;
4. writes `src/data/photos.json` with the Wikipedia/Wikidata link, Commons file, author and licence for each photo — shown on each profile and counted in the validation report.

It is resumable; `--retry` re-checks players that had no photo. Expect strong coverage for international players and little for uncapped domestic players, who will keep placeholders. ESPNcricinfo / IPL / BCCI images are copyrighted and deliberately not scraped; if you hold rights to other photos, drop them in `public/images/players/` and add a `verified: true` entry to `photos.json`.

### Retained-player photos

The 184 retained players are not in the auction list, so none of them can reuse an entry in `photos.json`. The retention PDF also prints no date of birth, so the auction rule (Wikidata DOB = PDF DOB) can't be used. They have a **separate** manifest and folder:

| | |
|---|---|
| Script | `scripts/fetch-retained-photos.py` (`--retry` re-checks players without a photo; `--limit N` tries N players) |
| Manifest | `src/data/retainedPhotos.json`, keyed by retained id (`ret27-…`), with Wikidata link, identity rule used, Commons file, author and licence |
| Images | `public/images/retained/<id>.jpg` |

**Identity rule:** a photo is accepted only if **exactly one** Wikidata person matches all of these:
1. Their English name, alias or Wikipedia title equals the printed name.
2. They are a cricketer.
3. Their nationality agrees with the PDF's overseas `*` flag. If Wikidata has no nationality, they must be listed at the *retaining* franchise.
4. Wikidata lists them as a member of an IPL franchise.

The manifest notes whether that franchise is the retaining one or another IPL team (common for traded players). If the same Wikidata person already has a verified auction photo, that file is reused instead of downloaded. Everyone else shows a default avatar (silhouette + initials on the franchise colour), never a guessed image. Photo credits are listed under each retained-player table.

```bash
python scripts/fetch-retained-photos.py
npm run validate   # section 8 checks every retained photo file, identity record and licence
```

## Project structure

```
src/
  data/players.ts, photos.json     auction dataset + photo manifest
  data/retentions.ts, franchises.ts  2027 retentions + franchise purses (generated)
  types.ts
  lib/        format, filters, sets, marquee rule, csv, stats, store (shortlist/compare), nav, retentions
  components/ PlayerCard, PlayerGrid, PlayerTable, PlayerProfile, FilterPanel, AuctionSetCard,
              PriceCategoryCard, DashboardStats, AnalyticsCharts, PlayerComparison, ShortlistManager,
              Layout, Flag, Logo, PlayerAvatar, Badges, charts/,
              FranchiseCard, RetainedPlayerTable, RetentionBits, RetentionReport
  pages/      Dashboard, PlayersPage, AuctionSets, PriceAnalysis, Featured, Analytics, Simple
              (compare/shortlist/player), Present, DataReport, NotFound, Franchises, RetainedPlayers
scripts/      extract_pdf.py, build_dataset.py, fetch-photos.py,
              extract_retentions.py, build_retention_data.py, validate-data.mjs
data-source/  auction PDF, raw extracted rows, players.json,
              retention PDF, retentions.json, franchises-2027.json
docs/         SUPABASE_SCHEMA_PROPOSAL.md
```

Base prices are **reserve prices**, not auction sale prices. This is an independent fan/analysis tool and is not affiliated with the IPL or BCCI.
