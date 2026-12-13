# IPL 2027 Auction Hub — Project Audit & Official Data Comparison

Audit date: 4 December 2026. **No project files were changed to produce this report.** Every per-player and per-franchise number below came from a script or command that was actually run.

> **Update, 4 Dec 2026 (Phase 1–2):** (1) **Correction:** the player-salary total in §4.2 was summed by hand and printed as 100,855 lakh. The correct total is **98,855 lakh (₹988.55 Cr)**. With deductions of 1,350 lakh, total retention spend is **100,205 lakh (₹1,002.05 Cr)**. Totals are now recalculated by code (`src/lib/retentions.ts`, `npm run validate`). (2) **Decisions:** MI's active purse is **₹30.25 Cr** (auction overview page) and ₹32.60 Cr is kept as a documented conflicting figure. The database will be Supabase PostgreSQL (see `docs/SUPABASE_SCHEMA_PROPOSAL.md`; not connected yet). Kuldeep Yadav and #168 Kuldip Yadav are kept separate. Current figures are in `VALIDATION_REPORT.md`.

## 0. Summary

| Question | Answer |
|---|---|
| Is the 282-player dataset correct? | **Yes. It is an exact match.** The local PDF is byte-identical to the official PDF (same SHA-256), and re-running the project's own extractor on the official file reproduces `src/data/players.ts` field-for-field. No changes are needed. |
| Did the official retention list extract cleanly? | **Yes.** 184 players, 55 overseas and 14 traded. For all 10 franchises the player count, overseas count, salary sum, and *salary + retention deduction + cap available = ₹130 Cr* match the PDF's own footer totals. |
| Is any retained player also in the auction list? | **No.** 0 exact-name overlaps. One spelling look-alike is listed for review (§4.4). |
| Is there a database? | **No.** The project is a static front-end only, with no backend, database, auth, rooms or auction engine. **This needs your decision (§6).** |
| Are there conflicting official figures? | **Yes, one.** MI's remaining purse is ₹32.60 Cr in the retention PDF and article, but ₹30.25 Cr on the auction page (§5.2). |
| Build / typecheck / lint | `tsc -b` passes · `vite build` passes · `oxlint` exits 0 with 4 warnings. **The project has no automated tests.** |

---

## 1. Existing project architecture

**Type:** a single-page web app that runs entirely in the browser. It has **no server**.

| Layer | What's used | Where |
|---|---|---|
| Framework | React 19 + TypeScript (~7.0), built with Vite 8 | `package.json`, `vite.config.ts` |
| Styling | Tailwind CSS 4, Framer Motion | `src/index.css` |
| Charts / icons | Recharts, lucide-react | `src/components/charts/` |
| Routing | React Router 7 with **hash routing** (`/#/players`), so it works on any static host | `src/App.tsx` |
| State | React Context + **browser localStorage** (shortlist, compare) | `src/lib/store.tsx` |
| Data | A **generated TypeScript file** compiled into the app | `src/data/players.ts` (282 rows) |
| Data pipeline | Python + pdfplumber: PDF → rows → typed dataset | `scripts/extract_pdf.py`, `scripts/build_dataset.py` |
| Photos | 38 verified Wikimedia photos + licence manifest | `public/images/players/`, `src/data/photos.json` |

**Routes (all working, read-only):** Dashboard `/`, 10 player-category lists (`/players`, `/batters` …), `/sets`, `/sets/:code`, `/prices`, `/prices/:lakh`, `/featured` (alias `/marquee`), `/analytics`, `/compare`, `/shortlist`, `/player/:id`, `/present/:kind/:key`, `/data-report`.

### What works vs what's missing

| Feature | Status |
|---|---|
| Browse/search/filter/sort 282 players, CSV export, print | ✅ Works (build passes; code is complete) |
| Auction sets in official order, price analysis, analytics, comparison, presentation mode | ✅ Works |
| Shortlist / compare (saved per-browser in localStorage) | ✅ Works. These are *not* user accounts. |
| Data validation page | ✅ Works for auction data only |
| **Retention data** | ❌ Does not exist anywhere in the project |
| **Franchise data / purses / slots** | ❌ Does not exist. The only franchise text is the PDF's "IPL 2026 team" column. |
| **Database** | ❌ None |
| **Authentication / admin role** | ❌ None |
| **Rooms / multiplayer** | ❌ None |
| **Auction engine (bidding)** | ❌ None |
| Automated tests | ❌ None (no test runner installed) |

