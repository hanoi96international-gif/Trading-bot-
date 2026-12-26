import json,datetime as D,statistics as st,math
from steuer_px import px
j={D.datetime.fromtimestamp(t/1000,D.timezone.utc).date():p for t,p in json.load(open('data/jlp.json'))['prices']}
H=json.load(open('data/hl1d.json')); f=lambda c:{D.datetime.fromtimestamp(x[0]/1000,D.timezone.utc).date()+D.timedelta(days=1):x[4] for x in H[c]}
B=[f(c) for c in ('BTC','ETH','SOL')]
days=[d for d in sorted(j) if all(d in b for b in B)]
R=[[j[b]/j[a]-1]+[x[b]/x[a]-1 for x in B] for a,b in zip(days,days[1:])]
# kleinste Quadrate mit drei Coins
import itertools
def solve(A,y):
    n=len(A)
    M=[r[:]+[v] for r,v in zip(A,y)]
    for i in range(n):
        p=max(range(i,n),key=lambda k:abs(M[k][i]));M[i],M[p]=M[p],M[i]
        for k in range(n):
            if k!=i:
                q=M[k][i]/M[i][i];M[k]=[a-q*b for a,b in zip(M[k],M[i])]
    return [M[i][n]/M[i][i] for i in range(n)]
X=[[1]+r[1:] for r in R];y=[r[0] for r in R]
beta=solve([[sum(a[i]*a[k] for a in X) for k in range(4)] for i in range(4)],[sum(a[i]*b for a,b in zip(X,y)) for i in range(4)])
res=[b-sum(p*q for p,q in zip(a,beta)) for a,b in zip(X,y)]; se=st.pstdev(res)/math.sqrt(len(res))
print(days[0],days[-1],'JLP %.1f %%, BTC %.0f %%, ETH %.0f %%, SOL %.0f %%'%tuple([100*(j[days[-1]]/j[days[0]]-1)]+[100*(b[days[-1]]/b[days[0]]-1) for b in B]))
print('Anteile (Regression) BTC %.2f ETH %.2f SOL %.2f, Rest Dollar; Mehrertrag im Jahr %.1f %% ± %.1f'%(beta[1],beta[2],beta[3],beta[0]*36500,se*36500))
pk=dd=0
for d in days: pk=max(pk,j[d]);dd=min(dd,j[d]/pk-1)
print('größter Rückgang %.0f %%'%(100*dd))
L=json.load(open('data/llama.json'))['data']
for p in L:
    if 'JLP' in p['symbol'].upper() or p['project'] in('gmx-v2-perps',) and p['tvlUsd']>2e7: print(p['chain'],p['project'],p['symbol'],round(p['tvlUsd']/1e6),'Mio',p['apy'],p['apyMean30d'])
