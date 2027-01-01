import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const js=readFileSync(new URL('../dist/index.js',import.meta.url),'utf8');
const {AutoEco}=await import('data:text/javascript,'+encodeURIComponent(js.split('const manifest =')[0]+'export {AutoEco};'));
const app=996580,key="oberonwatt.failed.996580.60";
const saved=new Map();
globalThis.localStorage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)};
function start(failed=false){
 saved.clear();
 if(failed)saved.set(key,JSON.stringify(["gpu/3200/1500",Date.now()]));
 const a=new AutoEco(3,60,true);
 a.caps={cpu:3200,gpu:1625};a.loadMemory(app);
 return a;
}
const sample=(stamp,fps=60,p95=16.67)=>({stamp,fps,p95,source:"gs-Spyro",gpuLoad:99});
// Spyro CSV. Stop at first divergent request, since subsequent FPS would change.
const rows=[[227996,69.11,15.17],[230122,72.21,14.27],[230997,71.62,14.28],
 [234000,70.13,14.97],[236996,68.11,15.19],[239996,64.82,15.96],[242996,67.98,15]];
for(const failed of [false,true]){
 const a=start(failed);
 for(const [ms,fps,p95] of rows){
   a.observe(sample(ms,fps,p95),ms);
   if(ms===236996&&failed)assert.match(a.note,/GPU 1500 MHz · Fehlversuch .*4\/6.*CPU/);
   if(ms===(failed?242996:236996)){assert.deepEqual(a.caps,{cpu:3200,gpu:1500});break;}
   assert.equal(a.caps.gpu,1625);
 }
 const t=a.at;
 assert(!a.accelerate(sample(t+1500,55.86,19.48),t+1500));
 assert(a.accelerate(sample(t+2000,51.81,19.61),t+2000));
 assert.equal(a.caps.gpu,1625);
 assert.match(a.locks(t+2000),/GPU gesperrt 90 s/);
 for(let i=1;i<=9;i++){
   const now=t+2000+i*3000;
   a.observe(sample(now,71,14.8),now);
   assert.equal(a.caps.gpu,1625);
 }
}
{
 const a=start(true);
 a.caps.cpu=2560;
 a.available([2560],[1500,1625]);
 for(let i=1;i<=12;i++){
   a.observe(sample(i*3000),i*3000);
   assert.equal(a.caps.gpu,i<12?1625:1500);
 }
}
{
 const a=start();
 a.available([3200],[1375,1625]);
 for(let i=1;i<=4;i++)a.observe(sample(i*3000),i*3000);
 assert.equal(a.caps.gpu,1625);
 assert.match(a.note,/Zwischenstufe fehlt.*CPU · Minimum/);
}
{
 const a=start();
 for(let i=1;i<=3;i++)a.observe(sample(i*3000),i*3000);
 a.accelerate(sample(11900,53,19),11900);
 a.observe(sample(12000),12000);
 assert.equal(a.caps.gpu,1625);
 assert.match(a.note,/Rückgang/);
}