### Issues found (minor)
1. **README.md and VALIDATION_REPORT.md are out of date.** They say "0 photographs bundled", but 38 verified photos are now present (`photos.json`: 249 entries, 38 `verified: true`).
2. **4 lint warnings** (`react(only-export-components)`) in `PriceAnalysis.tsx:18`, `Layout.tsx:37`, `AnalyticsCharts.tsx:16`, `DashboardStats.tsx:7`. These only affect hot-reload during development, not users.
3. **On Windows, regenerating the dataset produces CRLF line endings**, so the files differ byte-wise but are identical in content. It's harmless. It can be fixed later by writing with `newline='\n'`.
4. No duplicated data was found: 282 unique IDs, serials 1–282 in order, 39 sets in order.

---

## 2. Existing database / schema report

**There is no database.** No SQL files, migrations, ORM (Prisma/Drizzle), Supabase/Firebase config, `.env` or API routes exist.

The de-facto "schema" is the TypeScript `Player` interface in `src/types.ts`:

`id, sr, setNo, setCode, firstName, surname, fullName, country, stateAssociation, dob, dobISO, age, specialism, battingStyle, bowlingStyle, bowlingCategory, bowlingType, testCaps, odiCaps, t20iCaps, iplAppearances, ipl2026Team, ipl2026Matches, status, basePriceLakh, pdfPage`

* Primary key is `id`, for example `001-bevon-jacobs` (serial + name slug). It is stable and unique.
* Money is already stored as **integer lakh** (`basePriceLakh`), as you asked.
* A blank PDF cell is stored as `null` and never as `0`.

---

## 3. Player dataset validation (282-player auction list)

**Method**
1. I downloaded the official PDF from iplt20.com. Its SHA-256 is `50dfb5ba…6e37fb8`, which is **identical** to `data-source/TATA_IPL_2027_Auction_List_3rd_December.pdf`.
2. I re-ran `scripts/extract_pdf.py` and `scripts/build_dataset.py` on the official file in a scratch folder and compared the parsed output with the project's files.
3. I cross-checked the result against the totals published in the official announcement article, which is an independent source.

**Result: exact match.** Regenerated `players.json` == `data-source/players.json` == `src/data/players.ts`, and `extracted_rows.json` is also equal.

| Check | Official article | Dataset | Result |
|---|---|---|---|
| Total players | 282 | 282 | ✅ |
| Indian / overseas | 208 / 74 | 208 / 74 | ✅ |
| Capped Indian | 12 | 12 | ✅ |
| Capped overseas | 64 | 64 | ✅ |
| Uncapped Indian | 196 | 196 | ✅ |
| Uncapped overseas (incl. associates) | 10 | 8 uncapped + 2 associate = 10 | ✅ (the article counts the 2 USA associate players as uncapped overseas) |
| Reserve prices (lakh: count) | 200:25, 150:7, 125:2, 100:16, 75:26, 50:6, 40:4, 30:196 | identical | ✅ |
| Serial numbers | — | 1–282, in order, none missing | ✅ |
| Sets | not stated in article | 39 sets, 39 codes, set numbers never go backwards | ✅ |

| Comparison category | Count |
|---|---|
| Exact matches | **282** |
| Missing players | 0 |
| Additional players | 0 |
| Name mismatches | 0 |
| Base-price mismatches | 0 |
| Set-code mismatches | 0 |

➡ **Recommendation: leave the auction dataset unchanged.**

*One limitation:* the field-by-field check uses the same coordinate-based extractor that built the dataset. It proves the dataset equals what that extractor reads from the official PDF. The article totals above are a separate cross-check. The original build also hand-checked sample rows (see `VALIDATION_REPORT.md`).

---

## 4. Official 2027 retention data

### 4.1 Sources and access
| Source | Accessed? | Notes |
|---|---|---|
| Retention article (published 18 Nov 2026) | ✅ | Per-franchise table read |
| Retained Player List PDF | ✅ | 1 page. Text extracted locally with pdfplumber by cell coordinates. |
| Auction list article (3 Dec 2026) | ✅ | Totals used in §3 |
| Auction list PDF | ✅ | Byte-identical to the local copy |
| Auction overview page `/auction/2027` | ⚠️ Partly | Team purse cards loaded. The player table only showed "Loading auction table…". |

