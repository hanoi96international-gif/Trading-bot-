import json,urllib.request,time,sys
S='data/'
def post(b):
    for k in range(8):
        try: return json.load(urllib.request.urlopen(urllib.request.Request("https://api.hyperliquid.xyz/info",json.dumps(b).encode(),{"content-type":"application/json"}),timeout=40))
        except Exception as e: time.sleep(8+4*k)
    return []
now=int(time.time()*1000)
m,c=post({"type":"metaAndAssetCtxs"})
rows=sorted([(float(x['dayNtlVlm']),u['name']) for u,x in zip(m['universe'],c) if not u.get('isDelisted')],reverse=True)
must="BTC ETH SOL BNB XRP DOGE ADA AVAX LINK LTC BCH DOT UNI AAVE CRV LDO MKR ATOM NEAR APT ARB OP SUI INJ FIL ETC TRX XLM HBAR ENA PENDLE HYPE kPEPE WIF TIA SEI JUP ONDO RENDER FET TAO WLD STX RUNE DYDX GMX SNX COMP kSHIB kBONK ORDI IMX GALA SAND APE BLUR ZRO STRK PYTH JTO PENGU".split()
names={n for _,n in rows}; coins=[x for x in must if x in names]
print(len(coins),'Coins',flush=True)
def run(iv,ms,n,file,pause,list_):
    out={}
    for x in list_:
        d=post({"type":"candleSnapshot","req":{"coin":x,"interval":iv,"startTime":int(now-n*ms),"endTime":now}}) or []
        out[x]=[[q['t'],float(q['o']),float(q['h']),float(q['l']),float(q['c']),float(q['v'])] for q in d if q['T']<now]
        time.sleep(pause)
    json.dump(out,open(S+file,'w')); print(file,len(out),sorted(len(v) for v in out.values())[::8],flush=True)
run('1d',864e5,3000,'d1.json',2.2,coins)
run('4h',144e5,5000,'h4.json',5.5,coins[:30])
print('fertig',flush=True)
