const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.join(__dirname, '..');
function read(file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}
function loadTypescript(file) {
  const js = ts.transpileModule(read(file), {compilerOptions: {module: ts.ModuleKind.CommonJS}}).outputText;
  const exports = {};
  new Function('exports', js)(exports);
  return exports;
}
const { redirectSystemPath } = loadTypescript('src/app/+native-intent.tsx');
const { parseAuthCallback } = loadTypescript('src/data/auth-callback.ts');
const { extractExpoPathFromURL } = require('expo-router/build/fork/extractPathFromURL');
const payload = new URLSearchParams({token:'test-session', name:'Zoë & Co. 100%', email:'test+tag@example.test'});
for (const initial of [true, false]) {
  for (const suffix of ['?' + payload, '#' + payload, '?' + payload + '#' + payload]) {
    const target = redirectSystemPath({path:'foodlog://auth' + suffix, initial});
    const route = extractExpoPathFromURL([], target);
    assert.equal(route.split('?')[0], 'auth');
    assert.equal(parseAuthCallback(target).user.name, payload.get('name'));
    assert.equal(parseAuthCallback(target).token, 'test-session');
  }
}
assert.equal(redirectSystemPath({path:'foodlog://foods',initial:true}), 'foodlog://foods');
const filters = JSON.parse(read('app.json')).expo.android.intentFilters;
for (const host of ['foodlog.xyz', 'www.foodlog.xyz']) {
  const data = filters.flatMap(f=>f.data).filter(d=>d.host===host);
  const matches = urlPath => data.some(d=> d.path === urlPath || (d.pathPrefix && urlPath.startsWith(d.pathPrefix)) || (!d.path && !d.pathPrefix));
  for(const route of ['/mobile-signin.html','/api/auth/google','/downloads/foodlog.apk']) assert.equal(matches(route),false,host+route);
  for(const route of ['/','/foods','/food/123','/day/2026-12-01']) assert.equal(matches(route),true,host+route);
}
console.log('Google callback and Expo App Link regressions passed.');
