import fs from 'node:fs';
const S='data/';const B=JSON.parse(fs.readFileSync(S+'buecher.json')),H={...JSON.parse(fs.readFileSync(S+'hl.json')),...JSON.parse(fs.readFileSync(S+'hl2.json'))};
const CAP=+process.argv[2]||3000, HOLD=+process.argv[3]||1, N=+process.argv[4]||3; // weeks held before a new choice
const sq=Math.sqrt,Y=365,W=168,Q=2**128,DAY=864e5;
const g=w=>2-sq(1-w)-1/sq(1+w),mult=w=>2/g(w);
const Lof=(V,p,pa,pb)=>V/(2*sq(p)-sq(pa)-p/sq(pb));
const val=(L,pa,pb,p)=>p<=pa?L*(1/sq(pa)-1/sq(pb))*p:p>=pb?L*(sq(pb)-sq(pa)):L*(2*sq(p)-sq(pa)-p/sq(pb));
const X=(L,pa,pb,p)=>p<=pa?L*(1/sq(pa)-1/sq(pb)):p>=pb?0:L*(1/sq(p)-1/sq(pb));
const map={};for(const c in H)map[c]=new Map(H[c].map(k=>[k[0],k]));
const t1=Math.min(...Object.values(H).map(c=>c[c.length-1][0])),t0=t1-4870*36e5;
const px=(c,t)=>c==='USD'?1:map[c].get(t)?.[4];
const BIG=new Set(['ETH','BTC','USD','SOL','AAVE','XRP']);
const pools=[];
for(const p of B.pools){const[a,b]=p.coins;if(!a||!b||a===b||(a!=='USD'&&!H[a])||(b!=='USD'&&!H[b]))continue;
 const c=[];for(let t=t0;t<=t1;t+=36e5){let k;if(b==='USD')k=map[a].get(t);else if(a==='USD'){const q=map[b].get(t);k=q&&[t,1/q[1],1/q[3],1/q[2],1/q[4]];}else{const x=map[a].get(t),y=map[b].get(t);k=x&&y&&[t,x[1]/y[1],Math.max(x[1]/y[1],x[4]/y[4]),Math.min(x[1]/y[1],x[4]/y[4]),x[4]/y[4]];}
  if(!k)k=c.length?[t,c.at(-1)[4],c.at(-1)[4],c.at(-1)[4],c.at(-1)[4]]:null;if(k)c.push(k);}
 const day=[];// index: days ago -> yields of the day that ended then
 for(let d=0;d<202;d++){const n=p.days[d].map(BigInt),o=p.days[d+1].map(BigInt),t=Math.floor((B.now-d*DAY)/36e5)*36e5;const pa=px(a,Math.min(t,t1)),pb=px(b,Math.min(t,t1));if(!pa||!pb||n[0]<0n||o[0]<0n){day.push(null);continue;}
  const P=pa/pb*10**(p.dec[1]-p.dec[0]),unit=2*sq(P)/10**p.dec[1]*pb;const f0=Number(n[0]-o[0])/Q,f1=Number(n[1]-o[1])/Q;const fee=(f0*P+f1)/(2*sq(P))*Y;
  const rw=n[2]>=0n&&o[2]>=0n&&n[2]>=o[2]?Number(n[2]-o[2])/Q/1e18*px('AERO',Math.min(t,t1))/unit*Y:0;
  day.push({fee:fee>=0&&fee<50?fee:0,rw:rw<50?rw:0,V:Number(n[3])*unit,VS:n[4]>=0n?Number(n[4])*unit:0});}
 pools.push({...p,c,day,s:BIG.has(a)&&BIG.has(b)?0.0004:0.0015});}
