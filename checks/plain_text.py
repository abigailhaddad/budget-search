import sys,re,json,io,contextlib
sys.path.insert(0,'.'); import build
with contextlib.redirect_stdout(io.StringIO()): docs=build.documents()
recs=[(d['id'],n,t.lower(),d['agency']) for d,n,t in build.records(docs)]
qs=['"Head Start"','WIC','zzqqxx','"section 811"','PFAS','opioid treatment rural','"Head Start" rural','CISA ransomware','SNAP',"veterans' homelessness",'e-government','R&D wildfire','"lead hazard"','FY2027 zzqq','Head Start','Housing Counseling','fair-housing']
out={}
for q in qs:
    terms=re.findall(r'"[^"]+"|[^\s"]+',q); pats=[re.compile(r'(?<!\w)'+r'\W+'.join(map(re.escape,re.findall(r'\w+',t.lower())))+r'(?!\w)') for t in terms]
    hit=[(i,n,a) for i,n,t,a in recs if all(p.search(t) for p in pats)]
    # As on the site: several words without quotes mean the phrase, if any page has it. Hyphens can be spaces.
    if ' ' in q and '"' not in q:
        phrase=re.compile(r'(?<!\w)'+r'\W+'.join(map(re.escape,re.findall(r'\w+',q.lower())))+r'(?!\w)'); hit=[(i,n,a) for i,n,t,a in recs if phrase.search(t)] or hit
    out[q]=sorted(f'{i}/{n}' for i,n,a in hit)
json.dump(out,open(sys.argv[1],'w'))
