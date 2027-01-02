import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const js=readFileSync(new URL("../dist/index.js",import.meta.url),"utf8");
const store=new Map();
const localStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
const AutoEco=runInNewContext(js.split("const manifest =")[0]+"\nAutoEco",{localStorage});
const frame=(stamp,fps,p95)=>({source:"gs-test",stamp,fps,p95,gpuLoad:99});
function setup(){
  store.clear();
  const a=new AutoEco(3,60,true);
  a.loadMemory(3764200);
  let t=0;
  function tick(fps=60,p95=18){
    t+=3000;
    a.observe(frame(t,fps,p95),t);
    a.remember(3764200);
  }
  for(let i=0;i<4;i++)tick();
  assert.equal(a.caps.gpu,1875);
  return {a,tick};
}
{
  const {a,tick}=setup();
  tick(60,18.9);
  assert.equal(a.caps.gpu,1875);
  tick(60,18.9);
  assert.equal(a.caps.gpu,1750);
  assert.equal(a.memory,"3200/1875");
  tick(60,19.6);
  tick(60,19.6);
  assert.equal(a.caps.gpu,1875,"cumulative P95 regression");
  assert(a.blocked.gpu>24000);
  const next=new AutoEco(3,60,true);
  next.loadMemory(3764200);
  assert.equal(next.memory,"3200/1875");
}
{
  const {a}=setup();
  assert(!a.accelerate(frame(12500,54,20),12500));
  assert(a.accelerate(frame(13000,54,20),13000));
  assert.equal(a.caps.gpu,2000);
  assert.equal(a.memory,"");
}
{
  const {a,tick}=setup();
  for(let i=0;i<24;i++)tick();
  assert.equal(a.memory,"2327/1250");
}
if(process.argv[2]){
  // Replay only until the first divergent cap. The rest was measured at a different clock.
  const a=new AutoEco(3,60,true);
  a.hold=690000;
  let changed=false;
  for(const row of readFileSync(process.argv[2],"utf8").split("\n")){
    const [ms,event,,fps,p95]=row.split(",");
    if(+ms<662900||+ms>735000)continue;
    const t=Math.round(+ms),s=frame(t,+fps,+p95);
    if(event==="slow")a.observe(s,t);
    if(event==="sample")a.accelerate(s,t);
    if(a.caps.gpu!==2000){
      assert.equal(a.caps.gpu,1875);
      console.log(ms,a.note);
      changed=true;
      break;
    }
  }
  assert(changed);
}
