#!/usr/bin/env bash
# 一条命令出包：版本号 +1 → 同步资源 → 编译 release APK → 复制到 dist/
# 用法：bash build-apk.sh
set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

export JAVA_HOME="$ROOT/build-env/jdk/jdk-17.0.21.1+2"
export PATH="$JAVA_HOME/bin:$PATH"

# 1) 版本号自增（build.gradle + renderer.js 的 APP_VERSION）
node bump-version.js

# 2) 同步 www 到 Android 工程
npx cap sync android >/dev/null

# 3) 编译（release 也走工程内固定签名 keys/ngalive.jks，保证覆盖安装）
( cd "$ROOT/android" && ./gradlew assembleRelease -q )

NAME=$(grep -o 'versionName "[^"]*"' "$ROOT/android/app/build.gradle" | head -1 | sed 's/.*"\(.*\)"/\1/')
OUT="$ROOT/dist/NG.alive手机版_v${NAME}.apk"
cp "$ROOT/android/app/build/outputs/apk/release/app-release.apk" "$OUT"
echo "已生成：$OUT"
ls -l "$OUT"
