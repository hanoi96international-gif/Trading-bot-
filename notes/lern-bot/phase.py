import json,numpy as np,time,sys,csv,glob,os
S='data/'
D=json.load(open(S+'d1.json')); DAY=86400000
def d2(s): return int(time.mktime(time.strptime(s,'%Y-%m-%d'))//86400)
P={c:{int(r[0]//DAY):r[4] for r in v} for c,v in D.items() if len(v)>400}
# longer history (daily price) for the old coins
for f in glob.glob(S+'cm/*.csv'):
    c=os.path.basename(f)[:-4].upper(); q={}
    for r in csv.DictReader(open(f)):
        x=r.get('PriceUSD') or r.get('ReferenceRateUSD')
        if x: q[d2(r['time'][:10])]=float(x)
    if len(q)>400: 
        m=dict(q); m.update(P.get(c,{})); P[c]=m
coins=sorted(P); d0=min(min(v) for v in P.values()); d1=max(max(v) for v in P.values()); N=d1-d0+1
C=np.full((len(coins),N),np.nan)
for i,c in enumerate(coins):
    for d,x in P[c].items(): C[i,d-d0]=x
    a=C[i]; idx=np.where(~np.isnan(a))[0]
    for g0,g1 in zip(idx,idx[1:]):
        if 1<g1-g0<=5: a[g0+1:g1]=a[g0]
B=coins.index('BTC')
def sma(a,n):
    r=np.full(len(a),np.nan); ok=~np.isnan(a); x=np.where(ok,a,0); c=np.cumsum(np.insert(x,0,0.)); k=np.cumsum(np.insert(ok.astype(int),0,0)); q=k[n:]-k[:-n]==n; v=(c[n:]-c[:-n])/n; r[n-1:]=np.where(q,v,np.nan); return r
def ens(a,L=(40,80,160),band=.02):
    out=np.zeros(len(a)); have=np.zeros(len(a))
    for n in L:
        m=sma(a,n); s=0
        for i in range(len(a)):
            if np.isnan(m[i]) or np.isnan(a[i]): s=0; continue
            if a[i]>m[i]*(1+band): s=1
            elif a[i]<m[i]*(1-band): s=0
            out[i]+=s; have[i]+=1
    return np.where(have==len(L),out,np.nan)
E=np.array([ens(C[i]) for i in range(len(coins))])
r=np.full_like(C,np.nan); r[:,1:]=C[:,1:]/C[:,:-1]-1
lr=np.log1p(np.where(np.isnan(r),0,r)); vol=np.full_like(C,np.nan)
cs=np.cumsum(lr**2,1); vol[:,30:]=np.sqrt((cs[:,30:]-cs[:,:-30])/30*365)
fw=np.full_like(C,np.nan); H=10; fw[:,:-H]=C[:,H:]/C[:,:-H]-1
hi=np.fmax.accumulate(np.where(np.isnan(C),0,C),1); dd=C/np.where(hi>0,hi,np.nan)-1
EB=np.tile(E[B],(len(coins),1)); breadth=np.nanmean(np.where(np.isnan(E),np.nan,(E>=2).astype(float)),0); BR=np.tile(breadth,(len(coins),1))
def sim(W,a,b,cost=.003,step=.25):
    res=[]
    for i in range(len(coins)):
        w=0.;eq=1.;pk=1.;mdd=0.;curve=[];n=0
        for d in range(a-d0,min(b-d0,N)-1):
            if np.isnan(C[i,d]) or np.isnan(E[i,d]) : 
                if np.isnan(C[i,d]): w=0
                continue
            t=W[i,d]; t=0 if np.isnan(t) else t
            if abs(t-w)>=step or (t==0 and w>0): eq*=1-cost*abs(t-w); n+=1; w=t
            x=r[i,d+1]; x=0 if np.isnan(x) else x
            eq*=1+w*x; w=w*(1+x)/(1+w*x) if w>0 else 0; pk=max(pk,eq); mdd=min(mdd,eq/pk-1); curve.append(w*x)
        if len(curve)>200: res.append((coins[i],eq-1,mdd,len(curve)/365,np.mean(curve)/(np.std(curve)+1e-12)*np.sqrt(365),n))
    return res
MAJ={'BTC','ETH','SOL','BNB','XRP','LINK','AVAX','AAVE','LTC','DOGE','UNI','ADA','HYPE'}
PER=((d2('2015-01-01'),d2('2021-01-01'),'2015-20'),(d2('2021-01-01'),d2('2024-07-01'),'2021-06/24'),(d2('2024-07-01'),d1+1,'ab 07/24'))
def show(name,W):
    line=name.ljust(34)
    for a,b,_ in PER:
        R=sim(W,a,b)
        for sel in (None,MAJ):
            q=[x for x in R if sel is None or x[0] in sel]
            if not q: line+=' -'; continue
            cg=[(1+x[1])**(1/x[3])-1 for x in q]
            line+=f' {100*np.mean(cg):+4.0f}/{100*np.median(cg):+4.0f}% dd{100*np.mean([x[2] for x in q]):3.0f} S{np.mean([x[4] for x in q]):+.2f} +{sum(x[1]>0 for x in q)}/{len(q)} |'
    print(line,flush=True)
if __name__=='__main__':
    print('Coins',len(coins),'ab',time.strftime('%m.%Y',time.gmtime(d0*86400))); print('je Jahr Mittel/Median, Rueckgang, Sharpe, Zahl im Plus; je Zeitraum erst alle Coins, dann die 13 grossen:',[p[2] for p in PER])
    k=sys.argv[1]
    if k=='0': show('Halten',np.where(np.isnan(C),np.nan,1.)); show('Trend 40/80/160',E/3)
    if k=='1': show('Trend, nur wenn BTC-Trend >= 2',E/3*(EB>=2)); show('Trend x BTC-Trend',E/3*EB/3)
    if k=='2': show('Trend, Breite > 50 %',E/3*(BR>.5)); show('Trend, Schwankung gedeckelt 60 %',E/3*np.minimum(1,.6/vol))
