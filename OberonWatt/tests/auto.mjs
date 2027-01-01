import assert from "node:assert/strict";
const ops=[];
let lastCPU; let tick, t=0, caps=[], stamp=0, reading={}, err=false;
globalThis.setInterval=cb=>{tick=cb;return 0};
globalThis.performance={now:()=>t};
globalThis.SP_JSX={jsx:(type,props)=>({type,props}),jsxs:(type,props)=>({type,props})};
globalThis.SP_REACT={useState:()=>[0,()=>{}],useEffect:cb=>cb()};
globalThis.DFL={};
globalThis.window={SteamUIStore:{MainRunningApp:{appid:123,display_name:"Test"}},
__DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit:{
connect:()=>({_version:3,callable:name=>name==="control_meter"?async(app,on)=>{ops.push([app,on]);return {ok:true}}:name==="sample_frames"?async()=>reading:
async (w,inspect,manual,paused,eco,cpuCap,gpuCap)=>{
  lastCPU=cpuCap; caps.push(eco?gpuCap:0);
  if(err){err=false;return {error:'clock denied'}}
  return {cpuCap,gpuCap,watts:w||173,paused,boost:!paused,eco,owner:eco?"host":"boost"}
}})}};
const map=new Map([['oberonwatt.eco.123','2560/1625']]);
globalThis.localStorage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
const panel=(await import("../dist/index.js")).default();
const wait=()=>new Promise(resolve=>setImmediate(resolve));
const render=()=>panel.content.type();
const button=text=>{
  const buttons=render().props.children.flat(Infinity).filter(Boolean).map(r=>r.props.children.props);
  return buttons.find(p=>p.onClick&&[p.children].flat().join("").includes(text));
};
const click=async text=>{
  const b=button(text);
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
await click("Nur beobachten");await run(10);assert.equal(caps.at(-1),1625);
assert(JSON.stringify(render()).includes("Empfehlung"));
await click("Stoppen");await click("Automatisch regeln");await run(9);
assert.deepEqual(ops,[[123,true],[123,false],[123,true]]);
assert.equal(caps.at(-1),1500);
assert.equal(map.get("oberonwatt.stable.123.60"),"2560/1625");
await run(1,52);assert.equal(caps.at(-1),1500);
await run(1,52);assert.equal(caps.at(-1),1625);
await run(9);assert.equal(caps.at(-1),1625);
await run(1,42);assert.equal(caps.at(-1),1750);
await run(8,42);assert.equal(caps.at(-1),2000);assert.equal(lastCPU,3200);
await run(1,0);assert.equal(caps.at(-1),1625);
await run(11);assert.equal(caps.at(-1),1625);
assert.equal(map.get('oberonwatt.eco.123'),'2560/1625');
await click('Stoppen');assert.equal(caps.at(-1),1625);
await click('Automatisch regeln');await run(9);
t+=3000;await tick();assert.equal(caps.at(-1),1625);
await run(9);err=true;await run(1);await wait();
assert(!button("Stoppen"));
await wait();await run(1);await wait();assert.equal(caps.at(-1),1625);
assert(button('Stoppen'),'automatic recovery after a transient HOST error');await run(10);
await click('Balanced');assert.equal(caps.at(-1),1875);
assert.equal(map.get('oberonwatt.eco.123'),'2560/1875');
await click('Automatisch regeln');await run(10);
window.SteamUIStore.MainRunningApp=undefined;
await tick();assert.equal(caps.at(-1),0);
assert(!button("Stoppen"));
assert.deepEqual(ops.at(-1),[123,false]);
panel.onDismount();console.log('auto OK');
