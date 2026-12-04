// Run after :app:assembleWebsiteRelease and before publishing the downloads directory.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const output = path.resolve(__dirname, '../android/app/build/outputs/apk/website/release');
const downloads = path.resolve(__dirname, '../../public/downloads');
const metadata = JSON.parse(fs.readFileSync(path.join(output, 'output-metadata.json')));
const manifestPath = path.join(downloads, 'versions.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath));
const info = manifest.apps.foodlog;
const [release] = metadata.elements;
if (metadata.applicationId !== 'xyz.foodlog.app' || metadata.variantName !== 'websiteRelease' ||
    metadata.elements.length !== 1 || release.versionCode !== info.versionCode || release.versionName !== info.versionName) {
  throw new Error('The signed website build must match the release in versions.json.');
}
const name = 'foodlog-' + release.versionName + '.apk';
const apk = fs.readFileSync(path.join(output, release.outputFile));
info.apkUrl = 'https://foodlog.xyz/downloads/' + name;
info.sha256 = crypto.createHash('sha256').update(apk).digest('hex');
info.sizeMB = Math.round(apk.length / 1048576 * 10) / 10;
function publish(file, data) {
  const temp = file + '.tmp-' + process.pid;
  try { fs.writeFileSync(temp,data); fs.renameSync(temp,file); }
  finally { fs.rmSync(temp,{force:true}); }
}
for (const file of [name, 'foodlog-android.apk', 'foodlog.apk']) publish(path.join(downloads,file),apk);
publish(manifestPath, JSON.stringify(manifest,null,2)+'\n');
fs.copyFileSync(path.resolve(__dirname,'../src/data/label-nutrients.cjs'),path.resolve(downloads,'../label-nutrients.js'));
console.log('Staged '+name+' and its release checksum.');