**Franchise names in the PDF are logos (images), not text.** I assigned columns to franchises using the official alphabetical order (CSK, DC, GT, KKR, LSG / MI, PBKS, RR, RCB, SRH). This mapping is confirmed because **every column's player count and overseas count matches the article's table for that franchise** (for example, column 3 of the second block has 19 players and 5 overseas = RR, and column 4 has 20 and 7 = RCB). Known players are in the expected columns too (Ruturaj Gaikwad in CSK, Virat Kohli in RCB).

### 4.2 Reconciliation, per franchise (all INR lakh)

"Salary sum" = the sum of the individual player salaries I extracted. The other columns are the PDF's printed footer.

| Code | Players | OS | Salary sum | PDF "Total money spent" | Retention deduction | Salary cap available | Sum = 13,000? |
|---|---|---|---|---|---|---|---|
| CSK | 19 | 6 | 9,995 | 9,995 | 200 | 2,805 | ✅ |
| DC | 16 | 4 | 8,500 | 8,500 | 550 | 3,950 | ✅ |
| GT | 22 | 6 | 12,125 | 12,125 | 0 | 875 | ✅ |
| KKR | 17 | 5 | 8,235 | 8,235 | 600 | 4,165 | ✅ |
| LSG | 18 | 5 | 8,255 | 8,255 | 0 | 4,745 | ✅ |
| MI | 16 | 6 | 9,740 | 9,740 | 0 | 3,260 | ✅ |
| PBKS | 19 | 6 | 11,140 | 11,140 | 0 | 1,860 | ✅ |
| RR | 19 | 5 | 10,295 | 10,295 | 0 | 2,705 | ✅ |
| RCB | 20 | 7 | 11,585 | 11,585 | 0 | 1,415 | ✅ |
| SRH | 18 | 5 | 8,985 | 8,985 | 0 | 4,015 | ✅ |
| **Total** | **184** | **55** | **98,855** *(corrected; originally misprinted as 100,855)* | | **1,350** | **29,795** | |

184 players and 55 overseas match the article.

### 4.3 Important: "retention salary" ≠ "purse deduction"
You were right to warn about this. **CSK, DC and KKR have a separate "Retention Deduction"** (₹2 Cr, ₹5.5 Cr and ₹6 Cr) that is *not* part of any player's salary. The **article's "Total Money Spent" = player salaries + retention deduction**. For example, CSK is 9,995 + 200 = 10,195 lakh, which the article shows as ₹101.95 Cr. The PDF's "Total money spent" is salaries only, so the two "spent" figures differ for those three teams. The data model must therefore store these as **separate fields**:
`retained_salary_total_lakh`, `retention_deduction_lakh`, `purse_available_lakh`.
The PDF does not say what the deduction is for, and I have not guessed.

### 4.4 Matching retained players to existing player records
* **None of the 184 retained players exist in the current dataset.** That is expected, because the dataset is the *auction* list and retained players don't enter the auction. Matching therefore cannot reuse existing IDs. Retained players need their **own records**, created from the PDF's name and overseas flag only. The retention PDF gives no DOB, country or role, and I will not invent them.
* **Manual review: one look-alike**
  * Retained **Kuldeep Yadav (LSG, traded, 1,325 lakh)** vs auction **#168 Kuldip Yadav** (`168-kuldip-yadav`, India, CAM, DOB 15/10/1996, left-arm medium-fast). The spelling differs and the auction player's profile doesn't fit a ₹13.25 Cr retention, so these are **almost certainly different people**. I've flagged it for your confirmation instead of deciding.
* Surname-only overlaps (Sharma, Singh, Yadav, Curran, Green, Jansen, Bosch …) all have different first names, so they are different people. No action is needed.
* Name formats to keep exactly as printed: `Mohd. Arshad Khan`, `R. Sai Kishore`, `T. Natarajan`, `Lhuan-dre Pretorius`, `Varun Chakaravarthy`.

### 4.5 Traded players (marked "(T)" in the PDF): 14
CSK: Jack Edwards, Liam Livingstone · DC: Rishabh Pant, Zeeshan Ansari · GT: Harshal Patel · LSG: Kuldeep Yadav, Sam Curran · MI: Arshdeep Singh · PBKS: Hardik Pandya · RR: Manimaran Siddharth, Mohammed Shami · SRH: Khaleel Ahmed, Nathan Ellis, T. Natarajan.
The PDF only marks *that* a player was traded. It does not name the previous franchise, so `traded_from` will stay empty unless you provide an official source.

