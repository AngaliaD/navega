#!/usr/bin/env bash
# 桌面端一条命令打包发布
# 用法: ./release.sh "本次改动说明"
# 自动完成: 版本双写检查 → 源码备份 → npm run dist → 拷 dist/versions/ → 更新正式版 exe → 追加 CHANGELOG
set -euo pipefail
cd "$(dirname "$0")"

CHANGE="${1:-}"
if [ -z "$CHANGE" ]; then
  echo "用法: ./release.sh \"本次改动说明\""
  exit 1
fi

# ---------- 1) 版本双写检查 ----------
VER_PKG=$(node -e "console.log(require('./package.json').version)")
VER_REN=$(grep -oE "APP_VERSION = '[0-9.]+'" src/renderer.js | grep -oE "[0-9.]+")
if [ "$VER_PKG" != "$VER_REN" ]; then
  echo "❌ 版本双写不一致: package.json=$VER_PKG renderer.js=$VER_REN"
  echo "   先把两处改成同一个版本号再发布"
  exit 1
fi
echo "✓ 版本双写一致: v$VER_PKG"

# 提醒跑冒烟（不强制：需要先关闭正在运行的 app）
echo "ℹ 提醒: 发布前建议先跑 cd shot-ck && bash smoke-all.sh（需先关闭正在运行的 Angalia Desktop）"

# ---------- 2) 源码备份（改动后快照，回退用 dist/versions 旧包） ----------
BK="C:/Users/admin/Desktop/Angalia/源码备份/桌面v${VER_PKG}_$(echo "$CHANGE" | tr ' /' '__')_$(date +%Y-%m-%d)"
mkdir -p "$BK"
cp src/*.js src/*.css src/*.html package.json "$BK/" 2>/dev/null || true
printf '本目录 = v%s 打包时的源码快照（%s）\n回退方式: 用 dist/versions/ 里上一个版本 exe 直接替换正式版\n' "$VER_PKG" "$CHANGE" > "$BK/说明.txt"
echo "✓ 源码快照: $BK"

# ---------- 3) 打包 ----------
echo "→ npm run dist ..."
npm run dist > /tmp/nga-desktop-build.log 2>&1 || { tail -20 /tmp/nga-desktop-build.log; exit 1; }
grep -E "building|signing" /tmp/nga-desktop-build.log | tail -3 || true

# ---------- 4) 归档回退包 + 更新正式版 ----------
DESKTOP_DIR="C:/Users/admin/Desktop/Angalia"
cp "dist/Navega Desktop.exe" "dist/versions/Navega_Desktop_v${VER_PKG}.exe"
cp "dist/Navega Desktop.exe" "$DESKTOP_DIR/正式版exe/Navega Desktop.exe"
cp "dist/Navega Desktop.exe" "$DESKTOP_DIR/正式版exe/Navega_Desktop_v${VER_PKG}_当前正式版.exe"
# 旧"当前正式版"命名副本移入旧版本/
find "$DESKTOP_DIR/正式版exe" -maxdepth 1 -name "Navega_Desktop_v*_当前正式版.exe" ! -name "Navega_Desktop_v${VER_PKG}_当前正式版.exe" -exec mv {} "$DESKTOP_DIR/正式版exe/旧版本/" \; 2>/dev/null || true
echo "✓ 回退包: dist/versions/Navega_Desktop_v${VER_PKG}.exe"
echo "✓ 正式版: $DESKTOP_DIR/正式版exe/Navega Desktop.exe"

# ---------- 5) 追加 CHANGELOG ----------
TODAY=$(date +%Y-%m-%d)
python - "$VER_PKG" "$TODAY" "$CHANGE" <<'EOF'
import io, sys
ver, today, change = sys.argv[1], sys.argv[2], sys.argv[3]
p = 'CHANGELOG.md'
s = io.open(p, encoding='utf-8').read()
entry = f'## v{ver}（{today}）\n- {change}\n'
marker = '\n## v'
i = s.find(marker)
if i < 0:
    i = len(s)
s = s[:i] + '\n' + entry + s[i:].lstrip('\n')
io.open(p, 'w', encoding='utf-8').write(s)
print('✓ CHANGELOG 已追加 v%s' % ver)
EOF

echo ""
echo "🎉 桌面端 v$VER_PKG 发布完成"
