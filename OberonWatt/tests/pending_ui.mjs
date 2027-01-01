let block,unblock;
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
   if(block)await block; if(eco)caps.push([cpuCap,gpuCap]);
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
block=new Promise(resolve=>unblock=resolve);
fast=39;await quarter();await wait();
const n=polls;
fast=44;await quarter();await wait();
assert.equal(polls,n+1);
assert(JSON.stringify(render()).includes("44.0"));
unblock();await wait();
assert.deepEqual(caps.at(-1),[2560,1750]);
cleanup();panel.onDismount();
