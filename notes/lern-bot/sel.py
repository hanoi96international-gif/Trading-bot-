import sys; sys.argv=[sys.argv[0]]+sys.argv[1:]
exec(open('wf.py').read().split("if __name__=='__main__':")[0])
NV=len(V); NC=len(coins); month=28
start=d2('2021-10-01'); end=int(ds.max()); 
wk=(de-ds.min())//7; NW=wk.max()+1
# index trades by coin, by signal day
order=np.argsort(dx,kind='stable'); 
C1=np.zeros(len(R),int); C2=bull; C3=bull*2+cup; C4=bull*4+b50*2+cup
def score(ctx,nc,day,prior,caution,half=None):
    m=order[:np.searchsorted(dx[order],day)]   # closed before today
    key=(v[m]*nc+ctx[m])*NW+wk[m]
    n=np.bincount(key,minlength=NV*nc*NW).reshape(NV,nc,NW); s=np.bincount(key,ret[m],minlength=NV*nc*NW).reshape(NV,nc,NW)
    has=n>0; g=np.where(has,s/np.maximum(n,1),0.0)
    if half: w=0.5**(((day-ds.min())//7-np.arange(NW))/half)*has
    else: w=has.astype(float)
    W=w.sum(2); mean=(w*g).sum(2)/np.maximum(W,1e-9); var=(w*(g-mean[:,:,None])**2).sum(2)/np.maximum(W,1e-9)
    pv=np.average(var,weights=np.maximum(W,1e-9)); P=prior
    post=(W*mean)/(W+P); pvv=(P*pv+W*var)/(W+P)
    return post-caution*np.sqrt(pvv/(W+P)), W
def ridge(day,lam=50.):
    m=order[:np.searchsorted(dx[order],day)]; 
    if len(m)>120000: m=m[-120000:]
    X=np.concatenate([F[m],np.ones((len(m),1))],1); st=vst[v[m]]; w={}
    for s in range(len(styles)):
        q=st==s
        if q.sum()<500: continue
        # weeks weigh the same
        cw=np.bincount(wk[m][q],minlength=NW); ww=1/cw[wk[m][q]]; A=X[q]; y=np.clip(ret[m][q],-.3,.5)
        G=(A*ww[:,None]).T@A; L=np.eye(A.shape[1])*lam*ww.mean()*50; L[-1,-1]=0; w[s]=np.linalg.solve(G+L,(A*ww[:,None]).T@y)
    return w
byday={}
o2=np.argsort(ds,kind='stable')
def run(ctx,nc,prior=10,caution=1.,filt=False,gate=None,top=1,half=None,verbose=True,name=''):
    free=np.zeros(NC,int); eq=np.ones(NC); log=[]
    for day in range(start,end,month):
        sc,W=score(ctx,nc,day,prior,caution,half); ok=(sc>0)&(W>=8)
        w=ridge(day) if filt else None
        i0,i1=np.searchsorted(ds[o2],[day,day+month]); T=o2[i0:i1]
        T=T[ok[v[T],ctx[T]]]
        if gate is not None: T=T[gate[T]]
        if not len(T): continue
        # per coin and day the best scored signal
        T=T[np.lexsort((-sc[v[T],ctx[T]],ci[T],ds[T]))]
        for t in T:
            c=ci[t]
            if ds[t]<free[c]: continue
            if filt and vst[v[t]] in w and (w[vst[v[t]]]@np.append(F[t],1))<0: continue
            free[c]=dx[t]; log.append((ds[t],dx[t],c,ret[t],why[t],v[t]))
    L=np.array(log) if log else np.zeros((0,6)); out=[]
    for a,b in ((start,d2('2024-07-01')),(d2('2024-07-01'),end+1)):
        q=(L[:,0]>=a)&(L[:,0]<b); e=np.array([np.prod(1+L[q&(L[:,2]==c)][:,3]) for c in range(NC)])-1
        r=L[q][:,3]; ww=(L[q][:,0]//7).astype(int); 
        if len(r)>5:
            u=np.unique(ww); g=np.array([r[ww==x].mean() for x in u]); tt=g.mean()/g.std()*np.sqrt(len(g))
            out.append(f'je Coin {100*e.mean():+6.1f} % (Median {100*np.median(e):+6.1f}, Plus {(e>0).sum():2d}/{NC}), Trades {len(r):4d}, je Trade {100*r.mean():+5.2f} %, t={tt:+4.1f}')
        else: out.append('keine Trades'.ljust(80))
    print(name.ljust(40),' | '.join(out),flush=True); return L
if __name__=='__main__':
    which=sys.argv[1]
    print('                                          10/2021 bis 06/2024 | ab 07/2024 (zurueckgehalten)')
    if which=='0':
        for c0,c1 in ((start,d2('2024-07-01')),(d2('2024-07-01'),end)):
            h=[]
            for c in coins:
                t=[dayof(x) for x in D[c]['t']]; p=[x for x,k in zip(D[c]['c'],t) if c0<=k<c1]
                if len(p)>30: h.append(p[-1]/p[0]-1)
            print('Halten je Coin im Mittel %+.0f %%, Median %+.0f %%'%(100*np.mean(h),100*np.median(h)))
        run(C1,1,name='gemeinsam, ohne Zyklus'); run(C1,1,caution=2,name='gemeinsam, vorsichtiger')
    if which=='1': run(C2,2,name='gemeinsam + BTC-Zyklus'); run(C3,4,name='gemeinsam + BTC- und Coin-Trend'); run(C4,8,name='gemeinsam + 8 Lagen')
    if which=='2': run(C1,1,filt=True,name='gemeinsam + Fehlerfilter'); run(C2,2,filt=True,name='BTC-Zyklus + Fehlerfilter')
    if which=='3': run(C1,1,gate=bull==1,name='nur wenn BTC ueber 200T'); run(C2,2,half=52,name='BTC-Zyklus, vergisst (1 Jahr)'); run(C1,1,half=26,name='gemeinsam, vergisst (halbes Jahr)')
