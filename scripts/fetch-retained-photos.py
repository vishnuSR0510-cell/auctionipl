"""
Fetch genuine, freely licensed photographs for the 2027 RETAINED players (separate from the
282 auction players, whose photos come from scripts/fetch-photos.py and are not touched here).

  python scripts/fetch-retained-photos.py            # run from the project root
  python scripts/fetch-retained-photos.py --retry    # re-check players that had no photo last time
  python scripts/fetch-retained-photos.py --limit 5  # try only the first 5 unchecked players

Why a different identity rule? The retention PDF prints no date of birth, so the auction rule
(Wikidata DOB == PDF DOB) cannot be used. Instead a Wikidata person is accepted ONLY if ALL hold:
  1. their English label, an English alias, or their English Wikipedia title equals the printed
     name (ignoring case, accents, dots and a trailing "(cricketer)");
  2. occupation (P106) includes cricketer (Q12299841);
  3. nationality agrees with the PDF: India (Q668) in country-for-sport (P1532) or citizenship
     (P27) for Indian players, and NOT for players marked * overseas. If Wikidata records no
     nationality at all, the person is accepted only when (4) is the retaining franchise itself;
  4. "member of sports team" (P54) includes one of the ten IPL franchises;
  5. exactly ONE person passes 1-4 (two or more = ambiguous = no photo).
The record notes whether the franchise in (4) is the retaining franchise or another IPL team
(e.g. traded players, or Wikidata not yet updated).

Images come ONLY from Wikimedia Commons (free licences): author, licence and source page are
recorded in src/data/retainedPhotos.json, which the website reads. If the same Wikidata person
already has a verified photo in src/data/photos.json, that file is reused instead of downloaded.
Players without a verified match keep the default avatar. Resumable: re-run any time.
"""
import html
import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA = {'User-Agent': 'IPL2027AuctionHub/1.0 (personal non-commercial educational project) python-urllib'}
RET_PATH = os.path.join(ROOT, 'data-source', 'retentions.json')
AUCTION_PHOTOS = os.path.join(ROOT, 'src', 'data', 'photos.json')
OUT_DIR = os.path.join(ROOT, 'public', 'images', 'retained')
REC_PATH = os.path.join(ROOT, 'src', 'data', 'retainedPhotos.json')

W = 'https://en.wikipedia.org/w/api.php'
WD = 'https://www.wikidata.org/w/api.php'
C = 'https://commons.wikimedia.org/w/api.php'
CRICKETER = 'Q12299841'
INDIA = 'Q668'
# Wikidata items of the ten IPL franchises (looked up 4 Dec 2026; GT has two items).
IPL = {
    'CSK': ['Q1292535'], 'DC': ['Q738648'], 'GT': ['Q110835368', 'Q124548634'], 'KKR': ['Q1156894'],
    'LSG': ['Q110665476'], 'MI': ['Q1195237'], 'PBKS': ['Q537658'], 'RR': ['Q1209990'],
    'RCB': ['Q1156897'], 'SRH': ['Q1518836'],
}
IPL_ANY = {q: code for code, qs in IPL.items() for q in qs}


def get(url, params=None, binary=False, tries=6):
    if params:
        url += '?' + urllib.parse.urlencode(params)
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                d = r.read()
                time.sleep(1.0)
                return d if binary else json.loads(d)
        except urllib.error.HTTPError as e:
            if e.code in (429, 503):
                time.sleep(10 * (i + 1))
                continue
            if e.code == 404:
                return None
            raise
        except Exception:
            time.sleep(3 * (i + 1))
    return None


def norm(s):
    s = unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode().lower()
    s = re.sub(r'\s*\((indian |[a-z]+ )?cricketer\)$', '', s)
    return ' '.join(re.sub(r'[^a-z0-9]+', ' ', s).split())


def strip(s):
    return re.sub('<[^>]+>', '', html.unescape(s or '')).strip()


