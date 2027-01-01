import assert from "node:assert/strict";
const ops=[], calls=[];
let admitted=true; let lastCPU; let tick, t=0, caps=[], stamp=0, reading={}, err=false;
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
    await tick();await wait();
 }
}
await wait();
await click("Erweitert");

const field=prefix=>render().props.children.flat(Infinity).filter(Boolean).map(r=>r.props.children.props).find(p=>p.label?.startsWith(prefix));
const slider=()=>field("Ziel ·");
const key="oberonwatt.fps.123";
await click("Nur beobachten");
await run(3,80);
assert(!slider().disabled);
slider().onChange(5);
assert.equal(map.get(key),"50");
assert.equal(slider().value,5);
await run(4,90);
assert.equal(caps.at(-1),2000);
assert.deepEqual(ops,[[123,true]]);
slider().onChange(6);
await click("Stoppen");
assert.equal(slider().value,0);
reading={reason:"warming"};
await click("Automatisch regeln");
await run(3,85);
map.set("oberonwatt.stable.123.45","2327/1250");
slider().onChange(3);
assert.equal(map.get(key),"45");
assert(JSON.stringify(render()).includes("2327/1250"));
await run(1,85);
assert.equal(caps.at(-1),2000);
await run(3,85);
assert.equal(caps.at(-1),1875);
slider().onChange(7);
assert.equal(map.get(key),"90");
assert(!JSON.stringify(render()).includes("2327/1250"));
await run(1,45);
assert.equal(caps.at(-1),2000);
assert.equal(map.get("oberonwatt.eco.123"),"3500/2000");
await click("Stoppen");
field("Auto-ECO · BOOST").onChange(true);
await click("Automatisch regeln");
await run(4,50);assert(calls.at(-1).temporary);
slider().onChange(2);
await run(1,50);assert(calls.at(-1).eco);
assert.equal(slider().value,2);
assert.deepEqual(ops,[[123,true],[123,false],[123,true],[123,false],[123,true]]);
const old=slider();window.SteamUIStore.MainRunningApp={appid:456};
old.onChange(8);await tick();await wait();
assert.equal(map.get(key),"40");assert.equal(slider().value,0);
window.SteamUIStore.MainRunningApp={appid:123};await tick();await wait();
assert.equal(slider().value,2);
panel.onDismount();console.log("Live retarget OK");