---

## 5. Franchise purse and slot comparison

### 5.1 Retention article table vs retention PDF vs auction page (₹ crore)

| Code | Article: spent | PDF: salaries + deduction | Article: cap available | PDF: cap available | **Auction page purse** | Slots | OS slots |
|---|---|---|---|---|---|---|---|
| CSK | 101.95 | 99.95 + 2.00 | 28.05 | 28.05 | 28.05 | 6 | 2 |
| DC | 90.50 | 85.00 + 5.50 | 39.50 | 39.50 | 39.5 | 9 | 4 |
| GT | 121.25 | 121.25 | 8.75 | 8.75 | 8.75 | 3 | 2 |
| KKR | 88.35 | 82.35 + 6.00 | 41.65 | 41.65 | 41.65 | 8 | 3 |
| LSG | 82.55 | 82.55 | 47.45 | 47.45 | 47.45 | 7 | 3 |
| **MI** | 97.40 | 97.40 | **32.60** | **32.60** | **30.25** ⚠️ | 9 | 2 |
| PBKS | 111.40 | 111.40 | 18.60 | 18.60 | 18.6 | 6 | 2 |
| RR | 102.95 | 102.95 | 27.05 | 27.05 | 27.05 | 6 | 3 |
| RCB | 115.85 | 115.85 | 14.15 | 14.15 | 14.15 | 5 | 1 |
| SRH | 89.85 | 89.85 | 40.15 | 40.15 | 40.15 | 7 | 3 |
| **Total** | 1,002.05 | | 297.95 | 297.95 | 295.60 | **66** | **25** |

Slots come from the article, and the auction-list article also confirms 66 / 25. They agree with a 25-player squad and 8-overseas maximum for every team (for example, CSK 25 − 19 = 6 and 8 − 6 = 2). I will still store the **official** figures and use that rule only as a consistency check.

### 5.2 ⚠️ Discrepancy requiring your decision: MI purse
* Retention PDF and article (18 Nov): **₹32.60 Cr** (3,260 lakh)
* Auction overview page (live, read 4 Dec): **₹30.25 Cr** (3,025 lakh), a difference of **₹2.35 Cr**
* MI's retained count (16) and overseas count (6) are the same on both. No official explanation was found. It might be an unannounced deduction or a page error, but I haven't assumed either.
* **Proposal:** store both as dated, sourced "purse snapshots" and mark the auction-page value as *latest official, flagged as unexplained*. The UI would show ₹30.25 Cr with a warning badge until you confirm. You may prefer the other figure.
* **Decision (4 Dec 2026):** project owner confirmed **₹30.25 Cr** as the active MI purse. ₹32.60 Cr is kept as a documented conflicting figure, and the resulting ₹2.35 Cr gap in the league total is documented, not balanced.

---

## 6. ⚠️ Decision needed: database

Your brief says "use the database already configured". **None is configured.** The admin requirements (login, editing with an audit trail, blocking ordinary users) **cannot be done safely in a static site**. Anything in the browser can be changed by the user.

| Option | What it means | Good for |
|---|---|---|
| **A. Static data now, database later (recommended first step)** | Retention, franchise and purse data are generated into typed files exactly like `players.ts`, from a script with validation. Read-only franchise pages and a read-only "review/mismatch" admin view. Corrections are made through the script and git history, which serves as the audit trail. | Keeps the app hosting-free and touches no existing features. It is 100% reversible (delete the new files). |
| **B. Add a hosted Postgres (e.g. Supabase)** | Real tables, migrations, row-level security, admin login, audit log table | The eventual admin panel, rooms and auction engine |
| **C. SQLite + small Node API** | Local DB and own server | Learning backend fundamentals; you'd need to host a server |

**My recommendation:** do **A** now. I'd also write the database schema (§7) as migration files, so the JSON produced in Phase 1 can seed whichever database you choose for **B/C**. The rooms and auction engine will need B or C anyway. That's the moment to choose, and I won't introduce either without your approval.

---

## 7. Required database changes (schema design, for when a DB is approved)

All money is stored as **integer lakh**. Every row carries `source` + `updated_at`.