const T0=pools[0].c[0][0];
const at=(p,t)=>p.day[Math.round((B.now-t)/DAY)];
const sig2=(c,a)=>{let s=0;for(let i=a-W+1;i<a;i++)s+=Math.log(c[i][4]/c[i-1][4])**2;return s/(W-1)*8760;};
const eff=(d,way,w)=>{if(!d)return 0;const own=CAP/N*mult(w);return way==='rw'?d.rw*d.VS/(d.VS+own):d.fee*d.V/(d.V+own);};
function live(p,a,hours,w,way){const c=p.c,k={s:p.s,g:0.35/(CAP/N)};let q0=c[a][1],P=q0,pa=P*(1-w),pb=P*(1+w),L=Lof(1-0.5*k.s-k.g,P,pa,pb),f=0,out=0,cnt=0;const x=0.5/P,u0=p.coins[1]==='USD'?1:px(p.coins[1],c[a][0]);
 for(let i=a;i<a+hours&&i<c.length;i++){if((i-a)%24===0)cnt=0;const apr=eff(at(p,c[i][0]+DAY/2),way,w)*mult(w);const[t,o,h,l,cl]=c[i];const q=Math.abs(o-h)<Math.abs(o-l)?[o,h,l,cl]:[o,l,h,cl];
  for(let j=1;j<4;j++){const n=Math.max(1,Math.ceil(Math.abs(Math.log(q[j]/q[j-1]))/(w/6))),dt=1/72/n;for(let s=1;s<=n;s++){P=q[j-1]*Math.pow(q[j]/q[j-1],s/n);const V=val(L,pa,pb,P);
   if(P>pa&&P<pb){f+=V*apr*dt/Y;out=0;}else{out+=dt;if(out>=1/1440&&cnt<6){const a2=P*(1-w),b2=P*(1+w),nL=Lof(V,P,a2,b2);const V2=V-Math.abs(X(L,pa,pb,P)-X(nL,a2,b2,P))*P*k.s-k.g;pa=a2;pb=b2;L=Lof(V2,P,pa,pb);cnt++;out=0;}}}}}
 const u1=p.coins[1]==='USD'?1:px(p.coins[1],c[Math.min(a+hours,c.length)-1][0]);const r=u1/u0;return{end:(val(L,pa,pb,P)+f-0.5*k.s)*r,hold:(0.5+x*P)*r};}

const WS=[0.005,0.015,0.035,0.05,0.1,0.2,0.35,0.5,0.8];const sets={'auto bis 20 % (heute)':[0.005,0.015,0.035,0.05,0.1,0.2],'auto bis 50 %':[0.005,0.015,0.035,0.05,0.1,0.2,0.35,0.5],'auto 1,5 bis 50 %':[0.015,0.035,0.05,0.1,0.2,0.35,0.5]};
const len=pools[0].c.length;const M=+process.argv[5]||0;const res={};const add=(k,a,v)=>((res[k]??={})[a]??=[]).push(v);let used=new Set();
for(let a=W;a+W*HOLD<=len;a+=W*HOLD){const t=T0+a*36e5;for(const p of pools){const past={fee:0,rw:0,V:0,VS:0};let n=0;for(let d=1;d<=7;d++){const x=at(p,t-d*DAY+DAY);if(x){for(const k in past)past[k]+=x[k];n++;}}if(n<5)continue;for(const k in past)past[k]/=n;
 if(Math.max(past.V,past.VS)<M)continue;used.add(p.pool);const s2=sig2(p.c,a);const r={};const est=[];for(const w of WS){const way=eff(past,'fee',w)>=eff(past,'rw',w)?'fee':'rw';const l=live(p,a,W*HOLD,w,way);r[w]=l.end-l.hold;const reb=s2/Math.log(1+w)**2;est.push({w,net:eff(past,way,w)*mult(w)-s2/(4*g(w))-reb*(0.5*p.s+0.35/(CAP/N))});add('fest ±'+w*100,a,r[w]);}
 for(const[k,set]of Object.entries(sets)){const b=est.filter(e=>set.includes(e.w)).sort((x,y)=>y.net-x.net)[0];add(k,a,r[b.w]);}}}
console.log(`Pools ${used.size} (aktive Liquiditaet ab ${M/1e6} Mio), je Position ${CAP/N} $, ${HOLD} W`);
for(const k in res){const w=Object.values(res[k]).map(v=>v.reduce((a,b)=>a+b,0)/v.length),m=w.reduce((a,b)=>a+b,0)/w.length,sd=sq(w.reduce((a,b)=>a+(b-m)**2,0)/(w.length-1));console.log('  '+k.padEnd(24),'gegen Halten',(52/HOLD*100*m).toFixed(0).padStart(5)+' %/Jahr','t='+(m/sd*sq(w.length)).toFixed(1),'Wochen Plus',(100*w.filter(x=>x>0).length/w.length).toFixed(0)+'%');}
