// Exercise the shipped JS directly. These are synthetic inputs, not hardware results.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

const js=readFileSync(new URL("../dist/index.js",import.meta.url),"utf8");
const prefix=js.split("const manifest =")[0];
const AutoEco=runInNewContext(prefix+"\nAutoEco");
function game(load,base=1,live=true){
  const a=new AutoEco(base,60,live);
  let t=0;
  function tick(fps,p95=1000/fps){
    t+=3000;
    a.observe({source:"gamescope",stamp:t,fps,p95,gpuLoad:load},t);
    return [a.caps.cpu,a.caps.gpu];
  }
  function run(n,...args){return Array.from({length:n},()=>tick(...args))}
  return {a,tick,run};
}
const eco=[2560,1625],lower=[2560,1500];
assert.deepEqual(game(99).run(8,63,16.67).at(-1),lower,"rounded 60 Hz P95 budget");
assert.deepEqual(game(99).run(8,63,16.68).at(-1),eco,"above P95 budget");
for(const load of [99,100,10,0,null,undefined]){
  const g=game(load);
  for(const caps of g.run(3,60))assert.deepEqual(caps,eco,"at target");
  assert.deepEqual(g.tick(63),eco,"isolated 63 FPS spike");
  assert.deepEqual(g.run(5,63).at(-1),lower,"sustained 63 FPS");
  for(const caps of g.run(8,60))assert.deepEqual(caps,lower,"stable after trial");
  assert.deepEqual(g.tick(47.9),[2560,1625],"emergency after a successful trial");
  const h=game(load);
  assert.deepEqual(h.tick(47.9),[2560,1750],"emergency during startup");
  const p=game(load);
  p.run(4,79,13);
  assert.deepEqual([p.a.caps.cpu,p.a.caps.gpu],lower,"79 FPS / P95 13 ms");
  assert.deepEqual(p.tick(47.9),eco,"emergency during trial");
  for(const caps of p.run(5,79,13))assert.equal(caps[1],1625,"avoid immediate retry");
  assert(p.run(23,79,13).some(([,gpu])=>gpu<1625),"retry before 90 s at high reserve");
  const q=game(load);
  for(const caps of q.run(30,79,19))assert(caps[1]>=1625,"unstable frame times");
  const r=game(load,1,false);
  for(const caps of [...r.run(8,79,13),...r.run(8,40)])assert.deepEqual(caps,eco,"observation only");
}
// A GPU-bound scene where the lower stage consistently fails. Verify no rapid
// flip-flop, even when the higher stage recovers enough to suggest a new trial.
const g=game(99,0);
g.a.caps={cpu:2327,gpu:1750};
let lastTrial=-Infinity, trials=0;
for(let i=0;i<120;i++){
  const before=g.a.caps.gpu;
  const [cpu,after]=before===1750?g.tick(79,13):g.tick(46);
  assert.equal(cpu,2327);
  assert([1625,1750].includes(after));
  if(before===1625)assert.equal(after,1750);
  if(after===1625){
    assert(g.a.retryAt("gpu")<=i*3000+3000,"retry must clear the prior cooldown");
    assert((i-lastTrial)*3>=18,"rapid oscillation");
    trials++;lastTrial=i;
  }
}
assert(trials>=2,"retry after recovery");
console.log("Alpha 7: load independence, headroom, recovery and trial cadence OK",trials,"attempts in 360 s");
