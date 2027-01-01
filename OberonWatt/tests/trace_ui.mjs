import assert from "node:assert/strict";
const timers=new Map(), caps=[], app=3764200;
let now=0, fast=48, slow=48, polls=0, cleanup, gate, source="gs-A";
globalThis.setInterval=(cb,ms)=>{timers.set(ms,cb);return ms};
globalThis.clearInterval=ms=>timers.delete(ms);
globalThis.performance={now:()=>now};
const saved=new Map([['oberonwatt.auto.'+app,'fps']]);
saved.set("oberonwatt.fps."+app,"48");let trace;
globalThis.localStorage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,String(v)),removeItem:k=>saved.delete(k)};
globalThis.SP_JSX={jsx:(type,props)=>({type,props}),jsxs:(type,props)=>({type,props})};
globalThis.SP_REACT={useState:()=>[0,()=>{}],useEffect:cb=>{if(!cleanup)cleanup=cb()}};
globalThis.DFL={};
const sample=fps=>({source,stamp:now,fps,p95:1000/fps});
const api={
 read_rails:async()=>({CPU:12.3,GFX:55.5}),
save_trace:async(id,rows)=>{assert.equal(id,app);trace=rows;return "demo.csv"},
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
const controls=()=>render().props.children.flat(Infinity).filter(Boolean).map(r=>r.props.children.props);
const button=s=>controls().find(p=>p.onClick&&String(p.children).includes(s));
controls().find(p=>p.label?.startsWith("Ziel")).onChange(6);
await half();await half();
assert.deepEqual(caps.at(-1),[2560,1750]);
button("Erweitert").onClick();
await button("Diagnose").onClick();
const start=trace.find(r=>r[1]==="target");
const end=trace.at(-1);
assert.deepEqual(end.slice(11),[12.3,55.5,""]);
assert.match(trace.find(r=>r[1]==="up")[13],/Mehr Leistung/);
assert.equal(end[1],"confirmed");
assert.equal(end[0]-start[0],1000);
assert.deepEqual(end.slice(5,9),[2560,1750,2560,1750]);
assert(JSON.stringify(render()).includes("~/Downloads/demo.csv"));
controls().find(p=>p.label?.startsWith("Ziel")).onChange(4);
cleanup();
for(let i=0;i<10;i++)await half();
assert.equal(now,6000);
assert.deepEqual(caps.at(-1),[2560,1625]);
fast=41;
await half();await half();await half();
assert.deepEqual(caps.at(-1),[2560,1750]);
panel.onDismount();
