// Exercise the shipped UI starting from a saved 173 W profile, without a prior HOST selection.
import assert from "node:assert/strict";
const app=3764200, saved=new Map([["oberonwatt.v1."+app,"173"]]), ops=[];
globalThis.localStorage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,String(v)),removeItem:k=>saved.delete(k)};
let slowTick;globalThis.setInterval=(cb,ms)=>{if(ms===3000)slowTick=cb;return 0};
globalThis.SP_JSX={jsx:(type,props)=>({type,props}),jsxs:(type,props)=>({type,props})};
globalThis.SP_REACT={useState:()=>[0,()=>{}],useEffect:()=>{}};
globalThis.DFL={};
let gate,failures=-1;
const api={
  control_meter:async(id,on)=>{ops.push(on?"start":"stop");return {ok:true}},
  sample_frames:async()=>({source:"gs-test",stamp:3000,fps:60,p95:16.67}),
  sync_budget:async(w,inspect,manual,paused,eco,cpuCap,gpuCap)=>{
    if(eco){
      if(failures>=0){failures++;return {error:"HostNotReady",retryable:true}}
      ops.push("request");
      if(gate)await gate;
      ops.push("confirmed");
    }else ops.push(w);
    return {eco,cpuCap,gpuCap,paused,watts:w||173,boost:true,owner:eco?"host":"boost"};
  }
};
globalThis.window={SteamUIStore:{MainRunningApp:{appid:app,display_name:"Test"}},
  __DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit:{
    connect:()=>({_version:3,callable:name=>api[name]})
  }
};
const wait=()=>new Promise(resolve=>setImmediate(resolve));
const panel=(await import("../dist/index.js")).default();
const slider=()=>panel.content.type().props.children.flat(Infinity).filter(Boolean).map(r=>r.props.children.props).find(r=>r.label?.startsWith("Ziel ·"));
await wait();
assert.equal(ops.at(-1),173);
assert.equal(slider().value,0);
assert(!slider().disabled);
for(const values of [[6],[1,2,3,4,5,6],[1,6,0]]){
  ops.length=0;
  let unlock;
  gate=new Promise(resolve=>unlock=resolve);
  const move=slider().onChange;
  for(const value of values)move(value);
  await wait();
  assert.equal(ops[0],"request");
  assert(!ops.includes("start"),"premature measurement before HOST confirmation");
  gate=null;unlock();await wait();
  assert.equal(slider().value,values.at(-1),"last slider event wins: "+values);
  if(values.at(-1)){
    assert.equal(ops.filter(op=>op==="start").length,1);
    assert(ops.indexOf("start")>ops.indexOf("confirmed"));
    assert(!ops.includes(173));
    slider().onChange(0);await wait();
    assert(ops.includes("stop"));
  }else assert(!ops.includes("start"),"cancel before HOST confirmation");
  assert.equal(ops.at(-1),173);
  assert.equal(slider().value,0);
}
ops.length=0;failures=0;
for(const value of [1,2,3,4,5,6]){slider().onChange(value);await wait();}
assert.equal(failures,1);
assert.equal(slider().value,6);
failures=-1;await slowTick();await wait();
assert.deepEqual(ops,["request","confirmed","start","request","confirmed"]);
panel.onDismount();
console.log("First HOST from 173 W, fast retarget and cancellation OK");
