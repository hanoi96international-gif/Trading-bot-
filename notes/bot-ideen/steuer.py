# Verlust-Ernte vor Jahresende: 50 $ je Woche (Montag), am 20.12. alle Teilkäufe unter einem Jahr mit Verlust verkaufen und sofort zurückkaufen.
# Ausgabe je Jahr: gebuchter Verlust in % der Einzahlungen des Jahres; danach, was der Neustart der Jahresfrist kostet.
import csv,datetime as D,json,time,sys
COST=0.003
def px(c):
    p={}
    for r in csv.DictReader(open(f'data/{c}.csv')):
        v=r.get('PriceUSD') or r.get('ReferenceRateUSD')
        if v: p[D.date.fromisoformat(r['time'][:10])]=float(v)
    for t,o,h,l,cl,v in json.load(open('data/hl1d.json')).get(c.upper(),[]):
        d=D.date.fromtimestamp(t/1000)
        if d not in p: p[d]=cl
    return p
for c in ['btc','eth','link','aave','ada']:
    p=px(c); out=[]; years=range(2018,2027); lots=[]; harvested={}
    d=max(D.date(2018,1,1),min(p)); d+=D.timedelta(days=(7-d.weekday())%7); end=max(p)
    lots_h=[]
    while d<=end:
        if d in p:
            if d.weekday()==0: lots_h.append([d,50*(1-COST),50/p[d]*(1-COST)]) # Datum, Kosten, Menge
            if d.month==12 and d.day==20:
                loss=0;base=sum(50 for x in p if x.year==d.year and x.weekday()==0 and x>=min(p) and x<=d)
                for l in lots_h:
                    w=l[2]*p[d]
                    if (d-l[0]).days<=365 and w<l[1]*0.97:
                        loss+=l[1]-w; l[0]=d;l[1]=w*(1-COST);l[2]*=(1-2*COST)
                harvested[d.year]=(loss,base)
        d+=D.timedelta(days=1)
    print(c.upper(),' '.join(f"{y}:{100*l/b:.0f}%" for y,(l,b) in harvested.items() if b), '| Schnitt je Jahr %.0f%% der Einzahlungen'%(100*sum(l for l,b in harvested.values())/sum(b for l,b in harvested.values())))
