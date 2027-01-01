import assert from "node:assert/strict";
const timers=new Map(), caps=[], app=3764200;
let now=0, fast=60, slow=60, polls=0, cleanup, gate, source="gs-A";
globalThis.setInterval=(cb,ms)=>{timers.set(ms,cb);return ms};
globalThis.clearInterval=ms=>timers.delete(ms);
globalThis.performance={now:()=>now};
const saved=new Map([['oberonwatt.auto.'+app,'fps']]);
globalThis.localStorage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,String(v)),removeItem:k=>saved.delete(k)};
globalThis.SP_JSX={jsx:(type,props)=>({type,props}),jsxs:(type,props)=>({type,props})};
globalThis.SP_REACT={useState:()=>[0,()=>{}],useEffect:cb=>{if(!cleanup)cleanup=cb()}};
globalThis.DFL={};
const sample=fps=>({source,stamp:now,fps,p95:1000/fps});
const api={
 control_meter:async()=>({ok:true}),
 sample_frames:async()=>sample(slow),
 sample_fast:async()=>{polls++;const r={...sample(fast),control:sample(fast)};if(gate)await gate;return r},
 sync_budget:async(w,i,m,p,eco,cpuCap,gpuCap)=>{
   if(eco)caps.push([cpuCap,gpuCap]);
   return {eco,cpuCap,gpuCap,owner:eco?"host":"boost",watts:173,boost:true};
 }
};
globalThis.window={SteamUIStore:{MainRunningApp:{appid:app}},
 __DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit:{
 connect:()=>({_version:3,callable:name=>api[name]})}};
let count=0, resolve;
api.read_rails=async()=>{
 count++;
 if(count===1)return {CPU:18.3,GFX:83};
 if(count===2)return {GFX:75.2};
 if(count===3)throw Error("offline");
 return new Promise(r=>resolve=r);
};
const panel=(await import("../dist/index.js")).default();
const wait=()=>new Promise(r=>setImmediate(r));
const render=()=>JSON.stringify(panel.content.type().props.children[0]);
const step=async n=>{while(n--){now+=250;await timers.get(250)();await wait()}};
await wait();await step(2);assert.equal(count,0);
render();await wait();await step(1);
assert.match(render(),/FPS.*CPU 18.3 W · GPU 83.0 W/);
await step(3);assert.equal(count,1);
await step(1);assert.match(render(),/CPU – · GPU 75.2 W/);
await step(4);assert.match(render(),/Keine Sensorwerte/);
await step(10);assert.equal(count,4);
assert.ok(polls>15);
cleanup();resolve({CPU:33});await wait();await step(5);
assert.equal(count,4);assert.ok(!render().includes("33.0 W"));
panel.onDismount();
