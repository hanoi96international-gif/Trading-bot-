import json, os, sys
S = os.environ['S']
OWN = {
 '1': {'0x985462c9aa4d6c3ad59ae6e1e9c0c11347ed1598':'Ondo','0x4599aa6779223849e5058f917ed89c83da0864cd':'Ondo','0x65c40d624af3b18c109fbf87b7deff34cdc5f19b':'xStocks','0x4062d9cbf85da2913880a3a5641cf05e85774f27':'Dinari'},
 '56': {'0xc046b05a920e4b412815934dd8e58904dda73315':'Ondo','0x16ba2c6cdcdca14a6e071255a7cf28318ba193d8':'Ondo','0x156d6dce9a4f6139a3406f1f021f1a4880de93a3':'bStocks','0xfe296a422b74cb22bb3c507311f0663fd0d95dd8':'Anchored','0x65c40d624af3b18c109fbf87b7deff34cdc5f19b':'xStocks','0x6f2c6343f997dc9c8c4d96a51cdde9b8283e9a07':'Flap','0xf00c955954d1f59c671c24d8b3f840c6c65a788c':'OpenStocks','0xa858865c09e55962c8674688678f2c518e338392':'Stove'},
 '4663': {'0xc6fbc077d53d01f73e3195b2b916fd95555ba222':'Ondo','0xe10b6f6b275de231345c20d14ab812db62151b00':'Robinhood'},
}
ANY = {'0x65c40d624af3b18c109fbf87b7deff34cdc5f19b':'xStocks','0x76c6851ea0b2741eedcbbed240715e8817e85583':'xStocks (verpackt)','0x9f5b00929db749a65481b7bfd14bd26d7596ed77':'xStocks (verpackt)','0xfe296a422b74cb22bb3c507311f0663fd0d95dd8':'Anchored','0x4c2d2d3bf1232bf0d3fb7123007a9b8444637bc8':'ST0x','0x9a570740faf9c77255e389a7bccb7d460a5f4948':'Reality','0x15436013850211acf89b656f34b426fdae01dacb':'Dinari','0x6aa1bda7e764bc62589e64f371a4022b80b3c72a':'Dinari','0xb6319955a01c2e5608f458197bb9afde3690dc6d':'Dinari'}
NAMES = {'1':'Ethereum','10':'OP Mainnet','56':'BNB Chain','130':'Unichain','137':'Polygon','196':'X Layer','999':'HyperEVM','4663':'Robinhood Chain','5000':'Mantle','5042':'Arc','8453':'Base','42161':'Arbitrum','43114':'Avalanche','57073':'Ink'}
rows=[]
for c in NAMES:
    t=json.load(open(f'{S}/ketten2/token-{c}.json')); b=json.load(open(f'{S}/ketten2/baken-{c}.json'))
    toks = t if isinstance(t,list) else t.get('tokens', t)
    for x in toks:
        k=x['token'].lower(); g=b.get(k) or {}
        for ptr in (g.get('beacon'), g.get('logic')):
            who=(OWN.get(c,{}).get(ptr) or ANY.get(ptr)) if ptr else None
            if who:
                rows.append((who,NAMES[c],x['symbol'],x['name'],x['token'].lower(),x['usd'])); break
rows.sort(key=lambda r:(r[0],r[1],-r[5]))
print(len(rows))
for r in rows: print(f"| {r[0]} | {r[1]} | {r[2]} | {r[3]} | `{r[4]}` | {round(r[5]):,} |".replace(',', '.'))
