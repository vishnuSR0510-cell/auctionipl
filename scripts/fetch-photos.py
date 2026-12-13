"""
Fetch genuine, freely licensed player photographs for the IPL 2027 Auction Hub.

  python3 scripts/fetch-photos.py            # run from the project root
  python3 scripts/fetch-photos.py --retry    # re-check players that had no photo last time

Identity rule (prevents wrong-player photos): a Wikipedia article is accepted ONLY when its
Wikidata date of birth (day precision) equals the date of birth printed in the auction PDF.
Images come ONLY from Wikimedia Commons (free licences); the author, licence and source page
are recorded in src/data/photos.json, which the website reads automatically. Players without
a verified match keep the initials placeholder. Needs network access to en.wikipedia.org,
www.wikidata.org, commons.wikimedia.org and upload.wikimedia.org. Resumable: re-run any time.
"""
import json, sys, time, urllib.request, urllib.parse, os, re, html
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA={'User-Agent':'IPL2027AuctionHub/1.0 (personal non-commercial educational project) python-urllib'}
args=[a for a in sys.argv[1:] if not a.startswith('--')]
players=json.load(open(args[0] if len(args)>0 else os.path.join(ROOT,'data-source','players.json')))
outdir=args[1] if len(args)>1 else os.path.join(ROOT,'public','images','players')
rec_path=args[2] if len(args)>2 else os.path.join(ROOT,'src','data','photos.json')
os.makedirs(outdir,exist_ok=True)
recs=json.load(open(rec_path)) if os.path.exists(rec_path) else {}
if '--retry' in sys.argv: recs={k:v for k,v in recs.items() if v.get('verified')}
def get(url,params=None,binary=False,tries=6):
    if params: url+='?'+urllib.parse.urlencode(params)
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url,headers=UA),timeout=30) as r:
                d=r.read(); time.sleep(1.0)
                return d if binary else json.loads(d)
        except urllib.error.HTTPError as e:
            if e.code in (429,503): time.sleep(5*(i+1)); continue
            if e.code==404: return None
            raise
        except Exception as e:
            time.sleep(3*(i+1))
    return None
W='https://en.wikipedia.org/w/api.php'; WD='https://www.wikidata.org/w/api.php'; C='https://commons.wikimedia.org/w/api.php'
def strip(s): return re.sub('<[^>]+>','',html.unescape(s or '')).strip()
for p in players:
    pid=p['id']
    if pid in recs and recs[pid].get('done'): continue
    queries=[f'"{p["fullName"]}" cricketer', f'{p["fullName"]} cricketer {p["country"]}', f'{p["surname"]} cricketer {p["country"]} born {p["dobISO"][:4]}']
    titles=[]
    for q in queries:
        r=get(W,{'action':'query','list':'search','srsearch':q,'srlimit':6,'format':'json'})
        for h in (r or {}).get('query',{}).get('search',[]):
            if h['title'] not in titles: titles.append(h['title'])
        if len(titles)>=8: break
    match=None; reason='no Wikipedia article with matching DOB'
    if titles:
        r=get(W,{'action':'query','titles':'|'.join(titles[:12]),'prop':'pageprops|pageimages','piprop':'name','redirects':1,'format':'json'})
        pages=list((r or {}).get('query',{}).get('pages',{}).values())
        qids={pg['pageprops']['wikibase_item']:pg for pg in pages if 'pageprops' in pg and 'wikibase_item' in pg['pageprops']}
        if qids:
            e=get(WD,{'action':'wbgetentities','ids':'|'.join(qids),'props':'claims','format':'json'})
            for q,ent in (e or {}).get('entities',{}).items():
                cl=ent.get('claims',{})
                dobs=[c['mainsnak'].get('datavalue',{}).get('value',{}) for c in cl.get('P569',[])]
                ok=any(d.get('time','')[1:11]==p['dobISO'] and d.get('precision')==11 for d in dobs)
                if ok:
                    img=None
                    if cl.get('P18'): img=cl['P18'][0]['mainsnak'].get('datavalue',{}).get('value')
                    match=dict(qid=q,title=qids[q]['title'],image=img,pageimage=qids[q].get('pageimage'))
                    break
    rec={'done':True,'name':p['fullName'],'verified':False,'reason':reason}
    if match:
        rec.update(wikipedia=f"https://en.wikipedia.org/wiki/{urllib.parse.quote(match['title'].replace(' ','_'))}",wikidata=f"https://www.wikidata.org/wiki/{match['qid']}",identity='Wikidata DOB == PDF DOB')
        fname=match['image'] or match['pageimage']
        if not fname:
            rec['reason']='identity verified but no free image on Wikimedia Commons'
        else:
            ii=get(C,{'action':'query','titles':'File:'+fname,'prop':'imageinfo','iiprop':'url|extmetadata|mime','iiurlwidth':500,'format':'json'})
            pg=list((ii or {}).get('query',{}).get('pages',{}).values())
            info=pg[0].get('imageinfo',[None])[0] if pg and 'imageinfo' in pg[0] else None
            if not info:
                rec['reason']='image not hosted on Wikimedia Commons (skipped: may be non-free)'
            else:
                md=info.get('extmetadata',{})
                lic=strip(md.get('LicenseShortName',{}).get('value'))
                thumb=info.get('thumburl') or info['url']
                ext=os.path.splitext(urllib.parse.urlparse(thumb).path)[1].lower() or '.jpg'
                if ext not in ('.jpg','.jpeg','.png','.webp'): ext='.jpg'
                data=get(thumb,binary=True)
                if data and len(data)>3000:
                    fn=pid+ext; open(os.path.join(outdir,fn),'wb').write(data)
                    rec.update(verified=True,reason=None,file=f"/images/players/{fn}",commonsFile=fname,
                      sourcePage=info.get('descriptionurl'),license=lic,author=strip(md.get('Artist',{}).get('value'))[:200],
                      transparent=ext=='.png')
                else: rec['reason']='download failed'
    recs[pid]=rec
    json.dump(recs,open(rec_path,'w'),indent=1)
    print(p['sr'],p['fullName'],'OK' if rec['verified'] else rec['reason'],flush=True)
