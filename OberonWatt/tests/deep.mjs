import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const js=readFileSync(new URL('../dist/index.js',import.meta.url),'utf8');
const AutoEco=runInNewContext(js.split('const manifest =')[0]+';AutoEco');
const cpu=[3200,2560,2327,1969,1829,1600,1280,800];
const gpu=Array.from({length:14},(_,i)=>500+i*125).concat(2230);
const sample=(stamp,fps=60,p95=18)=>({source:"gs-deep",stamp,fps,p95,gpuLoad:99});
function setup(c=cpu,g=gpu){
 const a=new AutoEco(0,60,true);
 a.available(c,g);
 return a;
}
const pair=a=>[a.caps.cpu,a.caps.gpu];
{
 const a=setup(),changes=[];
 for(let t=3000;t<=150000;t+=3000){
   const prev=a.caps;
   a.observe(sample(t),t);
   if(a.caps!==prev)changes.push(pair(a));
 }
 assert.deepEqual(changes,[[2327,1125],[2327,1000],[2327,875],[2327,750],[2327,625],[2327,500],[1969,500],[1829,500],[1600,500],[1280,500],[800,500]]);
 assert(!a.trial);
 for(let t=150500;t<=152000;t+=500)a.accelerate(sample(t,40,26),t);
 assert.deepEqual(pair(a),[2327,1250]);
}
{
 const a=setup();
 for(let t=3000;t<=12000;t+=3000)a.observe(sample(t),t);
 assert.deepEqual(pair(a),[2327,1125]);
 assert(!a.accelerate(sample(12500,54,20),12500));
 assert(a.accelerate(sample(13000,54,20),13000));
 assert.deepEqual(pair(a),[2327,1250]);
 assert(a.blocked.gpu>=103000);
}
{
 const a=setup([2327,1600],[1250,1000]);
 for(let t=3000;t<=150000;t+=3000)a.observe(sample(t),t);
 assert.deepEqual(pair(a),[2327,1250]);
}
if(process.argv[2]){
 const a=setup();
 let changed=false;
 for(const row of readFileSync(process.argv[2],'utf8').split('\n')){
  const [ms,event,,fps,p95,c,g]=row.split(',');
  if(c!=='2327'||g!=='1250')continue;
  const t=Math.round(+ms),s=sample(t,+fps,+p95);
  if(event==='slow')a.observe(s,t);
  if(event==='sample')a.accelerate(s,t);
  if(a.trial){
    assert.deepEqual(pair(a),[2327,1125]);
    console.log(ms,a.note);
    changed=true;
    break;
  }
 }
 assert(changed);
}
