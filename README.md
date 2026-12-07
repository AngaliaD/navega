# Navega

第三方 NGA 论坛客户端，含 **Android 手机端** 与 **Windows 桌面端**。原生 JavaScript 编写，无框架、无打包器。

> 非官方项目，与 NGA 玩家社区（bbs.nga.cn）及其运营方无任何关联。仅供个人学习与技术交流使用。

## 两个端

| | 技术栈 | 产物 |
|---|---|---|
| `nga-mobile/` | 原生 JS + Capacitor 6 + Android WebView | APK |
| `nga-desktop/` | Electron 33 | 便携版 EXE |

两端功能对齐：板块浏览、帖子阅读、楼层/引用渲染、图片查看、回复与发帖、私信、签到、三套皮肤（默认 / 微信 / 黄黑）、转发长图。

## 目录结构

```
nga-mobile/
├── www/                        ← 手机端源码（改这里）
│   ├── renderer.js             主渲染逻辑、翻页、帖子列表
│   ├── forward.js              转发长图生成
│   ├── thread-parse.js         帖子解析
│   ├── skin.js                 皮肤/主题
│   └── *.css
├── android/
│   ├── app/build.gradle        版本号在这里
│   └── app/src/main/assets/public/   ← www/ 的副本（打包用，勿直接改）
├── build-apk.sh                打包脚本
└── CHANGELOG.md

nga-desktop/
├── src/
│   ├── main.js                 主进程（窗口、IPC、网络、截图）
│   ├── preload.js              桥接层
│   ├── renderer.js             界面逻辑
│   ├── forward.js              转发长图
│   └── …
├── build/icon.ico              打包图标
└── CHANGELOG.md
```

## 环境要求

- **Node.js** 18 或以上
- **JDK 17**（仅手机端打包需要）
- **Android SDK**（compileSdk 34，仅手机端打包需要）
- **Windows**（桌面端只在 Windows 上验证过）

## 构建：手机端

```bash
cd nga-mobile

# 1) 同步源码到 Android 工程（www/ 是唯一来源，assets/public/ 是副本）
for f in www/*; do cp "$f" "android/app/src/main/assets/public/"; done

# 2) 打包
cd android
./gradlew assembleRelease
# 产物：android/app/build/outputs/apk/release/app-release.apk
```

签名说明：`android/app/build.gradle` 会读取 `android/keys/ngalive.jks`。该证书**不入库**，仓库里没有这个文件时会自动跳过签名、编译出未签名包；要出可安装的正式包，请自备证书并放到该路径，或用环境变量 `NAVE_KS_PASS` / `NAVE_KS_ALIAS` 覆盖默认值。

## 构建：桌面端

```bash
cd nga-desktop
npm install
npm start        # 开发模式运行
npm run dist     # 打包便携版 EXE → dist/Navega Desktop.exe
```

## 版本号约定

改动涉及发版时，三处必须同步递增：

| 位置 | 字段 |
|---|---|
| `nga-mobile/www/renderer.js` | `APP_VERSION` |
| `nga-mobile/android/app/build.gradle` | `versionName` / `versionCode` |
| `nga-desktop/package.json` + `nga-desktop/src/renderer.js` | `version` / `APP_VERSION` |

`versionCode` = 版本号去掉小数点后接尾段，例如 `1.1.4 → 1104`。

## 已知限制

- 客户端通过论坛网页接口获取数据，接口变动会导致功能失效。
- 未登录状态下部分功能（签到、私信、回复）不可用。
- 桌面端转发长图在极少数情况下会出现渲染异常，尚未定位到稳定复现路径。

## 免责声明

本项目为个人自用工具，代码按原样提供。使用本客户端产生的任何后果（包括但不限于账号被封禁、数据丢失）由使用者自行承担。请遵守 NGA 社区的服务条款，不要用于批量抓取、自动化灌水等用途。

## 第三方组件

- [Capacitor](https://capacitorjs.com/) — Apache-2.0
- [Electron](https://www.electronjs.org/) — MIT
- [html2canvas](https://html2canvas.hertzen.com/) — MIT
- [qrcode](https://github.com/soldair/node-qrcode) — MIT

## 许可证

[MIT](LICENSE)