```sql
-- franchises: the 10 teams
franchises(id PK, code UNIQUE CHECK(code IN ('CSK','RCB','MI','KKR','SRH','RR','DC','PBKS','GT','LSG')), name UNIQUE)

-- retained_players: people who appear ONLY on the retention list (no fake DOB/role)
retained_players(id PK, display_name, is_overseas BOOL, auction_player_id NULL FK -> players.id, source, updated_at)

-- retentions: one row per player per season (kept separate from auction players)
retentions(id PK, retained_player_id FK, franchise_id FK, season INT,
           retention_status TEXT, retention_salary_lakh INT CHECK(>=0),
           is_overseas BOOL, is_traded BOOL, traded_from_franchise_id NULL FK,
           source, updated_at,
           UNIQUE(retained_player_id, season))       -- a player can't be retained twice in a season
INDEX retentions(franchise_id, season)

-- purse snapshots: every official figure, dated & sourced (handles the MI conflict)
franchise_purse_snapshots(id PK, franchise_id FK, season, as_of DATE, source_url, source_label,
           retained_count, overseas_retained_count, retained_salary_total_lakh,
           retention_deduction_lakh, purse_available_lakh, slots_available, overseas_slots_available,
           is_flagged BOOL, flag_note, UNIQUE(franchise_id, season, source_url, as_of))

-- review + audit
data_issues(id PK, kind, entity, entity_id, details JSON, status('open','resolved','dismissed'), resolved_by, resolved_at)
audit_log(id PK, actor_id, table_name, row_id, action, before JSON, after JSON, reason, created_at)  -- append-only
```
Why `retained_players` is separate: the brief says not to create duplicate or fake player records. Retained players aren't in the auction list, so they get a minimal record. If one ever appears in a future auction list, `auction_player_id` links them without duplicating anything.

In **Option A** these become TypeScript types (`src/types.ts`) and generated files with the same field names, so moving to a database later is a straightforward import.

---

## 8. Frontend changes (proposed, additive only. Existing pages unchanged.)
1. **New** `/#/franchises`: 10 franchise cards showing retained count, overseas, salaries, deduction, purse, slots and OS slots, with source and date. The MI warning badge appears here.
2. **New** `/#/franchises/:code`: retained players table with search, OS/traded badges, salary, and source link.
3. **New** `/#/retentions`: all 184 retained players with search and franchise filter, plus CSV export using the existing `src/lib/csv.ts`.
4. **Extend** `/#/data-report`: a "Retention data" section with reconciliation checks, the discrepancy list (MI) and the manual-review list (Kuldeep/Kuldip).
5. **Nav:** one new "Franchises" group in `src/lib/nav.ts`.
6. Later (needs a DB): `/admin` with login, correction forms and an audit log viewer.

---

## 9. Implementation plan (small phases)

| Phase | Work | Files | Needs your approval for |
|---|---|---|---|
| **1. Data** | Add the official retention PDF and `scripts/extract_retentions.py` (the coordinate extractor used for this report), which asserts every footer total. Generate `data-source/retentions.json` and `src/data/retentions.ts`. Hand-enter `src/data/franchises.ts`: codes, names, and purse snapshots copied from the official article and auction page with URL + date. No values are calculated by guesswork. Add new types to `src/types.ts`. | new files + `types.ts` | MI figure choice, Kuldeep/Kuldip confirmation |
| **2. Validation** | `scripts/validate-data.mjs` + an `npm run validate` script that checks counts (184/55/14), per-team sums, slot rules, no auction/retention overlap, and IDs unique. This is the project's first automated check. | new script, `package.json` | — |
| **3. Read-only UI** | Pages from §8 (1–5) | new pages/components, `App.tsx`, `nav.ts`, `DataReport.tsx` | — |
| **4. Docs** | Update README, VALIDATION_REPORT (fix photo count) | 2 files | — |
| **5. Database + admin** | Chosen DB, migrations from §7, seed from Phase 1 JSON, auth, admin pages, audit log | — | **DB choice (§6)** |
| 6. Auction engine | Not started, per your instruction | — | later |

Each phase ends with `npx tsc -b`, `npm run build`, `npm run lint` (and `npm run validate` from Phase 2 on), and I'll report the real output.

### Commands used for this audit (you can re-run them)
```bash
npm install                 # once
npx tsc -b                  # typecheck         -> passed
npm run build               # production build  -> passed
npm run lint                # oxlint            -> 0 errors, 4 warnings
pip install pdfplumber      # needed to re-run the Python extraction scripts
python scripts/extract_pdf.py data-source/TATA_IPL_2027_Auction_List_3rd_December.pdf data-source/extracted_rows.json
python scripts/build_dataset.py data-source/extracted_rows.json data-source/players.json src/data/players.ts
```

