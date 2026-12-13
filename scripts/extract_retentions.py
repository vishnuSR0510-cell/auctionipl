"""Extract the official TATA IPL 2027 Retained Player List PDF into structured JSON.

  python scripts/extract_retentions.py data-source/TATA_IPL_2027_Retained_Player_List.pdf data-source/retentions.json

Requires: pip install pdfplumber

How it works
* The PDF is one page with two blocks of five franchise columns. Franchise names are printed as
  logos (images), so they are not in the text layer. Columns are in the official alphabetical order
  used by the retention announcement: CSK, DC, GT, KKR, LSG / MI, PBKS, RR, RCB, SRH.
  `scripts/validate-data.mjs` re-checks this mapping against the announcement's per-team counts.
* Column borders are read from the PDF's own "Player  Salary" header words, so a long name can
  never spill into the next franchise.
* "*" before a name = overseas player, "(T)" after a name = traded player (both as printed).
* The script STOPS with an error unless, for every franchise, the extracted rows reproduce the
  PDF's own footer: number of players, number of overseas players and "Total money spent".
* Nothing is invented: only name, overseas flag, traded flag and salary are on the PDF.
"""
import collections
import hashlib
import json
import re
import sys

import pdfplumber

SEASON = 2027
RETRIEVED_ON = '2026-12-04'  # date the PDF was downloaded from iplt20.com
SOURCE_URL = ('https://www.iplt20.com/cms/files/jot2qw8s50z1/1YiPT45UgZ1olwgjsAjlG4/'
              '923c2a85f32a8e6b054a4b553ed98fe0/TATA_IPL_2027_-_Retained_Player_List.pdf')
BLOCKS = [['CSK', 'DC', 'GT', 'KKR', 'LSG'], ['MI', 'PBKS', 'RR', 'RCB', 'SRH']]
FOOTER_KEYS = {
    'No of Players': 'retainedPlayers',
    'No of Overseas Players': 'overseasPlayers',
    'Total money spent': 'totalMoneySpentLakh',
    'Retention Deduction': 'retentionDeductionLakh',
    'Salary cap available': 'salaryCapAvailableLakh',
}


def fail(msg):
    sys.exit(f'ERROR: {msg}')


def slug(s):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')


def main(pdf_path, out_path):
    pdf = pdfplumber.open(pdf_path)
    if len(pdf.pages) != 1:
        fail(f'expected a 1-page PDF, got {len(pdf.pages)} pages')
    words = pdf.pages[0].extract_words()

    # Header rows ("Player Salary" x5) and footer rows ("No of Players" x5) bound each block.
    header_tops = sorted({round(w['top']) for w in words if w['text'] == 'Player' and w['x0'] < 120 and w['top'] > 100})
    footer_tops = sorted({round(w['top']) for w in words if w['text'] == 'No' and w['x0'] < 80})
    footer_tops = [t for i, t in enumerate(footer_tops) if i == 0 or t - footer_tops[i - 1] > 50]
    if len(header_tops) != 2 or len(footer_tops) != 2:
        fail(f'could not find the two table blocks (headers {header_tops}, footers {footer_tops})')

    players, footers = [], {}
    for b, teams in enumerate(BLOCKS):
        top, foot = header_tops[b], footer_tops[b]
        sal = sorted(w['x1'] for w in words if w['text'] == 'Salary' and abs(w['top'] - top) < 3)
        if len(sal) != 5:
            fail(f'block {b + 1}: expected 5 "Salary" headers, found {len(sal)}')
        # A column ends just right of its "Salary" header; the first starts at the page margin.
        bounds = [0] + [x + 1 for x in sal[:4]] + [10_000]

        def col(x):
            return next(i for i in range(5) if bounds[i] <= x < bounds[i + 1])

        cells = collections.defaultdict(list)
        for w in words:
            if top + 3 < w['top'] < foot - 2:
                cells[(col(w['x0']), round(w['top']))].append(w)
        order = collections.Counter()
        for (c, _t), ws in sorted(cells.items()):
            toks = [w['text'] for w in sorted(ws, key=lambda w: w['x0'])]
            if not toks[-1].isdigit():
                fail(f'{teams[c]}: row without a salary: {toks}')
            raw = ' '.join(toks[:-1])
            overseas = raw.startswith('*')
            name = raw.lstrip('*').strip()
            traded = name.endswith('(T)')
            name = name.removesuffix('(T)').strip()
            order[teams[c]] += 1
            players.append(dict(
                id=f'ret{SEASON % 100}-{teams[c].lower()}-{slug(name)}', season=SEASON, franchise=teams[c],
                name=name, isOverseas=overseas, isTraded=traded, salaryLakh=int(toks[-1]),
                retentionStatus='Retained', pdfOrder=order[teams[c]], source='retentionPdf'))

        rows = collections.defaultdict(list)
        for w in words:
            if foot - 2 < w['top'] < foot + 45:
                rows[(col(w['x0']), round(w['top']))].append(w['text'])
        for (c, _t), toks in rows.items():
            label = ' '.join(toks[:-1])
            if label in FOOTER_KEYS and toks[-1].isdigit():
                footers.setdefault(teams[c], {})[FOOTER_KEYS[label]] = int(toks[-1])

    # Self-check against the PDF's own footer totals.
    for team in [t for blk in BLOCKS for t in blk]:
        f = footers.get(team, {})
        if set(f) != set(FOOTER_KEYS.values()):
            fail(f'{team}: incomplete footer {f}')
        rs = [p for p in players if p['franchise'] == team]
        got = (len(rs), sum(p['isOverseas'] for p in rs), sum(p['salaryLakh'] for p in rs))
        want = (f['retainedPlayers'], f['overseasPlayers'], f['totalMoneySpentLakh'])
        if got != want:
            fail(f'{team}: extracted (players, overseas, salary) {got} != PDF footer {want}')
    ids = [p['id'] for p in players]
    if len(ids) != len(set(ids)):
        fail('duplicate retained-player ids')

    sha = hashlib.sha256(open(pdf_path, 'rb').read()).hexdigest()
    out = dict(
        season=SEASON,
        source=dict(key='retentionPdf', file='data-source/TATA_IPL_2027_Retained_Player_List.pdf',
                    url=SOURCE_URL, sha256=sha, retrievedOn=RETRIEVED_ON),
        pdfFooters=footers,
        players=players,
    )
    with open(out_path, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(out, fh, indent=1, ensure_ascii=False)
        fh.write('\n')
    print(f'{len(players)} retained players, {sum(p["isOverseas"] for p in players)} overseas, '
          f'{sum(p["isTraded"] for p in players)} traded -> {out_path}')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
