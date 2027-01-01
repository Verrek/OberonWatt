import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const js=readFileSync(new URL('../dist/index.js',import.meta.url),'utf8');
const {AutoEco}=await import('data:text/javascript,'+encodeURIComponent(js.split('const manifest =')[0]+'export {AutoEco};'));
globalThis.localStorage={getItem:()=>null,setItem:()=>{}};
const sample=(stamp,fps,p95=1000/fps)=>({source:"gs-test",stamp,fps,p95});
const run=(a,rows)=>{
 const result=[];
 for(const [ms,fps,p95] of rows){
   const old=a.caps;
   a.observe(sample(ms,fps,p95),ms);
   if(old!==a.caps)result.push([ms,a.caps.cpu,a.caps.gpu]);
 }
 return result;
};
// Recorded long windows after a target change. This is open loop replay.
for(const [app,rows] of [
 [996580,[[4547,59.99,18.71],[7549,59.94,18.4],[10548,59.97,19.41],[13547,59.99,19.77],[16547,59.99,19.93],[19547,59.99,19.97],[22547,59.98,19.6],[25548,60,19.84]]],
 [1681430,[[4098,62.76,19.89],[7098,62.65,16.31],[10098,56.68,18.52],[13097,53.54,19.06],[16098,51.03,21.05],[19098,47.71,21.88]]]
]){
 const a=new AutoEco(3,60,true);
 a.retarget(app,48,0);
 if(app===1681430)a.memory="2560/1625";
 const events=run(a,rows);
 console.log(app,events);
 if(app===996580){
   assert.deepEqual(events[5],[19547,3200,1250]);
   assert.deepEqual(events[6],[25548,2560,1250]);
   assert(a.accelerate(sample(26548,34),26548));
   assert.deepEqual(a.caps,{cpu:3200,gpu:1250});
   assert.equal(a.returnSteps,0);
 }else assert.deepEqual(events.at(-1),[13097,2560,1625]);
}
for(const [fps,p95] of [[48,20.84],[60,21.3]]){
 const a=new AutoEco(3,60,true);
 a.retarget(1,48,0);
 assert.equal(run(a,Array.from({length:7},(_,i)=>[3000*(i+1),fps,p95])).length,4);
}
const b=new AutoEco(1,48,true);
b.observe(sample(0,49),0);
b.retarget(1,90,0);
for(let t=500;t<=2000;t+=500)assert(b.accelerate(sample(t,58),t));
assert.deepEqual(b.caps,{cpu:3200,gpu:2000});
assert.equal(b.boostSince,null);
