# ARCHITECTURE.md —— 手机端架构地图（AI 改代码前先读这张图）

> 改任何功能前：先在本文件找到模块 → 直接打开对应文件 → 只读那个文件。
> 所有模块文件在 `nga-mobile/www/`，加载顺序见 index.html。

## 文件清单（按加载顺序）

| 文件 | 行数 | 职责 | 改什么来这里 |
|---|---|---|---|
| `nga-bridge.js` | 704 | Capacitor 兼容层：fetch/cookie/长图/分享 | ⚠️ 禁区，只加不改 |
| `store.js` | 60 | 核心业务状态（me/settings/boards/activeFid/activeTid/threadPage/readState/listState/hiddenFids/leftMode/lastBoardFid/prof*/composerCtx/msgSeen/notiDelCache/pmDelCache/histCache） | 找任何全局状态 |
| `smiles.js` | 2 | 表情数据占位 | — |
| `qr.js` | 231 | 二维码生成 | 二维码相关 |
| `format.js` | 372 | BBCode→HTML：convertNGA / 表情 EMOJI / img/video html / esc / fmtTime / 用户标签 chip / tryRepairJson | 帖子内容渲染格式、表情、URL 解析 |
| `thread-parse.js` | 590 | 帖子数据解析：loadThreadData / threadModel / fetchThreadHtml / mergeModels / parsePostArgs / 缓存 / 引用索引 / quoteDigest / fillQuotePreviews / jumpToFloor | 帖子数据加载、解析、缓存、跳楼 |
| `skin.js` | 221 | 皮肤/设置应用：applySettings / FISH 全家 / applyPreviewSize / applySidebarScale / readIconFile | 皮肤切换、字号、预览尺寸、摸鱼模式 |
| `board-subs.js` | 708 | 板块列表/图标/订阅/头像：fetchBoardIndex / selectBoard / 无限滚动 / mergeSubThreads / 高清图标 / avatarOf / openSubModal | 板块列表、订阅合并、头像缓存、列表翻页 |
| `renderer.js` | ~3037 | **胶水层**：启动 boot、顶栏/标签栏、$ 助手、ngaGet 网络层、toast/uiConfirm、openThread/openThreadPage 渲染主流程、chatifyBody 切段、postNode、翻页/手势、跳转面板、消息弹窗入口、帮助/关于 | 启动逻辑、帖子页主流程、返回栈、转场 |
| `msg-ui.js` | 534 | 消息/提醒 UI：openMsgModal / renderPmList / renderConv / applyNotiUI / pushNotiCard / markAllMsgRead | 消息弹窗、私信界面、通知卡片 |
| `profile.js` | 877 | 用户资料/历史：openProfile / loadProfileInfo / fetchUserHistory / openUserRecord / openHistoryModal | 资料浮窗、打标签、用户记录 |
| `composer.js` | 362 | 发帖/回帖编辑器+上传：openComposer / submitComposer / ngaUploadOne / openPostModal | 发帖回帖、附件上传、原网页弹窗 |
| `search.js` | 185 | 搜索：doSearch / parseNgaTarget / renderSearchLeft / 搜索历史 | 搜索面板、搜索结果 |
| `votes.js` | 132 | 赞/踩：doVote / voteHtml / refreshVoteCounts（⚠️ 样式禁区见 RULES） | 投票逻辑 |
| `images.js` | 577 | 图片域：sizeThreadImg / 长图查看器 lb 全家 / copyPostImage / savePostImage / 列表预览 | 图片缩放、查看器、保存复制 |
| `forward.js` | 583 | 转发/长图分享：forwardPosts / buildForwardHtml / fwdTokens / copyThreadLink / forwardQuick | 转发卡片、长图、分享 |
| `mobile-ui.js` | 2876 | 手机 UI 层（悬浮球/面板/手势/设置界面等，独立于 renderer） | 悬浮球、移动端专属 UI |

## 常用速查

- **改某条消息的显示** → thread-parse.js（数据）+ renderer.js postNode（DOM）+ ds-a.css / mobile.css（样式）
- **改皮肤** → skin.js（逻辑）+ ds-a.css（皮肤层样式，只 3 套皮肤，规矩见 RULES）
- **改登录** → ⚠️ 先读 RULES-禁区清单.md，NgaLoginBridge 注入时序不许动
- **改通知** → msg-data.js（拉取/轮询）+ msg-ui.js（展示）
- **状态变量在哪** → store.js 统一声明

## 改完必做（铁律）

1. `cp` 改动的 www 文件到 `android/app/src/main/assets/public/` 并 `cmp` 校验
2. 版本双写：`android/app/build.gradle` + `www/renderer.js` 的 APP_VERSION
3. 跑冒烟：`bash C:/Users/admin/WorkBuddy/2026-12-04-18-26-27/shot-ck/smoke-all.sh`（需先起代理 `node proxy-server.js &`）
4. 用 `nga-mobile/release.sh <版本号>` 打包（自动完成 1~3 + gradle + CHANGELOG）