---

## Appendix A — All 184 retained players, as extracted from the official PDF

Salary in INR lakh exactly as printed (100 lakh = ₹1 crore). OS = overseas (`*` in PDF). T = traded (`(T)` in PDF).

### CSK — Chennai Super Kings (19 players, 6 overseas, 9995 lakh)

| # | Player | OS | T | Salary (lakh) |
|---|---|---|---|---|
| 1 | Akeal Hosein | OS |  | 200 |
| 2 | Anshul Kamboj |  |  | 340 |
| 3 | Ayush Mhatre |  |  | 30 |
| 4 | Dewald Brevis | OS |  | 220 |
| 5 | Gurjapneet Singh |  |  | 220 |
| 6 | Jack Edwards | OS | T | 300 |
| 7 | Jamie Overton | OS |  | 150 |
| 8 | Kartik Sharma |  |  | 1420 |
| 9 | Liam Livingstone | OS | T | 600 |
| 10 | Mukesh Choudhary |  |  | 30 |
| 11 | Noor Ahmad | OS |  | 1000 |
| 12 | Rahul Chahar |  |  | 520 |
| 13 | Ramakrishna Ghosh |  |  | 30 |
| 14 | Ruturaj Gaikwad |  |  | 1800 |
| 15 | Sanju Samson |  |  | 1800 |
| 16 | Sarfaraz Khan |  |  | 75 |
| 17 | Shivam Dube |  |  | 1200 |
| 18 | Shreyas Gopal |  |  | 30 |
| 19 | Urvil Patel |  |  | 30 |

### DC — Delhi Capitals (16 players, 4 overseas, 8500 lakh)

| # | Player | OS | T | Salary (lakh) |
|---|---|---|---|---|
| 1 | Ashutosh Sharma |  |  | 380 |
| 2 | Auqib Dar |  |  | 840 |
| 3 | Axar Patel |  |  | 1650 |
| 4 | David Miller | OS |  | 200 |
| 5 | KL Rahul |  |  | 1400 |
| 6 | Kyle Jamieson | OS |  | 200 |
| 7 | Lungisani Ngidi | OS |  | 200 |
| 8 | Madhav Tiwari |  |  | 40 |
| 9 | Mukesh Kumar |  |  | 800 |
| 10 | Prithvi Shaw |  |  | 75 |
| 11 | Rishabh Pant |  | T | 1500 |
| 12 | Sameer Rizvi |  |  | 95 |
| 13 | Tripurana Vijay |  |  | 30 |
| 14 | Tristan Stubbs | OS |  | 1000 |
| 15 | Vipraj Nigam |  |  | 50 |
| 16 | Zeeshan Ansari |  | T | 40 |

### GT — Gujarat Titans (22 players, 6 overseas, 12125 lakh)

| # | Player | OS | T | Salary (lakh) |
|---|---|---|---|---|
| 1 | Anuj Rawat |  |  | 30 |
| 2 | Ashok Sharma |  |  | 90 |
| 3 | Glenn Phillips | OS |  | 200 |
| 4 | Gurnoor Singh Brar |  |  | 130 |
| 5 | Harshal Patel |  | T | 400 |
| 6 | Jason Holder | OS |  | 700 |
| 7 | Jayant Yadav |  |  | 75 |
| 8 | Jos Buttler | OS |  | 1575 |
| 9 | Kagiso Rabada | OS |  | 1075 |
| 10 | Kumar Kushagra |  |  | 65 |
| 11 | Manav Suthar |  |  | 30 |
| 12 | Mohammad Siraj |  |  | 1225 |
| 13 | Mohd. Arshad Khan |  |  | 130 |
| 14 | Nishant Sindhu |  |  | 30 |
| 15 | Prasidh Krishna |  |  | 950 |
| 16 | R. Sai Kishore |  |  | 200 |
| 17 | Rahul Tewatia |  |  | 400 |
| 18 | Rashid Khan | OS |  | 1800 |
| 19 | Sai Sudharsan |  |  | 850 |
| 20 | Shubman Gill |  |  | 1650 |
| 21 | Tom Banton | OS |  | 200 |
| 22 | Washington Sundar |  |  | 320 |

### KKR — Kolkata Knight Riders (17 players, 5 overseas, 8235 lakh)

