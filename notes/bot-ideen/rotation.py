# Rotation: jede Woche der stärkste von BTC, ETH, Gold (90/180-Tage-Schwung, nur wenn er steigt), sonst Dollar mit 4 %. Tageskurse, Handel am nächsten Tag, 0,3 % je Tausch.
import datetime as D,statistics as st,math
from steuer_px import px
P={c:px(c) for c in ['btc','eth','paxg']}
days=[d for d in sorted(P['paxg']) if all(d in P[c] for c in P)]
def run(coins,look,every=7,top=1,cost=0.003,start=0,trend=True,shift=0):
    v=1.;pos={};vals=[];n=0
    for i,d in enumerate(days):
        if i>0:
            y=days[i-1]; gap=(d-y).days
            g=sum(w*(P[c][d]/P[c][y]-1) for c,w in pos.items())+(1-sum(pos.values()))*0.04*gap/365
            v*=1+g
        if i>=200 and (i-shift)%every==0:
            j=i-1 # Signal vom Vortag
            m={c:st.mean(P[c][days[j]]/P[c][days[j-l]]-1 for l in look) for c in coins}
            best=[c for c in sorted(m,key=m.get,reverse=True)[:top] if m[c]>0 or not trend]
            new={c:1/top for c in best}
            turn=sum(abs(new.get(c,0)-pos.get(c,0)) for c in coins)
            if turn>0.01: v*=1-turn*cost; n+=1
            pos=new
        if i>=200: vals.append((d,v))
    return vals,n
def hold(w):
    v0=[];q={c:w[c]/P[c][days[200]] for c in w}
    return [(d,sum(q[c]*P[c][d] for c in w)+(1-sum(w.values()))) for d in days[200:]],0
def show(name,r):
    vals,n=r; yrs=(vals[-1][0]-vals[0][0]).days/365; tot=vals[-1][1]/vals[0][1]
    pk=0;dd=0
    for _,v in vals: pk=max(pk,v);dd=min(dd,v/pk-1)
    rets=[b[1]/a[1]-1 for a,b in zip(vals,vals[1:])]; sh=st.mean(rets)/st.pstdev(rets)*math.sqrt(365)
    y={}
    for d,v in vals: y.setdefault(d.year,[v,v])[1]=v
    print(f"{name:42s} {100*(tot**(1/yrs)-1):6.1f} %/J  Rückgang {100*dd:5.0f} %  Sharpe {sh:4.2f}  Tausche/J {n/yrs:4.1f}  "+' '.join(f"{k%100}:{100*(b/a-1):.0f}" for k,(a,b) in y.items()))
print(days[200],days[-1])
for coins in (['btc','paxg'],['btc','eth','paxg']):
    for look in ([30],[90],[180],[30,90,180]): show('+'.join(coins)+' '+str(look),run(coins,look))
show('btc+eth+paxg [30,90,180] 2 von 3',run(['btc','eth','paxg'],[30,90,180],top=2))
show('monatlich btc+eth+paxg [30,90,180]',run(['btc','eth','paxg'],[30,90,180],every=30))
s=[run(['btc','eth','paxg'],[30,90,180],shift=k)[0] for k in range(7)]; e=[(x[-1][1]/x[0][1])**(1/((x[-1][0]-x[0][0]).days/365))-1 for x in s]; print('Wochentag verschoben:',[round(100*x,1) for x in e])
show('nur BTC halten',hold({'btc':1.})); show('nur Gold halten',hold({'paxg':1.})); show('50/50 BTC und Gold',hold({'btc':.5,'paxg':.5})); show('je ein Drittel',hold({'btc':1/3,'eth':1/3,'paxg':1/3}))
print('— nur ab 2022')
def cut(r): return [(d,v) for d,v in r[0] if d>=D.date(2022,1,1)],r[1]
show('btc+paxg [30,90,180]',cut(run(['btc','paxg'],[30,90,180]))); show('btc+eth+paxg [30,90,180]',cut(run(['btc','eth','paxg'],[30,90,180]))); show('btc+paxg [30]',cut(run(['btc','paxg'],[30]))); show('nur BTC',cut(hold({'btc':1.}))); show('nur Gold',cut(hold({'paxg':1.}))); show('50/50 BTC und Gold',cut(hold({'btc':.5,'paxg':.5})))