def values(claims, prop):
    out = []
    for c in claims.get(prop, []):
        v = c.get('mainsnak', {}).get('datavalue', {}).get('value')
        if isinstance(v, dict) and 'id' in v:
            out.append(v['id'])
        elif isinstance(v, str):
            out.append(v)
    return out


def candidates(name):
    """Wikidata ids from a Wikidata name search and an English Wikipedia search, plus wiki titles."""
    qids, titles = [], {}
    r = get(WD, {'action': 'wbsearchentities', 'search': name, 'language': 'en', 'type': 'item', 'limit': 7, 'format': 'json'})
    for h in (r or {}).get('search', []):
        qids.append(h['id'])
    r = get(W, {'action': 'query', 'list': 'search', 'srsearch': f'"{name}" cricketer', 'srlimit': 5, 'format': 'json'})
    ts = [h['title'] for h in (r or {}).get('query', {}).get('search', [])]
    if ts:
        r = get(W, {'action': 'query', 'titles': '|'.join(ts), 'prop': 'pageprops', 'redirects': 1, 'format': 'json'})
        for pg in (r or {}).get('query', {}).get('pages', {}).values():
            q = pg.get('pageprops', {}).get('wikibase_item')
            if q:
                titles[q] = pg['title']
                if q not in qids:
                    qids.append(q)
    return qids[:12], titles


def identify(p):
    """Return (match dict or None, reason)."""
    qids, titles = candidates(p['name'])
    if not qids:
        return None, 'no Wikidata/Wikipedia candidate for this name'
    e = get(WD, {'action': 'wbgetentities', 'ids': '|'.join(qids), 'props': 'claims|labels|aliases|sitelinks',
                 'languages': 'en', 'sitefilter': 'enwiki', 'format': 'json'})
    want = norm(p['name'])
    passed, near = [], []
    for q, ent in (e or {}).get('entities', {}).items():
        names = {ent.get('labels', {}).get('en', {}).get('value', '')}
        names |= {a['value'] for a in ent.get('aliases', {}).get('en', [])}
        names.add(ent.get('sitelinks', {}).get('enwiki', {}).get('title', ''))
        names.add(titles.get(q, ''))
        if want not in {norm(n) for n in names if n}:
            continue
        cl = ent.get('claims', {})
        if CRICKETER not in values(cl, 'P106'):
            near.append('name matches a non-cricketer')
            continue
        countries = set(values(cl, 'P1532')) | set(values(cl, 'P27'))
        if countries and (INDIA in countries) == p['isOverseas']:
            near.append('name matches a cricketer of the wrong nationality')
            continue
        teams = [IPL_ANY[t] for t in values(cl, 'P54') if t in IPL_ANY]
        if not teams:
            near.append('name matches but Wikidata lists no IPL franchise')
            continue
        same = p['franchise'] in teams
        if not countries and not same:
            # Nationality unknown on Wikidata: only accept with the stronger evidence of the SAME franchise.
            near.append('nationality not on Wikidata and not listed at the retaining franchise')
            continue
        img = (values(cl, 'P18') or [None])[0]
        title = ent.get('sitelinks', {}).get('enwiki', {}).get('title') or titles.get(q)
        passed.append(dict(qid=q, title=title, image=img, sameFranchise=same, teams=sorted(set(teams)),
                           nationalityChecked=bool(countries)))
    if len(passed) > 1:
        return None, f'ambiguous: {len(passed)} Wikidata people pass every check'
    if not passed:
        return None, ('; '.join(dict.fromkeys(near)) if near else 'no Wikidata person with exactly this name')
    return passed[0], None


