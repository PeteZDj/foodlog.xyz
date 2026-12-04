/* Account-owned offline snapshots and a retryable outbox. IndexedDB also holds photo-heavy diaries. */
window.FoodLogSync = (() => {
  const session = () => { try {return JSON.parse(localStorage.getItem('foodlog_session'));} catch {return null;} };
  const owner = session()?.user?.id;
  const tab = crypto.randomUUID();
  let connection, writing=Promise.resolve(), flushing=false, timer, blockedToken, sequence=0;
  const memory=new Map();
  function banner(message,login=false){
    const bar=document.getElementById('diarySyncStatus');
    bar.hidden=!message;
    document.getElementById('diarySyncMessage').textContent=message;
    document.getElementById('diaryReconnect').hidden=!login;
  }
  function db(){
    if(!connection)connection=new Promise((resolve,reject)=>{
      const req=indexedDB.open('foodlog-diary-sync',1);
      req.onupgradeneeded=()=>{
        req.result.createObjectStore('cache');
        req.result.createObjectStore('pending',{keyPath:'key'}).createIndex('owner','owner');
      };
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error);
    });
    return connection;
  }
  async function transaction(store,mode,action){
    const database=await db();
    return new Promise((resolve,reject)=>{
      const t=database.transaction(store,mode),request=action(t.objectStore(store));
      t.oncomplete=()=>resolve(request?.result);
      t.onerror=t.onabort=()=>reject(t.error||Error('Offline storage unavailable'));
    });
  }
  const key='pending:'+owner+':'+tab;
  function rejected(token){
    if(token!==session()?.token)return;
    blockedToken=token;clearTimeout(timer);
    banner('Sign in again to sync this diary. You are viewing the copy on this device.',true);
  }
  function active(s){return s?.user?.id===owner && s?.token && s.token!==blockedToken;}
  async function pending(){
    if(!owner)return [];
    const saved=await transaction('pending','readonly',s=>s.index('owner').getAll(owner)).catch(()=>[]);
    const all=new Map(saved.map(r=>[r.key,r]));
    for(const [k,v] of memory)all.set(k,v);
    return Array.from(all.values()).sort((a,b)=>a.time-b.time);
  }
  function queue(state){
    if(!owner || owner!==session()?.user?.id)return;
    const entry={key,owner,time:Date.now(),serial:++sequence,state:structuredClone(state)};
    memory.set(key,entry);window._foodlogSyncPending=true;
    writing=writing.then(async()=>{
      await transaction('pending','readwrite',s=>s.put(entry));
      await transaction('cache','readwrite',s=>s.put(entry.state,entry.owner));
    }).catch(()=>{
      banner('Offline storage is full. Keep this tab open until sync finishes.');
    });
    schedule(900);
  }
  function schedule(delay){clearTimeout(timer);timer=setTimeout(flush,delay);}
  async function send(record,s){
    let patch={...record.state,entries:{}},size=JSON.stringify(patch).length;
    async function post(){
      if(!active(s)||session()?.token!==s.token)throw Error('Account changed');
      const res=await fetch('/api/sync',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+s.token},body:JSON.stringify({state:patch,ackOnly:true})});
      if(res.status===401)rejected(s.token);
      if(!res.ok || (await res.json()).ok!==true)throw Error('Sync not acknowledged');
    }
    for(const [date,day] of Object.entries(record.state.entries||{})){
      for(const item of day.items?.length?day.items:[null]){
        const bytes=item?JSON.stringify(item).length+128:128;
        if(size && size+bytes>1048576){await post();patch={entries:{}};size=0;}
        const target=patch.entries[date] ||= {...day,items:[]};
        if(item)target.items.push(item);
        size+=bytes;
      }
    }
    await post();
  }
  async function acknowledge(record){
    // A newer edit from the same tab may already have replaced this snapshot.
    await transaction('pending','readwrite',store=>{
      const request=store.get(record.key);
      request.onsuccess=()=>{if(request.result?.serial===record.serial)store.delete(record.key);};
    }).catch(()=>{});
    if(memory.get(record.key)?.serial===record.serial)memory.delete(record.key);
  }
  async function flush(){
    const s=session();
    if(flushing||!active(s))return;
    flushing=true;
    try{
      await writing;
      const records=await pending();
      for(const record of records){await send(record,s);await acknowledge(record);}
      window._foodlogSyncPending=(await pending()).length>0;
      if(window._foodlogSyncPending)schedule(250);
      else if(records.length){banner('');window.dispatchEvent(new Event('foodlog-uploaded'));}
    }catch{
      if(active(s)){banner('Changes are waiting to sync. FoodLog will retry.');schedule(15000);}
    }finally{flushing=false;}
  }
  async function restore(){
    const records=await pending();
    if(records.length){window._foodlogSyncPending=true;schedule(0);return records.at(-1).state;}
    return owner?transaction('cache','readonly',s=>s.get(owner)).catch(()=>null):null;
  }
  function cache(state){if(owner)void transaction('cache','readwrite',s=>s.put(state,owner)).catch(()=>{});}
  window.addEventListener('online',()=>{if(window._foodlogSyncPending)schedule(0);});
  window.addEventListener('storage',e=>{if(e.key==='foodlog_session' && e.newValue!==e.oldValue)location.reload();});
  return {queue,restore,cache,rejected,banner,isBlocked:()=>!!blockedToken && blockedToken===session()?.token,
    finishWrites:()=>writing};
})();
