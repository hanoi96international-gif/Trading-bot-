import json,numpy as np,time,sys
S='data/'
D={}
for p in range(4): D.update(json.load(open(S+f'b{p}.json')))
V=json.load(open(S+'variants.json')); styles=sorted({v['style'] for v in V}); vst=np.array([styles.index(v['style']) for v in V])
DAY=86400000; coins=list(D); 
def dayof(t): return int(t//DAY)
btc=D['BTC']; bt=[dayof(t) for t in btc['t']]; bc=np.array(btc['c'])
def sma(a,n):
    r=np.full(len(a),np.nan); c=np.cumsum(np.insert(a,0,0.0)); r[n-1:]=(c[n:]-c[:-n])/n; return r
s200=sma(bc,200); s50=sma(bc,50); hi=np.maximum.accumulate(bc)
B={d:(bc[i]/s200[i]-1 if s200[i]==s200[i] else np.nan, bc[i]/s50[i]-1 if s50[i]==s50[i] else np.nan, bc[i]/hi[i]-1, (s200[i]/s200[i-20]-1) if i>=220 else np.nan) for i,d in enumerate(bt)}
rows=[];F=[]
for ci,c in enumerate(coins):
    d=D[c]; t=d['t']; x=d['x']
    for v,si,ei,xi,ret,why in d['trades']:
        ds=dayof(t[si]); b=B.get(ds)
        if x[si] is None or b is None or b[0]!=b[0]: continue
        rows.append((ci,v,ds,dayof(t[ei]),dayof(t[xi]),ret,['stop','trail','target','signal','time'].index(why))); F.append(x[si][:8]+[max(-1,min(1,b[0]))*2,max(-.5,min(.5,b[1]))*4,b[2]*2,(b[3] if b[3]==b[3] else 0)*10])
R=np.array(rows); F=np.array(F); ci,v,ds,de,dx,why=[R[:,k].astype(int) for k in (0,1,2,3,4,6)]; ret=R[:,5]
print('Trades',len(R),'von',time.strftime('%m.%Y',time.gmtime(ds.min()*86400)),flush=True)
bull=(F[:,8]>0).astype(int); cup=(F[:,0]>0).astype(int); b50=(F[:,9]>0).astype(int)
def d2(s): return int(time.mktime(time.strptime(s,'%Y-%m-%d'))//86400)
if __name__=='__main__':
    wk=de//7
    def tab(name,mask):
        # mean over weeks of weekly means
        out=[]
        for a,b in (('2020-01-01','2024-07-01'),('2024-07-01','2027-01-01')):
            m=mask&(ds>=d2(a))&(ds<d2(b)); 
            if m.sum()<50: out.append('   -'); continue
            w=wk[m]-wk[m].min(); n=np.bincount(w); s=np.bincount(w,ret[m]); g=s[n>0]/n[n>0]; out.append(f'{100*ret[m].mean():+5.2f} % (Wochen {100*g.mean():+5.2f} t={g.mean()/g.std()*np.sqrt(len(g)):+4.1f}, Treffer {100*(ret[m]>0).mean():2.0f} %, n={m.sum()})')
        print(f'{name:42s}',' | '.join(out))
    print('Mittlerer Gewinn je Trade nach 0,6 % Kosten:  bis 06.2024 | ab 07.2024 (zurueckgehalten)')
    tab('alle',ds>0)
    for s,n in enumerate(styles): tab(n,vst[v]==s)
    for a in (0,1):
        for b in (0,1):
            for e in (0,1): tab(f"BTC {'ueber' if a else 'unter'} 200T, {'ueber' if e else 'unter'} 50T, Coin {'ueber' if b else 'unter'} 200T",(bull==a)&(cup==b)&(b50==e))
    for s,n in enumerate(styles):
        for a in (0,1): tab(f"{n}, BTC {'ueber' if a else 'unter'} 200T",(vst[v]==s)&(bull==a))
