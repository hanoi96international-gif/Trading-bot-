# Aktien-Perps am Wochenende: Kehrt sich zurück, was sie zwischen Freitagsschluss und Sonntagabend gelaufen sind, wenn die Börse öffnet?
import json,datetime as D,statistics as st,math
X=json.load(open('data/xyz.json')); skip={'xyz:JPY','xyz:EUR','xyz:GOLD','xyz:SILVER','xyz:CL','xyz:COPPER','xyz:NATGAS','xyz:PLATINUM','xyz:PALLADIUM','xyz:URNM','xyz:KR200','xyz:JP225','xyz:SMSN','xyz:HYUNDAI','xyz:SOFTBANK','xyz:KIOXIA','xyz:SKHX'}
U=D.timezone.utc
rows=[]
for n,k in X.items():
    if n in skip: continue
    c={x[0]//3600000:x for x in k}
    fri=D.datetime(2026,6,5,tzinfo=U)
    while fri<D.datetime(2026,12,21,tzinfo=U):
        close=20 if fri<D.datetime(2026,10,30,tzinfo=U) else 21
        t=int(fri.timestamp())//3600
        a=c.get(t+close-1); b=c.get(t+48+22); m=c.get(t+72+close-6+1); m0=c.get(t+72+1)
        if a and b and m and m0 and a[5]>0 and b[5]>0:
            vol=sum(c[h][4]*c[h][5] for h in range(t+48,t+71) if h in c)
            rows.append((fri.date(),n,b[4]/a[4]-1,m[4]/b[4]-1,m0[4]/b[4]-1,vol))
        fri+=D.timedelta(days=7)
print(len(rows),'Fälle,',len({r[0] for r in rows}),'Wochenenden')
def slope(rows,i):
    x=[r[2] for r in rows];y=[r[i] for r in rows];mx,my=st.mean(x),st.mean(y)
    return sum((a-mx)*(b-my) for a,b in zip(x,y))/sum((a-mx)**2 for a in x)
print('Steigung bis Montag 1 h nach Eröffnung %.2f, bis Montag 02 UTC %.2f'%(slope(rows,3),slope(rows,4)))
wk=sorted({r[0] for r in rows}); jk=[slope([r for r in rows if r[0]!=w],3) for w in wk]; n=len(wk); m=st.mean(jk); se=math.sqrt((n-1)/n*sum((j-m)**2 for j in jk)); print('Fehler (Jackknife über Wochenenden) %.2f'%se)
for x in (0.01,0.02,0.03,0.05):
    dn=[r for r in rows if r[2]<=-x]; g={}
    for r in dn: g.setdefault(r[0],[]).append(r[3])
    if g:
        w=[st.mean(v) for v in g.values()]
        print(f"gefallen um {100*x:.0f} %: {len(dn)} Fälle an {len(w)} Wochenenden, danach im Mittel {100*st.mean([r[3] for r in dn]):+.2f} %, je Wochenende {100*st.mean(w):+.2f} % (t {st.mean(w)/(st.stdev(w)/math.sqrt(len(w))) if len(w)>2 else 0:.1f}), im Plus {100*sum(r[3]>0 for r in dn)/len(dn):.0f} %, Umsatz am Sonntag im Median {st.median([r[5] for r in dn])/1e6:.1f} Mio $")
