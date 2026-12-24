import warnings; warnings.filterwarnings('ignore')
src=open('phase2.py').read(); exec(src.split("k=sys.argv[1]\n")[0])
LOW=C.copy(); OPN=np.full_like(C,np.nan)
for i,c in enumerate(coins):
    for q in D.get(c,[]):
        d=int(q[0]//DAY)-d0; LOW[i,d]=q[3]; OPN[i,d]=q[1]
G=learned('EBV')
def trades(ci,co,mi,mo,stop=None,trail=None,cost=.003,g=G,useg=True,lev=volc,a=None,b=None,cool=0):
    """One position at a time: in after a close that fits, at the next open; out after a close that does not, or at the stop."""
    out=[]
    for i in range(len(coins)):
        pos=None;eq=1.;pk=1.;mdd=0;cv=[];tr=[];wait=0
        for d in range(a,b-1):
            if np.isnan(C[i,d]) or np.isnan(C[i,d+1]) or np.isnan(E[i,d]) or np.isnan(EB[i,d]): continue
            o=OPN[i,d+1] if not np.isnan(OPN[i,d+1]) else C[i,d]; mark0=eq*(1+pos[1]*(C[i,d]/pos[0]-1)) if pos else eq
            if pos and (E[i,d]<=co or EB[i,d]<=mo): 
                x=o*(1-cost)/pos[0]-1; eq*=1+pos[1]*x; tr.append((x,d-pos[3],'trend')); pos=None
            elif not pos and d>=wait and E[i,d]>=ci and EB[i,d]>=mi and (not useg or g[i,d]>0):
                pos=[o*(1+cost),lev[i,d] if lev is not None else 1.,o,d]
            if pos:
                pos[2]=max(pos[2],C[i,d+1]); s=0
                if stop: s=pos[0]*(1-stop)
                if trail: s=max(s,pos[2]*(1-trail))
                if s and LOW[i,d+1]<=s and pos[3]<d+1: 
                    f=min(s,o if o<s else s)*(1-cost); x=f/pos[0]-1; eq*=1+pos[1]*x; tr.append((x,d+1-pos[3],'stop')); pos=None; wait=d+1+cool
            m1=eq*(1+pos[1]*(C[i,d+1]/pos[0]-1)) if pos else eq
            cv.append(m1/mark0-1); pk=max(pk,m1); mdd=min(mdd,m1/pk-1)
        if len(cv)>200:
            fin=np.prod(1+np.array(cv)); y=len(cv)/365; out.append((coins[i],fin**(1/y)-1,mdd,np.mean(cv)/(np.std(cv)+1e-12)*np.sqrt(365),tr,y))
    return out
def line(name,**kw):
    s=name.ljust(46)
    for a,b,_ in PER:
        R=trades(a=max(0,a-d0),b=min(b-d0,N),**kw)
        for sel in (None,MAJ):
            q=[x for x in R if sel is None or x[0] in sel]; T=[t for x in q for t in x[4]]
            s+=f' {100*np.mean([x[1] for x in q]):+4.0f}/{100*np.median([x[1] for x in q]):+3.0f}% dd{100*np.mean([x[2] for x in q]):3.0f} S{np.mean([x[3] for x in q]):+.2f} +{sum(x[1]>0 for x in q)}/{len(q)} {len(T)/sum(x[5] for x in q):.1f}T/J |'
    print(s,flush=True)
if __name__=='__main__':
    k=sys.argv[1]
    if k=='0': line('rein 2/2, raus 0/0',ci=2,co=0,mi=2,mo=0); line('rein 2/2, raus 1/0',ci=2,co=1,mi=2,mo=0)
    if k=='1': line('rein 2/2, raus 1/1',ci=2,co=1,mi=2,mo=1); line('rein 3/2, raus 1/1',ci=3,co=1,mi=2,mo=1)
    if k=='2': line('rein 3/2, raus 1/0',ci=3,co=1,mi=2,mo=0); line('rein 2/1, raus 1/0',ci=2,co=1,mi=1,mo=0)
    if k=='3': line('rein 2/2, raus 1/0, ohne Erfahrung',ci=2,co=1,mi=2,mo=0,useg=False); line('rein 1/1, raus 0/0',ci=1,co=0,mi=1,mo=0)
