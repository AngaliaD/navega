# ARCHITECTURE.md —— 桌面端架构地图（AI 改代码前先读这张图）

> 改任何功能前：先在本文件找到模块 → 直接打开对应文件 → 只读那个文件。
> 所有模块文件在 `nga-desktop/src/`，加载顺序见 index.html 末尾。
> 改完必做的四件事见文末「铁律」。

## 文件清单（按加载顺序）

| 文件 | 行数 | 职责 | 改什么来这里 |
|---|---|---|---|
| `smiles.js` | 2 | 表情数据占位 | — |
| `qr.js` | 231 | 二维码生成 | 二维码相关 |
| `store.js` | 39 | 全局业务状态（me/settings/boards/activeFid/activeStid/activeTid/threadPage/readState/listState/hiddenFids/leftMode/lastBoardFid/msgSeen/notiDelCache/pmDelCache/histCache） | 找任何全局状态 |
| `format.js` | 347 | BBCode→HTML：convertNGA / 表情 / img video / esc / fmtTime / tagChips | 帖子内容渲染格式、表情 |
| `board-subs.js` | 141 | 板块列表页数据/分类 | 板块索引、子版块 |
| `checkin.js` | 91 | 签到 | 签到功能 |
| `votes.js` | 120 | 赞/踩：voteHtml / doVote（⚠️ 样式禁区见 RULES） | 投票逻辑 |
| `thread-parse.js` | 172 | 帖子模型：threadModel / decodeEntities / parseHtmlUsers | 帖子数据结构、楼层字段 |
| `skin.js` | 145 | 皮肤/设置应用（THEMES 含 wechat 默认主题） | 皮肤切换、字号 |
| `images.js` | 235 | 图片域：sizeThreadImg / 查看器 / 复制保存（引用块内图跳过缩放） | 图片缩放、查看器 |
| `search.js` | 159 | 搜索面板/结果/历史 | 搜索 |
| `composer.js` | 325 | 发帖/回帖+上传：openComposer / **submitComposer（成功判定 __MESSAGE[3]==200）** / ngaUploadOne / openPostModal 官方编辑器降级 / focusNewPost | 发帖回帖、附件上传、成功后跳新楼 |
| `profile.js` | 702 | 用户资料/标签/历史 | 资料浮窗、打标签 |
| `msg-data.js` | 433 | 消息/提醒数据拉取与轮询 | 通知数据 |
| `msg-ui.js` | 314 | 消息/提醒 UI 弹窗 | 消息界面 |
| `forward.js` | 602 | 转发/长图：backToOp / **goThreadEnd** / fwdTokens / buildForwardHtml / fwdFillReplyQuotes（引用块补齐）/ forwardQuick / copyThreadLink | 转发卡片、长图、返回主楼、跳转楼底 |
| `renderer.js` | ~3620 | **胶水层**：启动 boot、左右栏布局、ngaGet 网络层、loadThreadData/fetchThreadHtml（JSON+网页合并）、openThreadPage 渲染主流程、chatifyBody 切段、postNode、翻页、跳转面板、楼层头（楼主徽章+发帖时间）、工具条按钮绑定 | 启动逻辑、帖子页主流程、楼层渲染 |
| `style.css` | ~2573 | 全部样式（含 body.theme-wechat 微信皮肤规则，末段） | 任何视觉改动 |
| `main.js` | 943 | 主进程：窗口/托盘/老板键、**nga-fetch IPC（WP_UA，form POST）**、cookie 会话、登录窗口 | 窗口行为、网络通道、登录 |
| `preload.js` | 44 | contextBridge API 白名单 | 渲染层可用的原生能力 |
| `login.html` | 189 | 登录窗口页面（四方式切换条） | 登录界面 |
| `logger.js` | 262 | 运行日志 %APPDATA%/Angalia Desktop/logs/app-YYYY-MM-DD.log | 排障时看日志 |

## 常用速查

- **改楼层显示** → renderer.js postNode（DOM）+ thread-parse.js（数据）+ style.css（样式）
- **改皮肤** → skin.js（逻辑）+ style.css（`body.theme-xxx` 限定段）；微信皮肤是默认主题
- **改发帖/回帖** → composer.js submitComposer；⚠️ 成功判定规则见 RULES 第三节（NGA 成功也走 error 通道）
- **改转发长图** → forward.js（fwdTokens 取当前皮肤 CSS 变量）
- **改登录/网络** → ⚠️ 先读 RULES-禁区清单.md（main.js 的 UA 与 header 形状是踩坑定版）
- **状态变量在哪** → store.js
- **排障** → `%APPDATA%/Angalia Desktop/logs/app-今天.log`（composer/votes 有关键动作日志）

## 冒烟测试（一条命令）

```bash
# 先关闭正在运行的 Angalia Desktop（调试端口会被单实例占用）
cd nga-desktop/shot-ck && bash smoke-all.sh
```

9 个探针：coldstart / store / thread-open / composer / skin / quote-thumb / votes / fwd / version。

## 改完必做（铁律）

1. **版本双写**：`package.json` version 与 `src/renderer.js` APP_VERSION 必须一致（关于页只认 APP_VERSION）。
2. 跑冒烟：`cd shot-ck && bash smoke-all.sh`（先关掉正在运行的 app）。
3. 用 `./release.sh "改动说明"` 打包（自动备份 → electron-builder → 拷 dist/versions/ → 更新正式版 exe → 追加 CHANGELOG）。
4. 回退包必须保留在 `dist/versions/Angalia_Desktop_vX.Y.Z.exe`，正式版副本在 `桌面/Angalia/正式版exe/`。
