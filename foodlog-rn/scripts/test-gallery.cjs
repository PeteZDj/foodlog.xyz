const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../src/app/add.tsx'), 'utf8');
const file = ts.createSourceFile('add.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const picker = file.statements.find(s => ts.isFunctionDeclaration(s) && s.name?.text === 'pickImage');
const script = ts.transpile(picker.getText(file), {target: ts.ScriptTarget.ES2022});
test('gallery and Files need only the selected image grant', async () => {
  const calls = [];
  const pick = vm.runInNewContext(script + ';pickImage', {
    Platform:{OS:'android',Version:35},ImagePicker: { launchImageLibraryAsync: async opts => {
      calls.push(opts.legacy);
      return {canceled:false,assets:[{uri:'content://selected',width:800,height:1600}]};
    } },
    manipulateAsync: async (uri, actions) => {
      assert.equal(uri, 'content://selected');
      assert.equal(actions[0].resize.height,1024);
      return {base64:'test'};
    }, SaveFormat:{JPEG:'jpeg'},
  });
  for (const files of [false,true]) assert.equal(await pick(false,files),'data:image/jpeg;base64,test');
  assert.deepEqual(calls,[false,true]);
});
test('cancel is quiet and camera denial gives an actionable message', async () => {
  const pick = vm.runInNewContext(script+';pickImage',{Platform:{OS:'android',Version:35},ImagePicker:{
    launchImageLibraryAsync:async()=>({canceled:true}), requestCameraPermissionsAsync:async()=>({granted:false}),
  }});
  assert.equal(await pick(false,false),null);
  await assert.rejects(pick(true,false),/Allow camera/);
});

test('Android 10 requests gallery access and the Files fallback works after denial',async()=>{
  let granted=false,asked=0;
  const pick=vm.runInNewContext(script+';pickImage',{Platform:{OS:'android',Version:29},PermissionsAndroid:{
    PERMISSIONS:{READ_EXTERNAL_STORAGE:'storage'},RESULTS:{GRANTED:'granted'},check:async()=>false,request:async()=>{asked++;return granted?'granted':'denied';}
  },ImagePicker:{launchImageLibraryAsync:async(opts)=>{assert.equal(opts.legacy,true);return {canceled:true};}}});
  await assert.rejects(pick(false,false),/Browse files/);
  assert.equal(await pick(false,true),null);assert.equal(asked,1);
  granted=true;assert.equal(await pick(false,false),null);assert.equal(asked,2);
});
