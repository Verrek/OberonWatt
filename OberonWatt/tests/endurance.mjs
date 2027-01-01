import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const js=readFileSync(new URL('../dist/index.js',import.meta.url),'utf8');
const {AutoEco}=await import('data:text/javascript,'+encodeURIComponent(js.split('const manifest =')[0]+'export {AutoEco};'));
// Artificial response curves to exercise feedback and failure recovery, not a PS5 benchmark.
for(const goal of [30,40,45,48,50,60,90,120]){
 const a=new AutoEco(1,goal,true);
 let changes=0,loss=0;
 for(let i=1;i<=2400;i++){
   const before=a.caps,t=i*3000;
   const mode=Math.floor(i/40)%4;
   const gpuFPS=before.gpu/[1100,1750,1300,1400][mode];
   const cpuFPS=before.cpu/[2000,2350,3250,2250][mode];
   const fps=goal*Math.min(gpuFPS,cpuFPS,mode===3?1:1.55);
   const stale=i%197===0;
   a.observe(stale?{reason:'Log beendet'}:{fps,stamp:t,p95:1030/fps,gpuLoad:100*fps/(goal*gpuFPS),source:'game'},t);
   if(stale){assert.deepEqual(a.caps,{cpu:2560,gpu:1625});loss++;continue}
   const d=a.caps.gpu-before.gpu,c=a.caps.cpu-before.cpu;
   assert(!(c&&d));assert(Math.abs(d)<=125);assert(Math.abs(c)<=640);
   if(c||d)changes++;
   assert(a.caps.cpu>=2327&&a.caps.cpu<=3200&&a.caps.gpu>=1250&&a.caps.gpu<=2000);
   assert(a.recent.length<=8);
 }
 assert.equal(loss,12);assert(changes>0);
 console.log(goal,'FPS, 2400 ticks, transitions',changes);
}
