"""Turn extracted rows into the typed dataset.
  python3 scripts/build_dataset.py data-source/extracted_rows.json data-source/players.json src/data/players.ts"""
import json, sys, re
R=json.load(open(sys.argv[1]))
def num(v): return int(v) if v.strip() else None
def s(v): return v.strip() or None
def bowlcat(b):
    if not b: return (None,None)
    m={'RIGHT ARM Fast':('Right-arm Fast','Pace'),'LEFT ARM Fast':('Left-arm Fast','Pace'),
       'RIGHT ARM Fast Medium':('Fast Medium','Pace'),'LEFT ARM Fast Medium':('Fast Medium','Pace'),
       'RIGHT ARM Medium Fast':('Medium Fast','Pace'),'LEFT ARM Medium Fast':('Medium Fast','Pace'),
       'RIGHT ARM Leg Spin':('Leg Spin','Spin'),'RIGHT ARM Off Spin':('Off Spin','Spin'),
       'LEFT ARM Slow Orthodox':('Left-arm Orthodox','Spin'),'LEFT ARM Unorthodox':('Left-arm Unorthodox','Spin')}
    return m[b]
out=[]
for r in R:
    first=r['first'].strip(); sur=r['surname'].strip()
    full=(first+' '+sur).strip()
    slug=re.sub(r'[^a-z0-9]+','-',full.lower()).strip('-')
    cat,typ=bowlcat(r['bowl'].strip())
    d,mo,y=r['dob'].split('/')
    out.append(dict(id=f"{int(r['sr']):03d}-{slug}",sr=int(r['sr']),setNo=int(r['setNo']),setCode=r['setCode'],
      firstName=first,surname=sur,fullName=full,country=r['country'],stateAssociation=s(r['state']),
      dob=r['dob'],dobISO=f"{y}-{mo}-{d}",age=int(r['age']),specialism=r['specialism'],battingStyle=r['bat'],
      bowlingStyle=s(r['bowl']),bowlingCategory=cat,bowlingType=typ,
      testCaps=num(r['test']),odiCaps=num(r['odi']),t20iCaps=num(r['t20']),iplAppearances=num(r['ipl']),
      ipl2026Team=s(r['team2026']),ipl2026Matches=num(r['ipl2026']),status=r['cua'],basePriceLakh=int(r['price']),pdfPage=r['_page']))
json.dump(out,open(sys.argv[2],'w'),indent=1)
hdr='''// AUTO-GENERATED from "TATA IPL 2027 Auction List - 3.12.26" (6-page PDF) by scripts/extract (see README).
// Values are exactly as printed in the PDF. A `null` means the PDF cell was BLANK (data unavailable),
// never zero. Do not hand-edit: re-run the extractor instead.
import type { Player } from '../types';

export const players: Player[] = '''
open(sys.argv[3],'w').write(hdr+json.dumps(out,indent=1,ensure_ascii=False)+';\n')
print(len(out))
