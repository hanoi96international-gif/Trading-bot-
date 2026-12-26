# Paare aus zwei Token, die fast gleich laufen (gestaktes ETH gegen ETH, JitoSOL gegen SOL, cbBTC gegen WBTC): Ertrag im 30-Tage-Schnitt
import json,statistics as st
L=json.load(open('data/llama.json'))['data']
E={'WETH','ETH','WSTETH','STETH','CBETH','RETH','WEETH','EZETH','WRSETH','RSETH','FRXETH','SFRXETH','SUPEROETHB','MSETH','SUPEROETH','WSUPEROETHB'}; S={'SOL','WSOL','JITOSOL','MSOL','JUPSOL','BSOL','BNSOL','INF','HSOL','PSOL','DSOL','BBSOL','VSOL'}; B={'WBTC','CBBTC','LBTC','TBTC','BTCB','SOLVBTC','BTC.B','XBTC','ZBTC','FBTC'}
D={'uniswap-v3','uniswap-v4','aerodrome-slipstream','pancakeswap-amm-v3','sushiswap-v3','orca-dex','raydium-amm','meteora-dlmm','quickswap-v3','camelot-v3','pharaoh-v3','blackhole-clmm','velodrome-v3'}
R=[]
for p in L:
    t=set(p['symbol'].upper().split('-'))
    if len(t)==2 and p['project'] in D and p['tvlUsd']>5e5:
        for n,G in (('ETH',E),('SOL',S),('BTC',B)):
            if t<=G: R.append((n,p['apyMean30d'] or 0,p['tvlUsd'],p['chain'],p['project'],p['symbol']))
for n in ('ETH','SOL','BTC'):
    r=sorted([x for x in R if x[0]==n],key=lambda x:-x[2]); print(n,len(r),'Pools, Median %.1f %%'%st.median(x[1] for x in r),[(x[3][:5],x[4][:10],x[5],round(x[2]/1e6,1),round(x[1],1)) for x in r[:7]])
for pr in ('lido','jito-liquid-staking'): print(pr,[(p['symbol'],round(p['apyMean30d'],1)) for p in L if p['project']==pr])
