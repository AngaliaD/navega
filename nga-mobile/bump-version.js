#!/usr/bin/env node
/**
 * 版本号自增：每次打 APK 前跑一次
 *  - android/app/build.gradle : versionCode +1，versionName -> 1.<code>
 *  - www/renderer.js          : APP_VERSION 同步（设置/关于页显示的版本）
 * 用法：node bump-version.js        （自增并写入）
 *       node bump-version.js --show （只打印当前版本）
 */
const fs = require('fs');
const path = require('path');

const gradlePath = path.join(__dirname, 'android/app/build.gradle');
const rendererPath = path.join(__dirname, 'www/renderer.js');

let gradle = fs.readFileSync(gradlePath, 'utf8');
const mCode = gradle.match(/versionCode\s+(\d+)/);
const mName = gradle.match(/versionName\s+"([^"]+)"/);
if (!mCode || !mName) {
  console.error('没在 build.gradle 里找到 versionCode / versionName');
  process.exit(1);
}
const curCode = parseInt(mCode[1], 10);
const curName = mName[1];

if (process.argv.includes('--show')) {
  console.log(`当前版本：${curName} (versionCode ${curCode})`);
  process.exit(0);
}

const nextCode = curCode + 1;
const nextName = '1.' + nextCode;

gradle = gradle.replace(/versionCode\s+\d+/, 'versionCode ' + nextCode);
gradle = gradle.replace(/versionName\s+"[^"]+"/, 'versionName "' + nextName + '"');
fs.writeFileSync(gradlePath, gradle);

let renderer = fs.readFileSync(rendererPath, 'utf8');
renderer = renderer.replace(/const APP_VERSION = '[^']*';/, `const APP_VERSION = '${nextName}';`);
fs.writeFileSync(rendererPath, renderer);

console.log(`版本号：${curName} (${curCode}) -> ${nextName} (${nextCode})`);
