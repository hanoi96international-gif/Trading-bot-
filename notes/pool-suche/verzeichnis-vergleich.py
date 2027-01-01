# Two runs of the directory program against each other: what is gone, and why. Usage: S=<folder> python3 -I verzeichnis-vergleich.py <old run> <new run> [examples]
import json, os, sys
from collections import Counter, defaultdict
S=os.environ['S']+'/verzeichnis/'
A,B=sys.argv[1],sys.argv[2]
def load(p):
    d=json.load(open(p)); out={}
    for c,ch in d['chains'].items():
        if c=='solana': continue
        t=ch['t']
        for r in ch['p']:
            out[c+':'+r[1]]={'dex':r[0],'a':t[r[2]],'b':t[r[3]],'fee':r[4],'tvl':r[5],'vol':r[6],'more':r[7] if len(r)>7 else {}}
    return d,out
do,old=load(S+A+'/pools.json'); dn,new=load(S+B+'/pools.json')
h={x['key']:x for x in json.load(open(S+B+'/herkunft.json'))}
print('alt',len(old),'neu',len(new),'beide',len(old.keys()&new.keys()))
gone=[k for k in old if k not in new]
why=Counter(); usd=Counter(); vol=Counter()
ex=defaultdict(list)
for k in gone:
    w='nicht gefunden' if k not in h else h[k].get('why','ohne Grund')
    why[w]+=1; usd[w]+=old[k]['tvl']; vol[w]+=old[k]['vol']; ex[w].append(k)
for w,n in why.most_common(): print(n, w, 'TVL alt', round(usd[w]/1000),'Tsd', 'Umsatz', round(vol[w]/1000),'Tsd')
for w in why:
    print('---',w)
    for k in sorted(ex[w], key=lambda k:-old[k]['tvl'])[:int(sys.argv[3]) if len(sys.argv)>3 else 14]:
        o=old[k]; n=h.get(k,{})
        print(k[:20],o['dex'],o['a'][1][:12],o['b'][1][:12],o['fee'],'alt',o['tvl'],o['vol'],'| neu tvl',n.get('tvl'),'known',n.get('known'),'vol',n.get('vol'),'fund',n.get('fund'))
