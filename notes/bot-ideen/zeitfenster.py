# Bringt eine Position am Wochenende mehr oder weniger als unter der Woche? Gebühren-APR der Pools (DefiLlama, je Tag) gegen den Verlust aus der Schwankung (σ²/8 im Jahr, Stundenkerzen).
import json,urllib.request,datetime as D,statistics as st,math,time,collections
from concurrent.futures import ThreadPoolExecutor
def post(b): return json.load(urllib.request.urlopen(urllib.request.Request('https://api.hyperliquid.xyz/info',json.dumps(b).encode(),{'content-type':'application/json'}),timeout=30))
now=int(time.time()*1000); K={}
for c in ('BTC','ETH','SOL'):
    K[c]={int(x['t'])//3600000:(float(x['o']),float(x['c']),float(x['v'])) for x in post({'type':'candleSnapshot','req':{'coin':c,'interval':'1h','startTime':now-209*86400000,'endTime':now}})}
L=json.load(open('data/llama.json'))['data']; want={'WETH-USDC':'ETH','USDC-WETH':'ETH','ETH-USDC':'ETH','USDC-ETH':'ETH','WETH-USDT':'ETH','USDC-CBBTC':'BTC','CBBTC-USDC':'BTC','WBTC-USDC':'BTC','WBTC-USDT':'BTC','SOL-USDC':'SOL','WSOL-USDC':'SOL','USDC-SOL':'SOL'}
pools=[p for p in L if p['symbol'].upper() in want and p['tvlUsd']>3e6 and (p['apyBase'] or 0)>5][:30]
def chart(p):
    for i in range(4):
        try: return p,json.load(urllib.request.urlopen('https://yields.llama.fi/chart/'+p['pool'],timeout=30))['data']
        except Exception: time.sleep(2)
    return p,[]
with ThreadPoolExecutor(3) as ex: C=list(ex.map(chart,pools))
tot=[];
for p,ch in C:
    k=K[want[p['symbol'].upper()]]; g=collections.defaultdict(list)
    for x in ch:
        t=D.datetime.fromisoformat(x['timestamp'].replace('Z','+00:00')); h=int(t.timestamp())//3600
        r=[math.log(k[i][1]/k[i][0]) for i in range(h-24,h) if i in k]
        if len(r)<24 or not x.get('apyBase') : continue
        mid=t-D.timedelta(hours=12); v=sum(a*a for a in r)*365*100/8
        g['we' if mid.weekday()>=5 else 'wo'].append((x['apyBase'],v))
    if len(g['we'])<20: continue
    f=lambda a,i: st.mean(z[i] for z in g[a])
    q={a:f(a,0)/f(a,1) for a in ('we','wo')}
    tot.append((q['we']/q['wo'],f('we',0)-0,f('we',1),f('wo',0),f('wo',1),want[p['symbol'].upper()]))
    print(f"{p['chain'][:9]:9s} {p['project'][:22]:22s} {p['symbol']:10s} Wochenende Gebühren {f('we',0):5.0f} % Schwankung σ²/8 {f('we',1):4.1f} | Woche {f('wo',0):5.0f} % {f('wo',1):4.1f} | Verhältnis {q['we']/q['wo']:.2f}")
print(len(tot),'Pools, Verhältnis im Median %.2f'%st.median(t[0] for t in tot))
print('Mittel: Gebühren je Tag Wochenende/Woche %.2f, Schwankung %.2f'%(st.mean(t[1]/t[3] for t in tot),st.mean(t[2]/t[4] for t in tot)))
# je Stunde des Tages (Perp-Umsatz als Maß für den Umsatz der Pools)
for c,k in K.items():
    a=collections.defaultdict(lambda:[0,0])
    for h,(o,cl,v) in k.items():
        d=D.datetime.fromtimestamp(h*3600,D.timezone.utc)
        if d.weekday()<5: a[d.hour//4][0]+=v*cl; a[d.hour//4][1]+=math.log(cl/o)**2
    m=sum(x[0] for x in a.values())/sum(x[1] for x in a.values())
    print(c,'Umsatz je Schwankung, je 4 Stunden (UTC), Schnitt = 1:',' '.join(f"{4*i:02d}h {a[i][0]/a[i][1]/m:.2f}" for i in range(6)))
