# Which demand of the rules the pools missed that the old run had. Usage: S=<folder> python3 -I verzeichnis-warum.py <old run> <new run>
import json, os, sys
from collections import Counter, defaultdict
S=os.environ['S']+'/verzeichnis/'
exec(open(os.path.dirname(os.path.abspath(__file__))+'/verzeichnis-vergleich.py').read().split("print('alt'")[0])
now=dn['at']
gone=[k for k in old if k not in new and k in h]
c=Counter()
groups=defaultdict(list)
for k in gone:
    n=h[k]; miss=[]
    if n['tvl']<10000: miss.append('tvl<10k')
    if n['known']<2500: miss.append('known<2.5k')
    if n['vol']<1000: miss.append('vol<1k')
    if n.get('created') is None: miss.append('Alter?')
    elif now-n['created']<3*864e5: miss.append('jung')
    g=' '.join(miss) or 'erfüllt alles'
    c[g]+=1; groups[g].append(k)
for g,n in c.most_common(): print(n,g, 'Umsatz', round(sum(h[k]['vol'] for k in groups[g])/1000),'Tsd', 'bekanntes Geld', round(sum(h[k]['known'] for k in groups[g])/1000),'Tsd')
for g in ('erfüllt alles','jung','vol<1k','Alter?'):
    print('---',g)
    for k in sorted(groups[g], key=lambda k:-h[k]['known'])[:25]:
        o=old[k]; n=h[k]
        print(k[:20],o['dex'],o['a'][1][:12],o['b'][1][:12],o['fee'],'tvl',n['tvl'],'known',n['known'],'vol',n['vol'],'Tage',None if not n.get('created') else round((now-n['created'])/864e5,1), 'by',len(n['by']))
