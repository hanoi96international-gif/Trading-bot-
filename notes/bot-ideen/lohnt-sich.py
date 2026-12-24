import json,math,statistics as st,datetime as dt
P=json.load(open('data/pools.json')); H=json.load(open('data/hl.json'))
WEEK=7*864e5
# weekly variance (annual) per coin
var={}
for c,k in H.items():
    d={}
    for i in range(1,len(k)): d.setdefault(int(k[i][0]//WEEK),[]).append(math.log(k[i][4]/k[i-1][4])**2)
    var[c]={w:sum(v)/len(v)*24*365 for w,v in d.items() if len(v)>150}
rows=[]
for a in P['a']:
    if a['coin'] not in var: continue
    d={}
    for h in a['h']:
        if h.get('apyBase') is None: continue
        t=dt.datetime.fromisoformat(h['timestamp'].replace('Z','+00:00')).timestamp()*1000
        d.setdefault(int(t//WEEK),[]).append(h['apyBase'])
    s=[(w,st.mean(v)/100/(var[a['coin']][w]/8)) for w,v in sorted(d.items()) if len(v)>=6 and w in var[a['coin']] and st.mean(v)>0]
    if len(s)>=15: rows.append((a,s))
print('Pools',len(rows))
def corr(x,y):
    mx,my=st.mean(x),st.mean(y); return sum((a-mx)*(b-my) for a,b in zip(x,y))/math.sqrt(sum((a-mx)**2 for a in x)*sum((b-my)**2 for b in y))
for lag in (1,2,4):
    x=[];y=[];xi=[];yi=[]
    for a,s in rows:
        m=dict(s); l=st.mean(math.log(v) for _,v in s)
        for w,v in s:
            if w+lag in m: x.append(math.log(v));y.append(math.log(m[w+lag]));xi.append(math.log(v)-l);yi.append(math.log(m[w+lag])-l)
    print('Abstand',lag,'Wochen: alle',round(corr(x,y),2),'innerhalb eines Pools',round(corr(xi,yi),2),len(x))
# decision: judge by the mean of the last 4 (or 1) weeks, threshold = median over all (half of all pools do not pay)
for back in (1,4):
    allv=sorted(v for _,s in rows for _,v in s)
    for name,thr in (('halb',allv[len(allv)//2]),('streng',allv[len(allv)*3//4])):
        good=bad=gb=bb=0
        for a,s in rows:
            for i in range(back,len(s)-3):
                past=math.exp(st.mean(math.log(v) for _,v in s[i-back:i])); fut=math.exp(st.mean(math.log(v) for _,v in s[i:i+4]))
                if past<thr: bad+=1; bb+=fut<thr
                else: good+=1; gb+=fut<thr
        print(f'Urteil aus {back} W, Schwelle {name}: vorher schlecht -> danach 4 W schlecht {100*bb/bad:.0f} % ({bad}), vorher gut -> danach schlecht {100*gb/good:.0f} % ({good})')
top=sorted(((st.median(v for _,v in s),a['p']['project'],a['p']['chain'],a['p']['symbol'],a['p']['poolMeta'],round(a['p']['tvlUsd']/1e6,1)) for a,s in rows),reverse=True)
for t in top[:6]+top[-6:]: print(round(t[0],2),*t[1:])
# small pools
n=0;ev=0;ev90=[0,0];rec=0;days=0;first=[]
for b in P['b']:
    h=[(x['timestamp'][:10],x['tvlUsd'],x.get('apyBase')) for x in b['h'] if x['tvlUsd']][-90:]
    if len(h)<40: continue
    n+=1; hit=0
    for i in range(1,len(h)):
        days+=1
        if h[i-1][1]>3e4 and h[i][1]<0.5*h[i-1][1]: hit+=1; rec+= any(z[1]>0.8*h[i-1][1] for z in h[i+1:i+8])
    ev+=hit; ev90[0]+=hit>0
    mx=max(z[1] for z in h); ev90[1]+=h[-1][1]<0.3*mx
print('kleine Pools',n,'mit >50% TVL-Verlust an einem Tag in 90 T',ev90[0],'Ereignisse',ev,'davon in 7 T wieder da',rec,'jetzt unter 30% des Hochs',ev90[1])
