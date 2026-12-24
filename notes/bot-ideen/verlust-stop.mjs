// LP with rebalances, 30 days from many starts: without a stop, with a loss stop (stay out), with coming back after 3 days.
import fs from 'node:fs';
const data=JSON.parse(fs.readFileSync(process.argv[2])); const coins=process.argv[3].split(',');
const sq=Math.sqrt, YEAR=365*864e5, H=3600e3;
const Lof=(V,p,pa,pb)=>V/(2*sq(p)-sq(pa)-p/sq(pb));
const val=(L,pa,pb,p)=>p<=pa?L*(1/sq(pa)-1/sq(pb))*p:p>=pb?L*(sq(pb)-sq(pa)):L*(2*sq(p)-sq(pa)-p/sq(pb));
const xOf=(L,pa,pb,p)=>p<=pa?L*(1/sq(pa)-1/sq(pb)):p>=pb?0:L*(1/sq(p)-1/sq(pb));
const COST=0.001,GAS=0.0003;
function path(c,a,b,w){const pts=[];for(let i=a;i<b;i++){const[t,o,h,l,cl]=c[i];const seq=Math.abs(o-h)<Math.abs(o-l)?[o,h,l,cl]:[o,l,h,cl];for(let j=1;j<4;j++){const n=Math.max(1,Math.ceil(Math.abs(Math.log(seq[j]/seq[j-1]))/(w/6)));for(let s=1;s<=n;s++)pts.push(seq[j-1]*Math.pow(seq[j]/seq[j-1],s/n),H/3/n);}}return pts;}
function run(pts,p0,w,apr,stop,back){ // returns final value from 1
  let cash=0,p=p0,pa=p*(1-w),pb=p*(1+w),L=Lof(1,p,pa,pb),fees=0,inn=true,ref=1,out=0,day=0,cnt=0,t=0,wait=0,reb=0,stops=0;
  for(let i=0;i<pts.length;i+=2){p=pts[i];const dt=pts[i+1];t+=dt;const d=Math.floor(t/864e5);if(d!==day){day=d;cnt=0;}
    if(!inn){wait+=dt;if(back&&wait>=back){inn=true;const V=cash*(1-COST/2);cash=0;fees=0;ref=V;pa=p*(1-w);pb=p*(1+w);L=Lof(V,p,pa,pb);out=0;}continue;}
    let V=val(L,pa,pb,p);
    if(p>pa&&p<pb){fees+=V*apr*dt/YEAR;out=0;}else{out+=dt;if(out>=60e3&&cnt<6){const npa=p*(1-w),npb=p*(1+w);const nL=Lof(V,p,npa,npb);const c=Math.abs(xOf(L,pa,pb,p)-xOf(nL,npa,npb,p))*p*COST+GAS;V-=c;pa=npa;pb=npb;L=Lof(V,p,pa,pb);out=0;cnt++;reb++;}}
    if(stop&&(V+fees)/ref-1<=-stop){inn=false;cash=(V+fees)*(1-COST/2)-GAS;wait=0;stops++;}
  }
  return [inn?val(L,pa,pb,p)+fees:cash,stops,reb];
}
function breakEven(c,w){ // APR that equals holding 50/50, constant notional, over all data
  const pts=path(c,0,c.length,w);let p=c[0][1],pa=p*(1-w),pb=p*(1+w),L=Lof(1,p,pa,pb),x=xOf(L,pa,pb,p),y=1-x*p,loss=0,F=0,cnt=0,t=0,day=0,out=0;
  for(let i=0;i<pts.length;i+=2){p=pts[i];const dt=pts[i+1];t+=dt;const d=Math.floor(t/864e5);if(d!==day){day=d;cnt=0;}
    if(p>pa&&p<pb){F+=dt;out=0;}else{out+=dt;if(out>=60e3&&cnt<6){loss+=x*p+y-val(L,pa,pb,p)+0.5*COST+GAS;pa=p*(1-w);pb=p*(1+w);L=Lof(1,p,pa,pb);x=xOf(L,pa,pb,p);y=1-x*p;cnt++;out=0;}}}
  return loss/(F/YEAR);
}
const res=[];
for(const coin of coins){const c=data[coin];for(const w of [0.015,0.035,0.1]){const be=breakEven(c,w);
  for(let a=0;a+720<=c.length;a+=60){const pts=path(c,a,a+720,w),p0=c[a][1];const hold=0.5+0.5*c[a+719][4]/p0;const row={coin,w,be,hold,price:c[a+719][4]/p0-1};
    for(const [n,m] of [['1x',1],['2x',2]]){const apr=be*m;row[n]={none:run(pts,p0,w,apr,0)[0]};for(const s of [0.05,0.1,0.15]){const r=run(pts,p0,w,apr,s);row[n]['s'+s*100]=r[0];row[n]['hit'+s*100]=r[1];row[n]['b'+s*100]=run(pts,p0,w,apr,s,3*864e5)[0];}}
    res.push(row);}}}
fs.writeFileSync(process.argv[4],JSON.stringify(res));
