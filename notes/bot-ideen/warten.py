# Geld, das auf seinen Kauf wartet: Zinsen von Dollar-Vaults ohne Sperre, 30-Tage-Schnitt
import json,statistics as st
L=json.load(open('data/llama.json'))['data']
for ch in ('Base','Arbitrum','Solana','BSC','Polygon','Avalanche'):
    v=[p for p in L if p['chain']==ch and p['project'] in ('morpho-v1','morpho-blue','aave-v3','fluid-lending','euler-v2','jupiter-lend','compound-v3','venus-core-pool') and p['symbol'].upper() in('USDC','USDT','USDT0','STEAKUSDC','GTUSDCP') or (p['chain']==ch and p['project'].startswith('morpho') and 'USDC' in p['symbol'].upper())]
    v=[p for p in v if p['tvlUsd']>5e6 and p.get('apyMean30d')]
    v.sort(key=lambda p:-p['tvlUsd'])
    print(ch,[(p['project'][:9],p['symbol'],round(p['tvlUsd']/1e6),round(p['apyMean30d'],1)) for p in v[:7]])
