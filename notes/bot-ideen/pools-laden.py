import json,urllib.request,time,sys,random
from concurrent.futures import ThreadPoolExecutor
S='data/'
d=json.load(open(S+'llama.json'))['data']
want={'uniswap-v3','aerodrome-slipstream','pancakeswap-amm-v3','orca-dex','raydium-amm','uniswap-v4','meteora-dlmm'}
base={'WETH':'ETH','ETH':'ETH','CBBTC':'BTC','WBTC':'BTC','BTCB':'BTC','SOL':'SOL','WSOL':'SOL','HYPE':'HYPE','WHYPE':'HYPE','WBNB':'BNB','AERO':'AERO','VIRTUAL':'VIRTUAL','LINK':'LINK','UNI':'UNI','AAVE':'AAVE'}
usd={'USDC','USDT','USDT0','USDBC','DAI'}
A=[]
for p in d:
    s=[x.upper() for x in p['symbol'].split('-')]
    if p['project'] in want and len(s)==2 and p['tvlUsd']>4e5 and p['count']>120:
        b=[base[x] for x in s if x in base]; u=[x for x in s if x in usd]
        if len(b)==1 and len(u)==1: A.append((p,b[0]))
A.sort(key=lambda t:-t[0]['tvlUsd']); A=A[:60]
known=set(base)|usd|{'EURC','USDE','USDS','PYUSD','USDG','JITOSOL','MSOL','JUPSOL','WSTETH','CBETH','WEETH','BNSOL','INF'}
B=[p for p in d if p['chain'] in('Solana','Base') and p['project'] in want and 3e4<p['tvlUsd']<1e6 and p['count']>45 and any(x.upper() not in known for x in p['symbol'].split('-')) and any(x.upper() in known for x in p['symbol'].split('-')) and p['volumeUsd1d'] and p['volumeUsd1d']>5e3]
random.seed(1); random.shuffle(B); print('klein gesamt',len(B)); B=B[:120]
def get(i):
    for k in range(4):
        try:
            return json.load(urllib.request.urlopen('https://yields.llama.fi/chart/'+i,timeout=30))['data']
        except Exception as e: time.sleep(2+3*k)
    return []
with ThreadPoolExecutor(4) as ex:
    ra=list(ex.map(lambda t:get(t[0]['pool']),A)); rb=list(ex.map(lambda p:get(p['pool']),B))
json.dump({'a':[{'p':p,'coin':c,'h':h} for (p,c),h in zip(A,ra)],'b':[{'p':p,'h':h} for p,h in zip(B,rb)]},open(S+'pools.json','w'))
print(len(A),sum(1 for x in ra if x),len(B),sum(1 for x in rb if x))
