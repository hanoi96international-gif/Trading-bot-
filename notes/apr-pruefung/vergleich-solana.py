#!/usr/bin/env python3
"""The finder's Raydium and Orca pools against the DEXes' own APIs and DexScreener. Reads only.
   python3 notes/apr-pruefung/vergleich-solana.py <liste.json> <out.json>     (list from app-liste.ts; about 40 s)"""
import collections, json, math, statistics as st, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor

def get(url):
    for attempt in range(4):
        out = subprocess.run(['curl', '-sS', '-m', '30', '--compressed', url], capture_output=True, text=True).stdout
        try:
            return json.loads(out)
        except ValueError:
            time.sleep(1.5 * (attempt + 1))
    return None

pools = [p for p in json.load(open(sys.argv[1]))['pools'] if p.get('solana') in ('raydium', 'orca')]
ray = lambda page: get(f'https://api-v3.raydium.io/pools/info/list?poolType=concentrated&poolSortField=liquidity&sortType=desc&pageSize=1000&page={page}')
found = {'raydium': collections.defaultdict(list), 'orca': collections.defaultdict(list)}
with ThreadPoolExecutor(3) as pool:
    for answer in pool.map(ray, range(1, 4)):
        for x in ((answer or {}).get('data') or {}).get('data') or []:
            key = frozenset((x['mintA']['address'], x['mintB']['address']))
            found['raydium'][key].append({'address': x['id'], 'tvl': x['tvl'], 'vol': x['day']['volume'], 'fees': x['day']['volumeFee'], 'apr': x['day'].get('feeApr'), 'aprAll': x['day'].get('apr'), 'fee': round(x['feeRate'] * 1e6)})
cursor = None
for _ in range(4):
    answer = get('https://api.orca.so/v2/solana/pools?sortBy=tvl&sortDirection=desc&size=1000&minTvl=5000' + (f'&next={cursor}' if cursor else ''))
    for x in (answer or {}).get('data') or []:
        s = (x.get('stats') or {}).get('24h') or {}
        key = frozenset((x['tokenMintA'], x['tokenMintB']))
        found['orca'][key].append({'address': x['address'], 'tvl': float(x.get('tvlUsdc') or 0), 'vol': float(s.get('volume') or 0), 'fees': float(s.get('fees') or 0), 'fee': x.get('feeRate'), 'share': 1 - (x.get('protocolFeeRate') or 0) / 1e4})
    cursor = ((answer or {}).get('meta') or {}).get('next') or ((answer or {}).get('meta') or {}).get('cursor', {}).get('next')
    if not cursor: break
print('Raydium', sum(map(len, found['raydium'].values())), 'Orca', sum(map(len, found['orca'].values())))
rows = []
for p in pools:
    c = found[p['solana']].get(frozenset(p['tokens'])) or []
    if p.get('fee') is not None: c = [x for x in c if x['fee'] == p['fee']] or []
    if not c: rows.append({'p': p}); continue
    rows.append({'p': p, 'own': min(c, key=lambda x: abs(math.log((x['tvl'] + 1) / (p['tvlUsd'] + 1)))), 'n': len(c)})
have = [r for r in rows if 'own' in r]
def ds(part):
    a = get('https://api.dexscreener.com/latest/dex/pairs/solana/' + ','.join(r['own']['address'] for r in part)) or {}
    k = {x['pairAddress']: x for x in a.get('pairs') or []}
    for r in part:
        x = k.get(r['own']['address'])
        if x: r['ds'] = {'tvl': (x.get('liquidity') or {}).get('usd'), **{h: (x.get('volume') or {}).get(h) for h in ('h24', 'h6', 'h1')}}
with ThreadPoolExecutor(4) as pool: list(pool.map(ds, [have[i:i + 30] for i in range(0, len(have), 30)]))
json.dump(rows, open(sys.argv[2], 'w'))
def line(name, x):
    x = [v for v in x if v and v > 0]
    if len(x) > 9: print(f'  {name:34} n {len(x):4}  Median {st.median(x):.2f}  Dezile {[round(v, 2) for v in st.quantiles(x, n=10)]}  >1,5fach daneben {sum(1 for v in x if v > 1.5 or v < 1 / 1.5)}')
for dex in ('raydium', 'orca'):
    R = [r for r in rows if r['p']['solana'] == dex]
    H = [r for r in R if 'own' in r]
    print(f'{dex}: {len(R)} Pools, gefunden {len(H)}, bei DexScreener {sum(1 for r in H if "ds" in r)}')
    line('TVL App / DEX', [r['p']['tvlUsd'] / r['own']['tvl'] for r in H if r['own']['tvl'] > 0])
    line('TVL DEX / DexScreener', [r['own']['tvl'] / r['ds']['tvl'] for r in H if (r.get('ds') or {}).get('tvl')])
    line('Volumen App / DEX', [(r['p'].get('volumeUsd1d') or 0) / r['own']['vol'] for r in H if r['own']['vol'] > 1000])
    line('Volumen DEX / DexScreener', [r['own']['vol'] / r['ds']['h24'] for r in H if ((r.get('ds') or {}).get('h24') or 0) > 1000])
    line('Gebühren-APR App / DEX', [(r['p'].get('apyBase') or 0) / (r['own']['fees'] * 36500 / r['own']['tvl']) for r in H if r['own']['fees'] > 5 and r['own']['tvl'] > 0])
