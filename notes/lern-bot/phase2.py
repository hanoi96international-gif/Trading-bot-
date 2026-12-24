import warnings; warnings.filterwarnings('ignore')
exec(open('phase.py').read().split("if __name__=='__main__':")[0])
volc=np.minimum(1,.6/np.where(vol>0,vol,np.nan)); BASE=E/3*EB/3*volc
STEP=28
wkk=np.arange(N)//7
def learned(kind):
    """What being invested in each phase brought in the past, over all coins, known at that day only."""
    G=np.full_like(C,np.nan); s0=d2('2014-06-01')-d0
    Ei=np.where(np.isnan(E),0,E).astype(int); Bi=np.where(np.isnan(EB),0,EB).astype(int); vb=np.where(np.isnan(vol),1,np.digitize(np.where(np.isnan(vol),1,vol),[.6,1.])); 
    st={'EB':Ei*4+Bi,'EBV':(Ei*4+Bi)*3+vb}[kind]; ns=st.max()+1
    ok=~np.isnan(fw)&~np.isnan(E)&~np.isnan(EB); y=np.clip(np.where(ok,fw,0),-.5,1.)
    for a in range(s0,N,STEP):
        m=ok.copy(); m[:,max(0,a-H):]=False
        key=(st*(N//7+2)+wkk[None,:])[m]; n=np.bincount(key,minlength=ns*(N//7+2)).reshape(ns,-1); q=np.bincount(key,y[m],minlength=ns*(N//7+2)).reshape(ns,-1)
        has=n>0; g=np.where(has,q/np.maximum(n,1),0); W=has.sum(1); mean=g.sum(1)/np.maximum(W,1); post=W*mean/(W+26)
        G[:,a:a+STEP]=post[st[:,a:a+STEP]]
    return G
def mistakes(W,back=2):
    """After losing round trips in a row the coin gets half, a quarter … until one wins."""
    out=W.copy()
    for i in range(len(coins)):
        run=0;entry=None;eq=1.
        for d in range(N-1):
            t=W[i,d]; 
            if np.isnan(t): continue
            if entry is None and t>0: entry=1.;
            if entry is not None:
                x=r[i,d+1]; entry*=1+(t if t>0 else 0)*(0 if np.isnan(x) else x)
                if t==0: run=run+1 if entry<1 else 0; entry=None
            out[i,d]=t*.5**min(run,back)
    return out
k=sys.argv[1]
if k=='0': show('Zyklus-Kern (Coin x BTC x Schwankung)',BASE); show('Kern + Fehlerbremse (halbiert)',mistakes(BASE))
if k=='1': g=learned('EB'); show('nur gelernte Phase (>0)',np.where(g>0,1.,0.)*volc); show('Kern x gelernte Phase > 0',BASE*(g>0)); show('Kern x gelernt (Staerke)',BASE*np.clip(g/.03,0,1.5))
if k=='2': g=learned('EBV'); show('nur gelernte Phase+Schwankung',np.where(g>0,1.,0.)*volc); show('Kern x Phase+Schwankung > 0',BASE*(g>0)); show('Trend x gelernt > 0',E/3*volc*(g>0))
if k=='3':
    show('Schnitte 20/50/100',np.array([ens(C[i],(20,50,100)) for i in range(len(coins))])/3*EB/3*volc); show('Schnitte 50/100/200',np.array([ens(C[i],(50,100,200)) for i in range(len(coins))])/3*EB/3*volc)
