import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const js=readFileSync(new URL('../dist/index.js',import.meta.url),'utf8');
const {AutoEco}=await import('data:text/javascript,'+encodeURIComponent(js.split('const manifest =')[0]+'export {AutoEco};'));
const saved=new Map();
globalThis.localStorage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)};
const run=(a,n,fps)=>{for(let i=0;i<n;i++){
 let t=a.at+3000;
 a.observe({fps,p95:1000/fps,stamp:t,source:'gs-1'},t);
}};
let a=new AutoEco(1,60,true);
run(a,5,58);assert.equal(a.caps.gpu,1750);
run(a,2,58);assert.equal(a.caps.gpu,1625);
run(a,19,58);assert.equal(a.caps.gpu,1625);
a=new AutoEco(1,60,true);
run(a,5,58);run(a,2,60);assert.equal(a.caps.gpu,1750);
a=new AutoEco(1,60,true);
run(a,7,52);assert.deepEqual(a.caps,{cpu:3200,gpu:1875});
a=new AutoEco(3,48,true);a.allowBoost=true;
run(a,3,40);assert(a.boostSince);a.activeBoost=true;run(a,2,44);
a.retarget(1681430,60,a.at);assert.equal(a.boostSince,null);assert.equal(a.hostFPS,0);assert.equal(a.stats.count,0);
a=new AutoEco(1,60,true);a.loadMemory(1);run(a,4,60);assert.equal(a.caps.gpu,1500);
run(a,1,39);assert.equal(a.caps.gpu,1625);
a=new AutoEco(1,60,true);a.loadMemory(1);run(a,10,60);assert.notEqual(a.caps.gpu,1500);
a=new AutoEco(1,60,true);a.loadMemory(2);run(a,4,60);assert.equal(a.caps.gpu,1500);
if(process.argv[2]){
 const rows=readFileSync(process.argv[2],"utf8").trim().split(/\r?\n/).slice(3).map(l=>l.split(",").map(Number));
 for(const goal of [48,60]){
  const ctrl=new AutoEco(1,goal,true);
  let changes=0,frames=0;
  for(let t=3000;t<=300000;t+=3000){
   const times=rows.filter(r=>r.at(-1)>1e6*(t-2500)&&r.at(-1)<=1e6*t).map(r=>r[1]).sort((a,b)=>a-b);
   assert(times.length);frames+=times.length;
   const before=ctrl.caps;
   const count=ctrl.stats.count;
   ctrl.observe({fps:1000*times.length/times.reduce((a,b)=>a+b),p95:times[Math.ceil(times.length*.95)-1],source:"csv",stamp:t},t);
   if(count===ctrl.stats.count){assert.equal(ctrl.note,"Messung pausiert");assert.deepEqual(ctrl.caps,{cpu:2560,gpu:1625});}
   if(ctrl.caps!==before)changes++;
   assert(ctrl.caps.cpu<=3200&&ctrl.caps.gpu<=2000&&ctrl.boostSince===null);
  }
  assert.equal(ctrl.stats.count,97);
  console.log({goal,frames,changes,rows:rows.length});
 }
}
