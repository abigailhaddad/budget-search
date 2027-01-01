import json,glob,re,collections
d={f[5:17]:json.load(open(f)) for f in glob.glob('text/*.json')}
key=lambda p: re.sub(r'\W|\d','',p).lower()
where=collections.defaultdict(set); own={}
for i,x in d.items():
    ks=[key(p) for p in x['pages']]; own[i]=[k for k in ks if len(k)>200]
    for k in own[i]: where[x['row']['agency_code'],k].add(i)
for i,x in d.items():
    c=collections.Counter(o for k in own[i] for o in where[x['row']['agency_code'],k] if o!=i)
    for o,n in c.most_common(2):
        if n/len(own[i])>.3 and len(own[i])<=len(own[o]): print(x['row']['agency_code'],i,x['row']['title'][:40],len(x['pages']),'%d%% in'%(100*n/len(own[i])),o,d[o]['row']['title'][:40],len(d[o]['pages']))
print('total pages',sum(len(x['pages']) for x in d.values()),'distinct',len(where),'blank pages',sum(len(p.strip())<20 for x in d.values() for p in x['pages']))