def main():
    args = sys.argv[1:]
    limit = int(args[args.index('--limit') + 1]) if '--limit' in args else None
    players = json.load(open(RET_PATH, encoding='utf-8'))['players']
    os.makedirs(OUT_DIR, exist_ok=True)
    recs = json.load(open(REC_PATH, encoding='utf-8')) if os.path.exists(REC_PATH) else {}
    if '--retry' in args:
        recs = {k: v for k, v in recs.items() if v.get('verified')}
    auction = json.load(open(AUCTION_PHOTOS, encoding='utf-8')) if os.path.exists(AUCTION_PHOTOS) else {}
    auction_by_qid = {r['wikidata'].rsplit('/', 1)[-1]: r for r in auction.values() if r.get('verified') and r.get('wikidata')}
    done = 0
    for p in players:
        pid = p['id']
        if pid in recs and recs[pid].get('done'):
            continue
        if limit is not None and done >= limit:
            break
        done += 1
        match, reason = identify(p)
        rec = {'done': True, 'name': p['name'], 'franchise': p['franchise'], 'verified': False, 'reason': reason}
        if match:
            rule = ('Wikidata: exact name + cricketer + '
                    + ('nationality matches PDF' if match['nationalityChecked'] else 'nationality not on Wikidata')
                    + ' + member of '
                    + (p['franchise'] if match['sameFranchise'] else 'another IPL franchise (' + ', '.join(match['teams']) + ')'))
            rec.update(wikidata=f"https://www.wikidata.org/wiki/{match['qid']}", identity=rule,
                       identityFranchise='same' if match['sameFranchise'] else 'other-ipl')
            if match['title']:
                rec['wikipedia'] = f"https://en.wikipedia.org/wiki/{urllib.parse.quote(match['title'].replace(' ', '_'))}"
            reuse = auction_by_qid.get(match['qid'])
            if reuse:
                rec.update(verified=True, reason=None, file=reuse['file'], reusedFromAuctionPhoto=True,
                           **{k: reuse.get(k) for k in ('commonsFile', 'sourcePage', 'license', 'author', 'transparent')})
            elif not match['image']:
                rec['reason'] = 'identity verified but no image on Wikidata/Commons'
            else:
                ii = get(C, {'action': 'query', 'titles': 'File:' + match['image'], 'prop': 'imageinfo',
                             'iiprop': 'url|extmetadata|mime', 'iiurlwidth': 500, 'format': 'json'})
                pg = list((ii or {}).get('query', {}).get('pages', {}).values())
                info = pg[0].get('imageinfo', [None])[0] if pg and 'imageinfo' in pg[0] else None
                if not info:
                    rec['reason'] = 'image not hosted on Wikimedia Commons (skipped: may be non-free)'
                else:
                    md = info.get('extmetadata', {})
                    thumb = info.get('thumburl') or info['url']
                    ext = os.path.splitext(urllib.parse.urlparse(thumb).path)[1].lower() or '.jpg'
                    if ext not in ('.jpg', '.jpeg', '.png', '.webp'):
                        ext = '.jpg'
                    data = get(thumb, binary=True)
                    if data and len(data) > 3000:
                        fn = pid + ext
                        with open(os.path.join(OUT_DIR, fn), 'wb') as fh:
                            fh.write(data)
                        rec.update(verified=True, reason=None, file=f'/images/retained/{fn}', commonsFile=match['image'],
                                   sourcePage=info.get('descriptionurl'), license=strip(md.get('LicenseShortName', {}).get('value')),
                                   author=strip(md.get('Artist', {}).get('value'))[:200], transparent=ext == '.png')
                    else:
                        rec['reason'] = 'download failed'
        recs[pid] = rec
        with open(REC_PATH, 'w', encoding='utf-8', newline='\n') as fh:
            json.dump(dict(sorted(recs.items())), fh, indent=1, ensure_ascii=False)
            fh.write('\n')
        print(p['franchise'], p['name'], '->', 'OK ' + rec['identity'] if rec['verified'] else rec['reason'], flush=True)
    v = sum(1 for r in recs.values() if r.get('verified'))
    print(f'{len(recs)} checked, {v} verified photos -> {REC_PATH}')


if __name__ == '__main__':
    main()
