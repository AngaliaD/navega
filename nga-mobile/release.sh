#!/bin/bash
# NG.alive 手机端一键打包发布脚本（v1.0.83 起配套）
# 用法：bash release.sh 1.0.83
# 自动完成：www→assets 同步+cmp 校验 → 版本双写校验 → gradle 打包 → apk 复制 → CHANGELOG 追加
# 发布 apk-share 直链由 AI 调 WorkBuddy 发布工具完成（脚本不碰网络发布）。

set -e
VERSION="$1"
if [ -z "$VERSION" ]; then echo "用法: bash release.sh <版本号>  例: bash release.sh 1.0.83"; exit 1; fi
CODE=$(echo "$VERSION" | awk -F. '{print $1$2$3}')
CODE=$((10#$CODE))

NGA="C:/Users/admin/WorkBuddy/2026-12-02-09-12-40/nga-mobile"
cd "$NGA"

echo "== 1. 版本双写校验 =="
APPV=$(grep -o "const APP_VERSION = '[^']*'" www/renderer.js | cut -d"'" -f2)
GRADV=$(grep -o 'versionName "[^"]*"' android/app/build.gradle | cut -d'"' -f2)
if [ "$APPV" != "$VERSION" ]; then
  sed -i "s/const APP_VERSION = '[^']*'/const APP_VERSION = '$VERSION'/" www/renderer.js
  echo "  renderer.js APP_VERSION: $APPV → $VERSION"
fi
if [ "$GRADV" != "$VERSION" ]; then
  sed -i "s/versionName \"[^\"]*\"/versionName \"$VERSION\"/" android/app/build.gradle
  OLD=$(grep -o 'versionCode [0-9]*' android/app/build.gradle | cut -d' ' -f2)
  sed -i "s/versionCode $OLD/versionCode $CODE/" android/app/build.gradle
  echo "  build.gradle: $GRADV/$OLD → $VERSION/$CODE"
fi

echo "== 2. www → assets 同步 + cmp 校验 =="
for f in $(ls www/*.js www/*.css www/*.html | xargs -n1 basename); do
  cp "www/$f" "android/app/src/main/assets/public/$f"
  cmp -s "www/$f" "android/app/src/main/assets/public/$f" || { echo "DIFF: $f"; exit 1; }
done
echo "  全部一致 ($(ls www | grep -c -E '\.(js|css|html)$') 个文件)"

echo "== 3. 打包 assembleRelease =="
cd android && JAVA_HOME=../build-env/jdk/jdk-17.0.21.1+2 ./gradlew assembleRelease --no-daemon
cd ..

APK="android/app/build/outputs/apk/release/app-release.apk"
[ -f "$APK" ] || { echo "APK 未生成: $APK"; exit 1; }

echo "== 4. 复制 apk =="
SHARE="$NGA/apk-share"
mkdir -p "$SHARE"
cp "$APK" "$SHARE/Angalia_Mobile_v$VERSION.apk"
ls -la "$SHARE/Angalia_Mobile_v$VERSION.apk"

echo "== 5. 清理 apk-share 旧版本（保留当前 + 最近 2 个） =="
cd "$SHARE" && ls -t Angalia_Mobile_v*.apk 2>/dev/null | tail -n +4 | xargs -r rm -f && ls -la *.apk

echo "== 6. CHANGELOG 追加 =="
cd "$NGA"
if ! grep -q "### v$VERSION" CHANGELOG.md; then
  python - "$VERSION" << 'EOF'
import sys, datetime
v = sys.argv[1]
d = datetime.date.today().isoformat()
p = 'CHANGELOG.md'
s = open(p, encoding='utf-8').read()
entry = f"\n### v{v}（{d}）\n- （待补：本次改动说明——由 AI 或用户手工填写）\n"
marker = "## 记录\n"
s = s.replace(marker, marker + entry, 1)
open(p, 'w', encoding='utf-8', newline='').write(s)
print("CHANGELOG.md 已追加 v" + v)
EOF
fi

echo ""
echo "✅ 打包完成: apk-share/Angalia_Mobile_v$VERSION.apk"
echo "下一步（AI 执行）：覆盖发布 apk-share 站点 → 交付直链（必带 ?sharecode=DPEYW3XOHA）"
