import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const js=readFileSync(new URL("../dist/index.js",import.meta.url),"utf8");
const {AutoEco,targets}=runInNewContext(js.split("const manifest =")[0]+"\n;({AutoEco,targets})");
// Synthetic, confirmed HOST caps and acknowledged BOOST. No power estimates.
function setup(goal=60,base=3,live=true){
  const a=new AutoEco(base,goal,live);
  let t=0;
  function run(n,fps=goal,p95=1000/fps){
    while(n--){
      t+=3000;
      a.activeBoost=a.boostSince!==null;
      const {cpu,gpu}=a.caps;
      a.observe({source:"gs-test",stamp:t,fps,p95,gpuLoad:99},t);
      assert(cpu===a.caps.cpu || gpu===a.caps.gpu);
    }
  }
  return {a,run};
}
for(const goal of targets){
  const {a,run}=setup(goal);
  run(3);
  assert.equal(a.caps.gpu,2000);
  run(1,goal*.999,1030/goal);
  assert.equal(a.caps.gpu,1875);
  run(100);
  assert.deepEqual([a.caps.cpu,a.caps.gpu],[2327,1250]);
}
{
  const {a,run}=setup();
  run(60,60,20);
  assert.equal(a.caps.gpu,2000,"uneven frame pacing");
}
{
  const {a,run}=setup();
  run(4);
  assert.equal(a.caps.gpu,1875);
  run(1);
  run(1,58);
  assert.equal(a.caps.gpu,2000);
  assert.equal(a.candidate,"","failed trial cannot be marked stable");
  run(29);
  assert.equal(a.caps.gpu,2000,"respect GPU cooldown");
}
{
  const {a,run}=setup(60,1,false);
  run(100);
  assert.equal(a.caps.gpu,1625,"observation");
}
for(const fps of [50,60,56]){
  const {a,run}=setup();
  a.allowBoost=true;
  run(3,50);
  assert.notEqual(a.boostSince,null);
  run(5,fps);
  assert.equal(a.candidate,"");
  if(fps===56){
    assert.notEqual(a.boostSince,null,"useful partial benefit");
    run(25,fps);
  }
  assert.equal(a.boostSince,null,"return to HOST");
  if(fps===50){
    run(39,50);
    assert.equal(a.boostSince,null,"ineffective BOOST backoff");
  }
}
console.log("Capped targets, HOST trials, rollback and BOOST recovery OK");
{
  const a=new AutoEco(3,60,true);
  a.allowBoost=true;
  const low=stamp=>({stamp,fps:39,p95:25.6,source:"gs-A"});
  for(let t=3000;t<=9000;t+=3000){
    a.observe(low(t),t);
    const note=a.note;
    assert.equal(a.accelerate(low(t+500),t+500),false);
    assert.equal(a.note,note);
  }
  assert.equal(a.boostSince,9000);
  a.activeBoost=true;
  for(let t=12000;t<=24000;t+=3000){
    a.observe({...low(t),fps:60,p95:16.67},t);
    if(t<24000)assert.equal(a.accelerate(low(t+500),t+500),false);
  }
  assert.equal(a.boostSince,null);
}
{
  const a=new AutoEco(1,60,true);
  a.observe({stamp:3000,fps:60,p95:16.67,source:"gs-A"},3000);
  assert(!a.accelerate({stamp:3500,fps:42,p95:16.67,source:"gs-A"},3500));
  assert.equal(a.caps.gpu,1625);
}
