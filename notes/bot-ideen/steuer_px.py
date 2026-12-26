import csv,json,datetime as D
def px(c):
    p={}
    for r in csv.DictReader(open(f'data/{c}.csv')):
        v=r.get('PriceUSD') or r.get('ReferenceRateUSD')
        if v: p[D.date.fromisoformat(r['time'][:10])]=float(v)
    for t,o,h,l,cl,v in json.load(open('data/hl1d.json')).get(c.upper(),[]):
        d=D.date.fromtimestamp(t/1000)
        if d not in p: p[d]=cl
    return p
