import assert from "node:assert/strict";
const ops=[], calls=[];
let guard=null;let admitted=true; let lastCPU; let tick, t=0, caps=[], stamp=0, reading={}, err=false;
globalThis.setInterval=cb=>{tick=cb;return 0};
globalThis.performance={now:()=>t};
globalThis.SP_JSX={jsx:(type,props)=>({type,props}),jsxs:(type,props)=>({type,props})};
globalThis.SP_REACT={useState:()=>[0,()=>{}],useEffect:cb=>cb()};
globalThis.DFL={};
globalThis.window={SteamUIStore:{MainRunningApp:{appid:123,display_name:"Test"}},
__DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit:{
connect:()=>({_version:3,callable:name=>name==="control_meter"?async(app,on)=>{ops.push([app,on]);return {ok:true}}:name==="sample_frames"?async()=>reading:
async (w,inspect,manual,paused,eco,cpuCap,gpuCap,temporary)=>{
  calls.push({w,eco,cpuCap,gpuCap,temporary});
  lastCPU=cpuCap; caps.push(eco?gpuCap:0);
  if(guard)return {error:guard,guard:true,retryable:true};
  if(err){err=false;return {error:'clock denied'}}
  return {cpuCap,gpuCap,watts:w||173,paused,boost:!paused,eco,owner:eco||!admitted?"host":"boost"}
}})}};
const map=new Map([['oberonwatt.eco.123','3500/2000']]);
globalThis.localStorage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
const panel=(await import("../dist/index.js")).default();
const wait=()=>new Promise(resolve=>setImmediate(resolve));
const render=()=>panel.content.type();
const click=async text=>{
  const buttons=render().props.children.flat(Infinity).filter(Boolean).map(r=>r.props.children.props);
  const b=buttons.find(p=>p.onClick&&[p.children].flat().join("").includes(text));
  assert(b&&!b.disabled,text);
  b.onClick();await wait();
};
async function run(n,fps=63){
 for(let i=0;i<n;i++){
    t+=3000;stamp+=3000;
    reading=fps?{stamp,fps,p95:1000/fps,source:"abc"}:{reason:'stale'};
    await tick();
 }
}
await wait();
await click("Erweitert");

const toggle=()=>render().props.children.flat(Infinity).filter(Boolean).map(r=>r.props.children.props).find(p=>p.label?.includes("BOOST erlauben"));
assert.equal(toggle().checked,false);
assert.equal(lastCPU,3200);
await click("Automatisch regeln");await run(10,45);
assert(!calls.some(c=>c.temporary));
await click("Stoppen");toggle().onChange(true);
assert(toggle().checked);
reading={reason:"warming up"};await click("Automatisch regeln");await run(2,55);
assert(!calls.at(-1).temporary);
await run(1,55);assert(calls.at(-1).temporary && calls.at(-1).w===173);
assert.equal(map.has("oberonwatt.v1.123"),false);
await run(5,70);assert.equal(caps.at(-1),2000);
await run(14,50);assert(calls.at(-1).temporary);
await run(1,0);assert.equal(caps.at(-1),2000);
await click("Stoppen");
await click("Automatisch regeln");await run(4,51);assert(calls.at(-1).temporary);
await click("Stoppen");assert.equal(caps.at(-1),2000);
admitted=false;reading={reason:"warming up"};await click("Automatisch regeln");await run(3,50);
assert(calls.at(-1).temporary);assert(JSON.stringify(render()).includes("BOOST angefordert"));
await run(4,50);assert.equal(caps.at(-1),2000);assert(!calls.at(-1).temporary);
await click("Stoppen");admitted=true;
reading={reason:"warming up"};await click("Automatisch regeln");await run(2,50);
guard="Oberon · owner=unknown";
const before=calls.length;
await run(1,50);
assert.equal(calls.length,before+1);
assert(calls.at(-1).temporary);
assert(JSON.stringify(render()).includes("owner=unknown"));
assert(JSON.stringify(render()).includes("Warte auf Freigabe"));
await wait();guard="Oberon · Statusprüfung 1/2";
await run(1,50);
assert(calls.at(-1).eco);
assert(JSON.stringify(render()).includes("1/2"));
await wait();guard=null;
await run(1,60);await wait();
assert.equal(ops.at(-1)[1],true);
assert(!JSON.stringify(render()).includes("owner=unknown"));
await click("Stoppen");
await click("Maximum");assert.equal(map.get("oberonwatt.v1.123"),"173");
assert(!map.has("oberonwatt.eco.123"));
window.SteamUIStore.MainRunningApp={appid:456};await tick();assert(!toggle().checked);
panel.onDismount();console.log("Auto-BOOST tests OK");
