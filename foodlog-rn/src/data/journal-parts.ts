import type {FoodlogState} from './types';

// Each scan can contain several foods sharing one JPEG. Bound request sizes
// without dropping those photos. Stable entry IDs make retries idempotent.
export function* journalParts(state: FoodlogState, limit=1024*1024) {
  let batch: Partial<FoodlogState> = {...state, entries:{}};
  let size=JSON.stringify(batch).length;
  for(const [date,day] of Object.entries(state.entries)){
    for(const item of day.items.length ? day.items : [null]){
      const bytes=item ? JSON.stringify(item).length + 128 : 128;
      if(size + bytes > limit && size>0){yield batch;batch={entries:{}};size=0;}
      const target=batch.entries![date] ??= {...day,items:[]};
      if(item)target.items.push(item);
      size+=bytes;
    }
  }
  yield batch;
}
