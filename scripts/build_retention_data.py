"""Turn the retention / franchise JSON into typed TypeScript data files used by the app.

  python scripts/build_retention_data.py data-source/retentions.json data-source/franchises-2027.json src/data

Writes src/data/retentions.ts and src/data/franchises.ts. No third-party packages needed.
Post-retention squad changes (trades, retirements) are read from roster-changes-2027.json next to
retentions.json and applied on top of the retention-list players; the PDF data itself is never changed.
Do not hand-edit the generated files: edit the JSON (or re-run extract_retentions.py) and re-run this.
"""
import json
import os
import sys


def dump(v):
    return json.dumps(v, indent=1, ensure_ascii=False)


def write(path, text):
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(text)


CODES = ['CSK', 'DC', 'GT', 'KKR', 'LSG', 'MI', 'PBKS', 'RR', 'RCB', 'SRH']


def apply_changes(pdf_players, changes):
    """Current squads + purse adjustment per franchise (INR lakh) after the roster changes.
    Must stay identical to applyChanges() in scripts/validate-data.mjs."""
    players = [dict(p) for p in pdf_players]
    adjust = {c: 0 for c in CODES}

    def find(pid):
        for p in players:
            if p['id'] == pid:
                return p
        sys.exit(f'roster change refers to unknown player id {pid}')

    for ch in changes:
        if ch['type'] == 'retirement':
            p = find(ch['playerId'])
            adjust[p['franchise']] += p['salaryLakh']
            players.remove(p)
        elif ch['type'] == 'trade':
            for m in ch['moves']:
                p = find(m['playerId'])
                adjust[m['from']] += p['salaryLakh']
                adjust[m['to']] -= m['newSalaryLakh']
                order = max([q['pdfOrder'] for q in players if q['franchise'] == m['to']] + [0]) + 1
                p.update(franchise=m['to'], salaryLakh=m['newSalaryLakh'], isTraded=True, pdfOrder=order, rosterChangeId=ch['id'])
        else:
            sys.exit(f"unknown roster change type {ch['type']}")
    return players, adjust


def main(retentions_path, franchises_path, out_dir):
    ret = json.load(open(retentions_path, encoding='utf-8'))
    fr = json.load(open(franchises_path, encoding='utf-8'))
    rc = json.load(open(os.path.join(os.path.dirname(retentions_path), 'roster-changes-2027.json'), encoding='utf-8'))
    current, adjust = apply_changes(ret['players'], rc['changes'])

    write(os.path.join(out_dir, 'retentions.ts'), f'''// AUTO-GENERATED from data-source/retentions.json by scripts/build_retention_data.py.
// Source: official "TATA IPL 2027 - Retained Player List" PDF. Money is INR lakh.
// These are retained players only; they are NOT part of the 282-player auction list (src/data/players.ts).
// Do not hand-edit: re-run the scripts instead (see README).
import type {{ FranchiseCode, RetainedPlayer, RetentionPdfFooter, RosterChange }} from '../types';

export const retentionSeason = {ret['season']};

export const retentionPdfFile = {dump(ret['source'])} as const;

/** Footer printed under each franchise column of the PDF. */
export const retentionPdfFooters: Record<FranchiseCode, RetentionPdfFooter> = {dump(ret['pdfFooters'])};

/** Players exactly as printed in the retention PDF (before any trade or retirement). */
export const retentionPdfPlayers: RetainedPlayer[] = {dump(ret['players'])};

/** Squad changes after the retention list, from data-source/roster-changes-2027.json. */
export const rosterChanges: RosterChange[] = {dump(rc['changes'])};

/** Purse change per franchise caused by the roster changes (INR lakh, + = money back). */
export const purseAdjustmentsLakh: Record<FranchiseCode, number> = {dump(adjust)};

/** Current squads: the retention-list players with the roster changes applied. */
export const retainedPlayers: RetainedPlayer[] = {dump(current)};
''')

    write(os.path.join(out_dir, 'franchises.ts'), f'''// AUTO-GENERATED from data-source/franchises-2027.json by scripts/build_retention_data.py.
// Official figures copied from iplt20.com with source + retrieval date. Money is INR lakh.
// Do not hand-edit: edit the JSON and re-run the script (see README).
import type {{ DataDefinition, DataDiscrepancy, DataSource, FranchiseRecord, ManualReviewItem, SourceKey }} from '../types';

export const franchiseSeason = {fr['season']};

export const dataSources: Record<SourceKey, DataSource> = {dump(fr['sources'])};

export const franchises: FranchiseRecord[] = {dump(fr['franchises'])};

export const dataDiscrepancies: DataDiscrepancy[] = {dump(fr['discrepancies'])};

export const dataDefinitions: DataDefinition[] = {dump(fr['definitions'])};

export const manualReviews: ManualReviewItem[] = {dump(fr['manualReview'])};
''')
    print(f"{len(ret['players'])} retention-list players, {len(rc['changes'])} roster changes -> {len(current)} current, {len(fr['franchises'])} franchises -> {out_dir}")


if __name__ == '__main__':
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*sys.argv[1:])