| # | Player | OS | T | Salary (lakh) |
|---|---|---|---|---|
| 1 | Angkrish Raghuvanshi |  |  | 300 |
| 2 | Anukul Roy |  |  | 40 |
| 3 | Cameron Green | OS |  | 2520 |
| 4 | Finn Allen | OS |  | 200 |
| 5 | Harshit Rana |  |  | 400 |
| 6 | Kartik Tyagi |  |  | 30 |
| 7 | Manish Pandey |  |  | 75 |
| 8 | Prashant Solanki |  |  | 30 |
| 9 | Ramandeep Singh |  |  | 400 |
| 10 | Rinku Singh |  |  | 1300 |
| 11 | Rovman Powell | OS |  | 150 |
| 12 | Sarthak Ranjan |  |  | 30 |
| 13 | Saurabh Dubey |  |  | 30 |
| 14 | Sunil Narine | OS |  | 1200 |
| 15 | Tim Seifert | OS |  | 150 |
| 16 | Vaibhav Arora |  |  | 180 |
| 17 | Varun Chakaravarthy |  |  | 1200 |

### LSG — Lucknow Super Giants (18 players, 5 overseas, 8255 lakh)

| # | Player | OS | T | Salary (lakh) |
|---|---|---|---|---|
| 1 | Abdul Samad |  |  | 420 |
| 2 | Aiden Markram | OS |  | 200 |
| 3 | Akash Singh |  |  | 30 |
| 4 | Akshat Raghuwanshi |  |  | 220 |
| 5 | Arjun Tendulkar |  |  | 30 |
| 6 | Arshin Kulkarni |  |  | 30 |
| 7 | Ayush Badoni |  |  | 400 |
| 8 | Digvesh Rathi |  |  | 30 |
| 9 | Josh Inglis | OS |  | 860 |
| 10 | Kuldeep Yadav |  | T | 1325 |
| 11 | Mayank Yadav |  |  | 1100 |
| 12 | Mitchell Marsh | OS |  | 340 |
| 13 | Mohsin Khan |  |  | 400 |
| 14 | Mukul Choudhary |  |  | 260 |
| 15 | Nicholas Pooran | OS |  | 2100 |
| 16 | Prince Yadav |  |  | 30 |
| 17 | Sam Curran | OS | T | 240 |
| 18 | Shahbaz Ahmed |  |  | 240 |

### MI — Mumbai Indians (16 players, 6 overseas, 9740 lakh)

| # | Player | OS | T | Salary (lakh) |
|---|---|---|---|---|
| 1 | Arshdeep Singh |  | T | 1800 |
| 2 | Ashwani Kumar |  |  | 30 |
| 3 | Corbin Bosch | OS |  | 75 |
| 4 | Jasprit Bumrah |  |  | 1800 |
| 5 | Mitchell Santner | OS |  | 200 |
| 6 | Naman Dhir |  |  | 525 |
| 7 | Quinton de Kock | OS |  | 100 |
| 8 | Raghu Sharma |  |  | 30 |
| 9 | Raj Angad Bawa |  |  | 30 |
| 10 | Rohit Sharma |  |  | 1630 |
| 11 | Ryan Rickelton | OS |  | 100 |
| 12 | Shardul Thakur |  |  | 200 |
| 13 | Sherfane Rutherford | OS |  | 260 |
| 14 | Suryakumar Yadav |  |  | 1635 |
| 15 | Tilak Varma |  |  | 800 |
| 16 | Will Jacks | OS |  | 525 |

### PBKS — Punjab Kings (19 players, 6 overseas, 11140 lakh)

| # | Player | OS | T | Salary (lakh) |
|---|---|---|---|---|
| 1 | Azmatullah Omarzai | OS |  | 240 |
| 2 | Ben Dwarshuis | OS |  | 440 |
| 3 | Cooper Connolly | OS |  | 300 |
| 4 | Hardik Pandya |  | T | 1800 |
| 5 | Harnoor Pannu |  |  | 30 |
| 6 | Harpreet Brar |  |  | 150 |
| 7 | Marco Jansen | OS |  | 700 |
| 8 | Marcus Stoinis | OS |  | 1100 |
| 9 | Musheer Khan |  |  | 30 |
| 10 | Prabhsimran Singh |  |  | 400 |
| 11 | Priyansh Arya |  |  | 380 |
| 12 | Shashank Singh |  |  | 550 |
| 13 | Shreyas Iyer |  |  | 2675 |
| 14 | Suryansh Shedge |  |  | 30 |
| 15 | Vishnu Vinod |  |  | 95 |
| 16 | Vyshak Vijaykumar |  |  | 180 |
| 17 | Xavier Bartlett | OS |  | 80 |
| 18 | Yash Thakur |  |  | 160 |
| 19 | Yuzvendra Chahal |  |  | 1800 |

