const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');

test('a rejected browser session stops uploads and offers reauthentication',async()=>{
  const ids=new Map(), scheduled=new Map(),listeners=new Map();
  let token='expired',requests=0,next=0;
  const window={addEventListener:(name,fn)=>listeners.set(name,fn),dispatchEvent(){}};
  const env={window,crypto:require('node:crypto').webcrypto,structuredClone,Event,Promise,
    localStorage:{getItem:()=>JSON.stringify({user:{id:'qa'},token})},
    document:{getElementById(id){if(!ids.has(id))ids.set(id,{});return ids.get(id);}},
    setTimeout(fn){scheduled.set(++next,fn);return next;},clearTimeout:id=>scheduled.delete(id),
    fetch:async()=>{requests++;return {status:401,ok:false};}
  };
  vm.runInNewContext(fs.readFileSync(path.join(root,'public/diary-sync.js'),'utf8'),env);
  const sync=window.FoodLogSync;
  const run=async()=>{const batch=[...scheduled.values()];scheduled.clear();for(const fn of batch)await fn();};
  sync.queue({entries:{'2026-12-03':{items:[],water:1}}});
  await run();
  assert.equal(requests,1);assert.equal(sync.isBlocked(),true);
  assert.equal(ids.get('diaryReconnect').hidden,false);
  assert.equal(window._foodlogSyncPending,true);
  listeners.get('online')();await run();
  assert.equal(requests,1);
  token='renewed';assert.equal(sync.isBlocked(),false);
});

test('web and Android agree on recorded zeros, legacy aliases and estimated nutrients',()=>{
  const native=fs.readFileSync(path.join(root,'foodlog-rn/src/data/label-nutrients.cjs'),'utf8');
  const web=fs.readFileSync(path.join(root,'public/label-nutrients.js'),'utf8');
  assert.equal(native,web);
  const {labelValues}=require('../foodlog-rn/src/data/label-nutrients.cjs');
  const values=labelValues({category:'Snack',calories:570,carbs:83,protein:12,fat:21,fiber:5,sugar:0,satFat:2,sodium:undefined});
  assert.equal(values.calories,570);assert.equal(values.sugars,0);assert.equal(values.saturatedFat,2);assert.equal(values.sodium,130);
  assert.equal(labelValues({...values,sodium:0}).sodium,0);
});