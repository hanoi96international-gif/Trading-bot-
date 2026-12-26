import json,urllib.request,time,sys
from concurrent.futures import ThreadPoolExecutor
def post(b):
    for i in range(6):
        try: return json.load(urllib.request.urlopen(urllib.request.Request('https://api.hyperliquid.xyz/info',json.dumps(b).encode(),{'content-type':'application/json'}),timeout=30))
        except Exception as e: time.sleep(2+2*i)
    return []
now=int(time.time()*1000)
def c(coin,iv,days): 
    r=post({'type':'candleSnapshot','req':{'coin':coin,'interval':iv,'startTime':now-days*86400000,'endTime':now}})
    return [[int(x['t']),float(x['o']),float(x['h']),float(x['l']),float(x['c']),float(x['v'])] for x in r]
meta=post({'type':'meta','dex':'xyz'}); names=[u['name'] for u in meta['universe'] if not u.get('isDelisted')]
print(len(names),names[:80])
out={}
for n in names[:45]:
    out[n]=c(n,'1h',210); time.sleep(0.35)
json.dump(out,open('data/xyz.json','w'))
day={}
for n in ['BTC','ETH','SOL','HYPE','BNB','LINK','AAVE','DOGE','XRP','AVAX','UNI','ARB','SUI','ADA','PAXG']:
    day[n]=c(n,'1d',1400); time.sleep(0.35)
json.dump(day,open('data/hl1d.json','w'))
for n,v in list(out.items())[:50]: print(n,len(v),time.strftime('%d.%m.%y',time.gmtime(v[0][0]/1000)) if v else '',end=' | ')
print(); print({n:(len(v),time.strftime('%d.%m.%y',time.gmtime(v[0][0]/1000)) if v else '') for n,v in day.items()})