### RR — Rajasthan Royals (19 players, 5 overseas, 10295 lakh)

| # | Player | OS | T | Salary (lakh) |
|---|---|---|---|---|
| 1 | Aman Rao Perala |  |  | 30 |
| 2 | Brijesh Sharma |  |  | 30 |
| 3 | Dasun Shanaka | OS |  | 200 |
| 4 | Dhruv Jurel |  |  | 1400 |
| 5 | Donovan Ferreira | OS |  | 100 |
| 6 | Jofra Archer | OS |  | 1250 |
| 7 | Lhuan-dre Pretorius | OS |  | 30 |
| 8 | Manimaran Siddharth |  | T | 75 |
| 9 | Mohammed Shami |  | T | 800 |
| 10 | Nandre Burger | OS |  | 350 |
| 11 | Ravi Bishnoi |  |  | 720 |
| 12 | Ravindra Jadeja |  |  | 1400 |
| 13 | Riyan Parag |  |  | 1400 |
| 14 | Sandeep Sharma |  |  | 400 |
| 15 | Shubham Dubey |  |  | 80 |
| 16 | Sushant Mishra |  |  | 90 |
| 17 | Vaibhav Sooryavanshi |  |  | 110 |
| 18 | Yash Raj Punja |  |  | 30 |
| 19 | Yashasvi Jaiswal |  |  | 1800 |

### RCB — Royal Challengers Bengaluru (20 players, 7 overseas, 11585 lakh)

| # | Player | OS | T | Salary (lakh) |
|---|---|---|---|---|
| 1 | Abhinandan Singh |  |  | 30 |
| 2 | Bhuvneshwar Kumar |  |  | 1075 |
| 3 | Devdutt Padikkal |  |  | 200 |
| 4 | Jacob Duffy | OS |  | 200 |
| 5 | Jitesh Sharma |  |  | 1100 |
| 6 | Jordan Cox | OS |  | 75 |
| 7 | Josh Hazlewood | OS |  | 1250 |
| 8 | Kanishk Chouhan |  |  | 30 |
| 9 | Krunal Pandya |  |  | 575 |
| 10 | Nuwan Thushara | OS |  | 160 |
| 11 | Phil Salt | OS |  | 1150 |
| 12 | Rajat Patidar |  |  | 1100 |
| 13 | Rasikh Dar |  |  | 600 |
| 14 | Romario Shepherd | OS |  | 150 |
| 15 | Suyash Sharma |  |  | 260 |
| 16 | Tim David | OS |  | 300 |
| 17 | Venkatesh Iyer |  |  | 700 |
| 18 | Vicky Ostwal |  |  | 30 |
| 19 | Virat Kohli |  |  | 2100 |
| 20 | Yash Dayal |  |  | 500 |

### SRH — Sunrisers Hyderabad (18 players, 5 overseas, 8985 lakh)

| # | Player | OS | T | Salary (lakh) |
|---|---|---|---|---|
| 1 | Abhishek Sharma |  |  | 1400 |
| 2 | Aniket Verma |  |  | 30 |
| 3 | Brydon Carse | OS |  | 100 |
| 4 | Eshan Malinga | OS |  | 120 |
| 5 | Harsh Dubey |  |  | 30 |
| 6 | Heinrich Klaasen | OS |  | 2300 |
| 7 | Ishan Kishan |  |  | 1125 |
| 8 | Khaleel Ahmed |  | T | 480 |
| 9 | Krains Fuletra |  |  | 30 |
| 10 | Nathan Ellis | OS | T | 200 |
| 11 | Nitish Kumar Reddy |  |  | 600 |
| 12 | Pat Cummins | OS |  | 1800 |
| 13 | Praful Hinge |  |  | 30 |
| 14 | Sakib Hussain |  |  | 30 |
| 15 | Salil Arora |  |  | 150 |
| 16 | Shivang Kumar |  |  | 30 |
| 17 | Smaran Ravichandran |  |  | 30 |
| 18 | T. Natarajan |  | T | 500 |
