const assert=require('node:assert/strict');
const {test}=require('node:test');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
function load(file,requireModule){
  const source=readFileSync(path.join(__dirname,'../src/data',file),'utf8');
  const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
  const exports={};new Function('exports','require',js)(exports,requireModule);return exports;
}
test('a photo journal over the API limit uploads in retryable parts',async()=>{
  const {journalParts}=load('journal-parts.ts');
  const {mergeFoodlogState}=await import('../../merge-state.js');
  const photo='data:image/jpeg;base64,'+'A'.repeat(131072);
  const items=Array.from({length:90},(_,i)=>({id:String(i),photo,name:'Phone meal',meal:'Lunch'}));
  const state={entries:{'2026-12-01':{items,water:2},'2026-12-02':{items:[],water:3}}};
  assert.ok(JSON.stringify(state).length>10*1024*1024);
  let merged={entries:{'2026-12-01':{items:[{id:'desktop',name:'Desktop meal'}]}}};
  for(const part of journalParts(state)){
    assert.ok(JSON.stringify(part).length<2*1024*1024);
    merged=mergeFoodlogState(merged,part);merged=mergeFoodlogState(merged,part);
  }
  assert.equal(merged.entries['2026-12-01'].items.length,91);
  assert.equal(merged.entries['2026-12-01'].items.filter(i=>i.photo===photo).length,90);
  assert.equal(merged.entries['2026-12-02'].water,3);
});
test('large offline cache survives restart, failed writes and separate accounts',async()=>{
  const db=new Map();let fail=false;
  const storage={getItem:async key=>db.get(key)||null,setItem:async(k,v)=>db.set(k,v),
    multiGet:async keys=>keys.map(k=>[k,db.get(k)??null]),multiRemove:async keys=>keys.forEach(k=>db.delete(k)),
    multiSet:async pairs=>{for(const [k,v] of pairs){assert.ok(v.length<=200000);db.set(k,v);if(fail)throw Error('simulated write failure');}}};
  const api=()=>load('journal-cache.ts',()=>storage);
  const big='X'.repeat(199999)+'🌮'+'Y'.repeat(500000);
  await api().saveJournal('first',big);
  assert.equal(await api().loadJournal('first',false),big);
  fail=true;await assert.rejects(api().saveJournal('first','replacement'));
  assert.equal(await api().loadJournal('first',false),big);
  assert.equal(await api().loadJournal('second',false),null);
});
