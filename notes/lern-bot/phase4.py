import warnings; warnings.filterwarnings('ignore')
src=open('phase3.py').read(); exec(src.split("if __name__=='__main__':")[0])
k=sys.argv[1]; BA=dict(ci=2,co=1,mi=2,mo=0)
def feats():
    s200=np.array([sma(C[i],200) for i in range(len(coins))]); s50=np.array([sma(C[i],50) for i in range(len(coins))])
    roc=np.full_like(C,np.nan); roc[:,20:]=C[:,20:]/C[:,:-20]-1; roc5=np.full_like(C,np.nan); roc5[:,5:]=C[:,5:]/C[:,:-5]-1
    bt=lambda M: np.tile(M[B],(len(coins),1))
    X=[np.clip(C/s200-1,-1,2),np.clip(C/s50-1,-.6,1),np.clip(roc,-.6,1.5),np.clip(roc5,-.4,.8),np.clip(vol,0,3),dd,bt(np.clip(C/s200-1,-1,1)),bt(np.clip(roc,-.5,.8)),bt(vol),bt(dd),BR]
    X=np.array(X); return np.nan_to_num(X)
def veto(lam):
    """A trade like those that lost before is skipped: ridge on all earlier trades of all coins, learnt anew every 28 days."""
    X=feats(); allt=[]
    # every possible entry of the rule (also those the filter would have skipped), with its later result
    for i in range(len(coins)):
        pos=None
        for d in range(N-1):
            if np.isnan(C[i,d]) or np.isnan(C[i,d+1]) or np.isnan(E[i,d]) or np.isnan(EB[i,d]): continue
            if pos is not None and (E[i,d]<=1 or EB[i,d]<=0): allt.append((pos,d,i,C[i,d]/C[i,pos]*.994-1)); pos=None
            elif pos is None and E[i,d]>=2 and EB[i,d]>=2: pos=d
    allt.sort(key=lambda t:t[1]); T=np.array([(a,b,i) for a,b,i,_ in allt]); y=np.clip([t[3] for t in allt],-.4,1.)
    XX=np.array([X[:,i,a] for a,_,i,_ in allt]); g=np.full_like(C,1.0)
    for a in range(d2('2015-06-01')-d0,N,28):
        m=T[:,1]<a
        if m.sum()<80: continue
        w0=T[m][:,0]//7; cw=1/np.unique(w0,return_inverse=True,return_counts=True)[2][np.unique(w0,return_inverse=True)[1]]
        A=XX[m]; mu,sd=A.mean(0),A.std(0)+1e-9; Z=np.c_[(A-mu)/sd,np.ones(len(A))]; Gm=(Z*cw[:,None]).T@Z; L=np.eye(Z.shape[1])*lam*cw.sum()/100; L[-1,-1]=0
        w=np.linalg.solve(Gm+L,(Z*cw[:,None]).T@y[m]); q=(X[:,:,a:a+28]-mu[:,None,None])/sd[:,None,None]
        g[:,a:a+28]=np.tensordot(w[:-1],q,1)+w[-1]
        last=w
    print('   gelernte Gewichte:',dict(zip(['Coin/200','Coin/50','20T','5T','Schwankung','unter Hoch','BTC/200','BTC 20T','BTC Schw.','BTC unter Hoch','Breite'],np.round(last,3))))
    return g
if k=='0': line('Stopp 15 %',stop=.15,**BA); line('Stopp 25 %',stop=.25,**BA)
if k=='1': line('nachlaufend 25 %',trail=.25,**BA); line('nachlaufend 35 %',trail=.35,**BA)
if k=='2': line('Fehlerfilter (30)',g=veto(30),**BA)
if k=='3': line('Fehlerfilter (100)',g=veto(100),**BA)
