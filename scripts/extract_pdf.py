"""Extract all rows of the auction PDF by table-cell coordinates.
  python3 scripts/extract_pdf.py data-source/TATA_IPL_2027_Auction_List_3rd_December.pdf data-source/extracted_rows.json
Requires: pip install pdfplumber"""
import pdfplumber, json, sys, collections
B=[50,72.8,95.4,118,178.4,231.1,279.3,314.1,351.8,366.3,420.2,436.5,521.1,549,575.7,602.3,616.8,650.5,677.7,710.2,735.7,782]
NAMES=['sr','setNo','setCode','first','surname','country','state','dob','age','specialism','bat','bowl','test','odi','t20','ipl','team2026','ipl2026','cua','price','surname2']
pdf=pdfplumber.open(sys.argv[1])
rows=[]
for pi,p in enumerate(pdf.pages):
  ws=p.extract_words()
  lines=collections.defaultdict(list)
  anchors=[w['top'] for w in ws if w['top']>=78 and 50<=(w['x0']+w['x1'])/2<72.8 and w['text'].isdigit()]
  for w in ws:
    if w['top']<78 or not anchors: continue
    a=min(anchors,key=lambda t:abs(t-w['top']))
    if abs(a-w['top'])>3: continue
    lines[a].append(w)
  for top in sorted(lines):
    r={k:[] for k in NAMES}
    for w in sorted(lines[top],key=lambda w:w['x0']):
      cx=(w['x0']+w['x1'])/2
      for i in range(len(NAMES)):
        if B[i]<=cx<B[i+1]: r[NAMES[i]].append(w['text']); break
      else: r.setdefault('_out',[]).append(w['text'])
    r={k:' '.join(v) for k,v in r.items()}
    if not r['sr']:
      print('NONROW p',pi,top,r,file=sys.stderr); continue
    r['_page']=pi+1
    rows.append(r)
json.dump(rows,open(sys.argv[2],'w'),indent=1)
print(len(rows))
