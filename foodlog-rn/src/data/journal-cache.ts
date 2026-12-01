import AsyncStorage from '@react-native-async-storage/async-storage';

// A CursorWindow cannot reliably return a multi-megabyte Android SQLite row.
// Commit the pointer only after every piece of the new snapshot is durable.
const legacy = 'foodlog_state_v2';
const prefix = 'foodlog_journal_v3:';
let pending: Promise<unknown> = Promise.resolve();
function serial<T>(work: () => Promise<T>): Promise<T> {
  const result = pending.then(work, work);
  pending = result.catch(() => {});
  return result;
}
const part = (base: string, slot: number, i: number) => base + ':' + slot + ':' + i;
export function loadJournal(owner: string, acceptLegacy: boolean) {
  return serial(async () => {
    const base = prefix + owner;
    const raw = await AsyncStorage.getItem(base);
    if (!raw) return acceptLegacy ? AsyncStorage.getItem(legacy) : null;
    const {slot,count} = JSON.parse(raw);
    const chunks = await AsyncStorage.multiGet(Array.from({length:count}, (_,i)=>part(base,slot,i)));
    if (chunks.some(([,value])=>value === null)) throw Error('Incomplete journal cache');
    return chunks.map(([,value])=>value).join('');
  });
}
export function saveJournal(owner: string, json: string) {
  return serial(async () => {
    const base = prefix + owner;
    const previous = JSON.parse(await AsyncStorage.getItem(base) || 'null');
    const slot = previous?.slot === 0 ? 1 : 0;
    const chunks: [string,string][] = [];
    for (let start=0; start<json.length;) {
      let end=Math.min(json.length,start+200000);
      if (end<json.length && /[\uD800-\uDBFF]/.test(json[end-1])) end--;
      chunks.push([part(base,slot,chunks.length),json.slice(start,end)]);
      start=end;
    }
    await AsyncStorage.multiSet(chunks);
    await AsyncStorage.setItem(base,JSON.stringify({slot,count:chunks.length}));
    if(previous) await AsyncStorage.multiRemove(Array.from({length:previous.count},(_,i)=>part(base,previous.slot,i)));
  });
}
export function removeJournal(owner: string){
  return serial(async()=>{
    const base=prefix+owner;
    const keys=(await AsyncStorage.getAllKeys()).filter(k=>k===legacy || k===base || k.startsWith(base+':'));
    if(keys.length) await AsyncStorage.multiRemove(keys);
  });
}
