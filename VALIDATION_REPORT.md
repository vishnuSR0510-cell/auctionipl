# Data Validation Report — TATA IPL 2027 Auction List (3 Dec 2026)

The live version of this report is at `/#/data-report` in the app.

## Extraction
| Check | Result |
|---|---|
| Records extracted | **282** (pages 1–6: 51 + 51 + 51 + 51 + 51 + 27) |
| Serial numbers 1–282 | All present, in order, none missing |
| Duplicate records (by serial; by name + DOB) | **0** |
| Duplicate full names | 0 |
| Auction sets | **39**, set numbers 1–39, order preserved |
| Surname repeated in the PDF's last column | Matches the Surname column on every row |
| Specialism vs set-code prefix | 0 conflicts |
| Capped only in capped sets; Uncapped/Associate only in `U` sets | 0 conflicts |
| IPL 2026 team and IPL 2026 matches both present or both blank | 0 conflicts |
| Printed age vs DOB | All 282 match age computed on **1 April 2027** (the PDF's apparent reference date) |
| Re-running the extraction scripts | Reproduces `src/data/players.ts` byte-for-byte |

Sample rows were also checked by hand against the PDF text (e.g. #21 Nortje, #87 Malik, #103 Yudhvir Singh, #104 Gous, #131 Nabi, #220 Gleeson, #267 de Silva, #282 Sumit Sharma).

## Totals (computed from the data)
Capped 76 · Uncapped 204 · Associate 2 · Batters 49 · All-rounders 99 · Wicketkeepers 28 · Bowlers 106 (78 pace, 28 spin) · India 208, overseas 74.
Reserve prices: ₹2 Cr 25 · ₹1.5 Cr 7 · ₹1.25 Cr 2 · ₹1 Cr 16 · ₹75 L 26 · ₹50 L 6 · ₹40 L 4 · ₹30 L 196.

## Blank (unavailable) fields
| Field | Blank | Notes |
|---|---|---|
| State association | 74 | All overseas players; every Indian player has one |
| Bowling style | 33 | None of them are specialist bowlers |
| Test caps | 242 | |
| ODI caps | 220 | |
| T20I caps | 211 | |
| IPL appearances | 165 | Includes 21 capped players (e.g. Sineth Jayawardena, Nathan Smith, Roston Chase) |
| IPL 2026 team / matches | 219 / 219 | |

Name, country, DOB, age, specialism, batting style, set, status and price are filled for all 282.

## Entries flagged for verification
1. **#87 Umran Malik, #103 Yudhvir Singh, #220 Richard Gleeson** — their IPL 2026 team and match cells (KKR 0, RR 0, RCB 0) are printed slightly off the row baseline in the PDF. They were assigned to these rows by vertical alignment, which is unambiguous, but are flagged.
2. **Associate players** #104 Andries Gous (UWK2, ₹50 L) and #267 Amshi de Silva (UAL8, ₹40 L), both USA, are placed in uncapped sets by the PDF; kept as printed.
3. Set **category names** are derived from the code prefix (the PDF has codes only).
4. Page 1's Reserve Price column is shaded yellow in the PDF; this is formatting with no per-player meaning.

## Photographs
| | |
|---|---|
| Entries in `src/data/photos.json` | **282** (one per auction player; was 249 at the 4 Dec audit, and a later `fetch-photos.py` run added the remaining players, none verified) |
| Verified photographs (`verified: true`) | **38 / 282** |
| Image files in `public/images/players/` | **38** |
| Initials placeholders | 244 |
| Unverified / guessed / AI images | none |

`scripts/fetch-photos.py` adds photos only after an exact DOB match between Wikidata and the PDF, and records source + licence for each (see README). (An earlier version of this report said 0 photos; that was out of date.)

## Official source check (4 Dec 2026)
The local auction PDF is **byte-identical** to the official file on iplt20.com (SHA-256 `50dfb5ba…6e37fb8`). Re-running `extract_pdf.py` + `build_dataset.py` on the official file reproduces `src/data/players.ts` field-for-field. The totals in the official auction-list announcement also match: 208 Indian / 74 overseas, capped 12 Indian + 64 overseas, uncapped 196 Indian + 10 overseas (8 uncapped + 2 associate), and every reserve-price count. **The 282-player dataset was left unchanged.**

---

# 2027 Retentions & Franchise Purses

Run **`npm run validate`** (`scripts/validate-data.mjs`). It exits with an error if any check fails. The same checks are shown live on `/#/data-report`.

Sources (all iplt20.com, retrieved 4 Dec 2026): Retained Player List PDF · Retentions announcement (published 18 Nov 2026) · Auction overview page `/auction/2027` · Auction-list announcement (3 Dec 2026).

## What is checked
| Check | Result |
|---|---|
| Retained players | **184** |
| Overseas retained | **55** |
| Marked traded `(T)` | **14** |
| Retained ids unique | 184 / 184 |
| Retained records hold only PDF fields (no invented DOB/role/country/previous team) | ✓ |
| No overlap or merging with the 282 auction players (ids, names, fields) | ✓ (0 overlaps) |
| Per franchise: player and overseas counts agree across the PDF footer, the announcement table and the auction overview page | ✓ all 10 |
| Per franchise: sum of individual salaries = PDF "Total money spent" | ✓ all 10 |
| Per franchise: salaries + retention deduction = announcement "Total Money Spent" | ✓ all 10 |
| Per franchise: salaries + deduction + cap available = 13,000 lakh in the PDF | ✓ all 10 |
| Available slots = 25-player / 8-overseas limits minus retained | ✓ all 10 |
| Generated `src/data/*.ts` identical to their JSON sources | ✓ |
| Auction dataset still 282 players, serials 1–282 | ✓ |

## Totals (recalculated from the individual franchise records)
| | Lakh | Crore |
|---|---|---|
| Player salaries | **98,855** | ₹988.55 Cr |
| Retention deductions (CSK 200, DC 550, KKR 600) | **1,350** | ₹13.50 Cr |
| Total retention spend | **100,205** | ₹1,002.05 Cr |
| Remaining purses, retention announcement | 29,795 | ₹297.95 Cr |
| Remaining purses, active (auction overview page) | 29,560 | ₹295.60 Cr |
| Available slots | 66 (25 overseas) | |

> **Correction:** `AUDIT_REPORT_2027.md` §4.2 originally printed the player-salary total as 100,855 lakh. That was an addition error. The correct figure is **98,855 lakh**, now computed by code rather than typed by hand.

## Per franchise (INR lakh)
| Code | Retained | OS | Salaries | Deduction | Active purse | Slots | OS slots |
|---|---|---|---|---|---|---|---|
| CSK | 19 | 6 | 9,995 | 200 | 2,805 | 6 | 2 |
| DC | 16 | 4 | 8,500 | 550 | 3,950 | 9 | 4 |
| GT | 22 | 6 | 12,125 | 0 | 875 | 3 | 2 |
| KKR | 17 | 5 | 8,235 | 600 | 4,165 | 8 | 3 |
| LSG | 18 | 5 | 8,255 | 0 | 4,745 | 7 | 3 |
| MI | 16 | 6 | 9,740 | 0 | **3,025** ⚠ | 9 | 2 |
| PBKS | 19 | 6 | 11,140 | 0 | 1,860 | 6 | 2 |
| RR | 19 | 5 | 10,295 | 0 | 2,705 | 6 | 3 |
| RCB | 20 | 7 | 11,585 | 0 | 1,415 | 5 | 1 |
| SRH | 18 | 5 | 8,985 | 0 | 4,015 | 7 | 3 |

## Documented discrepancies (reported, not failed)
1. **MI remaining purse**: ₹30.25 Cr (3,025 lakh) on the auction overview page is the **active** figure, confirmed by the project owner on 4 Dec 2026. The retention PDF and announcement say ₹32.60 Cr (3,260 lakh), a difference of ₹2.35 Cr with no official explanation found. Both are recorded with source URLs and retrieval dates in `data-source/franchises-2027.json`.
2. **Purse total**: because of (1), the ten active purses total ₹295.60 Cr, ₹2.35 Cr below the announcement's ₹297.95 Cr. No other team was adjusted to make the figures balance. The validator checks that this gap equals the documented discrepancies, so any *new* unexplained difference fails.
3. **"Total money spent" wording**: in the PDF it means player salaries only; in the announcement it means salaries + retention deduction. Both are kept as separate fields.

## Manual review
* Retained **Kuldeep Yadav** (LSG, traded, ₹13.25 Cr) vs auction-list **#168 Kuldip Yadav** (India, CAM, DOB 15/10/1996, left-arm medium-fast, ₹30 L reserve). The spellings differ and the profiles don't fit, so they are **kept as separate records** unless an authoritative source proves otherwise.

## Limits of the source data
* Franchise names in the retention PDF are logos, not text. The column-to-franchise mapping (alphabetical: CSK, DC, GT, KKR, LSG / MI, PBKS, RR, RCB, SRH) is confirmed by the per-team counts in the announcement and on the auction overview page.
* The PDF marks traded players but does not name their previous franchise, so that field is left empty.
* The auction overview page's player table did not load when read; only its team purse cards were used.
