const assert = require('node:assert/strict');
const {test} = require('node:test');
const meta = require('../src/lib/photoMetadata.cjs');

test('camera wall time survives travel and assigns each meal boundary', () => {
  for(const [hour,label] of [[0,'Midnight snack'],[4,'Midnight snack'],[5,'Breakfast'],[10,'Breakfast'],[11,'Lunch'],[14,'Lunch'],[15,'Afternoon snack'],[17,'Afternoon snack'],[18,'Dinner'],[21,'Dinner'],[22,'Evening snack'],[23,'Evening snack']]){
    const hh=String(hour).padStart(2,'0');
    const record=meta.metadata({DateTimeOriginal:'2024:02:29 '+hh+':15:30',OffsetTimeOriginal:'+13:00',latitude:0,longitude:0});
    assert.equal(record.takenLocal,'2024-02-29T'+hh+':15:30');
    assert.equal(record.mealTag,label);
    assert.equal(record.utcOffset,'+13:00');
    assert.equal(record.latitude,0);
  }
});
test('missing camera time, invalid leap day, and incomplete coordinates stay unknown',()=>{
  for(const raw of [null,'2023:02:29 12:00:00','2026:01:01 24:00:00']){
    const info=meta.metadata({DateTimeOriginal:raw,DateTime:'2020:01:01 12:00:00',latitude:1});
    assert.equal(info.takenLocal,null);assert.equal(info.mealTag,null);assert.equal(info.longitude,null);
  }
});
