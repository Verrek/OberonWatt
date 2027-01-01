import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const js=readFileSync(new URL('../dist/index.js',import.meta.url),'utf8');
const {AutoEco}=await import('data:text/javascript,'+encodeURIComponent(js.split('const manifest =')[0]+'export {AutoEco};'));
const saved=new Map();
globalThis.localStorage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)};
function session(app=123,goal=48){
 const a=new AutoEco(1,goal,true);
 a.loadMemory(app);return a;
}
let now=0;
function point(a,gpu,w,fps=48,p95=20,offset=0){
 now+=3000;
 a.caps={cpu:2560,gpu};
 a.last={stamp:now,source:"gs-A",fps,p95};
 a.confirmedPower(a.last,{at:now-offset,cpu:4,gpu:w-4},now);
}
function series(...args){for(let i=0;i<6;i++)point(...args)}
const a=session();
series(a,1875,75);
assert(!a.efficiency.best);
series(a,1750,73);
assert(!a.efficiency.best);
series(a,1625,45,48,25);
series(a,1625,45,40);
series(a,1625,45,60);
series(a,1625,4);
series(a,1625,45,48,20,3300);
assert(!a.efficiency.best);
for(const prop of ["activeBoost","trial","shortCount"]){
 a[prop]=true;series(a,1500,45);a[prop]=false;
 assert(!a.efficiency.best);
}
for(let i=0;i<5;i++)point(a,1500,45);
point(a,1500,45,48,20,3000);
assert(!a.efficiency.best);
point(a,1500,45,48,20,3000);
assert.equal(a.efficiency.best.pair,"2560/1500");
assert.equal(session().efficiency.best.w,45);
assert(!session(123,60).efficiency.best);
assert(!session(124).efficiency.best);
const clock=Date.now;
Date.now=()=>clock()+86400001;
assert(!session().efficiency.best);
Date.now=clock;
a.fastSource="gs-A";
assert(a.accelerate({source:"gs-A",stamp:now+500,fps:30,p95:35},now+500));
assert(!session().efficiency.best);
saved.clear();
const b=session();
series(b,1875,75);
for(const w of [45,45,45,60,60,60])point(b,1500,w);
assert(!b.efficiency.best);
series(b,1500,45);
assert.equal(b.efficiency.best.w,45);
saved.set("oberonwatt.eff.123.48",'[{"pair":"3500/2230","w":1,"fps":48,"p95":20,"time":'+clock()+'}]');
assert(!session().efficiency.best);
saved.clear();
const c=session();
series(c,1875,75);
series(c,1500,45);
c.efficiency.compareTo("2560/1750");
assert(!c.efficiency.best);
c.efficiency.compareTo("2560/1875");
assert.equal(c.efficiency.best.w,45);
c.efficiency.forget();
assert(!session().efficiency.profiles);
