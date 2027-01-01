import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const js=readFileSync(new URL('../dist/index.js',import.meta.url),'utf8');
const {AutoEco}=await import('data:text/javascript,'+encodeURIComponent(js.split('const manifest =')[0]+'export {AutoEco};'));
const saved=new Map();
globalThis.localStorage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)};
const frame=(stamp,fps)=>({source:"gs-A",stamp,fps,p95:1000/fps});
function simulate(C,fps,step=500){
 const a=new C(1,48,true),events=[];
 a.observe(frame(0,48),0);
 a.retarget(1681430,60,0);
 for(let t=step;t<=15000;t+=step){
   const before=a.caps;
   const s=frame(t,typeof fps==="function"?fps(t):fps);
   a.accelerate(s,t);
   if(t%3000===0&&t>=a.freshAfter)a.observe(s,t);
   if(a.caps!==before)events.push([t,a.caps.cpu,a.caps.gpu]);
 }
 return events;
}
for(const cadence of [250,500]){
 const steps=simulate(AutoEco,48,cadence);
 assert.deepEqual(steps[0],[1000,2560,1750]);
 assert.equal(steps[2][1],3200);
 assert.equal(simulate(AutoEco,42,cadence)[0][0],500);
 assert.equal(simulate(AutoEco,58,cadence)[0][0],2500);
 assert.deepEqual(simulate(AutoEco,t=>t<=500?48:60,cadence),[[12000,2560,1500]]);
 assert.deepEqual(simulate(AutoEco,59.7,cadence),[[12000,2560,1500]]);
}
if(process.argv[2]){
 const old=readFileSync(process.argv[2],"utf8");
 const prev=await import('data:text/javascript,'+encodeURIComponent(old.split('const manifest =')[0]+'export {AutoEco};'));
 for(const fps of [42,48,54,58]) console.log(fps,simulate(prev.AutoEco,fps)[0],simulate(AutoEco,fps)[0]);
}
for(const capped of [true,false]){
 saved.clear();
 const a=new AutoEco(3,60,true);
 a.observe(frame(0,60),0);
 a.retarget(1681430,48,0);
 const fps=capped?48:60;
 a.observe(frame(3000,fps),3000);
 assert.equal(a.caps.gpu,1875);
 a.observe(frame(6000,fps),6000);
 assert.equal(a.caps.gpu,1750);
 a.observe(frame(9000,44),9000);
 assert.equal(a.caps.gpu,1875);
 assert.equal(a.returnSteps,0);
}
{
 const a=new AutoEco(3,60,true);
 saved.clear();
 saved.set("oberonwatt.stable.1681430.48","2560/1750");
 a.retarget(1681430,48,0);
 for(let t=3000;t<=18000;t+=3000)a.observe(frame(t,48),t);
 assert.deepEqual(a.caps,{cpu:2560,gpu:1750});
}
{
 const a=new AutoEco(3,60,true);
 a.retarget(1681430,48,0);
 a.observe({...frame(3000,48),p95:29},3000);
 assert.equal(a.caps.gpu,2000);
}
