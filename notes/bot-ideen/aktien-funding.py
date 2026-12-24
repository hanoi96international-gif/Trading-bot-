import json,urllib.request,time
def post(b):
    for k in range(6):
        try: return json.load(urllib.request.urlopen(urllib.request.Request("https://api.hyperliquid.xyz/info",json.dumps(b).encode(),{"content-type":"application/json"}),timeout=30))
        except Exception as e: err=e; time.sleep(5+5*k)
    raise err
S='data/'
now=int(time.time()*1000); out={}
for c in ['xyz:NVDA','xyz:GOOGL','xyz:GOLD','xyz:SP500','xyz:XYZ100','xyz:SILVER','xyz:MU','xyz:AAPL','xyz:TSLA','xyz:SKHX','BTC','HYPE']:
    t=now-120*864e5; r=[]
    while t<now-3600e3*2:
        a=post({"type":"fundingHistory","coin":c,"startTime":int(t)})
        if not a: break
        r+=[(x['time'],float(x['fundingRate'])) for x in a]; t=a[-1]['time']+1; time.sleep(1.9)
        if len(a)<400: break
    out[c]=r; json.dump(out,open(S+'funding.json','w'))
    if r: print(c,len(r),'Tage',round((r[-1][0]-r[0][0])/864e5),'APR gesamt %.1f'%(sum(x for _,x in r)/len(r)*24*365*100),'letzte 30 T %.1f'%(sum(x for _,x in r[-720:])/len(r[-720:])*24*365*100),flush=True)
print('fertig')
