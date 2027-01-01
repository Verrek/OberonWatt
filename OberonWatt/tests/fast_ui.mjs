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
const panel=(await import("../dist/index.js")).default();
const wait=()=>new Promise(resolve=>setImmediate(resolve));
const render=()=>panel.content.type();
const quarter=async()=>{now+=250;await timers.get(250)()};
const half=async()=>{await quarter();await quarter();if(now%3000===0)await timers.get(3000)();await wait()};
await wait();render();await wait();
assert.deepEqual(caps.at(-1),[2560,1625]);
const initial=caps.length;
fast=57;await quarter();assert(JSON.stringify(render()).includes("57.0"));await quarter();
assert(JSON.stringify(render()).includes("57.0"));
assert.equal(caps.length,initial);
fast=39;await half();
assert.deepEqual(caps.at(-1),[2560,1750]);
await half();assert.equal(caps.at(-1)[1],1750);
source="gs-other";await half();assert.equal(caps.at(-1)[1],1750);
source="gs-A";fast=60;await half();await half();
assert.equal(caps.at(-1)[1],1750,"no reset from mixed long window");
cleanup();const count=polls;
for(let i=0;i<6;i++)await half();
assert.equal(polls-count,6,"two background checks per second");
assert.equal(caps.at(-1)[1],1750);
for(let i=0;i<42;i++)await half();
assert.equal(caps.at(-1)[1],1750,"short samples cannot accelerate saving");
for(let i=0;i<12;i++)await half();
assert.equal(caps.at(-1)[1],1625,"sustained steady target allows saving");
fast=36;await half();await half();await half();
assert.equal(caps.at(-1)[1],1750,"failed saving rolled back");
let unlock;gate=new Promise(resolve=>unlock=resolve);
now+=250;
const pending=timers.get(250)();
const n=caps.length;
window.SteamUIStore.MainRunningApp={appid:12};
unlock();await pending;await wait();assert.equal(caps.length,n);
panel.onDismount();assert.equal(timers.size,0);
console.log("Fast UI, closed-menu cadence, HOST rollback, isolation and cleanup OK");
