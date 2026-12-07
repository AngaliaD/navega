/* ============================================================
 * store.js —— 全局业务状态唯一存放处（B 优化，2026-12-06）
 * ------------------------------------------------------------
 * 这里只放「软件现在处于什么状况」的变量：账号 / 位置 / 列表 / 消息。
 * 常量与配置（API 地址、主题表、表情表、消息轮询参数等）仍在 renderer.js。
 * 读写用法与原来完全一致（直接用变量名），不要另开副本。
 * 加载顺序：smiles.js → qr.js → store.js → renderer.js
 * ============================================================ */

/* ---------- 账号与设置 ---------- */
let me = null;               // 当前登录用户 {uid, nick}；未登录为 null
let settings;                // 用户设置（renderer.js 里按 SETTINGS_DEFAULTS 初始化）

/* ---------- 板块与列表 ---------- */
let boards;                  // 板块列表（renderer.js 里按 DEFAULT_BOARDS 初始化）
let hiddenFids = new Set();  // 用户隐藏的板块 fid 集合
let leftMode = 'board';      // 左栏视图模式：board 板块 / search 搜索 / mine 我的发言
let lastBoardFid = null;     // 左栏最近一次所在的板块
let listState = null;        // 帖子列表无限滚动状态 {fid, page, totalPages, loading, per}

/* ---------- 当前浏览位置 ---------- */
let activeFid = null;        // 当前板块 fid
let activeStid = null;       // 合集(stid)视图：此时 activeFid 为 null，分页/刷新都走 stid
let activeTid = null;        // 当前打开的帖子 tid
let threadPage = 1;          // 帖子当前页码
let readState = null;        // 帖子内容无限滚动状态 {tid, page, totalPages, loading, per}

/* ---------- 消息与通知 ---------- */
let msgSeen = null;          // 已读提醒去重（本地记录，避免重复弹同一条）
let notiDelCache = null, pmDelCache = null; // 消息删除 / 全部已读的本地记录

/* ---------- 缓存 ---------- */
const histCache = new Map(); // 用户记录请求缓存（60 秒），防资料浮窗与左栏同时请求触发风控 503

/* ---------- 浮窗 / 编辑器上下文 ---------- */
let profCurrentUid = null;   // 资料浮窗当前查看的用户 uid
let profTab = 'info';        // 资料浮窗当前页签
let profHistory = { topics: null, replies: null }; // 资料浮窗历史数据
let composerCtx = null;      // 发帖 / 回帖编辑器当前上下文
