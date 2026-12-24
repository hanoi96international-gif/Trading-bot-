import json,statistics as st
R=sum((json.load(open(f'r{i}.json')) for i in (1,2,3,4)),[])
q=lambda v,p: sorted(v)[int(p*(len(v)-1))]
f=lambda x:f'{(x-1)*100:+6.1f}'
print(len(R)); 
for w in (0.015,0.035,0.1):
    r=[x for x in R if x['w']==w]
    print('Breite',w,'BE Median %.0f %%'%(100*st.median({x['coin']:x['be'] for x in r}.values())))
    for sub,name in ((r,'alle'),([x for x in r if x['price']<-0.1],'Kurs <-10%'),([x for x in r if abs(x['price'])<=0.1],'seitwaerts'),([x for x in r if x['price']>0.1],'Kurs >+10%')):
        for m in ('1x','2x'):
            line=f'  {name:12s} n={len(sub):4d} {m} halten {f(st.mean(x["hold"] for x in sub))} '
            for k in ('none','s5','s10','s15','b5','b10','b15'):
                v=[x[m][k] for x in sub]; line+=f'| {k} {f(st.mean(v))} p5 {f(q(v,.05))} '
            line+=f'| ausgeloest 5/10/15: '+'/'.join(f"{100*st.mean(1 if x[m]['hit%d'%s] else 0 for x in sub):.0f}%" for s in (5,10,15))
            print(line)
