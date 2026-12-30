import json,sys,re
import os; S=os.environ['S']
cg={}
P={'ethereum':'1','base':'8453','arbitrum-one':'42161','optimistic-ethereum':'10','binance-smart-chain':'56','polygon-pos':'137','avalanche':'43114','unichain':'130','ink':'57073','robinhood':'4663','arc':'5042','x-layer':'196','mantle':'5000','hyperevm':'999'}
for c in json.load(open(S+'/arten/cg-liste.json')):
    for p,a in (c.get('platforms') or {}).items():
        if p in P and a: cg[P[p]+':'+a.lower()]=c['name']
for arg in sys.argv[1:]:
    chain,what=arg.split(':',1)
    rows=json.load(open(f'{S}/ketten2/token-{chain}.json'))
    slots=json.load(open(f'{S}/ketten2/baken-{chain}.json'))
    for r in rows:
        s=slots.get(r['token'],{})
        if r['token'].startswith(what.lower()) or s.get('beacon','').startswith(what.lower()) or s.get('logic','').startswith(what.lower()):
            sup=int(r['supply'] or 0)/10**max(0,r['decimals'])
            print(chain,r['token'],r['symbol'],'„'+r['name'][:46]+'“',f"{r['usd']}$",r['pools'],'Pools, Menge',f"{sup:,.0f}",'gegen',[w[0][:8]+':'+str(w[1]) for w in r['with'][:3]],r['best']['dex'],'CG:',cg.get(chain+':'+r['token']))
