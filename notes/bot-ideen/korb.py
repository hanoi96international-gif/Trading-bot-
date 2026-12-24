import csv,json,math,collections,statistics as st
S='data/'
sp={};div={}
for r in csv.DictReader(open(S+'hist/sp.csv')):
    k=r['Date'][:7]; sp[k]=float(r['SP500']); div[k]=float(r['Dividend']) if r['Dividend'] else None
last=None
for k in sorted(div):
    if div[k]: last=div[k]/sp[k]
    else: div[k]=last*sp[k]
gold={r['Date'][:7]:float(r['Price']) for r in csv.DictReader(open(S+'hist/gold.csv'))}
b=collections.defaultdict(list)
for r in csv.DictReader(open(S+'hist/btc.csv')):
    v=r.get('PriceUSD') or r.get('ReferenceRateUSD')
    if v: b[r['time'][:7]].append(float(v))
import time
for t,o,h,l,c in json.load(open(S+'hl.json'))['BTC']:
    k=time.strftime('%Y-%m',time.gmtime(t/1000))
    if k>'2026-05': b[k].append(c)
btc={k:st.mean(v) for k,v in b.items()}
months=[k for k in sorted(sp) if k in gold and k in btc and k>='2013-12']
print(months[0],months[-1],len(months),'btc letzte',round(btc[months[-1]]))
def rets(k0,k1): return (sp[k1]/sp[k0]*(1+0.97*div[k1]/sp[k1]/12)-1, gold[k1]/gold[k0]-1, btc[k1]/btc[k0]-1, 0.04/12)
R=[rets(a,c) for a,c in zip(months,months[1:])]
def lump(w,band=None,cost=0.003,start=0):
    v=list(w);pk=1;dd=0
    for r in R[start:]:
        v=[x*(1+y) for x,y in zip(v,r)];T=sum(v)
        if band is not None and max(abs(x/T-y) for x,y in zip(v,w))>band:
            tr=sum(abs(x-T*y) for x,y in zip(v,w))/2; T-=2*tr*cost; v=[T*y for y in w]
        pk=max(pk,T);dd=min(dd,T/pk-1)
    n=len(R[start:])/12
    return T**(1/n)-1,dd
def plan(w,mode,cost=0.003,start=0):
    v=[0]*4;put=0;pk=0;dd=0
    for r in R[start:]:
        put+=100;T=sum(v)+100
        if mode=='fest': add=[100*x for x in w]
        else:
            gap=[max(0,T*x-y) for x,y in zip(w,v)];g=sum(gap);add=[100*x/g for x in gap]
        v=[x+a*(1-cost) for x,a in zip(v,add)]; v=[x*(1+y) for x,y in zip(v,r)]
    return sum(v)/put,[round(100*x/sum(v)) for x in v]
f=lambda x:f'{x[0]*100:5.1f} %/Jahr, Rueckgang {x[1]*100:4.0f} %'
W={'nur S&P 500':(1,0,0,0),'nur Gold':(0,1,0,0),'nur BTC':(0,0,1,0),'60/20/20 S&P Gold BTC':(.6,.2,.2,0),'50/20/10/20 mit Zinsen':(.5,.2,.1,.2),'70/25/5':(.7,.25,.05,0)}
for s,nm in ((0,'ab 2014'),(months.index('2018-01'),'ab 2018'),(months.index('2021-11'),'ab 11/2021')):
    print('==',nm)
    for n,w in W.items():
        print(' ',n.ljust(26),'laufen lassen',f(lump(w,None,start=s)),'| ausgleichen ab 5 P.',f(lump(w,0.05,start=s)))
        if sum(1 for x in w if x)>1: print('     Sparplan 100/Monat: fest aufgeteilt x%.2f %s | kauft das zu Kleine x%.2f %s'%(*plan(w,'fest',start=s),*plan(w,'luecke',start=s)))
