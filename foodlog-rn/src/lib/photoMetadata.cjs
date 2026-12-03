/* Camera time is a wall clock. Travel and missing offsets must not change the diary day. */
(function (api) {
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.FoodPhoto = api;
})((function () {
  const meals = ['Breakfast', 'Lunch', 'Afternoon snack', 'Dinner', 'Evening snack', 'Midnight snack'];
  function validDay(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(s)) return false;
    const d = new Date(s + 'T12:00:00Z');
    return Number.isFinite(+d) && d.toISOString().startsWith(s);
  }
  function cameraTime(raw) {
    const m = typeof raw === 'string' && raw.trim().match(/^(\d{4})[:-](\d\d)[:-](\d\d)[ T](\d\d):(\d\d):(\d\d)$/);
    if (!m || +m[4] > 23 || +m[5] > 59 || +m[6] > 59) return null;
    const day = m.slice(1,4).join('-');
    return validDay(day) ? day + 'T' + m.slice(4).join(':') : null;
  }
  function tag(time) {
    if (!time) return null;
    const h = Number(time.slice(11,13));
    return meals[h < 5 ? 5 : h < 11 ? 0 : h < 15 ? 1 : h < 18 ? 2 : h < 22 ? 3 : 4];
  }
  function offset(v) { return typeof v === 'string' && /^[+-](?:0\d|1[0-3]):[0-5]\d$|^[+-]14:00$/.test(v) ? v : null; }
  function metadata(exif) {
    const e = exif || {};
    const takenLocal = cameraTime(e.DateTimeOriginal);
    const validGps = Number.isFinite(e.latitude) && Math.abs(e.latitude)<=90 && Number.isFinite(e.longitude) && Math.abs(e.longitude)<=180;
    return {takenLocal, utcOffset: takenLocal ? offset(e.OffsetTimeOriginal) : null, mealTag: tag(takenLocal),
      latitude: validGps ? e.latitude : null, longitude: validGps ? e.longitude : null};
  }
  return { meals, validDay, cameraTime, tag, offset, metadata };
})());
