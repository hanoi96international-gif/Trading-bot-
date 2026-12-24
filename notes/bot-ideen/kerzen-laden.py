import json,urllib.request,time,sys
coins="BTC ETH SOL HYPE BNB AVAX LINK AAVE UNI DOGE kPEPE WIF FARTCOIN PENGU JUP VIRTUAL AERO SUI ENA PUMP".split()
now=int(time.time()*1000)
out={}
for c in coins:
    body=json.dumps({"type":"candleSnapshot","req":{"coin":c,"interval":"1h","startTime":now-5000*3600000,"endTime":now}}).encode()
    for k in range(4):
        try:
            r=urllib.request.urlopen(urllib.request.Request("https://api.hyperliquid.xyz/info",body,{"content-type":"application/json"}),timeout=30)
            d=json.load(r); break
        except Exception as e: d=[]; time.sleep(3)
    out[c]=[[x['t'],float(x['o']),float(x['h']),float(x['l']),float(x['c'])] for x in d]
    print(c,len(d),round(out[c][-1][4]/out[c][0][1]-1,2) if d else None); time.sleep(0.6)
json.dump(out,open(sys.argv[1],'w'))
