/* ============================================================
 * store.js —— 核心业务状态收拢（B 方案，v1.0.83 自 renderer.js 搬入）
 * 作用：全 app 的可变业务状态集中在这一个文件，改任何功能找状态只看这里。
 * 规矩：本文件只放「状态声明 + 初始化」，不放任何函数逻辑；
 *      依赖 localStorage，必须在 renderer.js 之前加载（index.html 已排好）。
 * 声明均为全局 let/const（无构建平铺加载，跨 script 共享），renderer.js
 * 等后续文件直接引用，不再重复声明。
 * ============================================================ */

/* ---------- 账号 ---------- */
let me = null;              // {uid, nick}

/* ---------- 板块列表 ---------- */
/* 首次安装默认板块（2026-12-07 按用户指定顺序，9 个）。
   fid 来源：forum.php 全量目录按官方名精确核对；网事杂谈 -7 只在 CDN 快照里。
   注意「英雄联盟 Let′s Gank」用的是撇号 ′(U+2032)，不是普通单引号。 */
const DEFAULT_BOARDS = [
  { fid: -152678, name: '英雄联盟 Let′s Gank' },
  { fid: 660, name: 'LOL云顶之弈' },
  { fid: 681, name: '英雄联盟手游' },
  { fid: -576177, name: '影音讨论区' },
  { fid: 436, name: '消费电子 IT新闻' },
  { fid: 334, name: 'PC软硬件' },
  { fid: -7, name: '网事杂谈' },
  { fid: 570, name: '优惠信息 购物指南' },
  { fid: 498, name: '二手交易' }
];
let boards = JSON.parse(localStorage.getItem('ngaBoards') || 'null') || DEFAULT_BOARDS.slice();

/* ---------- 设置（默认值 + 从 localStorage 恢复） ---------- */
/* 全新安装的默认设置：微信皮肤、正文 15px、关闭/最小化缩到托盘 */
/* api = 接入点域名（论坛主接口），默认 bbs.nga.cn，设置页可改可恢复 */
const SETTINGS_DEFAULTS = { theme: 'chatfull', fs: 19, iconSize: 42, minToTray: true, preview: true, previewScale: 1, imgScale: 1, sidebarScale: 1, lastSaveDir: '', autoPage: true, api: 'https://bbs.nga.cn' };
let settings = Object.assign({}, SETTINGS_DEFAULTS, JSON.parse(localStorage.getItem('ngaSettings') || 'null') || {});

/* ---------- 当前浏览位置 ---------- */
let activeFid = null;
let activeTid = null;
let threadPage = 1;
let readState = null;       // 帖子内容无限滚动状态 {tid, page, totalPages, loading, per}
let listState = null;       // 帖子列表无限滚动状态 {fid, page, totalPages, loading, per}

/* ---------- 偏好 ---------- */
let hiddenFids = new Set(); // 隐藏的版区（ngaHideSubF）
let leftMode = 'board';     // 左栏视图：板块 / 搜索 / 我的发言
let lastBoardFid = null;    // 上次进入的版区

/* ---------- 用户资料浮窗 ---------- */
let profCurrentUid = null;
let profTab = 'info';
let profHistory = { topics: null, replies: null };

/* ---------- 发帖 / 回帖编辑器 ---------- */
let composerCtx = null;

/* ---------- 消息 / 提醒 ---------- */
let msgSeen = null;                       // 已读提醒去重（ngaMsgSeen）
let notiDelCache = null, pmDelCache = null; // 提醒/私信删除记录（ngaNotiDel / ngaPmDel）

/* ---------- 缓存 ---------- */
const histCache = new Map();  // 用户记录请求缓存（60 秒），防 NGA 风控 503
