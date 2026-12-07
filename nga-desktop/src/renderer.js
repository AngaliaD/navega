/* ================= NGA 客户端 - 渲染逻辑 v1.8 ================= */

const $ = (sel) => document.querySelector(sel);

/* ---------- 运行日志（渲染层） ---------- */
/* 主进程会统一写文件、脱敏、按天切分；这里只负责把事件送过去。
 * 关闭日志时直接短路，不做无用的 IPC。 */
let logEnabled = true;
try {
  window.nga.getLogSettings().then(st => { if (st) logEnabled = !!st.enabled; }).catch(() => {});
} catch (e) {}
function LOGX(level, tag, msg, extra) {
  if (!logEnabled) return;
  try { window.nga.logEvent(level, tag, msg, extra); } catch (e) {}
}
window.addEventListener('error', (ev) => {
  const err = ev && (ev.error || ev);
  LOGX('error', 'ui', '脚本错误：' + (err && err.message || ev && ev.message || 'unknown'), {
    src: ev && ev.filename ? String(ev.filename).split('/').pop() : '',
    line: ev && ev.lineno, col: ev && ev.colno,
    stack: err && err.stack ? String(err.stack).slice(0, 1200) : ''
  });
});
window.addEventListener('unhandledrejection', (ev) => {
  const r = ev && ev.reason;
  LOGX('error', 'ui', '未处理的 Promise 拒绝：' + String(r && r.message || r), {
    stack: r && r.stack ? String(r.stack).slice(0, 1200) : ''
  });
});

/* 接入点域名：默认 bbs.nga.cn，设置页可改（设置 → 接入点域名）。
 * 此时 settings 还没初始化（在下方），先直接读 localStorage；settings 就绪后再回写同步。
 * API 是全局 let，改完设置立即生效；主进程经 setApiDomain 同步（cookie/延迟监测跟随）。 */
const API_DEFAULT = 'https://bbs.nga.cn';
function normalizeApiUrl(v) {
  let s = String(v == null ? '' : v).trim();
  if (!s) return API_DEFAULT;
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  return s.replace(/\/+$/, '');
}
let API = (() => {
  try {
    const s = JSON.parse(localStorage.getItem('ngaSettings') || 'null');
    return normalizeApiUrl(s && s.api);
  } catch (e) { return API_DEFAULT; }
})();
const INDEX_URL = 'https://img4.nga.cn/proxy/cache_attach/bbs_index_data.js';
const SMILE_BASE = 'https://img4.nga.cn/ngabbs/post/smile/';
const APP_VERSION = '1.0.42';
/* 正文渲染缓存：同一楼来回滚动/重渲染时不重复跑 40+ 次正则。
 * key 带 renderEpoch + 正文指纹：改皮肤/摸鱼设置整批作废；编辑楼层后
 * 同一 pid 的 content 变了也必须重新渲染（key 只带 pid 时，编辑后刷新
 * 仍显示旧正文，重启才恢复——1.0.39 前的坑） */
let renderEpoch = 0;
const BODY_CACHE = new Map();
function invalidateBodyCache() { renderEpoch++; BODY_CACHE.clear(); }
function bodyHash(s) {
  s = s || '';
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}
function convertCached(p) {
  const base = p.pid ? 'p' + p.pid : 'l' + (p.lou == null ? '' : p.lou) + '_' + (p._tid || activeTid || '');
  const key = base + '#' + renderEpoch + '#' + bodyHash(p.content);
  const hit = BODY_CACHE.get(key);
  if (hit !== undefined) return hit;
  const out = convertNGA(p.content);
  if (BODY_CACHE.size > 900) BODY_CACHE.clear();
  BODY_CACHE.set(key, out);
  return out;
}
/* 皮肤顺序：微信（默认）→ NGA 黄 → NGA 黄·全局 → WPS 表格 */
const THEMES = ['wechat', 'yellow', 'yellowfull', 'wps'];
const FISH_DEFAULTS = { master: false, custom: false, noSmile: true, alias: true, imgPh: true, mono: true, title: false, hideAv: false, icon: false, iconId: 'wps', iconData: '', customDoc: '客户资料' };
const FISH_FLAGS = ['noSmile', 'alias', 'imgPh', 'mono', 'title', 'hideAv', 'icon'];
/* 运行时摸鱼状态镜像（跟随任务栏当前显示的标题/图标，供桌面快捷方式使用） */
const FISH_RUNTIME = { lastDoc: '', lastIcon: false };
const FISH_ID_KEY = { fishTitle: 'title', fishMono: 'mono', fishAlias: 'alias', fishImgPh: 'imgPh', fishNoSmile: 'noSmile', fishHideAv: 'hideAv', fishIcon: 'icon' };
/* 图标替换可选图标（assets/fish/*.png） */
const FISH_ICONS = [
  { id: 'wps', name: '绿色表格' },
  { id: 'excel', name: '电子表格' },
  { id: 'word', name: '蓝色文档' },
  { id: 'ppt', name: '演示文稿' },
  { id: 'pdf', name: 'PDF' },
  { id: 'txt', name: '记事本' },
  { id: 'folder', name: '文件夹' },
  { id: 'calc', name: '计算器' },
  { id: 'mail', name: '邮件' },
  { id: 'browser', name: '浏览器' }
];
/* 假窗口标题候选（摸鱼模式） */
const FISH_DOCS = ['三季度报表.xlsx', '年度总结v3.xlsx', '库存盘点表.xlsx', '销售数据统计.xlsx', '项目进度表.xlsx', '月度对账单.xlsx', '客户信息汇总.xlsx'];
/* 用户名脱敏假名池（按 uid 哈希固定映射，同一个人在任何帖子都是同一个假名） */
const FISH_NAMES = ['张伟', '李娜', '王芳', '刘洋', '陈静', '杨帆', '赵磊', '周婷', '吴强', '徐敏',
  '孙杰', '马丽', '朱军', '胡斌', '郭霞', '何平', '高远', '林悦', '罗成', '郑洁',
  '梁晨', '宋佳', '唐磊', '韩雪', '冯军', '曹颖', '彭飞', '董洁', '袁媛', '蒋涛'];
/* 首次安装默认板块（2026-12-07 按用户指定顺序，9 个，与手机端 v1.1.0 一致）。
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

/* ---------- 状态 ---------- */
boards = JSON.parse(localStorage.getItem('ngaBoards') || 'null') || DEFAULT_BOARDS.slice();
/* 全新安装的默认设置：微信皮肤、正文 15px、关闭/最小化缩到托盘 */
const SETTINGS_DEFAULTS = { theme: 'wechat', fs: 15, minToTray: true, previewScale: 1, imgScale: 1, sidebarScale: 1, imgLogic: 'mine', lastSaveDir: '' };
/* 列表预览图基准尺寸（宽, 高, 内边距）：大小由倍率统一调节，不再分小/中/大档 */
const PREVIEW_BASE = [92, 66, 104];
settings = Object.assign({}, SETTINGS_DEFAULTS, JSON.parse(localStorage.getItem('ngaSettings') || 'null') || {});
/* 接入点域名：以 API 初始化结果为准（已归一化），并同步给主进程 */
settings.api = API;
if (window.nga && window.nga.setApiDomain) window.nga.setApiDomain(API);
settings.fs = Number(settings.fs) || SETTINGS_DEFAULTS.fs;
settings.minToTray = settings.minToTray !== false;
if (settings.theme === 'excel') settings.theme = 'wps'; // Excel 皮肤已移除，老配置迁移为 WPS
// v2.3：默认皮肤改为「微信聊天」，深蓝皮肤下线，老配置一次性迁移（含上次 NGA 黄迁移的遗留）
if (!localStorage.getItem('ngaThemeMigrated')) {
  settings.theme = 'wechat';
  localStorage.setItem('ngaThemeMigrated', '1');
}
if (!THEMES.includes(settings.theme)) settings.theme = 'wechat';
/* 图片显示逻辑：mine=永远原图（默认）；official=按发帖人选的缩略图档位显示（官方网页行为） */
if (settings.imgLogic !== 'official') settings.imgLogic = 'mine';
if (!localStorage.getItem('ngaThemeV3')) {
  // 深蓝已下线；NGA 黄此前是强制默认值，一并切到新的默认皮肤「微信聊天」
  if (settings.theme === 'blue' || settings.theme === 'yellow') settings.theme = 'wechat';
  localStorage.setItem('ngaThemeV3', '1');
}
if (!settings.fish || typeof settings.fish !== 'object') {
  settings.fish = { ...FISH_DEFAULTS };
} else {
  settings.fish = { ...FISH_DEFAULTS, ...settings.fish };
}
/* v1.9.2：老配置 hideAvatar 迁移已移除——「WPS 皮肤隐藏头像」默认不勾选，
 * 只有用户手动勾选 / 自定义摸鱼开关记住的勾选 / 摸鱼总开关全开时才勾选 */
if (!settings.fish.customSubs || typeof settings.fish.customSubs !== 'object') settings.fish.customSubs = {};
/* v1.9.7 → 1.1.5：窗口标题 / 图标替换不再首次默认开启，只落一次性标记；
 * 想要的人自己在设置里勾，不替用户改窗口标题和图标 */
if (!localStorage.getItem('ngaFishGlobalDefault')) {
  localStorage.setItem('ngaFishGlobalDefault', '1');
  saveSettings();
}
if (!localStorage.getItem('ngaHideAvReset')) {
  if (!(settings.fish.master || settings.fish.custom) && !settings.fish.customSubs.hideAv) settings.fish.hideAv = false;
  localStorage.setItem('ngaHideAvReset', '1');
}
/* 图片显示倍率（帖子图片 0.5~2，默认 1.3）、列表预览图倍率（0.5~2，默认 1.0）、侧栏宽度倍率（0.5~2，默认 1.0） */
const clampScale = (v, d) => { v = Number(v); if (!isFinite(v)) v = d; return Math.min(2, Math.max(0.5, Math.round(v * 10) / 10)); };
settings.imgScale = clampScale(settings.imgScale, 1);
settings.previewScale = clampScale(settings.previewScale, 1);
settings.sidebarScale = clampScale(settings.sidebarScale, 1);
/* 1.9.4：显示倍率改以 1.0× 为基准（1.0× 沿用之前的 1.3× 实际尺寸），
 * 老配置里的 1.3 需要一次性重置成 1.0，否则界面会显示 1.3× */
if (!localStorage.getItem('ngaImgScaleReset')) {
  settings.imgScale = 1;
  localStorage.setItem('ngaImgScaleReset', '1');
}
if (typeof settings.lastSaveDir !== 'string') settings.lastSaveDir = '';
/* activeFid / activeStid / activeTid / threadPage / readState / listState / hiddenFids / me
 * 已收拢到 store.js（业务状态唯一存放处） */
let openSeq = 0;
let pickerCache = null;
let searchTimer = null;
const reqCache = new Map();

function saveBoards() { localStorage.setItem('ngaBoards', JSON.stringify(boards)); }
function saveSettings() { localStorage.setItem('ngaSettings', JSON.stringify(settings)); }
function iconUrl(fid) { return `https://img4.nga.cn/proxy/cache_attach/ficon/${fid}u.png`; }
// fmtTime() 已搬至 format.js
// esc() 已搬至 format.js
/* 只解常见 HTML 实体（NGA 的 subject 里常有 &#39; &amp; 等）。
 * 不用 innerHTML 解析，避免正文里裸的 < > 被当标签吞掉 */
// decodeLite() 已搬至 format.js
/* 标题里的 [板块名]/[分类] 前缀做减浅显示，与正文标题区分 */
// fmtSubject() 已搬至 format.js
/* 轻提示：默认底部居中；传入 anchor（元素）时出现在它的左上角，
 * 1.5 秒内线性淡出（v1.10：复制帖子链接等就地反馈，不再跑到左下角）。 */
function toast(msg, ms = 2200, anchor) {
  const t = $('#toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(t._timer);
  clearTimeout(t._fadeTimer);
  const anchored = !!(anchor && anchor.getBoundingClientRect);
  t.classList.toggle('toast-anchor', anchored);
  if (anchored) {
    const r = anchor.getBoundingClientRect();
    // 先归零量一次尺寸，再按「气泡左下角贴触发元素左上角」定位并夹在窗口内
    t.style.left = '0px'; t.style.top = '0px';
    const tw = t.offsetWidth, th = t.offsetHeight;
    let x = r.left;
    let y = r.top - th - 8;
    if (y < 8) y = Math.min(window.innerHeight - th - 8, r.bottom + 8);
    x = Math.max(8, Math.min(x, window.innerWidth - tw - 8));
    t.style.left = Math.round(x) + 'px';
    t.style.top = Math.round(Math.max(8, y)) + 'px';
  } else {
    t.style.left = ''; t.style.top = ''; t.style.bottom = '';
  }
  // 先无过渡地显示，再按不同场景淡出：锚定款 1.35s 慢淡，普通款收尾 260ms
  t.style.transition = 'none';
  t.style.opacity = '1';
  void t.offsetWidth;
  const fadeStart = anchored ? 120 : Math.max(0, ms - 260);
  const fadeMs = anchored ? 1350 : 260;
  t.style.transition = `opacity ${fadeMs}ms linear`;
  t._fadeTimer = setTimeout(() => {
    t.style.opacity = '0';
    t._timer = setTimeout(() => {
      t.classList.add('hidden');
      t.style.opacity = '';
      t.style.transition = '';
    }, fadeMs + 30);
  }, fadeStart);
}

/* 主题化确认框（跟随当前皮肤配色） */
let confirmResolve = null;
function uiConfirm(msg) {
  return new Promise(res => {
    confirmResolve = res;
    $('#confirmMsg').textContent = msg;
    $('#confirmModal').classList.remove('hidden');
    setTimeout(() => $('#confirmOk').focus(), 30);
  });
}
function settleConfirm(v) {
  $('#confirmModal').classList.add('hidden');
  if (confirmResolve) { const r = confirmResolve; confirmResolve = null; r(v); }
}
function resetPager() {
  $('#tpInfo').textContent = '-';
  $('#tpPrev').disabled = true;
  $('#tpNext').disabled = true;
}

/* ---------- 匿名 ID 转换（官方算法，5 组测试向量验证） ---------- */
const ANONY_T1 = '甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥';
const ANONY_T2 = '王李张刘陈杨黄吴赵周徐孙马朱胡林郭何高罗郑梁谢宋唐许邓冯韩曹曾彭萧蔡潘田董袁于余叶蒋杜苏魏程吕丁沈任姚卢傅钟姜崔谭廖范汪陆金石戴贾韦夏邱方侯邹熊孟秦白江阎薛尹段雷黎史龙陶贺顾毛郝龚邵万钱严赖覃洪武莫孔汤向常温康施文牛樊葛邢安齐易乔伍庞颜倪庄聂章鲁岳翟殷詹申欧耿关兰焦俞左柳甘祝包宁尚符舒阮柯纪梅童凌毕单季裴霍涂成苗谷盛曲翁冉骆蓝路游辛靳管柴蒙鲍华喻祁蒲房滕屈饶解牟艾尤阳时穆农司卓古吉缪简车项连芦麦褚娄窦戚岑景党宫费卜冷晏席卫米柏宗瞿桂全佟应臧闵苟邬边卞姬师和仇栾隋商刁沙荣巫寇桑郎甄丛仲虞敖巩明佘池查麻苑迟邝';
// anonyName() 已搬至 format.js
// prettyName() 已搬至 format.js

/* ---------- 用户标签 ---------- */
function getUserTags() { return JSON.parse(localStorage.getItem('ngaUserTags') || '{}'); }
function saveUserTags(t) { localStorage.setItem('ngaUserTags', JSON.stringify(t)); }
function tagsOf(uid) { return getUserTags()[String(uid)] || []; }
function tagChipsHtml(uid) {
  const tags = tagsOf(uid);
  if (!tags.length) return '';
  return tags.map(t => `<span class="tag-chip">${esc(t)}</span>`).join('');
}

/* ---------- 皮肤与字号 + 摸鱼模式 ---------- */
// 摸鱼功能：窗口标题替换 / 图标替换对所有皮肤可用，其余（脱敏/占位/文字图标…）仅 WPS 皮肤
const FISH_GLOBAL = ['title', 'icon'];
// fishAvailable() 已搬至 skin.js
// fishOn() 已搬至 skin.js
// fishAnyOn() 已搬至 skin.js
// aliasName() 已搬至 skin.js
/* 顶层图片显示：摸鱼模式下变占位符，点击弹出查看 */
// imgHtml() 已搬至 format.js
// syncFishIconGrid() 已搬至 skin.js
// applyFishUI() 已搬至 skin.js
/* 摸鱼区控件可用性（v2.4）：
 * - 窗口标题 / 图标替换：所有皮肤都能勾选（总开关开启时锁定）
 * - 其余细化项：仅 WPS 皮肤可用
 * - 总开关开启：子开关全部勾选并锁定（取消总开关即可解锁） */
// syncFishControls() 已搬至 skin.js
// applyPreviewSize() 已搬至 skin.js
/* 编辑成功后作废该帖的 60s 请求缓存，保证之后从任何入口重进帖子都拿到新内容 */
function invalidateThreadCache(tid) {
  if (tid == null) return;
  try {
    for (const k of Array.from(reqCache.keys())) {
      if (k.includes('read.php') && new RegExp(`tid=${tid}(&|$)`).test(k)) reqCache.delete(k);
    }
  } catch (e) {}
}

/* 左侧侧栏宽度倍率：0.5~2.0（默认 1.0 = 400px），改 CSS 变量即时生效 */
// applySidebarScale() 已搬至 skin.js
// applySettings() 已搬至 skin.js

/* ---------- 数据请求（缓存 + 容错解析 + 截断修复） ---------- */
async function ngaGet(path, params, opts = {}) {
  const qs = Object.entries(params || {})
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  /* noCache 请求追加 __r 时间戳：穿透 NGA CDN 的按节点缓存
     （Cdn Cache Server 会按 URL 缓存，编辑帖子后同一 URL 可能仍命中旧节点副本，
     官方网页用的是不同 URL 所以看不到这个问题；__r 不影响接口行为） */
  const url = `${API}/${path}?${qs}&__output=11${opts.noCache ? `&__r=${Date.now()}` : ''}`;
  if (!opts.noCache) {
    const c = reqCache.get(url);
    if (c && Date.now() - c.t < 60000) return c.data;
  }
  const fetchText = async () => {
    const res = await window.nga.fetch(url);
    if (!res.ok && res.status !== 200) throw new Error(`请求失败 (HTTP ${res.status})`);
    let body = (res.body || '').replace(/^\uFEFF/, '').trim();
    const m = body.match(/^window\.script_muti_get_var_store\s*=\s*([\s\S]*?);?$/);
    if (m) body = m[1];
    return body;
  };
  const t0 = performance.now();
  let body = await fetchText();
  let json = null, truncated = false;
  try {
    json = JSON.parse(body);
  } catch (e) {
    LOGX('warn', 'net', '接口返回被截断，走修复+网页合并', {
      path, params, bytes: body.length, ms: Math.round(performance.now() - t0)
    });
    // 服务端是在「附件字段」处物理截断的（同一帖每次断在同一位置），重试没有意义，
    // 直接修复出已完整的楼层并标记 __TRUNC，由 loadThreadData 用网页版补齐，省一次往返
    json = tryRepairJson(body);
    truncated = true;
  }
  if (!json) {
    const err = new Error('NGA 返回数据不完整');
    err.code = 'PARSE';
    throw err;
  }
  if (json.error) {
    const msg = Object.values(json.error)[0] || '请求出错';
    LOGX('warn', 'net', '接口返回错误：' + String(msg).slice(0, 200), { path, params });
    const err = new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
    if (/登录|未登录|登陆|expired|302/i.test(err.message)) err.code = 'LOGIN';
    if (/威望|搜索/.test(err.message)) err.code = 'PERM';
    throw err;
  }
  const data = json.data || json;
  if (truncated) {
    // 标记：数据被服务端截断（不写缓存，交给上层决定重试/网页解析）
    try { Object.defineProperty(data, '__TRUNC', { value: true, enumerable: false, configurable: true }); } catch (e) { data.__TRUNC = true; }
  } else {
    reqCache.set(url, { t: Date.now(), data });
  }
  return data;
}

/* 找最后一个「完整闭合的值」的位置：用它截断可以丢掉被切了一半的楼层对象，
 * 避免出现「没有 content / 没有 lou / 时间是字符串」的残缺楼层（v2.3 修复） */
// lastSafeCut() 已搬至 format.js
// tryRepairJson() 已搬至 format.js

/* GBK 静态目录（CDN 快照）。缺点：快照滞后，缺 forum.php 里的新板块/改名板块。
   只当兜底 / 补分类用，主清单走 forum.php（与移动端 v1.0.12 同款双来源）。 */
async function fetchCdnBoardIndex() {
  const res = await window.nga.fetch(INDEX_URL, { raw: true });
  if (!res.ok || !res.b64) throw new Error(`目录加载失败 (HTTP ${res.status})`);
  const bytes = Uint8Array.from(atob(res.b64), c => c.charCodeAt(0));
  const txt = new TextDecoder('gbk').decode(bytes);
  const m = txt.match(/window\.script_muti_get_var_store\s*=\s*([\s\S]*?);?\s*$/);
  if (!m) throw new Error('目录数据格式异常');
  const root = JSON.parse(m[1]).data['0'];
  const items = [];
  const seen = new Set();
  (function walk(node, cat) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(n => walk(n, cat)); return; }
    if (node.fid != null && node.name && !node.denied) {
      const fid = Number(node.fid);
      if (!seen.has(fid)) { seen.add(fid); items.push({ fid, name: node.name, parent: cat }); }
    }
    Object.values(node).forEach(v => walk(v, cat));
  })(root.all, '');
  return items;
}

/* 官方全站清单：forum.php?__output=11&page=N，每页 100 条，8 页 797 个板块。
   游客也能拿到名字，够做目录用。并发 4 页，遇到空页/不足一页即停。 */
async function fetchForumBoardPages() {
  const out = [], seen = new Set();
  const PER = 100, MAX_PAGE = 12, CONC = 4;
  async function fetchPage(p) {
    const res = await window.nga.fetch('https://bbs.nga.cn/forum.php?__output=11&page=' + p);
    if (!res || !res.ok) return null;
    let j = null;
    try { j = JSON.parse(String(res.body || '').replace(/^\uFEFF/, '').trim()); } catch (e) { return null; }
    const d = j && j.data;
    return Array.isArray(d) ? d : null;
  }
  for (let p = 1; p <= MAX_PAGE; p += CONC) {
    const pages = await Promise.all(Array.from({ length: Math.min(CONC, MAX_PAGE - p + 1) }, (_, k) => fetchPage(p + k)));
    let stop = false;
    for (const d of pages) {
      if (!d) continue;
      if (!d.length) { stop = true; break; }
      for (const x of d) {
        const fid = Number(x && x.fid);
        if (!Number.isFinite(fid) || fid === 0 || !x.name || seen.has(fid)) continue;
        seen.add(fid);
        out.push({ fid, name: String(x.name) });
      }
      if (d.length < PER) { stop = true; break; }
    }
    if (stop) break;
  }
  return out;
}

/* 目录统一入口：forum.php 全量 ∪ CDN 快照，结果缓存 3 天（移动端 v1.0.12 同款修复）。
   - forum.php 名字最新、含新板块，但不含「网事杂谈」fid -7 等综合大区板块；
   - CDN 快照有 -7 等老板块，但名字滞后（-343809 还叫「寂寞的车」）。
   按 fid 取并集：forum 名字优先覆盖，CDN 只补 forum 没有的 fid。 */
const BOARD_DIR_CACHE = 'ngaBoardDirV3';
async function fetchBoardIndex() {
  let cached = null;
  try { cached = JSON.parse(localStorage.getItem(BOARD_DIR_CACHE) || 'null'); } catch (e) {}
  if (cached && Array.isArray(cached.items) && cached.items.length &&
      Date.now() - (Number(cached.ts) || 0) < 3 * 864e5) {
    rememberBoardNames(cached.items);
    return cached.items;
  }
  const [forum, cdn] = await Promise.all([
    fetchForumBoardPages().catch(() => []),
    fetchCdnBoardIndex().catch(() => [])
  ]);
  const merged = new Map();
  const put = (b, overwriteName) => {
    const fid = Number(b && b.fid);
    const name = b && b.name ? String(b.name) : '';
    if (!Number.isFinite(fid) || !name) return;
    const cur = merged.get(fid);
    if (!cur) { merged.set(fid, { fid, name, parent: b.parent || '' }); return; }
    if (overwriteName) cur.name = name;
    if (!cur.parent && b.parent) cur.parent = b.parent;
  };
  (forum || []).forEach(b => put(b, true));   /* 主清单：顺序 = forum 顺序，名字最新 */
  (cdn || []).forEach(b => put(b, false));    /* 只补 forum 缺失的 fid（如 -7 网事杂谈） */
  let items = Array.from(merged.values());
  if (!items.length && cached && Array.isArray(cached.items)) items = cached.items;
  if (items.length) {
    try { localStorage.setItem(BOARD_DIR_CACHE, JSON.stringify({ ts: Date.now(), items })); } catch (e) {}
  }
  rememberBoardNames(items);
  return items;
}

/* 全站 fid → 板块名映射：点进未收藏的板块时，标题栏兜底用名字而非数字 fid */
window.__ngaBoardNameMap = window.__ngaBoardNameMap || {};
function rememberBoardNames(list) {
  if (!window.__ngaBoardNameMap) window.__ngaBoardNameMap = {};
  (list || []).forEach(b => { if (b && b.fid != null && b.name) window.__ngaBoardNameMap[String(b.fid)] = b.name; });
}

/* ---------- NGA 正文转换 ---------- */
const EMOJI = {
  '赞同': '👍', 'goodjob': '👍', '哭': '😭', '哭1': '😭', '愁': '😢',
  '泪': '😭', '笑': '😄', '笑1': '😄', '偷笑': '🤭', '汗': '😅',
  '惊': '😲', '呆': '🤔', '憋': '😑', '怒': '😠', '抓狂': '🤯',
  '抠鼻': '🤏', '黑枪': '🔫', '酸爽': '😖', '上': '⬆️', '下': '⬇️',
  '问号': '❓', '醒目': '❗', 'see': '👀', '乐': '😊', '拥抱': '🤗',
  '晕': '😵', '睡觉': '😴', '便便': '💩', '药丸': '💊', '吃瓜': '🍉'
};
// smileFile() 已搬至 format.js
// smileHtml() 已搬至 format.js
/* NGA 正文里的图片 URL 常带缩略图后缀（.medium.jpg / .thumb.jpg / .640x0.jpg 等），
 * 网页版靠 JS 换成原图；第三方客户端必须自己去掉，否则显示和点开都是模糊小图
 * （实测 .medium.jpg=640px，原图 .webp=2970px）。
 * 只处理 NGA 自身图片（相对路径或 img.nga.cn 域名），外链图片原样保留。 */
// stripNgaThumb() 已搬至 format.js
// absImg() 已搬至 format.js
/* NGA 的 read.php JSON 会被服务端截断（根因见 loadThreadData 注释），网页版 HTML 永远完整。
 * 网页里的 #postcontentN 放的是 BBCode 源码（class 是 ubbcode），浏览器靠 JS 渲染，
 * 所以这里把 <br> 还原成换行、剥掉外层标签后交回 BBCode 渲染器，图片/引用/颜色全都还在。 */
// extractUbb() 已搬至 format.js
/* 视频附件：NGA 客户端上传的视频以 [flash=video]xxx.mp4[/flash] 形式出现在正文里，
 * 以前被当成普通 BBCode 丢掉，只剩一行路径文字（网页版能播、客户端不显示）→ 现在直接内嵌播放器 */
// videoHtml() 已搬至 format.js
const VIDEO_RE = /\.(?:mp4|m4v|webm|mov|avi)(?:\?|#|$)/i;
// convertNGA() 已搬至 format.js
/* 行内 BBCode（可重复调用，已转换过的 HTML 不受影响） */
// ngaAbsUrl() 已搬至 format.js
// inlineTags() 已搬至 format.js

/* ---------- 登录用户昵称 + 账号快照 ---------- */
// walkFindNick() 已搬至 format.js
async function loadMyInfo() {
  const el = $('#tbUser');
  // 启动直接进入主界面：未登录时顶栏显示「账号登录」入口，由用户主动触发登录
  let logged = false;
  try { logged = await window.nga.checkLogin(); } catch (e) {}
  if (!logged) {
    me = null;
    el.textContent = '🔑 账号登录';
    el.title = '点击登录 NGA 账号';
    el.dataset.loginEntry = '1';
    el.classList.remove('hidden');
    return;
  }
  delete el.dataset.loginEntry;
  const cached = JSON.parse(localStorage.getItem('ngaMe') || 'null');
  // 先用缓存昵称立刻显示（每次打开软件都能看到自己的昵称）
  if (cached && cached.nick) {
    me = { uid: cached.uid || null, nick: cached.nick };
    el.textContent = '👤 ' + cached.nick;
    el.classList.remove('hidden');
  }
  try {
    // uid 直接来自登录 cookie（ngaPassportUid），不依赖未读消息，稳定可靠
    let uid = '';
    try { uid = await window.nga.getUid(); } catch (e) {}
    if (!uid) {
      const data = await ngaGet('nuke.php', { __lib: 'noti', __act: 'get_all', raw: 3, time_limit: 1 }, { noCache: true });
      let blob = typeof data === 'string' ? data : (typeof data['0'] === 'string' ? data['0'] : '');
      const m = blob.match(/^(?:\d+:\d+:\d+):(\d+):/);
      if (m) uid = m[1];
    }
    if (!uid) throw new Error('no uid');
    const meData = await ngaGet('nuke.php', { __lib: 'ucp', __act: 'get', uid }, { noCache: true });
    const nick = walkFindNick(meData);
    if (!nick) throw new Error('no nick');
    me = { uid, nick };
    localStorage.setItem('ngaMe', JSON.stringify({ uid, nick, t: Date.now() }));
    el.textContent = '👤 ' + nick;
    el.classList.remove('hidden');
    el.title = nick + '（点击管理账号）';
    saveAccountSnapshot();
  } catch (e) {
    if (cached && cached.nick) return; // 缓存昵称已显示
    el.textContent = '👤 已登录';
    el.classList.remove('hidden');
  }
}

/* 账号管理（多账号 cookie 快照保存在本机） */
function getAccounts() { return JSON.parse(localStorage.getItem('ngaAccounts') || '{}'); }
function getLabels() { return JSON.parse(localStorage.getItem('ngaAccountLabels') || '{}'); }
function saveLabels(l) { localStorage.setItem('ngaAccountLabels', JSON.stringify(l)); }
async function saveAccountSnapshot() {
  if (!me || !me.uid) return;
  try {
    const cookies = await window.nga.exportCookies();
    if (!cookies || !cookies.length) return;
    const acc = getAccounts();
    acc[me.uid] = { nick: me.nick, cookies, t: Date.now() };
    localStorage.setItem('ngaAccounts', JSON.stringify(acc));
  } catch (e) {}
}
function showUserMenu(x, y) {
  const menu = $('#userMenu');
  const labels = getLabels();
  const label = me && labels[me.uid] ? labels[me.uid] : '';
  $('#userMenuHead').innerHTML = `当前：${esc(me ? me.nick : '已登录')}` +
    (label ? `<small>${esc(label)}</small>` : '');
  menu.classList.remove('hidden');
  menu.style.left = Math.min(x, window.innerWidth - menu.offsetWidth - 8) + 'px';
  menu.style.top = Math.min(y, window.innerHeight - menu.offsetHeight - 8) + 'px';
}
function buildSwitchMenu(x, y) {
  const menu = $('#switchMenu');
  const acc = getAccounts();
  menu.innerHTML = '<div class="ctx-user">选择账号</div>';
  const ids = Object.keys(acc).filter(uid => !me || uid !== String(me.uid));
  if (!ids.length) {
    const tip = document.createElement('div');
    tip.className = 'ctx-user';
    tip.innerHTML = '<small>还没有保存过其他账号，先登录一次即可自动保存</small>';
    menu.appendChild(tip);
  }
  ids.forEach(uid => {
    const labels = getLabels();
    const item = document.createElement('div');
    item.className = 'ctx-item';
    item.textContent = acc[uid].nick + (labels[uid] ? `（${labels[uid]}）` : '');
    item.addEventListener('click', async () => {
      hideMenus();
      const ok = await window.nga.importCookies(acc[uid].cookies);
      if (!ok) { toast('该账号的登录信息已失效，请重新登录'); return; }
      localStorage.removeItem('ngaMe');
      reqCache.clear();
      location.reload();
    });
    menu.appendChild(item);
  });
  const item2 = document.createElement('div');
  item2.className = 'ctx-item';
  item2.textContent = '＋ 登录新账号…';
  item2.addEventListener('click', async () => {
    hideMenus();
    if (await uiConfirm('切换到登录窗口登录新账号？当前账号信息已自动保存在本机。')) {
      await window.nga.logout();
    }
  });
  menu.appendChild(item2);
  menu.classList.remove('hidden');
  menu.style.left = Math.min(x, window.innerWidth - menu.offsetWidth - 8) + 'px';
  menu.style.top = Math.min(y, window.innerHeight - menu.offsetHeight - 8) + 'px';
}
$('#userMenu').addEventListener('click', async (e) => {
  const act = e.target.dataset && e.target.dataset.act;
  if (!act) return;
  /* v1.0.1 修复「切换账号没反应」：原实现有两个叠加 bug——
   * ① click 冒泡到 document 的 hideMenus，把刚显示的 switchMenu 立即关掉；
   * ② 先 hideMenus() 再取 userMenu 的 rect，hidden 元素 rect 全 0，菜单飞到左上角。
   * 先 stopPropagation + 先取坐标，再收菜单。 */
  e.stopPropagation();
  const menuRect = $('#userMenu').getBoundingClientRect();
  hideMenus();
  if (act === 'posts') {
    openMyPosts();
    return;
  }
  if (act === 'history') {
    openHistoryModal();
    return;
  }
  if (act === 'settings') {
    openSettings();
    return;
  }
  if (act === 'big' || act === 'small') {
    if (!me) { toast('未获取到账号信息'); return; }
    const labels = getLabels();
    labels[me.uid] = act === 'big' ? '大号' : '小号';
    saveLabels(labels);
    toast(`已将「${me.nick}」标记为${labels[me.uid]}`);
  } else if (act === 'switch') {
    buildSwitchMenu(menuRect.left, menuRect.bottom + 4);
  } else if (act === 'relogin') {
    if (await uiConfirm('清除当前登录状态并重新登录（需要输入验证码）？')) {
      localStorage.removeItem('ngaMe');
      await window.nga.logout();
    }
  } else if (act === 'logout') {
    if (await uiConfirm('退出登录？当前账号信息会保存在本机，之后可从「切换账号」直接切回。')) {
      /* 退出前提醒保存打标签数据（标签只在本机，退出本身不删，但清数据/换设备会丢） */
      try {
        const tags = getUserTags() || {};
        const n = Object.keys(tags).length;
        if (n) {
          const yes = await uiConfirm(`本机有 ${n} 个用户的打标签数据。退出不会删除，但建议先备份一份。\n\n现在备份吗？`);
          if (yes) {
            const r = await doTagBackup({});
            if (r.ok) refreshTagBackupState();
          }
        }
      } catch (e) {}
      localStorage.removeItem('ngaMe');
      await window.nga.logout();
    }
  }
});
$('#tbUser').addEventListener('click', (e) => {
  e.stopPropagation();
  // 未登录：顶栏为「账号登录」入口，直接打开登录窗口
  if ($('#tbUser').dataset.loginEntry === '1') {
    try { window.nga.openLogin(); } catch (err) {}
    return;
  }
  const r = e.target.getBoundingClientRect();
  showUserMenu(r.left - 100, r.bottom + 6);
});

/* ---------- 标题栏标签页 + 底部工作表标签 ---------- */
function visibleBoards() { return boards.filter(b => !hiddenFids.has(b.fid)); }
function makeBoardTab(b, idx, cls, bar) {
  const tab = document.createElement('div');
  tab.className = cls + (b.fid === activeFid ? ' active' : '');
  tab.draggable = true;
  tab.dataset.fid = b.fid;
  tab.title = b.name;
  tab.innerHTML = `<img class="tab-icon" src="${iconUrl(b.fid)}" draggable="false" referrerpolicy="no-referrer" loading="lazy" onerror="this.style.display='none'"><span class="tab-name">${esc(b.name)}</span>`;
  tab.addEventListener('click', () => selectBoard(b.fid));
  tab.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    showTabMenu(e.clientX, e.clientY, b);
  });
  tab.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('text/plain', String(idx));
    tab.classList.add('dragging');
  });
  tab.addEventListener('dragend', () => tab.classList.remove('dragging'));
  tab.addEventListener('dragover', (e) => { e.preventDefault(); tab.classList.add('drag-over'); });
  tab.addEventListener('dragleave', () => tab.classList.remove('drag-over'));
  tab.addEventListener('drop', (e) => {
    e.preventDefault();
    tab.classList.remove('drag-over');
    const from = parseInt(e.dataTransfer.getData('text/plain'), 10);
    if (isNaN(from) || from === idx) return;
    const vis = visibleBoards();
    const fromB = vis[from], toB = vis[idx];
    if (!fromB || !toB) return;
    const fi = boards.findIndex(x => x.fid === fromB.fid);
    const ti = boards.findIndex(x => x.fid === toB.fid);
    if (fi < 0 || ti < 0) return;
    const moved = boards.splice(fi, 1)[0];
    boards.splice(ti, 0, moved);
    saveBoards();
    renderTabs();
  });
  bar.appendChild(tab);
}
const FAKE_SHEET_POOL = ['Sheet1','Sheet2','Sheet3','数据表','数据透视表','7月汇总','8月汇总','季度统计','临时','备份','明细','核对表','最终版','副本','年度数据','成员名单','库存','流水','成本','收益','备注'];
let fakeSheets = null;
function ensureFakeSheets() {
  if (fakeSheets && fakeSheets.length) return fakeSheets;
  const n = 3 + Math.floor(Math.random() * 4);
  fakeSheets = [];
  for (let i = 0; i < n; i++) {
    const nm = FAKE_SHEET_POOL[Math.floor(Math.random() * FAKE_SHEET_POOL.length)];
    fakeSheets.push(nm + (Math.random() < 0.25 ? '(' + (2 + Math.floor(Math.random() * 3)) + ')' : ''));
  }
  if (!fakeSheets.length) fakeSheets = ['Sheet1'];
  return fakeSheets;
}
function renderTabs() {
  const bar = $('#titleTabs');
  bar.innerHTML = '';
  visibleBoards().forEach((b, idx) => makeBoardTab(b, idx, 'tab', bar));
  const sbar = $('#sheetTabs');
  sbar.innerHTML = '';
  if (settings.theme === 'wps') {
    // 问题6：WPS 皮肤底部不再显示收藏板块，改成随机工作表标签
    ensureFakeSheets().forEach((nm, i) => {
      const d = document.createElement('div');
      d.className = 'sheet-tab fake-sheet' + (i === 0 ? ' active' : '');
      d.textContent = nm;
      d.addEventListener('click', () => {
        sbar.querySelectorAll('.sheet-tab').forEach(x => x.classList.remove('active'));
        d.classList.add('active');
      });
      sbar.appendChild(d);
    });
  } else {
    visibleBoards().forEach((b, idx) => makeBoardTab(b, idx, 'sheet-tab', sbar));
  }
  const active = bar.querySelector('.tab.active');
  if (active) active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const sActive = sbar.querySelector('.sheet-tab.active');
  if (sActive) sActive.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  updateTabArrows();
}

/* 标签右键菜单 */
let tabMenuFid = null;
function showTabMenu(x, y, b) {
  tabMenuFid = b.fid;
  const menu = $('#tabMenu');
  menu.classList.remove('hidden');
  menu.style.left = Math.min(x, window.innerWidth - menu.offsetWidth - 8) + 'px';
  menu.style.top = Math.min(y, window.innerHeight - menu.offsetHeight - 8) + 'px';
}
function hideMenus() {
  ['#tabMenu', '#userMenu', '#switchMenu'].forEach(s => $(s).classList.add('hidden'));
}
$('#tabMenu').addEventListener('click', async (e) => {
  const act = e.target.dataset && e.target.dataset.act;
  if (!act || tabMenuFid == null) return;
  const b = boards.find(x => x.fid === tabMenuFid);
  hideMenus();
  if (!b) return;
  if (act === 'close') {
    hiddenFids.add(b.fid);
    if (activeFid === b.fid) { activeFid = null; resetPager(); }
    renderTabs();
    toast(`已临时隐藏「${b.name}」（下次打开软件恢复）`);
  } else if (act === 'unfav') {
    if (await removeBoardConfirmed(b.fid)) renderTabs();
  } else if (act === 'restore') {
    if (hiddenFids.size) {
      hiddenFids.clear();
      renderTabs();
      toast('已恢复全部隐藏的标签');
    } else {
      toast('没有被隐藏的标签');
    }
  }
});
document.addEventListener('click', hideMenus);
document.addEventListener('contextmenu', (e) => {
  if (!e.target.closest || !e.target.closest('.tab, .sheet-tab')) hideMenus();
});

function addBoard(fid, name) {
  fid = Number(fid);
  if (boards.some(b => b.fid === fid)) { toast('该板块已收藏'); return false; }
  boards.push({ fid, name: name || `fid ${fid}` });
  hiddenFids.delete(fid);
  saveBoards();
  renderTabs();
  toast(`已收藏「${name || fid}」`);
  return true;
}
function removeBoard(fid) {
  const b = boards.find(x => x.fid === fid);
  if (!b) return false;
  boards = boards.filter(x => x.fid !== fid);
  saveBoards();
  if (activeFid === fid) {
    activeFid = null;
    $('#boardTitle').textContent = '请选择板块';
    $('#fxContent').textContent = '请选择板块';
    $('#boardIcon').classList.add('hidden');
    $('#threadList').innerHTML = '<div class="placeholder">↑ 点击上方标签选择板块</div>';
    $('#contentPane').innerHTML = '<div class="placeholder">选择一个帖子，内容将在此显示</div>';
    resetPager();
  }
  renderTabs();
  renderFavList();
  toast(`已取消收藏「${b.name}」`);
  return true;
}
async function removeBoardConfirmed(fid) {
  const b = boards.find(x => x.fid === fid);
  if (!b) return false;
  const ok = await uiConfirm(`确定移除收藏「${b.name}」吗？`);
  if (!ok) return false;
  return removeBoard(fid);
}

/* ---------- 帖子列表（置顶/子板块分流 + 无限滚动 + 预览图） ---------- */
// classifyTopics() 已搬至 board-subs.js
// hideSubFid() 已搬至 board-subs.js
// setSubFidHidden() 已搬至 board-subs.js
/* ---------- 子版块（与手机版 / LumaNGA 同一份官方数据源） ----------
 * thread.php 响应里的 __F.sub_forums：
 *   { "722":[722,"手机研究所","手机讨论",21838381,4654], "t44967500":[44967500,"千星奇域",...] }
 *   [0]=id [1]=名称 [2]=简介 [3]=filter_id [4]=attributes
 * key 以 t 开头的是合集(stid)，只能进入、不能订阅。 */
// parseSubForums() 已搬至 board-subs.js

/* 子版块订阅：{ 父fid: { 子fid: 1 } }，打开后把子版块第 1 页帖子并进父板块列表 */
// subSelMap() 已搬至 board-subs.js
// setSubSel() 已搬至 board-subs.js
// subSelList() 已搬至 board-subs.js
/* 把订阅的子版块第 1 页帖子并进列表（按 tid 去重，打「子版块名」标签） */
let subMergeSeq = 0;
// mergeSubThreads() 已搬至 board-subs.js
/* 开关即时生效：打开→拉该子版块并插入；关闭→从列表移除 */
// toggleSubMerge() 已搬至 board-subs.js

function threadItemNode(t, isSub) {
  const isRed = ((Number(t.type) || 0) & 0x200000) !== 0;
  const div = document.createElement('div');
  div.className = 'thread-item' + (isSub ? ' subforum' : '') + (t.tid === activeTid ? ' active' : '');
  div.dataset.tid = t.tid;
  div.innerHTML = `
    <div class="t-title${isRed ? ' is-red' : ''}">${fmtSubject(t.subject)}</div>
    <div class="t-meta">
      <span>${esc(aliasName(t.authorid, prettyName(t.author || '')))}</span>
      ${isSub ? '' : `<span class="t-rep">💬 ${t.replies || 0}</span>`}
      <span>${esc(fmtTime(t.lastpost || t.postdate))}</span>
    </div>`;
  div.addEventListener('click', () => {
    if (isSub && t._entryKind === 32 && t._entryId) selectBoard(t._entryId);
    else if (isSub && t._entryKind === 33) openThread(t.tid);
    else openThread(t.tid);
  });
  return div;
}
/* ---------- 左栏视图：板块 / 搜索 / 我的发言 ---------- */
/* leftMode / lastBoardFid 已收拢到 store.js */
/* 从资料浮窗进入「TA 的发言」时记下原板块：
 * 如果用户没点开任何帖子就关掉浮窗，左栏自动退回原板块，不要卡在用户记录页 */
let leftBackOnProfileClose = null;
function setLeftMode(mode, title) {
  leftMode = mode;
  document.body.classList.remove('left-board', 'left-search', 'left-posts');
  document.body.classList.add('left-' + mode);
  $('#threadList').classList.toggle('hidden', mode !== 'board');
  $('#leftSearchView').classList.toggle('hidden', mode !== 'search');
  $('#leftPostsView').classList.toggle('hidden', mode !== 'posts');
  $('#threadPager').classList.toggle('hidden', mode !== 'board');
  const gh = $('#gridHead');
  if (gh) gh.classList.toggle('hidden', mode !== 'board');
  $('#boardTitle').textContent = title || (mode === 'board' ? '请选择板块' : mode === 'search' ? '搜索结果' : '我的发言');
  const ic = $('#boardIcon');
  if (ic) ic.classList.add('hidden');
  document.querySelectorAll('.col-head .head-hint .head-link').forEach(el => {
    if (el.id !== 'backToBoardBtn') el.classList.toggle('hidden', mode !== 'board');
  });
  const back = $('#backToBoardBtn');
  if (back) back.classList.toggle('hidden', mode === 'board');
}
async function selectBoard(fid, page = 1, opts = {}) {
  setLeftMode('board');
  const stid = opts && opts.stid ? Number(opts.stid) : null;
  activeStid = stid;
  activeFid = stid ? null : fid;
  if (!stid) lastBoardFid = fid;
  threadPage = page;
  listState = null;
  if (!stid) localStorage.setItem('ngaLastFid', String(fid));
  const b = (!stid && boards) ? boards.find(x => x.fid === fid) : null;
  const nameFromMap = (window.__ngaBoardNameMap && window.__ngaBoardNameMap[String(fid)]) || '';
  const fallbackTitle = (opts && opts.name) || (b ? b.name : (nameFromMap ? nameFromMap : (stid ? '合辑' : `fid ${fid}`)));
  $('#boardTitle').textContent = fallbackTitle;
  $('#fxContent').textContent = fallbackTitle;
  const ic = $('#boardIcon');
  const nt = $('#newTopicBtn');
  if (nt) nt.classList.toggle('hidden', !!stid);
  if (stid) {
    ic.classList.add('hidden');
  } else {
    ic.onerror = () => ic.classList.add('hidden');
    ic.onload = () => ic.classList.remove('hidden');
    ic.src = iconUrl(fid);
  }
  renderTabs();
  const listEl = $('#threadList');
  listEl.innerHTML = '<div class="loading">正在加载帖子列表…</div>';
  try {
    const q = stid ? { stid, page } : { fid, page };
    const data = await ngaGet('thread.php', q, opts);
    /* 合集页返回的 __F.name 是所属大板块，别拿它覆盖合辑名 */
    if (!stid && data.__F && data.__F.name) {
      const name = data.__F.name;
      $('#boardTitle').textContent = name;
      $('#fxContent').textContent = name;
      const bi = boards.find(x => x.fid === fid);
      if (bi && bi.name !== name && bi.name !== String(fid)) {
        bi.name = name;
        saveBoards();
        renderTabs();
      }
    }
    let topics = data.__T || [];
    if (!Array.isArray(topics)) topics = [topics];
    const { normal, pinned, subf } = classifyTopics(topics);
    const rows = data.__ROWS || normal.length;
    const per = data.__R__ROWS_PAGE || 25;
    /* 子版块清单以 __F.sub_forums 为准（官方 app 同源）；入口主题只在拿不到清单时兜底 */
    const subs = parseSubForums(data.__F);
    listState = {
      fid, page, stid, totalPages: Math.max(1, Math.ceil(rows / per)), loading: false, per, rows,
      _pinned: pinned, _subf: subf, _subs: subs
    };
    $('#threadCount').textContent = normal.length ? `共 ${rows} 主题` : '';
    listEl.innerHTML = '';
    /* 帖子列表只放帖子；子版块入口统一放进「子板块」弹窗，订阅后并进来 */
    if (!subs.length) {
      const showSub = !hideSubFid(fid);
      subf.forEach(t => { if (showSub) listEl.appendChild(threadItemNode(t, true)); });
    }
    normal.forEach(t => listEl.appendChild(threadItemNode(t, false)));
    if (!normal.length && !subf.length && !pinned.length) {
      listEl.innerHTML = '<div class="placeholder">该板块暂无帖子（或需要登录）</div>';
    } else {
      setupListInfinite(listEl);
      setupListPreview(listEl);
      /* 第 1 页合并订阅的子版块帖子（其它页不重复拉，避免列表被灌水） */
      if (page === 1 && fid != null && subSelList(fid).length) mergeSubThreads(fid);
    }
    updateStatusBar();
    updateListPager(page);
  } catch (err) {
    listEl.innerHTML = `<div class="error-box">加载失败：${esc(err.message)}</div>`;
    resetPager();
  }
}
/* 底部页码指示器统一更新：始终基于「当前可见页」而非最大已加载页 */
function updateListPager(cur) {
  if (!listState) return;
  $('#tpInfo').textContent = `${cur} / ${listState.totalPages}`;
  $('#tpPrev').disabled = cur <= 1;
  $('#tpNext').disabled = cur >= listState.totalPages;
}
/* v1.0.1 修复：无限滚动列表向上滚回前面的页时，底部页码仍显示最大已加载页。
 * 用列表里的分页分隔线（第 N 页/第 N+1 页）定位：滚过几条分隔线，
 * 视口顶部所见内容就属于第几页；同步更新页码指示器与 threadPage。 */
function syncListPageInd(listEl) {
  if (!listState) return;
  const vpTop = listEl.getBoundingClientRect().top + 8;
  let cur = 1;
  listEl.querySelectorAll('.list-divider:not(.sub-divider)').forEach(dv => {
    if (dv.getBoundingClientRect().top >= vpTop) return;   // 还没滚到
    const ns = dv.querySelectorAll('.ld-n');
    if (ns.length < 2) return;
    const n = parseInt((ns[1].textContent.match(/(\d+)/) || [])[1], 10);
    if (n > cur) cur = n;
  });
  if (cur !== threadPage) {
    threadPage = cur;
    updateListPager(cur);
  }
}
/* 列表无限滚动 */
function setupListInfinite(listEl) {
  if (!listState) return;
  listEl.addEventListener('scroll', () => {
    syncListPageInd(listEl);
    if (listEl.scrollTop + listEl.clientHeight >= listEl.scrollHeight - 200) {
      appendNextListPage(listEl);
    }
  }, { passive: true });
}
async function appendNextListPage(listEl) {
  if (!listState || listState.loading || listState.page >= listState.totalPages) return;
  if (String(listState.fid) !== String(activeFid) || String(listState.stid || '') !== String(activeStid || '')) return;
  listState.loading = true;
  const nextPage = listState.page + 1;
  const divider = document.createElement('div');
  divider.className = 'list-divider';
  divider.innerHTML = `<span class="ld-n">第 ${listState.page} 页</span><span class="ld-gap"></span><span class="ld-loading">正在加载第 ${nextPage} 页…</span><span class="ld-gap"></span><span class="ld-n">第 ${nextPage} 页</span>`;
  listEl.appendChild(divider);
  try {
    const q = listState.stid ? { stid: listState.stid, page: nextPage } : { fid: listState.fid, page: nextPage };
    const data = await ngaGet('thread.php', q, { noCache: true });
    let topics = data.__T || [];
    if (!Array.isArray(topics)) topics = [topics];
    const { normal, subf } = classifyTopics(topics);
    divider.querySelector('.ld-loading').textContent =
      listState.page + 1 >= listState.totalPages && listState.page + 1 >= (listState.totalPages)
        ? `↓ 已到第 ${nextPage} 页（最后页）` : `↓ 继续滚动加载第 ${nextPage + 1} 页`;
    const showSub = !hideSubFid(listState.fid) && !(listState._subs && listState._subs.length);
    subf.forEach(t => { if (showSub) listEl.appendChild(threadItemNode(t, true)); });
    normal.forEach(t => listEl.appendChild(threadItemNode(t, false)));
    listState.page = nextPage;
    threadPage = nextPage;
    updateListPager(listState.page);
    if (String(listState.fid) === String(activeFid)) setupListPreview(listEl);
    updateStatusBar();
    if (listEl.scrollTop + listEl.clientHeight >= listEl.scrollHeight - 200) {
      appendNextListPage(listEl);
    }
  } catch (err) {
    divider.querySelector('.ld-loading').textContent = `第 ${nextPage} 页加载失败（滚动自动重试）`;
  } finally {
    listState.loading = false;
  }
}
/* 列表预览缩略图（设置开启才加载） */
let previewIO = null;
const previewQueue = [];
let previewActive = 0;
function previewCacheGet(tid) {
  const c = JSON.parse(localStorage.getItem('ngaPreviews') || '{}');
  return c[String(tid)];
}
function previewCacheSet(tid, url) {
  try {
    const c = JSON.parse(localStorage.getItem('ngaPreviews') || '{}');
    c[String(tid)] = url;
    const keys = Object.keys(c);
    if (keys.length > 400) delete c[keys[0]];
    localStorage.setItem('ngaPreviews', JSON.stringify(c));
  } catch (e) {}
}
function extractFirstImg(content) {
  const s = String(content || '');
  let m = s.match(/\[img(?:=[^\]]*)?\]([^\[\]]+)\[\/img\]/i);
  if (m) return absImg(m[1]);
  m = s.match(/<img[^>]+src=\\?"([^"\\]+)/i);
  if (m) return absImg(m[1]);
  return null;
}
async function previewWorker() {
  if (previewActive >= 2) return;
  const job = previewQueue.shift();
  if (!job) return;
  previewActive++;
  try {
    const cached = previewCacheGet(job.tid);
    if (cached !== undefined) { job.apply(cached); return; }
    const data = await ngaGet('read.php', { tid: job.tid });
    const posts = Array.isArray(data.__R) ? data.__R : (data.__R ? [data.__R] : []);
    for (const p of posts) {
      const url = extractFirstImg(p.content);
      if (url) { previewCacheSet(job.tid, url); job.apply(url); return; }
    }
    previewCacheSet(job.tid, '');
  } catch (e) {} finally {
    previewActive--;
    previewWorker();
  }
}
function setupListPreview(listEl) {
  /* 关闭预览图：必须把旧的观察器和排队任务一起清掉，
   * 否则已观察但还没进入视口的条目滚动到位时还会补出预览图（滚动加载新帖也有） */
  if (!settings.preview) {
    if (previewIO) { previewIO.disconnect(); }
    previewQueue.length = 0;
    return;
  }
  if (previewIO) previewIO.disconnect();
  previewIO = new IntersectionObserver((entries) => {
    entries.forEach(en => {
      if (!en.isIntersecting) return;
      previewIO.unobserve(en.target);
      const tid = en.target.dataset.tid;
      if (!tid || en.target.classList.contains('has-preview')) return;
      const cached = previewCacheGet(tid);
      if (cached === '') return;
      const apply = (url) => {
        if (!url) return;
        const item = listEl.querySelector(`.thread-item[data-tid="${tid}"]`);
        if (!item) return;
        const img = document.createElement('img');
        img.className = 't-preview';
        img.src = url;
        img.referrerPolicy = 'no-referrer';
        img.loading = 'lazy';
        img.onerror = () => img.remove();
        item.classList.add('has-preview');
        item.appendChild(img);
      };
      if (cached) { apply(cached); return; }
      previewQueue.push({ tid, apply });
      previewWorker();
    });
  }, { root: listEl, rootMargin: '200px 0px' });
  listEl.querySelectorAll('.thread-item:not(.subforum)').forEach(el => previewIO.observe(el));
}

/* 置顶 / 子板块弹窗 */
function openSubModal(kind) {
  $('#subModalTitle').textContent = kind === 'top' ? '置顶帖子' : '子板块';
  $('#subModalSub').textContent = kind === 'top'
    ? '点击查看（主列表默认不显示置顶帖）'
    : '来自官方接口的完整清单：打开开关后，该子版块的帖子会并进当前板块列表';
  const list = $('#subModalList');
  list.innerHTML = '';
  const pinned = (listState && listState._pinned) || [];
  const subs = (listState && listState._subs) || [];
  const subf = (listState && listState._subf) || [];
  if (kind === 'top') {
    if (!pinned.length) {
      list.innerHTML = '<div class="placeholder">本板块没有置顶帖子</div>';
    } else {
      pinned.forEach(t => {
        const row = document.createElement('div');
        row.className = 'result-item';
        row.innerHTML = `
          <span class="r-title">${fmtSubject(t.subject)}</span>
          <span class="r-meta">${esc(aliasName(t.authorid, prettyName(t.author || '')))} · 💬 ${t.replies || 0}</span>`;
        row.addEventListener('click', () => { $('#subModal').classList.add('hidden'); openThread(t.tid); });
        list.appendChild(row);
      });
    }
  } else if (subs.length) {
    const fid = activeFid;
    const sel = subSelList(fid);
    subs.forEach(s => {
      const row = document.createElement('div');
      row.className = 'result-item sub-row' + (s.stid ? ' is-stid' : '');
      row.innerHTML = `
        <span class="r-title">${s.stid ? '🗂' : '📂'} ${esc(s.name)}${s.stid ? '<span class="sub-tag">合集</span>' : ''}${s.info ? `<span class="sub-info">${esc(s.info)}</span>` : ''}</span>
        ${s.stid ? '' : `<label class="sub-check"><input type="checkbox" ${sel.indexOf(s.fid) >= 0 ? 'checked' : ''}> 在列表中显示</label>`}
        <span class="r-meta">打开 ›</span>`;
      const cb = row.querySelector('.sub-check input');
      const lab = row.querySelector('.sub-check');
      if (lab) lab.addEventListener('click', (e) => e.stopPropagation());
      if (cb) {
        cb.addEventListener('click', (e) => e.stopPropagation());
        cb.addEventListener('change', (e) => {
          const on = e.target.checked;
          toggleSubMerge(fid, s.fid, on);
          toast(on ? `已订阅「${s.name}」` : `已取消订阅「${s.name}」`, 1500, e.target);
        });
      }
      row.addEventListener('click', () => {
        $('#subModal').classList.add('hidden');
        if (s.stid) selectBoard(null, 1, { stid: s.stid, name: s.name });
        else selectBoard(s.fid);
      });
      list.appendChild(row);
    });
  } else if (subf.length) {
    /* 兜底：官方清单缺失时，用列表里的「子版块入口」主题 */
    const fid = activeFid;
    subf.forEach(t => {
      const entryFid = t._entryKind === 32 ? t._entryId : null;
      const row = document.createElement('div');
      row.className = 'result-item';
      row.innerHTML = `
        <span class="r-title">📂 ${esc(t.subject || '(子板块)')}</span>
        <label class="sub-check"><input type="checkbox" ${hideSubFid(fid) ? '' : 'checked'}> 在本板块显示</label>
        <span class="r-meta">打开 ›</span>`;
      row.querySelector('.sub-check').addEventListener('click', (e) => e.stopPropagation());
      row.querySelector('.sub-check input').addEventListener('click', (e) => {
        e.stopPropagation();
        setSubFidHidden(fid, !e.target.checked);
        toast(e.target.checked ? '子板块条目将在列表中显示' : '子板块条目已从列表隐藏', 1500, e.target);
      });
      row.addEventListener('click', () => {
        $('#subModal').classList.add('hidden');
        if (entryFid) selectBoard(entryFid);
        else openThread(t.tid);
      });
      list.appendChild(row);
    });
  } else {
    list.innerHTML = '<div class="placeholder">本板块没有子板块</div>';
  }
  $('#subModalList').scrollTop = 0;
  $('#subModal').classList.remove('hidden');
}
$('#topListBtn').addEventListener('click', () => openSubModal('top'));
$('#subListBtn').addEventListener('click', () => openSubModal('sub'));
$('#subModalCloseBtn').addEventListener('click', () => $('#subModal').classList.add('hidden'));
$('#subModal').addEventListener('click', (e) => {
  if (e.target.id === 'subModal') $('#subModal').classList.add('hidden');
});

/* ---------- 帖子内容 ---------- */
/* 楼层字段兜底：NGA 偶尔返回被截断的残缺楼层（没有 lou / content，时间还是字符串），
 * 以前会渲染成「楼主 + NaN-NaN-NaN + 空正文」的假楼层，这里统一补齐/丢弃 */
// normPost() 已搬至 thread-parse.js
/* ---------- 楼层赞 / 踩 ---------- */
/* 赞踩接口：nuke.php?__lib=topic_recommend&__act=add&tid=&pid=&value=1|-1
 * 返回的是本次操作造成的「赞-踩」净变化量（从赞改踩为 -2），据此校正本地数字。
 * 自己的投票状态服务端不返回，只能本地记录（ngaVotes: {"tid:pid": 1|-1}）。 */
const VOTE_STORE = 'ngaVotes';
// getVoteMap() 已搬至 votes.js
// voteStateOf() 已搬至 votes.js
// setVoteState() 已搬至 votes.js
// voteCounts() 已搬至 votes.js
// voteHtml() 已搬至 votes.js
// voteRespInfo() 已搬至 votes.js
/* 投票后重新读这一层，赞/踩数以服务端为准（投票接口只回变化量，不同版本格式还不一致） */
// refreshVoteCounts() 已搬至 votes.js
// doVote() 已搬至 votes.js
document.addEventListener('click', (e) => {
  const btn = e.target.closest && e.target.closest('.pv-btn');
  if (!btn) return;
  e.preventDefault();
  e.stopPropagation();
  doVote(btn);
});

/* ---------- 楼层引用 / 回复（直接调起回帖编辑器） ---------- */
/* 从已加载的楼层里按 pid 找回原始数据（含 BBCode 正文） */
function findPostByPid(pid) {
  if (!pid || !readState || !Array.isArray(readState.posts)) return null;
  return readState.posts.find(p => String(p.pid) === String(pid)) || null;
}
/* 构造 NGA 标准引用头：[pid=楼层pid,主题tid,楼层号]Post by [uid=..]名字[/uid] (时间):[/pid]
 * convertNGA 里已有对应的解析正则（第 580 行附近），两边的格式必须保持一致 */
function buildQuoteBBCode(p, tid) {
  const name = aliasName(p.authorid, forwardAuthorName(p, (readState && readState.users) || {}));
  const when = fmtTime(p.postdatetimestamp || p.postdate);
  const lou = typeof p.lou === 'number' ? p.lou : 0;
  /* 摘要：剥掉整段引用块只留自己的话，截 140 字，避免引用套引用越滚越大 */
  const kept = stripQuoteBBCode(String(p.content || ''))
    .replace(/\[(?:img|album|flash|video|collapse)[^\]]*\][\s\S]*?\[\/(?:img|album|flash|video|collapse)\]/gi, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/\s+/g, ' ').trim();
  const brief = kept.length > 140 ? kept.slice(0, 140) + '…' : (kept || '（原图/附件/空内容）');
  return `[quote][pid=${p.pid},${tid},${lou}]Post by [uid=${p.authorid != null ? p.authorid : 0}]${name}[/uid] (${when}):[/pid]\n${brief}\n[/quote]\n`;
}
document.addEventListener('click', (e) => {
  const q = e.target.closest && e.target.closest('.p-quote-btn');
  const r = e.target.closest && e.target.closest('.p-reply-btn');
  if (!q && !r) return;
  e.preventDefault();
  e.stopPropagation();
  const btn = q || r;
  const pid = btn.dataset.pid;
  const lou = Number(btn.dataset.lou);
  /* 兜底一：pid 为空（个别网页解析模式下主楼 pid 缺失）时按楼层号找回 */
  const p = findPostByPid(pid)
    || ((readState && Array.isArray(readState.posts) && Number.isFinite(lou))
      ? readState.posts.find(x => Number(x.lou) === lou) || null
      : null);
  if (!p) { toast('没有找到该楼层数据（可能还没加载出来）'); return; }
  const tid = p._tid || activeTid;
  if (!tid) { toast('请先打开一个帖子'); return; }
  if (!me) { toast('未获取到登录信息，请先登录'); return; }
  const meta = (readState && readState.tid === tid && readState.meta) || {};
  const subject = meta.subject || (readState && readState.posts && readState.posts[0] && readState.posts[0].subject) || '';
  /* 兜底二：fid 优先用帖子自带的（从搜索/历史进来的帖子 activeFid 可能为空或停在别的板块，
     fid 错了 NGA 会直接拒绝发帖——这是主楼引用/回复「提交失败」的主因） */
  const fid = (meta.fid != null ? Number(meta.fid) : null) || activeFid;
  if (fid == null) { toast('没有拿到该帖子的板块 fid，无法回帖'); return; }
  const ctx = { tid, fid, subject, pid0: p.pid || 0 };
  if (q) ctx.prefill = buildQuoteBBCode(p, tid);
  openComposer('reply', ctx);
  if (q) setTimeout(() => { const ta = $('#composerContent'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }, 80);
});
/* ---------- 编辑自己的楼层（1.0.37） ---------- */
document.addEventListener('click', (e) => {
  const ed = e.target.closest && e.target.closest('.p-edit-btn');
  if (!ed) return;
  e.preventDefault();
  e.stopPropagation();
  if (!me) { toast('未获取到登录信息，请先登录'); return; }
  const pid = ed.dataset.pid;
  if (!pid) { toast('该楼层没有 pid，无法编辑'); return; }
  const tid = activeTid;
  if (!tid) { toast('请先打开一个帖子'); return; }
  const meta = (readState && readState.tid === tid && readState.meta) || {};
  const fid = (meta.fid != null ? Number(meta.fid) : null) || activeFid;
  if (fid == null) { toast('没有拿到板块 fid，无法编辑'); return; }
  openComposer('edit', { tid, fid, pid, lou: Number(ed.dataset.lou) });
});

/* ---------- 热评（主楼与 1 楼之间） ---------- */
function hotListOf(opPost) {
  const arr = Array.isArray(opPost && opPost.hotreply) ? opPost.hotreply : [];
  const seen = new Set();
  const out = [];
  arr.forEach(h => {
    const pid = Number(h && h.pid) || 0;
    if (!pid || seen.has(pid)) return;
    seen.add(pid);
    out.push(Object.assign({}, h, { pid }));
  });
  out.sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0));
  return out;
}
/* 热评里常整段引用别人的楼层，原样铺开会把别的楼层重复一遍；去掉引用块只留观点 */
function stripQuoteBBCode(s) {
  let t = String(s || '');
  for (let i = 0; i < 6; i++) {
    const n = t.replace(/\[quote(?:=[^\]]*)?\][\s\S]*?\[\/quote\]/gi, '');
    if (n === t) break;
    t = n;
  }
  return t.replace(/(?:^|>)\s*(?:<br\s*\/?>\s*)+/i, '').trim();
}
function jumpToFloor(tid, lou, pid, per) {
  if (!tid) return;
  if (tid !== activeTid) { openThreadPage(tid, Math.floor(lou / (per || 20)) + 1, lou); return; }
  const el = document.querySelector(`.post[data-lou="${lou}"]`);
  if (el) { flashPost(el); return; }
  const perNow = (readState && readState.per) || per || 20;
  const want = Math.floor(lou / perNow) + 1;
  if (readState && want >= 1 && want <= readState.totalPages) {
    openThreadPage(tid, want, lou);
  } else if (pid) {
    openThread(tid, { targetPid: pid });
  } else {
    toast(`第 ${lou} 楼不在已加载的页面中`);
  }
}
function hotBlockNode(opPost, users, tid, per) {
  const list = hotListOf(opPost);
  if (!list.length) return null;
  const wrap = document.createElement('div');
  wrap.className = 'hot-wrap';
  wrap.dataset.hot = '1';
  const render = () => {
    /* 热评全部显示，不再提供展开/收起 */
    const items = list;
    wrap.innerHTML = `
      <div class="hot-head">
        <span class="hot-badge">🔥 热评</span>
        <span class="hot-sub">共 ${list.length} 条 · 按赞数排序 · 点条目跳到该楼层</span>
      </div>
      ${items.map(h => {
        const u = users[h.authorid] || {};
        const rawName = prettyName(u.nickname || u.username || '') || ('UID:' + h.authorid);
        const name = aliasName(h.authorid, rawName);
        const full = String(h.content || '');
        const kept = stripQuoteBBCode(full);
        const hadQuote = kept !== full.trim() && !!kept;
        const body = convertNGA(hadQuote ? kept : full) || '<span class="p-empty">（空）</span>';
        return `<div class="hot-item" data-lou="${Number(h.lou) || 0}" data-pid="${h.pid}">
          <div class="hot-meta">
            <span class="hot-name p-name" data-uid="${h.authorid != null ? h.authorid : ''}" data-uname="${esc(rawName)}">${esc(name)}</span>
            <span class="hot-floor">${Number(h.lou) === 0 ? '楼主' : '#' + h.lou}</span>
            <span>${esc(fmtTime(h.postdatetimestamp || h.postdate))}</span>
            <span class="hot-like">赞 ${Math.max(0, Number(h.score) || 0)}</span>
          </div>
          <div class="hot-body">${body}${hadQuote ? '<span class="hot-qtip">（含引用回复）</span>' : ''}</div>
        </div>`;
      }).join('')}`;
    wrap.querySelectorAll('.hot-item[data-lou]').forEach(el => {
      el.addEventListener('click', (ev) => {
        if (ev.target.closest('.hot-name')) return;   // 点名字走资料浮窗
        jumpToFloor(tid, Number(el.dataset.lou) || 0, Number(el.dataset.pid) || 0, per);
      });
    });
  };
  render();
  return wrap;
}

/* ---------- 回复楼层预览：把「回复」模板只带 pid、不带原文的楼层补上被回复文字 ----------
 * NGA 存在两套模板：
 *   ① 回复：[b]Reply to [pid=X,tid,lou][/pid] Post by [uid=…]名[/uid] (时间)[/b]  ← 只有头部，没有原文
 *   ② 引用：[quote][pid=X,tid,lou][/pid] [b]Post by …[/b] 原文[/quote]            ← 原文在 quote 里
 * 所以同一帖里有的楼层能看到被引用内容，有的只有一行「回复 xxx」。②不用管，
 * 这里针对①：用本页已加载楼层的 pid 建索引，渲染楼层卡片时把被回复楼层的正文
 * 摘要补到回复头下面。跨页的 pid 索引里没有，就不补（不额外发请求，免得被 NGA 限流）。
 * 移植自手机端 v1.0.27 同名实现。 */
const QUOTE_PID_INDEX = new Map();
const QUOTE_INDEX_MAX = 4000;
function rememberQuotePosts(posts) {
  (posts || []).forEach(p => {
    if (!p || !p.pid) return;
    QUOTE_PID_INDEX.set(String(p.pid), p);
  });
  while (QUOTE_PID_INDEX.size > QUOTE_INDEX_MAX) {
    const oldest = QUOTE_PID_INDEX.keys().next();
    if (oldest.done) break;
    QUOTE_PID_INDEX.delete(oldest.value);
  }
}
/* 把被引楼层的 BBCode 正文压成一行摘要：去掉图片/表情/嵌套引用，截断 150 字 */
function quoteDigest(raw) {
  let t = String(raw == null ? '' : raw);
  if (!t) return '';
  t = t.replace(/\[quote(?:=[^\]]*)?\][\s\S]*?\[\/quote\]/gi, ' ');
  t = t.replace(/\[img\][\s\S]*?\[\/img\]/gi, '[图片]');
  t = t.replace(/\[(?:flash|video)[^\]]*\][\s\S]*?\[\/(?:flash|video)\]/gi, '[视频]');
  t = t.replace(/\[url=([^\]]*)\][\s\S]*?\[\/url\]/gi, '$1');
  t = t.replace(/\[s:[^\]\[]*\]/gi, '');
  t = t.replace(/<br\s*\/?>/gi, ' ');
  t = t.replace(/\[(\/?)(?:b|i|u|del|s|color|size|font|align|center|left|right|list|\*|code|collapse|pid|uid|tid|h|indent|album|sup|sub|tt|pre|attach|img|url)(?:=[^\]]{0,300})?\]/gi, '');
  t = t.replace(/\[[a-z]+(?:=[^\]]*)??\]/gi, ' ');
  t = t.replace(/\s+/g, ' ').trim();
  if (!t) return '';
  if (t.length > 150) t = t.slice(0, 150).replace(/[，,、：:;；\s]+$/, '') + '…';
  return t;
}
/* 在楼层卡片里，为没有原文的回复头补一段摘要（引用块里的不再重复补）。
 * 结构上和原生 [quote] 块对齐：把回复头 + 摘要一起包进 .nga-quote.q-auto，
 * 否则会出现「引用块的头部有底色、回复头的头部是白底」两种外观。 */
function fillQuotePreviews(root) {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll('.q-who[data-qpid]').forEach(el => {
    if (el.closest && el.closest('.nga-quote')) return;   // 已包在引用块/自动块里，不重复补
    const src = QUOTE_PID_INDEX.get(String(el.dataset.qpid));
    if (!src) return;
    const text = quoteDigest(src.content);
    if (!text) return;
    const wrap = document.createElement('span');
    wrap.className = 'nga-quote q-auto';
    if (el.parentNode) el.parentNode.insertBefore(wrap, el);
    wrap.appendChild(el);                                // 回复头挪进块内，和 [quote] 一致
    const s = document.createElement('span');
    s.className = 'q-quote-preview';
    s.textContent = text;
    wrap.appendChild(s);
    /* 被引原文带图：取第一张 [img] 生成小缩略图（点击走原有大图查看器） */
    const im = /\[img\]([^\[\]]+)\[\/img\]/i.exec(String(src.content || ''));
    if (im && im[1]) {
      s.textContent = text.replace(/\[图片\]/g, '').trim();   // 缩略图已示图，去掉占位文字
      const th = document.createElement('img');
      th.className = 'nga-img';
      th.src = absImg(im[1], settings.imgLogic === 'official');
      th.alt = '';
      wrap.appendChild(th);
    }
  });
}
/* ---------- 微信皮肤：图片独立成块，文字按图片切成多段气泡 ----------
 * 微信里图片是单独一条消息，不挤在文字气泡里：把 .p-body 顶层子节点按
 * 「图片节点」切开，文字段各自成气泡（.p-body），图片段单独成块（.chat-media）。
 * 移植自手机端 chatifyBody（theme-chat），桌面改为 theme-wechat 生效。
 * 注意：切段只看顶层子节点，引用块/折叠块是整体节点不会被拆开。 */
function chatifyBody(postEl) {
  try {
    if (!document.body.classList.contains('theme-wechat')) return;
    const body = postEl.querySelector('.p-body');
    if (!body || body.dataset.chatified) return;
    const isImgNode = n => n.nodeType === 1 && n.matches &&
      (n.matches('img.nga-img') || n.matches('.img-ph') ||
       (n.matches('a') && !!(n.querySelector && n.querySelector('img.nga-img'))));
    /* 段首/段尾的空 <br> 与纯空白会被气泡的 padding 顶成一大块空白行，先削掉 */
    const blankNode = n => (n.nodeType === 3 && !String(n.textContent || '').replace(/\u00a0/g, '').trim()) ||
                           (n.nodeType === 1 && n.tagName === 'BR');
    const trimSeg = el => {
      while (el.firstChild && blankNode(el.firstChild)) el.removeChild(el.firstChild);
      while (el.lastChild && blankNode(el.lastChild)) el.removeChild(el.lastChild);
      if (el.firstChild && el.firstChild.nodeType === 3) {
        el.firstChild.textContent = String(el.firstChild.textContent || '').replace(/^[\s\u00a0]+/, '');
      }
      if (el.lastChild && el.lastChild.nodeType === 3) {
        el.lastChild.textContent = String(el.lastChild.textContent || '').replace(/[\s\u00a0]+$/, '');
      }
    };
    const kids = Array.prototype.slice.call(body.childNodes);
    if (!kids.some(isImgNode)) { trimSeg(body); body.dataset.chatified = '1'; return; }
    body.dataset.chatified = '1';
    const segs = []; let cur = [];
    const imgOf = n => (n.matches && n.matches('img') ? n : (n.querySelector && n.querySelector('img')));
    /* 图片还是表情，交给 ngaImgKind 按来源定性（表情白名单 / 官方表情路径 / 小图兜底），
     * 不再看「是不是段首」也不再等图片加载：
     *   - 表情（[s:组:名]、贴表情地址的 [img]、不超过 200px 的小贴图）→ 留在气泡里行内排，
     *     段首的表情也一样，纯表情楼层就是一个小气泡（以前会被切成图片块，看着像跑出聊天框）；
     *   - 图片 → 一律独立成块，长图不用等 naturalWidth 也不会被塞进文字气泡。 */
    kids.forEach(n => {
      if (isImgNode(n)) {
        const im = imgOf(n);
        if (ngaImgKind(im) === 'smile') {
          /* ngaImgKind 命中尺寸兜底时已打标；这里再补一次保证段首/已知尺寸的图也带上 */
          if (im && typeof markSmile === 'function') markSmile(im);
          if (im) im.classList.add('nga-inline-img');
          cur.push(n);
        } else {
          if (cur.length) { segs.push(['t', cur]); cur = []; }
          segs.push(['i', [n]]);
        }
      } else cur.push(n);
    });
    if (cur.length) segs.push(['t', cur]);
    /* 统一造新节点，最后整体替换掉原 .p-body：
       避免第一个文字段为空时原 .p-body 残留，成了「多一个空白气泡」 */
    const made = [];
    segs.forEach(seg => {
      const type = seg[0], nodes = seg[1];
      if (type === 't') {
        const box = document.createElement('div');
        box.className = 'p-body';
        nodes.forEach(n => box.appendChild(n));
        trimSeg(box);
        const txt = (box.textContent || '').replace(/\s/g, '');
        /* 纯表情气泡没有文字，靠 img 判定留住；以前只认 .nga-smile，
         * 用 [img] 贴的表情包会被当空段整条丢掉 */
        if (!txt && !box.querySelector('img,.nga-quote,.nga-smile,.img-ph,.nga-video,.nga-collapse')) return;
        made.push(box);
      } else {
        const m = document.createElement('div');
        m.className = 'chat-media';
        nodes.forEach(n => m.appendChild(n));
        made.push(m);
      }
    });
    if (made.length) {
      const first = made[0];
      if (body.parentNode) body.parentNode.replaceChild(first, body);
      /* 顺序插入：必须跟着上一个节点走。以前固定插在 first.nextSibling 之前，
       * 第 3 段起会插到前一段前面，把「文字→图片→文字」搞成「文字→文字→图片」 */
      let prev = first;
      made.slice(1).forEach(n => {
        if (prev.parentNode) prev.parentNode.insertBefore(n, prev.nextSibling);
        prev = n;
      });
    } else if (body.parentNode) {
      body.parentNode.removeChild(body);
    }
    /* 图片若是缓存命中，load 事件早就过去了，上面按「尺寸未知」判成图片的
     * 小贴图不会再有第二次机会被搬回气泡。这里对已经量到尺寸的补一次，
     * 再延迟补一次：图片正在下载时 naturalWidth 已经有值、load 还没到。 */
    try {
      const sweep = () => Array.prototype.forEach.call(postEl.querySelectorAll('.chat-media img'), im => {
        if (im.naturalWidth) inlineTinyImg(im);
      });
      sweep();
      setTimeout(sweep, 400);
    } catch (e) {}
  } catch (e) {}
}
/* 另一个方向的兜底：正文里没带 data-kind 的图（网页兜底解析出来的、或用户脚本插入的）
 * 会被当成普通行内元素留在气泡里，量出来超过表情上限就搬出去单独成块。
 * 官方表情（.nga-smile / data-kind="smile"）不动。只在段尾搬，避免打乱文字顺序。 */
function uninlineBigImg(img) {
  if (!img || !img.classList || !img.classList.contains('nga-img')) return;
  if (img.dataset.kind === 'smile' || img.classList.contains('nga-smile')) return;
  /* 引用块里的图片由样式表缩成缩略图，整块留在气泡里，绝不搬出去 */
  if (img.closest && img.closest('.nga-quote')) return;
  const nw = img.naturalWidth | 0, nh = img.naturalHeight | 0;
  if (!nw || !nh) return;
  if (Math.max(nw, nh) <= SMILE_MAX_PX) return;     // 小图就该待在气泡里
  const body = img.closest && img.closest('.p-body');
  if (!body) return;
  let n = img.nextSibling, tail = '';
  while (n) {
    if (n.nodeType === 3) tail += n.textContent;
    else if (n.nodeType === 1 && n.tagName !== 'BR') tail += 'X';
    n = n.nextSibling;
  }
  if (tail.replace(/[\s\u00a0]/g, '')) return;      // 后面还有正文，别拆
  const media = document.createElement('div');
  media.className = 'chat-media';
  img.classList.remove('nga-inline-img');
  media.appendChild(img);
  delete img.dataset.sized;
  img.style.width = ''; img.style.maxWidth = ''; img.style.maxHeight = '';
  body.parentNode.insertBefore(media, body.nextSibling);
  const rest = (body.textContent || '').replace(/[\s\u00a0]/g, '');
  if (!rest && !body.querySelector('img,.nga-quote,.nga-video,.img-ph,.nga-collapse,.nga-smile')) body.remove();
}
/* 兜底纠正（与 chatifyBody 的判据同向）：[img] 贴的小贴图在渲染时还不知道尺寸，
 * 会先按图片独立成块。图片 load 完量出来不超过表情尺寸上限、并且就是楼层末尾
 * 那单独一张，就把它搬回上一条文字气泡里当行内表情——用户贴表情包时的观感。
 * 大图（长图/截图）不动：它们本来就该独立成块。
 * 后面还有段的、或图片块里有多张图的都不搬，避免打乱「文字→图→文字」的顺序。 */
function inlineTinyImg(img) {
  if (!img || !img.classList || !img.classList.contains('nga-img')) return;
  if (img.dataset.kind === 'smile' || img.classList.contains('nga-inline-img')) return;
  const nw = img.naturalWidth | 0, nh = img.naturalHeight | 0;
  if (!nw || !nh) return;
  if (Math.max(nw, nh) > SMILE_MAX_PX) return;              // 大图就该独立成块
  if (img.closest('.p-body')) return;
  const media = img.closest && img.closest('.chat-media');
  if (!media) return;
  if (media.querySelectorAll('img').length !== 1) return;
  const inChat = el => !!el && el.classList && (el.classList.contains('p-body') || el.classList.contains('chat-media'));
  if (inChat(media.nextElementSibling)) return;             // 后面还有段，别改顺序
  const prevBody = media.previousElementSibling;
  if (!prevBody || !prevBody.classList.contains('p-body')) return;
  /* 认出来是表情包就正式打标（data-kind + nga-smile class），样式层按表情缩放，
   * 和官方表情一样大，也不再参与图片宽度适配（sizeThreadImg 见到 smile 会跳过） */
  if (typeof markSmile === 'function') markSmile(img);
  else { img.setAttribute('data-kind', 'smile'); img.classList.add('nga-smile'); }
  img.classList.add('nga-inline-img');
  delete img.dataset.sized;
  img.style.width = ''; img.style.maxWidth = ''; img.style.maxHeight = '';
  prevBody.appendChild(img);
  media.remove();
}
function postNode(p, users, meta) {
  rememberQuotePosts([p]);
  const u = users[p.authorid] || {};
  const realName = prettyName(u.nickname || u.username || p._name || (p.lou === 0 ? (meta.author || '') : `UID:${p.authorid}`));
  const name = aliasName(p.authorid, realName);
  const avatar = u.avatar;
  const lou = typeof p.lou === 'number' ? p.lou : 0;
  const initial = (name || 'N').charAt(0).toUpperCase();
  const isMine = !!(me && me.uid != null && String(me.uid) === String(p.authorid));
  let avatarHtml;
  if (fishOn('mono')) {
    // 问题9：把图标改为文字图标时，用户头像也变成纯文字头像
    avatarHtml = `<div class="avatar">${esc(initial)}</div>`;
  } else if (avatar && typeof avatar === 'string') {
    const src = /^https?:\/\//i.test(avatar) ? avatar : absImg(avatar);
    avatarHtml = `<div class="avatar"><img src="${esc(src)}" referrerpolicy="no-referrer" onerror="this.parentElement.textContent='${esc(initial)}'"></div>`;
  } else {
    avatarHtml = `<div class="avatar">${esc(initial)}</div>`;
  }
  const body = convertCached(p);
  const bodyHtml = (body && body.trim())
    ? body
    : `<span class="p-empty">该楼层正文没取到（NGA 返回数据被截断）<span class="p-retry" data-tid="${p._tid || activeTid || ''}">重新加载</span></span>`;
  /* 编辑时间：原始 alterinfo 是「[E1796610328 0 0]」这种串，解析成「10:25 编辑」，
   * 解析不出来就整段不显示（不要把方括号数字露给用户） */
  const alterTxt = fmtAlter(p.alterinfo, p.postdatetimestamp || p.postdate);
  const alterHtml = alterTxt ? `<span class="p-alter"> · ${alterTxt}</span>` : '';
  const div = document.createElement('div');
  div.className = 'post' + (lou === 0 ? ' op' : '');
  div.dataset.lou = lou;
  if (p.authorid != null) div.dataset.uid = String(p.authorid);
  if (p.pid) div.dataset.pid = p.pid;
  if (isMine) div.classList.add('mine');
  div.innerHTML = `
    <div class="p-side">${avatarHtml}</div>
    <div class="p-main">
      <div class="p-head">
        <span class="p-name" data-uid="${p.authorid != null ? p.authorid : ''}" data-uname="${esc(realName)}">${esc(name)}${tagChipsHtml(p.authorid)}</span>
        <span class="p-floor">${lou === 0 ? '<em>楼主</em>' : '#' + lou}</span>${lou === 0 ? `<span class="p-time p-head-time" title="发帖时间">${esc(fmtTime(p.postdatetimestamp || p.postdate))}</span>` : ''}
      </div>
      <div class="p-body">${bodyHtml}</div>
      <div class="p-foot">
        ${voteHtml(p)}
        <button class="p-act-btn p-quote-btn" data-pid="${p.pid || ''}" data-lou="${lou}" title="引用该楼层并回帖">↩ 引用</button>
        <button class="p-act-btn p-reply-btn" data-pid="${p.pid || ''}" data-lou="${lou}" title="回复该楼层">✎ 回复</button>
        ${isMine && p.pid ? `<button class="p-act-btn p-edit-btn" data-pid="${p.pid}" data-lou="${lou}" title="编辑该楼层">✎ 编辑</button>` : ''}
        <span class="p-time">${esc(fmtTime(p.postdatetimestamp || p.postdate))}${alterHtml}</span>
      </div>
    </div>`;
  /* 「回复」模板的楼层只有 pid、没有原文：按 pid 把被回复楼层摘要补到回复头下面 */
  try { fillQuotePreviews(div); } catch (e) {}
  /* 微信皮肤：图片单独成块、正文按图片切成多段气泡 */
  try { chatifyBody(div); } catch (e) {}
  return div;
}
async function openThread(tid, opts = {}) {
  if (leftBackOnProfileClose) leftBackOnProfileClose.opened = true;
  return openThreadPage(tid, 1, null, opts);
}
/* 正文缺失时点「重新加载」 */
document.addEventListener('click', (e) => {
  const r = e.target.closest && e.target.closest('.p-retry');
  if (!r) return;
  const tid = Number(r.dataset.tid) || activeTid;
  if (!tid) return;
  openThreadPage(tid, readState ? readState.viewPage : 1, null, { noCache: true, forceHtml: true });
});
/* ---------- 帖子数据加载：JSON 优先，被截断时用网页解析补齐（v2.3） ---------- */
// threadModel() 已搬至 thread-parse.js
// _entityBox 声明已搬至 thread-parse.js（decodeEntities 的依赖，随函数搬家）
// decodeEntities() 已搬至 thread-parse.js
/* 网页里有一段 //userinfostart 的脚本：commonui.userInfo.setAll({uid:{username,avatar,…}})，
 * 作者昵称、头像其实都在这里面（<a id=postauthorN> 是空标签，靠前端 JS 填），
 * 以前没解析它，导致网页解析出来的楼主显示成 UID:xxx。 */
// parseHtmlUsers() 已搬至 thread-parse.js
/* 网页里还有 var __PAGE = {0:'当前地址',1:总页数,2:当前页,3:每页条数}，比翻链接找最大页码准确 */
// parseHtmlPageInfo() 已搬至 thread-parse.js
/* 网页兜底解析：NGA 的 read.php JSON 有时会被服务端截断（约 15% 的帖子），
 * 但同一帖子的 HTML 页面始终完整，这里把楼层/作者/时间/楼层号全部解析出来 */
/* 从网页里的 commonui.postArg.proc(...) 调用提取每层楼的真实元数据。
 * 这是 NGA 前端自己用的数据源，比从 DOM 里猜 a[name=l#] 精确：
 * 参数 [0]=楼层 [10]=pid [11]=类型 [13]=作者uid [14]=发帖时间戳 [16]=正文长度 */
// splitJsArgs() 已搬至 thread-parse.js
// jsLiteral() 已搬至 thread-parse.js
// parsePostArgs() 已搬至 thread-parse.js
async function fetchThreadHtml(tid, page) {
  const res = await window.nga.fetch(`${API}/read.php?tid=${tid}&page=${page}`, { raw: true });
  if (!res.ok && res.status !== 200) throw new Error('HTTP ' + res.status);
  const bytes = Uint8Array.from(atob(res.b64 || ''), c => c.charCodeAt(0));
  const html = new TextDecoder('gb18030').decode(bytes);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const users = parseHtmlUsers(html);
  const argsMap = parsePostArgs(html);
  const trs = Array.from(doc.querySelectorAll("tr[id^='post1strow']"));
  const posts = [];
  trs.forEach((tr, idx) => {
    const em = /(\d+)$/.exec(tr.id || '');
    const i = em ? em[1] : String(idx);
    const floor = Number(i);
    const meta = argsMap[floor] || {};
    const cont = doc.getElementById('postcontent' + i);
    const subjEl = doc.getElementById('postsubject' + i);
    const dateEl = doc.getElementById('postdate' + i);
    const auEl = doc.getElementById('postauthor' + i);
    if (!cont && !subjEl) return;
    let uid = Number(meta.uid) || 0;
    if (!uid && auEl) {
      const um = /uid=(\d+)/.exec(auEl.getAttribute('href') || '');
      if (um) uid = Number(um[1]);
    }
    const info = uid ? users[uid] : null;
    const name = (auEl && (auEl.textContent || '').trim()) || (info && info.username) || '';
    if (uid && !users[uid]) users[uid] = { uid, username: name || ('UID:' + uid), avatar: '', signature: '' };
    posts.push({
      authorid: uid,
      lou: Number.isFinite(floor) ? floor : idx,
      pid: Number(meta.pid) || 0,
      // NGA 把 BBCode 源码直接放在 #postcontentN 里（浏览器端由 JS 渲染），
      // 所以这里取出来还原成 BBCode 文本，再交给 convertNGA 统一渲染
      content: cont ? extractUbb(cont) : '',
      _html: true,
      _name: name,
      postdatetimestamp: Number(meta.ts) || 0,
      subject: subjEl ? (subjEl.textContent || '').trim() : '',
      postdate: dateEl ? (dateEl.textContent || '').trim() : ''
    });
  });
  if (!posts.length) throw new Error('网页里没有解析到楼层');
  const pi = parseHtmlPageInfo(html, page, posts.length || 20);
  let totalPages = pi.totalPages;
  if (totalPages <= 1) {
    doc.querySelectorAll("a[href*='page=']").forEach(a => {
      const pm = /[?&]page=(\d+)/.exec(a.getAttribute('href') || '');
      if (pm) totalPages = Math.max(totalPages, Number(pm[1]));
    });
  }
  const per = pi.per || posts.length || 20;
  let subject = '';
  const firstSubj = doc.querySelector("h3[id^='postsubject']");
  if (firstSubj && (firstSubj.textContent || '').trim()) subject = firstSubj.textContent.trim();
  if (!subject) {
    const tt = doc.querySelector('title');
    subject = (tt ? tt.textContent : '').replace(/\s*NGA玩家社区\s*$/, '').trim();
  }
  const firstUser = posts[0] ? users[posts[0].authorid] : null;
  /* HTML 模式下也把 fid 抓出来（回帖要用；JSON 模式的 __T.fid 天然有，
     这里从引用/回复链接里提，抓不到就留 0 由上层兜底） */
  let fid = 0;
  const fm = /post\.php\?(?:[^"'\s]*&)?fid=(\d+)/.exec(html) || /post\.php\?fid=(\d+)/.exec(html);
  if (fm) fid = Number(fm[1]);
  return {
    __R: posts,
    __U: users,
    __T: {
      tid, subject, fid,
      authorid: posts[0] ? posts[0].authorid : 0,
      author: (firstUser && firstUser.username) || '',
      replies: 0
    },
    __R__ROWS_PAGE: per,
    __ROWS: totalPages * per,
    __totalPages: totalPages,
    __PAGE: pi.curPage || page,
    __HTML: true
  };
}
/* 两份数据逐楼合并：接口那份正文是 BBCode（渲染质量最高），网页那份结构和图片最全。
 * 接口被截断时它已输出的楼层是完整的（断点在楼层的 attachs 字段），缺的楼层由网页补齐。 */
function mergeModels(jsonModel, htmlModel) {
  if (!htmlModel) return jsonModel;
  if (!jsonModel) return htmlModel;
  const keyOf = p => (p.pid ? 'p' + p.pid : 'l' + p.lou);
  const bucket = new Map();
  htmlModel.posts.forEach(p => bucket.set(keyOf(p), { html: p }));
  jsonModel.posts.forEach(p => {
    const k = keyOf(p);
    const hit = bucket.get(k);
    if (hit) hit.json = p; else bucket.set(k, { json: p });
  });
  const merged = [];
  bucket.forEach(v => {
    const j = v.json, h = v.html;
    if (j && j.content && j.content.trim()) { merged.push(j); return; }
    if (h && h.content && h.content.trim()) { merged.push(h); return; }
    merged.push(j || h);
  });
  merged.sort((a, b) => (Number(a.lou) || 0) - (Number(b.lou) || 0));
  const users = Object.assign({}, htmlModel.users, jsonModel.users);
  const meta = Object.assign({}, htmlModel.meta, jsonModel.meta);
  const firstU = users[merged[0] && merged[0].authorid];
  if ((!meta.author || /^UID:/.test(String(meta.author))) && firstU && firstU.username) meta.author = firstU.username;
  return {
    posts: merged, meta, users,
    per: jsonModel.per || htmlModel.per,
    rows: Math.max(jsonModel.rows || 0, htmlModel.rows || 0),
    totalPages: Math.max(jsonModel.totalPages || 1, htmlModel.totalPages || 1),
    page: jsonModel.page || htmlModel.page,
    html: false,
    mixed: true
  };
}
async function loadThreadData(tid, page, opts = {}) {
  let lastErr = null;
  let model = null;
  let truncated = false;
  if (!opts.forceHtml) {
    try {
      const data = await ngaGet('read.php', { tid, page }, opts);
      if (data && arrOf(data.__R).length) {
        model = threadModel(data, page);
        truncated = !!data.__TRUNC;
      } else {
        lastErr = new Error('NGA 返回数据不完整');
        truncated = true;
      }
    } catch (err) {
      lastErr = err;
      if (err.code === 'LOGIN' || err.code === 'PERM') throw err;
      // PARSE = 服务端把 JSON 截断到无法解析，同样走网页补齐
      truncated = err.code === 'PARSE';
    }
  }
  const short = !!(model && model.page < model.totalPages && model.posts.length < model.per);
  if (model && !truncated && !short) return model;
  try {
    const htmlModel = threadModel(await fetchThreadHtml(tid, page), page);
    return mergeModels(model, htmlModel);
  } catch (e) {
    lastErr = lastErr || e;
    // 两条通道都没拿到：再给接口一次机会（可能是网络抖动而非截断）
    if (!model) {
      try {
        const data = await ngaGet('read.php', { tid, page }, Object.assign({}, opts, { noCache: true }));
        if (data && arrOf(data.__R).length) return threadModel(data, page);
      } catch (e2) { lastErr = lastErr || e2; }
    }
  }
  if (model) return model;
  throw lastErr || new Error('帖子内容加载失败');
}
/* 降级：内嵌网页视图（NGA 登录状态已带上，可正常看视频/图片） */
function showFallbackWebview(tid, page, reason) {
  const pane = $('#contentPane');
  pane.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'fallback-wrap';
  const head = document.createElement('div');
  head.className = 'fallback-head';
  head.innerHTML = `<span>⚠ ${esc(reason || '接口异常')} · 已切换到网页视图</span>
    <span class="fb-acts"><span class="c-btn" id="fbRetry">重试原生解析</span><a id="fbBrowser">在浏览器中打开</a></span>`;
  const wv = document.createElement('webview');
  wv.className = 'fallback-webview';
  wv.setAttribute('partition', 'persist:nga');
  wv.setAttribute('src', `${API}/read.php?tid=${tid}&page=${page || 1}`);
  wrap.appendChild(head);
  wrap.appendChild(wv);
  pane.appendChild(wrap);
  head.querySelector('#fbRetry').addEventListener('click', () => openThreadPage(tid, page || 1, null, { noCache: true }));
  head.querySelector('#fbBrowser').addEventListener('click', () => window.nga.openExternal(`${API}/read.php?tid=${tid}&page=${page || 1}`));
}
/* ---------- 页码 / 楼层选择面板（替代手输数字） ---------- */
function closeJumpPanel() {
  const p = $('#jumpPanel');
  if (p) p.remove();
}
function openJumpPanel(tid, anchor, totalPages, rows, per, curPage) {
  const open = $('#jumpPanel');
  if (open && open.dataset.tid === String(tid)) { closeJumpPanel(); return; }
  closeJumpPanel();
  per = per || 20;
  const totalLou = Math.max(1, Math.min(Number(rows) || totalPages * per, totalPages * per));
  const panel = document.createElement('div');
  panel.className = 'jump-panel';
  panel.id = 'jumpPanel';
  panel.dataset.tid = String(tid);
  panel.innerHTML = `
    <div class="jp-head">
      <span>第 <b>${curPage}</b> / ${totalPages} 页 · 共 ${totalLou} 楼</span>
      <span class="jp-x" title="关闭">×</span>
    </div>
    <div class="jp-label">页码</div>
    <div class="jp-pages" id="jpPages"></div>
    <div class="jp-label">楼层（点数字直接跳）</div>
    <div class="jp-floors" id="jpFloors"></div>
    <div class="jp-foot"><span class="c-btn" id="jpMore"></span></div>`;
  document.body.appendChild(panel);
  const rect = anchor.getBoundingClientRect();
  const w = 470;
  panel.style.width = w + 'px';
  panel.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, Math.round(rect.left - 120))) + 'px';
  panel.style.top = Math.max(8, Math.min(window.innerHeight - 400, Math.round(rect.bottom + 6))) + 'px';
  panel.querySelector('.jp-x').addEventListener('click', closeJumpPanel);

  // 页码
  const pages = panel.querySelector('#jpPages');
  for (let p = 1; p <= totalPages; p++) {
    const el = document.createElement('span');
    el.className = 'jp-page' + (p === curPage ? ' cur' : '');
    el.textContent = p;
    el.title = `第 ${p} 页（${(p - 1) * per} - ${Math.min(totalLou - 1, p * per - 1)} 楼）`;
    el.addEventListener('click', () => { closeJumpPanel(); openThreadPage(tid, p); });
    pages.appendChild(el);
  }

  // 楼层（分批渲染，避免大帖一次插入上万节点）
  const box = panel.querySelector('#jpFloors');
  const more = panel.querySelector('#jpMore');
  const BATCH = 240;
  let rendered = 0;
  const renderMore = () => {
    const end = Math.min(totalLou, rendered + BATCH);
    const frag = document.createDocumentFragment();
    for (let f = rendered; f < end; f++) {
      const el = document.createElement('span');
      const inPage = Math.floor(f / per) + 1 === curPage;
      el.className = 'jp-floor' + (inPage ? ' in-page' : '') + (f === 0 ? ' op' : '');
      el.textContent = f === 0 ? '楼主' : f + '楼';
      el.addEventListener('click', () => {
        closeJumpPanel();
        const p = Math.floor(f / per) + 1;
        // 该楼所在页已加载在 DOM 里（含向上加载过的页）就直接滚过去，不再重新请求
        if (readState && readState.tid === tid && p >= readState.minPage && p <= readState.page) jumpToLou(f);
        else openThreadPage(tid, p, f);
      });
      frag.appendChild(el);
    }
    box.appendChild(frag);
    rendered = end;
    more.classList.toggle('hidden', rendered >= totalLou);
    more.textContent = `加载更多楼层（已显示 ${rendered} / ${totalLou}）`;
  };
  renderMore();
  more.addEventListener('click', renderMore);
}
/* 点空白处 / Esc 关闭楼层面板 */
document.addEventListener('click', (e) => {
  const p = $('#jumpPanel');
  if (!p) return;
  if (p.contains(e.target) || (e.target.closest && e.target.closest('#jumpBtn'))) return;
  closeJumpPanel();
});
async function openThreadPage(tid, page, targetLou, opts = {}) {
  const tOpen = performance.now();
  const seq = ++openSeq;
  activeTid = tid;
  if (leftBackOnProfileClose) leftBackOnProfileClose.opened = true;
  document.querySelectorAll('.thread-item').forEach(el => {
    el.classList.toggle('active', parseInt(el.dataset.tid, 10) === tid);
  });
  const pane = $('#contentPane');
  pane.innerHTML = '<div class="placeholder">正在加载帖子内容…</div>';
  readState = null;
  let model;
  try {
    model = await loadThreadData(tid, page, opts);
  } catch (err) {
    if (seq !== openSeq) return;
    if (err.code === 'PARSE' || err.code === 'LOGIN') {
      showFallbackWebview(tid, page, err.code === 'LOGIN' ? '登录状态可能已过期' : 'NGA 返回数据不完整');
    } else {
      const raw = String(err.message || '');
      const friendly = /2048|找不到主题/.test(raw)
        ? '该主题不存在、已被删除，或当前账号没有访问权限（多见于过期活动帖、权限版块）'
        : (/403/.test(raw) ? 'NGA 拒绝访问（403）。此帖可能被版主锁定或删除；也可能是查询过于频繁，稍后重试' : raw);
      // 403/503 等：给出浏览器降级入口，避免用户卡在错误页
      pane.innerHTML = `<div class="error-box">加载失败：${esc(friendly)}<br><br>可在账号菜单里重新登录后重试，或直接在浏览器打开：<br><a href="#" id="errOpenBrowser" style="color:var(--nga-blue);text-decoration:underline;display:inline-block;margin-top:8px">🌐 在浏览器中打开该帖</a></div>`;
      const eb = $('#errOpenBrowser');
      if (eb) eb.addEventListener('click', (ev) => { ev.preventDefault(); window.nga.openExternal(`${API}/read.php?tid=${tid}`); });
    }
    return;
  }
  if (seq !== openSeq) return;
  const posts = model.posts;
  const meta = model.meta;
  const users = model.users;
  const per = model.per;
  const rows = model.rows;
  const totalPages = model.totalPages;
  const curPage = model.page || page || 1;
  if (!posts.length) { showFallbackWebview(tid, page, '接口未返回楼层'); return; }
  const opPost = posts.find(p => p.lou === 0) || posts[0];
  readState = { tid, page: curPage, minPage: curPage, viewPage: curPage, totalPages, loading: false, loadingPrev: false, userScrolled: false, per, rows, html: model.html, pid0: opPost && opPost.pid ? opPost.pid : 0, posts: posts.slice(), users, meta };
  LOGX('info', 'thread', '打开帖子成功', {
    tid, page: curPage, posts: posts.length, totalPages,
    source: model.mixed ? 'json+html合并' : (model.html ? '网页解析' : '接口'),
    ms: Math.round(performance.now() - tOpen)
  });
  const topicTitle = meta.subject || (posts[0] && posts[0].subject) || '(无标题)';
  recordHistory(tid, topicTitle, activeFid);
  $('#fxContent').textContent = topicTitle === '(无标题)' ? '' : topicTitle;

  pane.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'content-head';
  head.innerHTML = `
    <div class="c-title">${fmtSubject(topicTitle)}</div>
    <div class="c-meta">
      <span>楼主：${esc(aliasName(meta.authorid, prettyName(meta.author || '')))}</span>
      <span>回复 ${meta.replies || 0}</span>
      <span class="c-page-ind" id="pageInd">第 ${curPage} / ${totalPages} 页</span>
      <span class="c-btn c-jump" id="jumpBtn" title="点这里选页码 / 楼层，不用手输数字">跳转 ▾</span>
      <span class="c-btn" id="backOpBtn" title="回到本帖主楼（第 1 页第 0 楼）">⇤ 返回主楼</span>
      <span class="c-btn" id="toFloorEndBtn" title="跳到本帖最后一页的楼底">⇥ 跳转楼底</span>
      <span class="c-btn" id="fwdLinkBtn" title="复制该帖链接，直接粘贴转发">🔗 复制帖子链接</span>
      <span class="c-btn" id="fwdImgBtn" title="生成主楼 + 最多赞的 10 条回复长图，并自动复制">🖼 图片转发</span>
      <span class="c-btn" id="replyBtn">✎ 回复</span>
      <a id="openInBrowser">在浏览器中打开</a>
      <span class="c-btn" id="refreshThreadBtn" title="重新加载本帖（绕过缓存）">⟳ 刷新</span>
    </div>`;
  pane.appendChild(head);
  head.querySelector('#openInBrowser').addEventListener('click', () =>
    window.nga.openExternal(`${API}/read.php?tid=${tid}`));
  head.querySelector('#refreshThreadBtn').addEventListener('click', () =>
    openThreadPage(tid, (readState && readState.viewPage) || 1, null, { noCache: true }));
  head.querySelector('#replyBtn').addEventListener('click', () =>
    openComposer('reply', { tid, fid: (meta.fid != null ? Number(meta.fid) : null) || activeFid, subject: topicTitle, pid0: readState.pid0 }));
  head.querySelector('#backOpBtn').addEventListener('click', (ev) => backToOp(tid, ev.currentTarget));
  head.querySelector('#toFloorEndBtn').addEventListener('click', (ev) => goThreadEnd(tid, totalPages, ev.currentTarget));
  head.querySelector('#fwdLinkBtn').addEventListener('click', (ev) => copyThreadLink(tid, ev.currentTarget));
  head.querySelector('#fwdImgBtn').addEventListener('click', () => forwardQuick(tid));
  head.querySelector('#jumpBtn').addEventListener('click', (ev) => {
    ev.stopPropagation();
    openJumpPanel(tid, ev.currentTarget, totalPages, rows, per, (readState && readState.viewPage) || curPage);
  });

  // 接口被服务端截断时已在上层与网页版逐楼合并，用户无感；
  // 不再插「接口数据不完整」提示条（网页视图入口在顶部「在浏览器中打开」）
  const scroll = document.createElement('div');
  scroll.className = 'content-scroll';
  // 顶部提示条：第 1 页之后才显示「上滑加载上一页」
  const topHint = document.createElement('div');
  topHint.className = 'page-hint page-hint-top';
  topHint.id = 'infiniteTop';
  scroll.appendChild(topHint);
  // 整页楼层一次性插入：避免 20 次 appendChild 触发 20 次重排
  const frag = document.createDocumentFragment();
  let hotDone = false;
  posts.forEach(p => {
    const node = postNode(p, users, meta);
    node.dataset.page = String(curPage);
    frag.appendChild(node);
    // 热评只出现在第 1 页，紧跟主楼之后（1 楼之前）
    if (!hotDone && curPage === 1 && p.lou === 0) {
      const hb = hotBlockNode(p, users, tid, per);
      if (hb) { frag.appendChild(hb); hotDone = true; }
    }
  });
  scroll.appendChild(frag);
  const sentinel = document.createElement('div');
  sentinel.className = 'infinite-sentinel';
  sentinel.id = 'infiniteSentinel';
  scroll.appendChild(sentinel);
  pane.appendChild(scroll);
  updateSentinel(sentinel);
  syncTopHint();
  updatePageInd();
  topHint.addEventListener('click', () => {
    if (readState && readState.minPage > 1) loadPrevPage(scroll, seq);
  });
  sentinel.addEventListener('click', () => {
    if (readState && readState.page < readState.totalPages) loadNextPage(scroll, seq);
  });

  // 滚动节流：一帧只处理一次，滚动时同步「当前可视页」与上下加载
  let scrollTick = false;
  scroll.addEventListener('wheel', (ev) => {
    // 直接打开第 N 页时停在顶部，只有用户真的向上滑才去取上一页，避免一进来就偷偷多请求。
    // 已经在顶部时滚轮不会再产生 scroll 事件，所以这里要直接触发。
    if (!readState) return;
    if (ev.deltaY < 0) {
      readState.userScrolled = true;
      if (scroll.scrollTop < 180) loadPrevPage(scroll, seq);
    }
  }, { passive: true });
  let touchY = 0;
  scroll.addEventListener('touchstart', (ev) => {
    if (readState) readState.userScrolled = true;
    touchY = ev.touches && ev.touches[0] ? ev.touches[0].clientY : 0;
  }, { passive: true });
  scroll.addEventListener('touchmove', (ev) => {
    const y = ev.touches && ev.touches[0] ? ev.touches[0].clientY : 0;
    if (readState && y > touchY + 8 && scroll.scrollTop < 180) loadPrevPage(scroll, seq);
    touchY = y;
  }, { passive: true });
  scroll.addEventListener('scroll', () => {
    if (readState && scroll.scrollTop > 60) readState.userScrolled = true;
    if (scrollTick) return;
    scrollTick = true;
    requestAnimationFrame(() => {
      scrollTick = false;
      if (scroll.scrollTop < 180) loadPrevPage(scroll, seq);
      if (scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 320) loadNextPage(scroll, seq);
      updatePageInd();
    });
  }, { passive: true });
  const io = new IntersectionObserver((entries) => {
    if (entries.some(x => x.isIntersecting)) loadNextPage(scroll, seq);
  }, { root: scroll, rootMargin: '500px 0px' });
  io.observe(sentinel);
  const ioTop = new IntersectionObserver((entries) => {
    if (entries.some(x => x.isIntersecting)) loadPrevPage(scroll, seq);
  }, { root: scroll, rootMargin: '300px 0px' });
  ioTop.observe(topHint);

  if (targetLou != null) {
    setTimeout(() => {
      const el = document.querySelector(`.post[data-lou="${targetLou}"]`);
      if (el) { flashPost(el); return; }
      // 楼层不在本页：按真实每页条数再算一次页码（不同接口每页条数可能不同）
      const perNow = readState ? readState.per : per;
      const want = Math.floor(targetLou / perNow) + 1;
      const curView = readState ? readState.viewPage : page;
      if (readState && want !== curView && want >= 1 && want <= readState.totalPages) {
        openThreadPage(tid, want, targetLou);
      } else {
        toast(`第 ${targetLou} 楼不在当前页`);
      }
    }, 120);
  }
  if (opts && opts.targetPid) {
    const pid = String(opts.targetPid);
    setTimeout(() => {
      const el = document.querySelector(`.post[data-pid="${pid}"]`);
      if (el) flashPost(el);
      else toast('该回复楼层不在已加载页面中，可点「回复记录」用楼层跳转');
    }, 120);
  }
  if (opts && opts.targetUid) {
    const uid = String(opts.targetUid);
    setTimeout(() => {
      const el = document.querySelector(`.post[data-uid="${uid}"]`);
      if (el) flashPost(el);
    }, 140);
  }
}
/* 引用跳转返回：记录来源楼层，悬浮按钮手动返回 */
let refBack = null;
$('#refBackBtn').addEventListener('click', async () => {
  if (!refBack) { $('#refBackBtn').classList.add('hidden'); return; }
  const back = refBack;
  refBack = null;
  $('#refBackBtn').classList.add('hidden');
  if (!back.tid) return;
  await openThread(back.tid, {});
  if (back.lou != null) setTimeout(() => jumpToLou(back.lou), 120);
});
$('#refBackCloseBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  refBack = null;
  $('#refBackBtn').classList.add('hidden');
});
function flashPost(el) {
  if (!el) return;
  el.scrollIntoView({ block: 'center' });
  el.classList.remove('floor-flash');
  void el.offsetWidth;
  el.classList.add('floor-flash');
}
function jumpToLou(lou) {
  const el = document.querySelector(`.post[data-lou="${lou}"]`);
  if (el) flashPost(el);
  else toast(`第 ${lou} 楼不在已加载的页面中`);
}
function jumpToPid(pid) {
  const el = document.querySelector(`.post[data-pid="${pid}"]`);
  if (el) flashPost(el);
  else toast('该楼层不在已加载的页面中，可到对应页查看');
}
document.addEventListener('click', (e) => {
  const q = e.target.closest && e.target.closest('.q-who[data-qpid]');
  /* 回复头现在都带 data-qpid：被回复楼层就在已加载的 DOM 里 → 直接定位；
     不在 DOM 里但带 tid 的（q-ref），交给下面的翻页跳转，不再弹「不在已加载页面」 */
  if (q && /^\d+$/.test(String(q.dataset.qpid)) && document.querySelector(`.post[data-pid="${q.dataset.qpid}"]`)) {
    jumpToPid(q.dataset.qpid); return;
  }
  if (q && !q.dataset.rtid) { jumpToPid(q.dataset.qpid); return; }
  const qr = e.target.closest && e.target.closest('.q-ref[data-rtid]');
  if (qr) {
    const rtid = parseInt(qr.dataset.rtid, 10);
    if (!rtid) return;
    // 记录当前所在帖子/楼层，供「返回」使用
    const srcPost = qr.closest('.post');
    refBack = { tid: activeTid, lou: srcPost ? parseInt(srcPost.dataset.lou, 10) : 0 };
    $('#refBackBtn').classList.remove('hidden');
    const rlou = qr.dataset.rlou != null ? parseInt(qr.dataset.rlou, 10) : null;
    if (rlou != null && !isNaN(rlou)) {
      // 有精确楼层号：计算所在页并跳到该楼层
      openThreadPage(rtid, Math.floor(rlou / 20) + 1, rlou);
    } else {
      openThread(rtid, qr.dataset.ruid ? { targetUid: qr.dataset.ruid } : {});
    }
    return;
  }
  const nameEl = e.target.closest && e.target.closest('.p-name[data-uid]');
  if (nameEl && nameEl.dataset.uid) {
    openProfile(nameEl.dataset.uid, nameEl.dataset.uname, nameEl.closest('.post'));
    return;
  }
  const avEl = e.target.closest && e.target.closest('.post .avatar');
  if (avEl) {
    const post = avEl.closest('.post');
    const nameEl2 = post.querySelector('.p-name');
    if (nameEl2 && nameEl2.dataset.uid) {
      openProfile(nameEl2.dataset.uid, nameEl2.dataset.uname, post);
    }
  }
});
function updateSentinel(sentinel) {
  if (!readState || !sentinel) return;
  if (readState.loading) {
    sentinel.className = 'infinite-sentinel is-loading';
    sentinel.innerHTML = '<span class="ph-spin"></span><span>正在加载第 ' + (readState.page + 1) + ' 页…</span>';
    return;
  }
  if (readState.page >= readState.totalPages) {
    sentinel.className = 'infinite-sentinel is-end';
    sentinel.innerHTML = '✓ 已加载全部 ' + readState.totalPages + ' 页';
    return;
  }
  sentinel.className = 'infinite-sentinel is-more';
  sentinel.innerHTML = '<span class="is-arrow">↓</span><span>继续下滑 · 加载第 ' + (readState.page + 1) + ' 页</span>';
}
/* 顶部提示：minPage > 1 时才提示可以继续往上加载 */
function syncTopHint() {
  const el = $('#infiniteTop');
  if (!el || !readState) return;
  if (readState.loadingPrev) {
    el.className = 'page-hint page-hint-top is-loading';
    el.innerHTML = '<span class="ph-spin"></span><span>正在加载第 ' + Math.max(1, readState.minPage - 1) + ' 页…</span>';
    return;
  }
  if (readState.minPage > 1) {
    el.className = 'page-hint page-hint-top is-more';
    el.innerHTML = '<span class="ph-arrow">↑</span><span>继续上滑 · 加载第 ' + (readState.minPage - 1) + ' 页</span>';
  } else {
    el.className = 'page-hint page-hint-top is-end';
    el.innerHTML = '— 已经是第 1 页 —';
  }
}
/* 当前可视页 = 视口顶部第一个楼层所属的页（向上滚回第 1 页时页码会跟着变回去） */
function visiblePage() {
  if (!readState) return 1;
  const scroll = document.querySelector('.content-scroll');
  if (!scroll) return readState.page;
  const anchor = scroll.getBoundingClientRect().top + 8;
  const nodes = scroll.querySelectorAll('.post[data-page]');
  let cur = readState.minPage || 1;
  for (let i = 0; i < nodes.length; i++) {
    const r = nodes[i].getBoundingClientRect();
    if (r.bottom <= anchor) continue;         // 已经滚过去的楼层
    cur = Number(nodes[i].dataset.page) || cur;
    break;
  }
  readState.viewPage = cur;
  return cur;
}
function updatePageInd() {
  if (!readState) return;
  const ind = $('#pageInd');
  if (ind) {
    const v = visiblePage();
    const txt = '第 ' + v + ' / ' + readState.totalPages + ' 页';
    if (ind.textContent !== txt) ind.textContent = txt;
  }
  syncTopHint();
}
async function loadNextPage(scroll, seq) {
  if (!readState || readState.loading || readState.page >= readState.totalPages) return;
  if (seq !== undefined && seq !== openSeq) return;
  readState.loading = true;
  const nextPage = readState.page + 1;
  const sentinel = $('#infiniteSentinel');
  updateSentinel(sentinel);
  try {
    const model = await loadThreadData(readState.tid, nextPage, { noCache: true });
    if (seq !== openSeq) return;
    const divider = document.createElement('div');
    divider.className = 'page-divider';
    divider.innerHTML = `<span>第 ${readState.page} 页</span><span class="pd-sub">↓</span><span>第 ${nextPage} 页</span>`;
    const frag = document.createDocumentFragment();
    frag.appendChild(divider);
    model.posts.forEach(p => {
      p._tid = readState.tid;
      const node = postNode(p, model.users, model.meta);
      node.dataset.page = String(model.page || nextPage);
      frag.appendChild(node);
    });
    scroll.insertBefore(frag, sentinel);
    readState.page = model.page || nextPage;
    readState.posts = (readState.posts || []).concat(model.posts);
    Object.assign(readState.users || (readState.users = {}), model.users || {});
    readState.per = model.per || readState.per;
    readState.rows = model.rows || readState.rows;
    readState.totalPages = Math.max(readState.totalPages, model.totalPages || 1);
    readState.loading = false;
    updateSentinel(sentinel);
    updatePageInd();
    if (scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 320) {
      loadNextPage(scroll, seq);
    }
  } catch (err) {
    LOGX('warn', 'thread', '下一页加载失败', { tid: readState && readState.tid, page: nextPage, error: String(err && err.message || err) });
    if (sentinel && seq === openSeq) {
      sentinel.className = 'infinite-sentinel is-error';
      sentinel.textContent = `第 ${nextPage} 页加载失败：${err.message}（继续下拉自动重试）`;
    }
  } finally {
    if (readState) readState.loading = false;
  }
}
/* 向上加载：从第 N 页直接跳进来时，允许一路往上滚回第 1 页。
 * 插入后补偿 scrollTop，视觉上停在原来那一楼，不会跳动。 */
async function loadPrevPage(scroll, seq) {
  if (!readState || readState.loadingPrev || readState.minPage <= 1) return;
  if (!readState.userScrolled) return;   // 刚打开还在顶部：等用户自己往上滑
  if (seq !== undefined && seq !== openSeq) return;
  if (readState.loading) return;                 // 与向下加载互斥，避免两份数据交叉插入
  readState.loadingPrev = true;
  const prevPage = readState.minPage - 1;
  syncTopHint();
  try {
    const model = await loadThreadData(readState.tid, prevPage, { noCache: true });
    if (seq !== openSeq) return;
    /* v1.0.29：插入锚点必须是「当前最上面那一页的首楼」，而且要插到它上面那条分隔条之前。
       旧写法固定取 scroll.querySelector('.post')：第二次往上补页时，上一次插入的分隔条
       仍停在那栋首楼前面，新内容只能插到分隔条下面 → 分隔条倒序堆到主楼上方
       （「第 2 页 / 第 1 页」叠成一坨），页 1 与页 2 之间反而没有分隔条。 */
    let anchor = scroll.querySelector('.post[data-page="' + readState.minPage + '"]') || scroll.querySelector('.post');
    if (!anchor) return;
    const anchorPrev = anchor.previousElementSibling;
    if (anchorPrev && anchorPrev.classList && anchorPrev.classList.contains('page-divider')) anchor = anchorPrev;
    const before = scroll.scrollHeight;
    const divider = document.createElement('div');
    divider.className = 'page-divider pd-up';
    divider.innerHTML = `<span>第 ${model.page || prevPage} 页</span>`;
    divider.dataset.page = String(model.page || prevPage);
    const frag = document.createDocumentFragment();
    frag.appendChild(divider);
    let hotDone = false;
    model.posts.forEach(p => {
      p._tid = readState.tid;
      const node = postNode(p, model.users, model.meta);
      node.dataset.page = String(model.page || prevPage);
      frag.appendChild(node);
      // 往上滚回第 1 页时补上热评块（与首次打开时位置一致）
      if (!hotDone && (model.page || prevPage) === 1 && p.lou === 0) {
        const hb = hotBlockNode(p, model.users, readState.tid, model.per || readState.per);
        if (hb) { frag.appendChild(hb); hotDone = true; }
      }
    });
    scroll.insertBefore(frag, anchor);
    readState.posts = model.posts.concat(readState.posts || []);
    Object.assign(readState.users || (readState.users = {}), model.users || {});
    // 高度差补偿：新内容把上方撑开了多少，就把 scrollTop 往下推多少
    const delta = scroll.scrollHeight - before;
    if (delta > 0) scroll.scrollTop += delta;
    readState.minPage = Math.min(readState.minPage, model.page || prevPage);
    readState.loadingPrev = false;
    syncTopHint();
    updatePageInd();
  } catch (err) {
    LOGX('warn', 'thread', '上一页加载失败', { tid: readState && readState.tid, page: prevPage, error: String(err && err.message || err) });
    readState.loadingPrev = false;
    const el = $('#infiniteTop');
    if (el && seq === openSeq) {
      el.className = 'page-hint page-hint-top is-error';
      el.textContent = `第 ${prevPage} 页加载失败：${err.message}（继续上滑重试）`;
    }
  }
}
/* ---------- 用户资料浮窗 + 打标签 ---------- */
/* profCurrentUid 已收拢到 store.js */
// renderProfTags() 已搬至 profile.js（原第一处定义）
// openProfile() 已搬至 profile.js
// closeProfile() 已搬至 profile.js
$('#profCloseBtn').addEventListener('click', closeProfile);
$('#profileMask').addEventListener('click', (e) => {
  if (e.target.id === 'profileMask') closeProfile();
});
$('#profTagInput').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const val = e.target.value.trim();
  if (!val || !profCurrentUid) return;
  if (String(profCurrentUid) === String(me && me.uid)) { toast('不能给自己打标签'); return; }
  if (val.length > 20) { toast('标签最长 20 个字'); return; }
  const all = getUserTags();
  const arr = all[String(profCurrentUid)] || [];
  if (arr.includes(val)) { toast('已有这个标签'); return; }
  if (arr.length >= 10) { toast('最多 10 个标签'); return; }
  arr.push(val);
  all[String(profCurrentUid)] = arr;
  saveUserTags(all);
  e.target.value = '';
  renderProfTags();
  toast(`已打标签「${val}」，TA 的发言都会显示`);
});
// maskIp() 已搬至 profile.js
// setProfLoc() 已搬至 profile.js
// loadProfileInfo() 已搬至 profile.js
/* ---------- 图片查看器 ---------- */
/* 取原图地址：去掉 NGA 缩略图后缀（.medium.jpg 等）与缩略图查询参数 */
// originalImageSrc() 已搬至 images.js
let lbScale = 1;
let lbOffX = 0, lbOffY = 0;
let lbDragging = false, lbMoved = false, lbDragStart = null;
/* 面板底衬 = 图片缩放后的视觉尺寸 + 内边距（padding 40*2）。
 * 不做视口 clamp：放大后底衬要跟着一起变大，超出屏幕的部分靠拖动查看。
 * 拖动位置做软限制，保证面板至少有一部分留在视口内，不会「拖丢了」。 */
// updateLbPanel() 已搬至 images.js
/* 同楼层图片列表：左右切换（同一楼层的所有帖子图，含占位符图） */
let lbList = [];
let lbIdx = -1;
// lbSyncNav() 已搬至 images.js
// lbShow() 已搬至 images.js
// openLightbox() 已搬至 images.js
/* 从点击处收集同一楼层的图片列表，再打开查看器 */
// openLightboxAt() 已搬至 images.js
// setLbScale() 已搬至 images.js
// 左键按住拖动图片/面板
$('#lightboxPanel').addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  if (e.target.closest('.lb-close, .lb-tools')) return;
  lbDragging = true; lbMoved = false;
  lbDragStart = { x: e.clientX - lbOffX, y: e.clientY - lbOffY };
  $('#lightboxImg').style.cursor = 'grabbing';
  e.preventDefault();
});
document.addEventListener('mousemove', (e) => {
  if (!lbDragging) return;
  const nx = e.clientX - lbDragStart.x, ny = e.clientY - lbDragStart.y;
  if (Math.abs(nx - lbOffX) + Math.abs(ny - lbOffY) > 3) lbMoved = true;
  lbOffX = nx; lbOffY = ny;
  $('#lightboxPanel').style.transform = `translate(${lbOffX}px, ${lbOffY}px)`;
});
document.addEventListener('mouseup', () => {
  if (!lbDragging) return;
  lbDragging = false;
  $('#lightboxImg').style.cursor = 'grab';
});
document.addEventListener('click', (e) => {
  const ph = e.target.closest && e.target.closest('.img-ph[data-imgsrc]');
  if (ph) { openLightboxAt(ph, ph.dataset.imgsrc); return; }
  const img = e.target.closest && e.target.closest('img.nga-img');
  if (img && img.src) openLightboxAt(img, img.src);
});
$('#lbPrevBtn').addEventListener('click', (e) => { e.stopPropagation(); lbShow(lbIdx - 1); });
$('#lbNextBtn').addEventListener('click', (e) => { e.stopPropagation(); lbShow(lbIdx + 1); });
$('#lightboxImg').addEventListener('wheel', (e) => {
  e.preventDefault();
  setLbScale(lbScale * (e.deltaY < 0 ? 1.12 : 1 / 1.12));
}, { passive: false });
$('#lbResetBtn').addEventListener('click', (e) => { e.stopPropagation(); lbOffX = 0; lbOffY = 0; setLbScale(1); });
// closeLightbox() 已搬至 images.js
$('#lightbox').addEventListener('click', (e) => {
  // 拖动后松开不触发关闭；只有点面板外部才关
  if (lbMoved) { lbMoved = false; return; }
  if (e.target.id === 'lightbox' || e.target.id === 'lightboxPanel') closeLightbox();
});
$('#lbCloseBtn').addEventListener('click', (e) => { e.stopPropagation(); closeLightbox(); });

/* 右键帖子图片：复制到剪贴板。
 * Electron 的 nativeImage 只解 PNG/JPEG，GIF 会解出空图，
 * 这里用渲染进程的 canvas 先把 GIF 转成 PNG 再交给主进程。 */
// imageMimeOf() 已搬至 images.js
/* 通过主进程下载成 base64 → dataURL 交给 Image 解码，
 * 这样 canvas 不会被跨域污染（NGA 图片没有 CORS 头，直接 drawImage 会抛 SecurityError） */
// copyViaCanvas() 已搬至 images.js
// copyPostImage() 已搬至 images.js
/* 帖子图片右键菜单：复制图片 / 保存图片（记住上次保存目录） */
let ctxMenuSrc = '';
// hideImgCtxMenu() 已搬至 images.js
// savePostImage() 已搬至 images.js
document.addEventListener('contextmenu', (e) => {
  const menu = $('#imgCtxMenu');
  const ph = e.target.closest && e.target.closest('.img-ph[data-imgsrc]');
  const img = e.target.closest && e.target.closest('img.nga-img, .lb-panel img');
  if (!ph && (!img || !img.src || !/^https?:/i.test(img.src))) { hideImgCtxMenu(); return; }
  e.preventDefault();
  ctxMenuSrc = ph ? ph.dataset.imgsrc : img.src;
  menu.classList.remove('hidden');
  const mw = menu.offsetWidth || 120, mh = menu.offsetHeight || 72;
  menu.style.left = Math.min(e.clientX, window.innerWidth - mw - 8) + 'px';
  menu.style.top = Math.min(e.clientY, window.innerHeight - mh - 8) + 'px';
});
$('#imgCtxMenu').addEventListener('click', (e) => {
  const item = e.target.closest && e.target.closest('.ctx-item');
  if (!item) return;
  hideImgCtxMenu();
  if (item.dataset.act === 'copy') {
    toast('正在复制图片…');
    copyPostImage(ctxMenuSrc).then(ok =>
      toast(ok ? '图片已复制到剪贴板' : '复制失败：该图片格式不支持，可在看图时右键保存'));
  } else {
    savePostImage(ctxMenuSrc);
  }
});
document.addEventListener('click', (e) => {
  if (e.target.closest && e.target.closest('#imgCtxMenu')) return;
  hideImgCtxMenu();
}, true);

/* ---------- 帖子图片尺寸逻辑（设置：帖子图片显示倍率 0.5~2，默认 1.0） ----------
 * - 原图宽度超过版面：按版面宽度等比缩小，保证整张图完整可见（不受倍率控制）
 * - 原图不超过版面、高度不超限时：按原尺寸显示（不受倍率影响）
 * - 被版面压小的：显示尺寸 = 压小后的可用尺寸 × 倍率（不超过原图尺寸） */
// sizeThreadImg() 已搬至 images.js
/* 图片是懒加载的：用捕获阶段的 load 事件统一处理（load 不冒泡） */
document.addEventListener('load', (e) => {
  const t = e.target;
  if (t && t.tagName === 'IMG' && t.classList.contains('nga-img')) {
    /* 先按尺寸纠正：小球图搬回气泡、大图搬出气泡；再量尺寸——顺序反了会按旧父级算宽度 */
    inlineTinyImg(t);
    uninlineBigImg(t);
    sizeThreadImg(t);
  }
}, true);
// reapplyImgSizes() 已搬至 images.js

/* ---------- 链接代理 ---------- */
document.addEventListener('click', (e) => {
  const a = e.target.closest && e.target.closest('a[data-href]');
  if (a) { e.preventDefault(); window.nga.openExternal(a.dataset.href); }
});

/* ---------- 搜索 ---------- */
(function ensureBackBtn() {
  const hint = document.querySelector('.col-head .head-hint');
  if (!hint || $('#backToBoardBtn')) return;
  const a = document.createElement('a');
  a.className = 'head-link';
  a.id = 'backToBoardBtn';
  a.textContent = '返回板块';
  a.title = '返回板块列表';
  a.addEventListener('click', () => {
    if (lastBoardFid != null) selectBoard(lastBoardFid);
    else { setLeftMode('board'); $('#threadPlaceholder').classList.remove('hidden'); }
  });
  hint.appendChild(a);
})();
// getSearchKw() 已搬至 search.js
// loadSearchHistory() 已搬至 search.js
// saveSearchHistory() 已搬至 search.js
// pushSearchHistory() 已搬至 search.js
// renderSearchHistory() 已搬至 search.js
// fillBoardSelect() 已搬至 search.js
// openSearchPanel() 已搬至 search.js
// closeSearchPanel() 已搬至 search.js
// toggleSearchPanel() 已搬至 search.js
// parseNgaTarget() 已搬至 search.js
// doSearch() 已搬至 search.js
// renderSearchLeft() 已搬至 search.js
if ($('#searchTop')) {
  $('#searchTop').addEventListener('click', (e) => { e.stopPropagation(); toggleSearchPanel(); });
  $('#searchTop').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') doSearch();
    if (e.key === 'Escape') closeSearchPanel();
  });
}
$('#searchGoBtn').addEventListener('click', doSearch);
$('#searchHistClear').addEventListener('click', () => {
  saveSearchHistory([]);
  renderSearchHistory();
  toast('已清空搜索历史');
});
document.addEventListener('click', (e) => {
  const panel = $('#searchPanel');
  if (!panel || panel.classList.contains('hidden')) return;
  if (panel.contains(e.target) || (e.target.closest && e.target.closest('.tb-search-wrap'))) return;
  closeSearchPanel();
});
document.querySelectorAll('input[name="searchScope"]').forEach(r => {
  r.addEventListener('change', () => {
    const sel = $('#searchBoardSel');
    if (sel) { sel.classList.toggle('hidden', r.value !== 'board'); if (r.value === 'board') fillBoardSelect(); }
  });
});

/* ---------- 原生发帖 / 回帖编辑器（软件风格，不走原网页） ---------- */
/* composerCtx 已收拢到 store.js */
// openComposer() 已搬至 composer.js
// closeComposer() 已搬至 composer.js
// fetchGbkJson() 已搬至 composer.js
// deepFind() 已搬至 composer.js
// submitComposer() 已搬至 composer.js
// openPostModal() 已搬至 composer.js
// postNavWatch() 已搬至 composer.js
// onPostWebReady() 已搬至 composer.js
// closePostModal() 已搬至 composer.js
$('#composerCloseBtn').addEventListener('click', closeComposer);
$('#composerModal').addEventListener('click', (e) => {
  if (e.target.id === 'composerModal') closeComposer();
});
$('#composerSubmitBtn').addEventListener('click', submitComposer);
$('#composerOfficialBtn').addEventListener('click', () => {
  if (!composerCtx) return;
  const ctx = composerCtx;
  closeComposer();
  openPostModal(ctx.kind, ctx);
});
$('#composerContent').addEventListener('input', (e) => {
  $('#composerLen').textContent = e.target.value.length + ' 字';
});
$('#composerContent').addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') submitComposer();
});

/* ---------- 编辑器上传：图片（多选，自动插正文）+ 附件（多选，随帖提交）+ 拖放 ----------
 * 接口流程（与 NGA 官方编辑器一致）：
 *   1) post.php?action=reply/new 准备 → 拿 auth + attach_url
 *   2) POST attach_url (multipart)：func=upload&v2=1&__output=1&auth&fid&attachment_file1...
 *      响应 script_muti_get_var_store={data:{attachments, attachments_check, url, isImg...}}
 *   3) 发布时 form 附 attachments（多文件用 \t 分隔）与 attachments_check */
const COMPOSER_UP = { atts: [] };   // atts: {attach, check, name, size, url, _loading, _err}

// fmtByteSize() 已搬至 composer.js
// composerAttsRender() 已搬至 composer.js
// composerResetUploads() 已搬至 composer.js
// fileToB64() 已搬至 composer.js
// ngaPrepUpload() 已搬至 composer.js
// ngaUploadOne() 已搬至 composer.js
// composerInsertAtCursor() 已搬至 composer.js
// composerUploadFiles() 已搬至 composer.js
$('#composerImgBtn').addEventListener('click', () => $('#composerImgFile').click());
$('#composerAttBtn').addEventListener('click', () => $('#composerAttFile').click());
$('#composerImgFile').addEventListener('change', (e) => { composerUploadFiles(e.target.files); e.target.value = ''; });
$('#composerAttFile').addEventListener('change', (e) => { composerUploadFiles(e.target.files); e.target.value = ''; });
$('#composerAtts').addEventListener('click', (e) => {
  const x = e.target.closest && e.target.closest('.ca-x');
  if (!x) return;
  const i = parseInt(x.dataset.attI, 10);
  if (!isNaN(i)) { COMPOSER_UP.atts.splice(i, 1); composerAttsRender(); }
});
/* 拖放上传：图片/文件直接拖进编辑器弹窗 */
(function () {
  const modal = $('#composerModal');
  if (!modal) return;
  let dragCnt = 0;
  modal.addEventListener('dragenter', (e) => { if (!composerCtx) return; e.preventDefault(); dragCnt++; modal.classList.add('dragover'); });
  modal.addEventListener('dragover', (e) => { if (!composerCtx) return; e.preventDefault(); });
  modal.addEventListener('dragleave', () => { dragCnt = Math.max(0, dragCnt - 1); if (!dragCnt) modal.classList.remove('dragover'); });
  modal.addEventListener('drop', (e) => {
    dragCnt = 0;
    modal.classList.remove('dragover');
    if (!composerCtx) return;
    e.preventDefault();
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) composerUploadFiles(e.dataTransfer.files);
  });
})();
$('#postCloseBtn').addEventListener('click', () => closePostModal(true));
$('#postDoneBtn').addEventListener('click', () => closePostModal(true));
$('#postModal').addEventListener('click', (e) => {
  if (e.target.id === 'postModal') closePostModal(true);
});

/* ---------- 假状态栏计数（随列表实时变化，更像真的） ---------- */
const FAKE_SEED = Math.floor(Math.random() * 500) + 100;
function updateStatusBar() {
  const n = document.querySelectorAll('#threadList .thread-item').length;
  $('#stCount').textContent = n;
  $('#stSum').textContent = (n * 37 + n * n + FAKE_SEED).toLocaleString('en-US');
  $('#stAvg').textContent = n ? Math.round((n * 37 + n * n) / Math.max(1, n)) + '.' + Math.floor(Math.random() * 10) + '%' : '0%';
}

/* ---------- 老板键 ---------- */
$('#bossBtn').addEventListener('click', async () => {
  await window.nga.bossHide();
  toast('已隐藏到托盘，点击托盘图标恢复', 1600);
});

/* ---------- 自绘系统标题栏：窗口控制 + 网络状态 + 功能按钮 ---------- */
$('#winMinBtn').addEventListener('click', () => window.nga.winMinimize());
$('#winMaxBtn').addEventListener('click', () => window.nga.winToggleMax());
$('#winCloseBtn').addEventListener('click', () => window.nga.winClose());
(function syncWinMax() {
  const SVG_MAX = '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><rect x="0.5" y="0.5" width="9" height="9" rx="1" stroke="currentColor" stroke-width="1" fill="none"/></svg>';
  /* 还原态：双层方框（后框只画右上角一段，不遮盖前框），Chrome/Win11 风格 */
  const SVG_RESTORE = '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><rect x="0.5" y="2.5" width="7" height="7" rx="1" stroke="currentColor" stroke-width="1" fill="none"/><path d="M2.5 2.5 V1.5 A1 1 0 0 1 3.5 0.5 H8.5 A1 1 0 0 1 9.5 1.5 V6.5 A1 1 0 0 1 8.5 7.5 H7.5" stroke="currentColor" stroke-width="1" fill="none"/></svg>';
  const setMaxIcon = (v) => {
    $('#winMaxBtn').innerHTML = v ? SVG_RESTORE : SVG_MAX;
    $('#winMaxBtn').title = v ? '还原' : '最大化';
  };
  try {
    window.nga.winIsMax().then(setMaxIcon).catch(() => {});
    window.nga.onWinMaxChanged(setMaxIcon);
  } catch (e) {}
})();
/* 「我的发言 / 浏览历史 / 设置」从账号菜单独立出来，放到最上面这行 */
$('#stPostsBtn').addEventListener('click', () => openMyPosts());
$('#stHistoryBtn').addEventListener('click', () => openHistoryModal());
$('#stSettingsBtn').addEventListener('click', () => openSettings());
/* 网络延迟 + 状态：主进程每 10s 推一次，点徽标立即重测 */
(function initNetBadge() {
  const badge = $('#netBadge');
  const dot = $('#netDot');
  const msEl = $('#netMs');
  const levelEl = $('#netLevel');
  function render(v) {
    if (!v) return;
    badge.dataset.level = v.level || 'off';
    msEl.textContent = (v.ms != null && v.ms >= 0) ? (v.ms + ' ms') : '— ms';
    levelEl.textContent = v.text || '未知';
    badge.title = `网络延迟 ${(v.ms >= 0 ? v.ms + 'ms' : '测速失败')} · ${v.text || ''}（点击立即重新测速）`;
  }
  try {
    window.nga.onNetLatency(render);
    badge.addEventListener('click', async () => {
      levelEl.textContent = '测速中…';
      const v = await window.nga.netLatencyRefresh();
      if (v) render(v);
    });
  } catch (e) {}
})();

/* ---------- 摸鱼设置 ---------- */
function refreshContentIfOpen() {
  if (activeFid != null || readState) refreshCurrent(false);
}
// saveCustomSubs() 已搬至 board-subs.js
// restoreCustomSubs() 已搬至 board-subs.js
/* 总开关：勾选→全部勾选并锁定；取消→全部取消并解锁 */
$('#fishMaster').addEventListener('change', (e) => {
  if (!fishAvailable()) { e.target.checked = false; toast('摸鱼功能仅 WPS 皮肤下可用'); return; }
  const f = settings.fish;
  f.master = e.target.checked;
  FISH_FLAGS.forEach(k => { f[k] = f.master; });
  if (f.master) f.custom = false;
  saveSettings();
  applySettings();
  refreshContentIfOpen();
  toast(f.master ? '摸鱼总开关已开启：所有子功能已全部勾选' : '摸鱼总开关已关闭：所有子功能已取消');
});
/* 自定义开关：带记忆，记住当前子功能组合；关闭后子功能全关，再开自动恢复 */
$('#fishCustom').addEventListener('change', (e) => {
  if (!fishAvailable()) { e.target.checked = false; toast('摸鱼功能仅 WPS 皮肤下可用'); return; }
  const f = settings.fish;
  f.custom = e.target.checked;
  if (f.custom) {
    f.master = false;
    if (Object.keys(f.customSubs || {}).length) restoreCustomSubs();
    else saveCustomSubs();
  } else {
    saveCustomSubs();
    FISH_FLAGS.forEach(k => { f[k] = false; });
  }
  saveSettings();
  applySettings();
  refreshContentIfOpen();
  toast(f.custom ? '自定义摸鱼已开启：你的子功能选择会被记住' : '自定义摸鱼已关闭：选择已保存，下次开启自动恢复');
});
/* 子开关：不勾选总开关时可自由勾选；自定义开启时同步更新记忆 */
Object.keys(FISH_ID_KEY).forEach(id => {
  const key = FISH_ID_KEY[id];
  $('#' + id).addEventListener('change', (e) => {
    if (!FISH_GLOBAL.includes(key) && !fishAvailable()) { e.target.checked = false; toast('这一项仅 WPS 皮肤下可用'); return; }
    if (settings.fish.master) { e.target.checked = settings.fish[key]; toast('总开关开启时子功能已锁定，请先取消总开关'); return; }
    settings.fish[key] = e.target.checked;
    if (settings.fish.custom) saveCustomSubs();
    saveSettings();
    applySettings();
    refreshContentIfOpen();
  });
});
/* 自定义假标题：用户输入即时保存并同步主进程 */
if ($('#fishDocInput')) $('#fishDocInput').addEventListener('input', (e) => {
  settings.fish.customDoc = e.target.value;
  saveSettings();
  applyFishUI();
});

/* 图标替换：上传自定义图标（统一裁成 256×256 PNG，避免 localStorage 过大） */
function readIconFile(file) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => {
      const img = new Image();
      img.onload = () => {
        const S = 256;
        const c = document.createElement('canvas');
        c.width = S; c.height = S;
        const ctx = c.getContext('2d');
        const k = Math.min(S / img.width, S / img.height);
        const w = Math.max(1, Math.round(img.width * k));
        const h = Math.max(1, Math.round(img.height * k));
        ctx.drawImage(img, Math.round((S - w) / 2), Math.round((S - h) / 2), w, h);
        try { res(c.toDataURL('image/png')); } catch (e) { rej(new Error('转换失败')); }
      };
      img.onerror = () => rej(new Error('无法解析该图片格式'));
      img.src = String(fr.result || '');
    };
    fr.onerror = () => rej(new Error('文件读取失败'));
    fr.readAsDataURL(file);
  });
}
$('#fishIconUpload').addEventListener('click', () => {
  $('#fishIconFile').click();
});
$('#fishIconFile').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (file.size > 8 * 1024 * 1024) { toast('图标文件太大（限 8MB）'); return; }
  try {
    settings.fish.iconData = await readIconFile(file);
    settings.fish.icon = true;
    saveSettings();
    applySettings();
    toast('自定义图标已应用：窗口 / 任务栏 / 托盘');
  } catch (err) {
    toast('图标读取失败：' + err.message);
  }
});
$('#fishIconClear').addEventListener('click', () => {
  settings.fish.iconData = '';
  saveSettings();
  applySettings();
  toast('已恢复为内置图标');
});

/* 最小化/关闭窗口时缩到托盘（与托盘右键菜单联动） */
$('#minTrayToggle').addEventListener('change', (e) => {
  settings.minToTray = e.target.checked;
  saveSettings();
  applySettings();
  toast(e.target.checked ? '已开启：最小化/关闭窗口都会缩到托盘，右键托盘图标可退出' : '已关闭：关闭窗口即退出软件');
});
/* 托盘右键菜单 -> 摸鱼开关：总开关优先，其次自定义/普通 */
window.nga.onTrayFishToggle(() => {
  const f = settings.fish;
  if (!fishAvailable()) {
    // 非 WPS 皮肤：托盘开关只管窗口标题 / 图标替换（这两项所有皮肤可用）
    const on = !(f.title || f.icon);
    f.title = on; f.icon = on;
    saveSettings();
    applySettings();
    toast(on ? '已开启窗口标题 + 图标替换' : '已关闭窗口标题 + 图标替换');
    return;
  }
  if (f.master) {
    f.master = false;
    FISH_FLAGS.forEach(k => { f[k] = false; });
  } else if (f.custom) {
    f.custom = false;
    saveCustomSubs();
    FISH_FLAGS.forEach(k => { f[k] = false; });
  } else {
    f.master = true;
    FISH_FLAGS.forEach(k => { f[k] = true; });
  }
  saveSettings();
  applySettings();
  refreshContentIfOpen();
  toast(f.master ? '摸鱼总开关已开启（全部生效）' : '摸鱼已关闭');
});
/* 托盘右键菜单 -> 最小化到托盘开关 */
window.nga.onMinTrayChanged((v) => {
  settings.minToTray = !!v;
  const el = $('#minTrayToggle');
  if (el) el.checked = !!v;
  saveSettings();
});

/* ---------- 浏览历史 ---------- */
function getHistory() { return JSON.parse(localStorage.getItem('ngaHistory') || '[]'); }
function recordHistory(tid, subject, fid) {
  if (!tid) return;
  let h = getHistory();
  h = h.filter(x => x.tid !== tid);
  const b = boards.find(x => x.fid === fid);
  h.unshift({ tid, subject, fid, fname: b ? b.name : '', ts: Date.now() });
  if (h.length > 200) h.length = 200;
  localStorage.setItem('ngaHistory', JSON.stringify(h));
}
function openHistoryModal() {
  const list = $('#historyList');
  const h = getHistory();
  $('#historyStatus').textContent = h.length ? `共 ${h.length} 条` : '';
  if (!h.length) {
    list.innerHTML = '<div class="placeholder">还没有浏览记录</div>';
  } else {
    list.innerHTML = '';
    h.forEach(item => {
      const row = document.createElement('div');
      row.className = 'history-item';
      row.innerHTML = `
        <span class="h-title">${fmtSubject(item.subject)}</span>
        <span class="h-meta">${esc(item.fname || '')} · ${esc(fmtTime(Math.floor(item.ts / 1000)))}</span>`;
      row.addEventListener('click', () => {
        $('#historyModal').classList.add('hidden');
        openThread(item.tid);
      });
      list.appendChild(row);
    });
  }
  $('#historyList').scrollTop = 0;
  $('#historyModal').classList.remove('hidden');
}
$('#historyCloseBtn').addEventListener('click', () => $('#historyModal').classList.add('hidden'));
$('#historyModal').addEventListener('click', (e) => {
  if (e.target.id === 'historyModal') $('#historyModal').classList.add('hidden');
});
$('#historyClearBtn').addEventListener('click', async () => {
  if (!(await uiConfirm('清空全部浏览历史？'))) return;
  localStorage.removeItem('ngaHistory');
  openHistoryModal();
});

/* ---------- 全部板块弹窗 ---------- */
function openBoardModal() {
  $('#boardModal').classList.remove('hidden');
  $('#boardSearch').value = '';
  $('#boardPickerList').scrollTop = 0;
  $('#favList').scrollTop = 0;
  renderFavList();   // 每次打开都重画右侧收藏列表（之前只在启动时画一次，首次打开右侧是空白）
  loadPickerBoards();
}
function closeBoardModal() {
  $('#boardModal').classList.add('hidden');
  if (!$('#settingsModal').classList.contains('hidden')) renderFavList();
}
$('#allBoardsBtn').addEventListener('click', openBoardModal);
$('#sheetAddBtn').addEventListener('click', () => {
  if (settings.theme === 'wps') {
    const nm = FAKE_SHEET_POOL[Math.floor(Math.random() * FAKE_SHEET_POOL.length)] + (2 + Math.floor(Math.random() * 8));
    fakeSheets = fakeSheets || [];
    fakeSheets.push(nm);
    renderTabs();
    const sbar = $('#sheetTabs');
    if (sbar) sbar.scrollLeft = sbar.scrollWidth;
  } else openBoardModal();
});
$('#modalCloseBtn').addEventListener('click', closeBoardModal);
$('#boardModal').addEventListener('click', (e) => {
  if (e.target.id === 'boardModal') closeBoardModal();
});
$('#confirmOk').addEventListener('click', () => settleConfirm(true));
$('#confirmCancel').addEventListener('click', () => settleConfirm(false));
$('#confirmModal').addEventListener('click', (e) => {
  if (e.target.id === 'confirmModal') settleConfirm(false);
});

document.addEventListener('keydown', (e) => {
  /* 看图时 ← → 在同一楼层的图片间切换 */
  if (!$('#lightbox').classList.contains('hidden')) {
    if (e.key === 'ArrowLeft' && lbIdx > 0) { e.preventDefault(); lbShow(lbIdx - 1); return; }
    if (e.key === 'ArrowRight' && lbIdx < lbList.length - 1) { e.preventDefault(); lbShow(lbIdx + 1); return; }
  }
  if (e.key === 'Escape') {
    if (!$('#fwdPreviewModal').classList.contains('hidden')) { closeFwdPreview(); return; }
    if ($('#jumpPanel')) { closeJumpPanel(); return; }
    if (!$('#confirmModal').classList.contains('hidden')) { settleConfirm(false); return; }
    if (!$('#lightbox').classList.contains('hidden')) { closeLightbox(); return; }
    if (!$('#profileMask').classList.contains('hidden')) { closeProfile(); return; }
    if (!$('#composerModal').classList.contains('hidden')) { closeComposer(); return; }
    hideMenus();
    closeBoardModal(); closeSettings();
    $('#myPostsModal').classList.add('hidden');
    $('#helpModal').classList.add('hidden');
    $('#aboutModal').classList.add('hidden');
    $('#historyModal').classList.add('hidden');
    $('#postModal').classList.add('hidden');
    closeSearchPanel();
    $('#subModal').classList.add('hidden');
  }
  if (e.key === 'F5') {
    e.preventDefault();
    refreshCurrent(true);
    toast('已刷新');
  }
});

async function loadPickerBoards() {
  const status = $('#modalStatus');
  const list = $('#boardPickerList');
  if (pickerCache && pickerCache.length) {
    status.textContent = `共 ${pickerCache.length} 个板块 · 输入关键词本地秒搜 · 可连续收藏`;
    renderPicker(pickerCache);
    return;
  }
  status.textContent = '正在加载板块目录（静态缓存，通常 1 秒内）…';
  list.innerHTML = '<div class="loading">加载中…</div>';
  try {
    pickerCache = await fetchBoardIndex();
    status.textContent = `共 ${pickerCache.length} 个板块 · 输入关键词本地秒搜 · 可连续收藏`;
    renderPicker(pickerCache);
  } catch (err) {
    status.textContent = '目录加载失败：' + err.message;
    list.innerHTML = `<div class="error-box">板块目录加载失败：${esc(err.message)}<br>请检查网络后重试。</div>`;
  }
}
function renderPicker(items) {
  const list = $('#boardPickerList');
  if (!items.length) {
    list.innerHTML = '<div class="placeholder">没有匹配的板块</div>';
    return;
  }
  const groups = new Map();
  items.forEach(b => {
    const g = b.parent || '其他';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(b);
  });
  list.innerHTML = '';
  groups.forEach((bs, group) => {
    const title = document.createElement('div');
    title.className = 'picker-group';
    title.textContent = `${group} (${bs.length})`;
    list.appendChild(title);
    bs.forEach(b => {
      const picked = boards.some(x => x.fid === b.fid);
      const item = document.createElement('div');
      item.className = 'picker-item' + (picked ? ' picked' : '');
      item.innerHTML = `
        <img class="picker-icon" src="${iconUrl(b.fid)}" draggable="false" referrerpolicy="no-referrer" loading="lazy" onerror="this.style.display='none'">
        <span class="pi-name">${esc(b.name)}</span>
        <span class="pi-fid">fid ${b.fid}</span>
        <span class="pi-act">${picked ? '✓ 已收藏' : '＋ 收藏'}</span>`;
      item.addEventListener('click', () => {
        // v2.4：点板块直接进入（不再需要先「选中」再确认），右侧按钮仍用于收藏/取消收藏
        const b2 = boards.find(x => x.fid === b.fid);
        closeBoardModal();
        selectBoard(b.fid);
        if (!b2) toast(`已进入「${b.name}」（未收藏，可点右侧 ＋ 收藏）`);
      });
      const act = item.querySelector('.pi-act');
      if (act) {
        act.classList.add('pi-act-btn');
        act.title = picked ? '取消收藏' : '收藏到顶栏';
        act.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (picked) {
            if (await removeBoardConfirmed(b.fid)) { renderPicker(items); renderFavList(); }
            return;
          }
          addBoard(b.fid, b.name);
          renderPicker(items);
          renderFavList();
          toast(`已收藏「${b.name}」`);
        });
      }
      list.appendChild(item);
    });
  });
}
$('#boardSearch').addEventListener('input', (e) => {
  const kw = e.target.value.trim().toLowerCase();
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    if (!pickerCache || !pickerCache.length) return;
    if (!kw) {
      renderPicker(pickerCache);
      $('#modalStatus').textContent = `共 ${pickerCache.length} 个板块 · 输入关键词本地秒搜 · 可连续收藏`;
      return;
    }
    const filtered = pickerCache.filter(b =>
      b.name.toLowerCase().includes(kw) || String(b.fid).includes(kw));
    renderPicker(filtered);
    $('#modalStatus').textContent = `本地搜索「${kw}」：${filtered.length} 个结果`;
  }, 120);
});
$('#importFavBtn').addEventListener('click', async () => {
  const status = $('#modalStatus');
  status.textContent = '正在读取账号收藏的板块…';
  try {
    const data = await ngaGet('nuke.php', {
      __lib: 'forum_favor2', __act: 'forum_favor', action: 'get', raw: 3
    }, { noCache: true });
    const found = [];
    const seen = new Set();
    (function walk(o) {
      if (!o || typeof o !== 'object') return;
      if (Array.isArray(o)) { o.forEach(walk); return; }
      if (o.fid != null && o.name && !o.denied) {
        const fid = Number(o.fid);
        if (!seen.has(fid)) { seen.add(fid); found.push({ fid, name: o.name, parent: '账号收藏' }); }
      }
      Object.values(o).forEach(walk);
    })(data);
    if (!found.length) { status.textContent = '账号中没有已收藏的板块'; return; }
    let added = 0;
    found.forEach(b => { if (addBoard(b.fid, b.name)) added++; });
    status.textContent = `导入完成：新增 ${added} 个板块，共读取 ${found.length} 个`;
    renderTabs();
    renderFavList();
    if (pickerCache) renderPicker(pickerCache);
  } catch (err) {
    status.textContent = err.code === 'LOGIN' ? '请先登录账号再导入' : '导入失败：' + err.message;
  }
});

/* ---------- 设置面板 ---------- */
function openSettings() {
  document.querySelectorAll('input[name="theme"]').forEach(r => { r.checked = r.value === settings.theme; });
  document.querySelectorAll('input[name="imgLogic"]').forEach(r => { r.checked = r.value === (settings.imgLogic || 'mine'); });
  const range = $('#fontSizeRange');
  range.value = settings.fs;
  $('#fsVal').textContent = settings.fs + 'px';
  $('#previewToggle').checked = !!settings.preview;
  const apiIn = $('#apiDomainInput');
  if (apiIn) apiIn.value = settings.api || API_DEFAULT;
  const apiVal = $('#apiDomainVal');
  if (apiVal) { try { apiVal.textContent = new URL(settings.api || API_DEFAULT).hostname; } catch (e) { apiVal.textContent = 'bbs.nga.cn'; } }
  $('#aboutVersion').textContent = 'v' + APP_VERSION;
  updateCheckinUI();
  syncLogControls();
  renderFavList();
  $('#settingsModal').classList.remove('hidden');
  const sb = document.querySelector('#settingsModal .settings-body');
  if (sb) sb.scrollTop = 0;
}
/* 运行日志设置：开关 / 级别 / 打开目录 / 导出诊断报告 */
let logOpts = { enabled: true, level: 'info', dir: '' };
async function syncLogControls() {
  try {
    const st = await window.nga.getLogSettings();
    if (st) logOpts = Object.assign(logOpts, st);
  } catch (e) {}
  logEnabled = !!logOpts.enabled;
  const cb = $('#logEnabled');
  if (cb) cb.checked = !!logOpts.enabled;
  const sel = $('#logLevelSel');
  if (sel) { sel.value = logOpts.level || 'info'; sel.disabled = !logOpts.enabled; }
  const tip = $('#logPathTip');
  if (tip) {
    tip.innerHTML = logOpts.enabled
      ? '日志按天保存在本机：<b>' + esc(logOpts.dir || '用户数据目录/logs') + '</b>（保留 7 天，单文件上限 2MB，Cookie/密码自动脱敏）'
      : '日志已关闭，不再写入任何文件。';
  }
}
$('#logEnabled').addEventListener('change', async (e) => {
  const on = e.target.checked;
  const st = await window.nga.setLogSettings({ enabled: on });
  if (st) logOpts = Object.assign(logOpts, st);
  logEnabled = on;
  const sel = $('#logLevelSel');
  if (sel) sel.disabled = !on;
  await syncLogControls();
  toast(on ? '已开启运行日志' : '已关闭运行日志');
});
$('#logLevelSel').addEventListener('change', async (e) => {
  const st = await window.nga.setLogSettings({ level: e.target.value });
  if (st) logOpts = Object.assign(logOpts, st);
  toast('日志级别：' + ({ error: '仅错误', warn: '警告及以上', info: '常规', debug: '详细' }[e.target.value] || e.target.value));
});
$('#logOpenDirBtn').addEventListener('click', async () => {
  const r = await window.nga.openLogDir();
  if (r && r.ok) toast('已打开日志目录');
  else toast('打开失败：' + ((r && r.error) || '未知错误'));
});
$('#logExportBtn').addEventListener('click', async () => {
  const btn = $('#logExportBtn');
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = '导出中…';
  const r = await window.nga.exportDiagnostics({
    appVersion: APP_VERSION,
    state: {
      theme: settings.theme,
      fs: settings.fs,
      tid: activeTid,
      page: readState && readState.viewPage,
      totalPages: readState && readState.totalPages,
      leftMode,
      login: !!(me && me.uid),
      boards: boards.length
    }
  });
  btn.disabled = false;
  btn.textContent = old;
  if (r && r.ok) toast('诊断报告已保存');
  else if (r && r.error === '已取消') { /* 用户取消，不提示 */ }
  else toast('导出失败：' + ((r && r.error) || '未知错误'));
});
function closeSettings() { $('#settingsModal').classList.add('hidden'); }
$('#settingsCloseBtn').addEventListener('click', closeSettings);
$('#settingsModal').addEventListener('click', (e) => {
  if (e.target.id === 'settingsModal') closeSettings();
});
document.querySelectorAll('input[name="theme"]').forEach(r => {
  r.addEventListener('change', () => {
    settings.theme = r.value;
    saveSettings();
    // WPS 专用摸鱼子开关：切到其它皮肤时自动取消（窗口标题/图标替换全皮肤可用，保留）
    // 同时刷新当前视图，避免已渲染的帖子残留「图片占位」等摸鱼状态
    let fishAutoOff = false;
    if (settings.theme !== 'wps' && settings.fish) {
      FISH_FLAGS.forEach(k => {
        if (!FISH_GLOBAL.includes(k) && settings.fish[k]) { settings.fish[k] = false; fishAutoOff = true; }
      });
      if (settings.fish.master || settings.fish.custom) {
        settings.fish.master = false;
        settings.fish.custom = false;
        fishAutoOff = true;
      }
      saveSettings();
    }
    applySettings();
    renderTabs();
    if (fishAutoOff) refreshCurrent(true);
    const names = {
      wechat: '微信-桌面端', yellow: 'NGA黄-桌面端', yellowfull: 'NGA黄全局-桌面端',
      wps: 'WPS表格-桌面端', blue: '深蓝'
    };
    toast('已切换皮肤：' + (names[r.value] || r.value) +
      (fishAutoOff ? '（WPS 专用细化项已自动取消，当前视图已刷新）' : ''));
  });
});
/* 图片显示逻辑：官方（保留缩略图档位）/ 我的（永远原图），切换后当前帖子立即重渲染 */
document.querySelectorAll('input[name="imgLogic"]').forEach(r => {
  r.addEventListener('change', () => {
    settings.imgLogic = r.value;
    saveSettings();
    applySettings();
    refreshContentIfOpen();
    toast(r.value === 'official'
      ? '已切换为官方网页逻辑：按发帖人设定的尺寸显示，点击图片看原图'
      : '已切换为我的逻辑：永远加载原图清晰显示');
  });
});
$('#fontSizeRange').addEventListener('input', (e) => {
  settings.fs = parseInt(e.target.value, 10);
  $('#fsVal').textContent = settings.fs + 'px';
  saveSettings();
  applySettings();
});
/* ---------- 接入点域名（设置 → 接入点域名） ----------
 * 默认 https://bbs.nga.cn；保存后经 setApiDomain 同步主进程，重启生效。 */
const _apiInput = $('#apiDomainInput');
function apiUrlOk(v) {
  try {
    const u = new URL(v);
    return /^https?:$/.test(u.protocol) && u.hostname.includes('.') && !/\s/.test(v);
  } catch (e) { return false; }
}
async function applyApiDomain(v, fromReset) {
  const nv = normalizeApiUrl(v);
  if (!apiUrlOk(nv)) {
    toast('域名格式不对，请填完整域名（如 https://bbs.nga.cn）');
    if (_apiInput) _apiInput.value = settings.api;
    return;
  }
  if (nv === settings.api && !fromReset) {
    if (_apiInput) _apiInput.value = settings.api;
    return;
  }
  const changed = nv !== settings.api;
  settings.api = nv;
  API = nv;
  saveSettings();
  if (_apiInput) _apiInput.value = nv;
  try { const _av = $('#apiDomainVal'); if (_av) _av.textContent = new URL(nv).hostname; } catch (e) {}
  if (window.nga && window.nga.setApiDomain) await window.nga.setApiDomain(nv);
  if (!changed) { toast('已恢复默认接入点 ' + nv); return; }
  const ok = await uiConfirm('接入点已保存为 ' + nv + '。\n重启软件后生效（更换域名后需要重新登录），现在重启吗？');
  if (ok) setTimeout(() => { try { location.reload(); } catch (e) {} }, 250);
  else toast('已保存，下次启动生效');
}
if (_apiInput) {
  _apiInput.addEventListener('change', () => { applyApiDomain(_apiInput.value, false); });
  _apiInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); _apiInput.blur(); }
  });
}
$('#apiResetBtn') && $('#apiResetBtn').addEventListener('click', () => {
  applyApiDomain(API_DEFAULT, true);
});
$('#previewScaleRange').addEventListener('input', (e) => {
  settings.previewScale = clampScale(e.target.value, 1);
  $('#pvScaleVal').textContent = settings.previewScale.toFixed(1) + '×';
  saveSettings();
  applyPreviewSize();
});
$('#imgScaleRange').addEventListener('input', (e) => {
  settings.imgScale = clampScale(e.target.value, 1);
  $('#imgScaleVal').textContent = settings.imgScale.toFixed(1) + '×';
  saveSettings();
  reapplyImgSizes();
});
$('#sidebarScaleRange').addEventListener('input', (e) => {
  settings.sidebarScale = clampScale(e.target.value, 1);
  $('#sidebarScaleVal').textContent = settings.sidebarScale.toFixed(1) + '×';
  saveSettings();
  applySidebarScale();
});
$('#previewToggle').addEventListener('change', (e) => {
  settings.preview = e.target.checked;
  saveSettings();
  toast(e.target.checked ? '已开启列表预览图（滚动到帖子时加载）' : '已关闭列表预览图');
  if (!e.target.checked) {
    if (previewIO) previewIO.disconnect();
    previewQueue.length = 0;
    document.querySelectorAll('.t-preview').forEach(el => el.remove());
    document.querySelectorAll('.thread-item.has-preview').forEach(el => el.classList.remove('has-preview'));
  } else if (activeFid != null) {
    setupListPreview($('#threadList'));
  }
});
$('#favAddBtn').addEventListener('click', () => {
  if ($('#boardModal').classList.contains('hidden')) openBoardModal();
  setTimeout(() => $('#boardSearch').focus(), 50);
});
$('#favSortName').addEventListener('click', () => {
  boards.sort((a, b) => String(a.name).localeCompare(String(b.name), 'zh-CN'));
  saveBoards(); renderTabs(); renderFavList();
});
$('#favSortFid').addEventListener('click', () => {
  boards.sort((a, b) => a.fid - b.fid);
  saveBoards(); renderTabs(); renderFavList();
});
$('#favReset').addEventListener('click', async () => {
  if (!(await uiConfirm('恢复为默认板块列表？当前收藏将被替换。'))) return;
  boards = DEFAULT_BOARDS.slice();
  activeFid = null;
  hiddenFids.clear();
  saveBoards();
  renderTabs();
  renderFavList();
  $('#boardTitle').textContent = '请选择板块';
  $('#fxContent').textContent = '请选择板块';
  $('#boardIcon').classList.add('hidden');
  $('#threadList').innerHTML = '<div class="placeholder">↑ 点击上方标签选择板块</div>';
  $('#contentPane').innerHTML = '<div class="placeholder">选择一个帖子，内容将在此显示</div>';
  resetPager();
});
function renderFavList() {
  const list = $('#favList');
  if (!list) return;
  if (!boards.length) {
    list.innerHTML = '<div class="fav-empty">暂无收藏，点击「＋ 添加板块」开始</div>';
    return;
  }
  list.innerHTML = '';
  /* 排序始终和标签栏保持一致：标签栏显示 visibleBoards()（隐藏的除外），
     所以可见板块按标签顺序在前，被临时隐藏的排最后并打上「已隐藏」标记 */
  const vis = visibleBoards();
  const visFids = new Set(vis.map(b => b.fid));
  const ordered = vis.concat(boards.filter(b => !visFids.has(b.fid)));
  ordered.forEach((b, idx) => {
    const row = document.createElement('div');
    row.className = 'fav-item' + (visFids.has(b.fid) ? '' : ' fav-item-hidden');
    row.draggable = true;
    row.innerHTML = `
      <img class="picker-icon" src="${iconUrl(b.fid)}" draggable="false" referrerpolicy="no-referrer" loading="lazy" onerror="this.style.display='none'">
      <span class="fi-name" title="${esc(b.name)}">${esc(b.name)}</span>
      ${visFids.has(b.fid) ? '' : '<span class="fi-hidden-tag" title="在标签栏被临时隐藏，右键标签可恢复">已隐藏</span>'}
      <span class="fi-fid">fid ${b.fid}</span>
      <button class="fi-btn fi-del" data-op="del" title="取消收藏">×</button>`;
    row.addEventListener('click', async (e) => {
      const op = e.target.dataset && e.target.dataset.op;
      if (op === 'del') {
        if (await removeBoardConfirmed(b.fid)) renderFavList();
        return;
      }
      // v2.4：点收藏项直接进入该板块
      closeBoardModal();
      closeSettings();
      selectBoard(b.fid);
    });
    row.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/plain', String(b.fid));
      row.classList.add('dragging');
    });
    row.addEventListener('dragend', () => row.classList.remove('dragging'));
    row.addEventListener('dragover', (e) => {
      e.preventDefault();
      const rect = row.getBoundingClientRect();
      const before = (e.clientY - rect.top) < rect.height / 2;
      row.style.boxShadow = before ? 'inset 0 2px 0 var(--nga-accent)' : 'inset 0 -2px 0 var(--nga-accent)';
    });
    row.addEventListener('dragleave', () => { row.style.boxShadow = ''; });
    row.addEventListener('drop', (e) => {
      e.preventDefault();
      row.style.boxShadow = '';
      const fromFid = parseInt(e.dataTransfer.getData('text/plain'), 10);
      if (isNaN(fromFid) || fromFid === b.fid) return;
      const fi = boards.findIndex(x => x.fid === fromFid);
      if (fi < 0) return;
      const moved = boards.splice(fi, 1)[0];
      const rect = row.getBoundingClientRect();
      const before = (e.clientY - rect.top) < rect.height / 2;
      let ti = boards.findIndex(x => x.fid === b.fid);
      boards.splice(before ? ti : ti + 1, 0, moved);
      saveBoards();
      renderTabs();
      renderFavList();
    });
    list.appendChild(row);
  });
}

/* ---------- 顶栏按钮 ---------- */
function refreshCurrent(bypassCache = false) {
  if (readState && activeTid != null) {
    openThreadPage(activeTid, readState.viewPage, null, { noCache: bypassCache });
  }
  if (activeStid) selectBoard(null, threadPage, { noCache: bypassCache, stid: activeStid, name: $('#boardTitle').textContent });
  else if (activeFid != null) selectBoard(activeFid, threadPage, { noCache: bypassCache });
}
$('#refreshBtn').addEventListener('click', () => {
  if (activeFid != null || activeStid || readState) {
    refreshCurrent(true);
    toast('已刷新');
  } else {
    toast('请先选择一个板块');
  }
});
$('#tpPrev').addEventListener('click', () => {
  if (threadPage <= 1) return;
  if (activeStid) selectBoard(null, threadPage - 1, { stid: activeStid, name: $('#boardTitle').textContent });
  else if (activeFid != null) selectBoard(activeFid, threadPage - 1);
});
$('#tpNext').addEventListener('click', () => {
  if (activeStid) selectBoard(null, threadPage + 1, { stid: activeStid, name: $('#boardTitle').textContent });
  else if (activeFid != null) selectBoard(activeFid, threadPage + 1);
});


/* ================= 新增功能（v1.8） ================= */

/* ---------- 标签栏左右移动（箭头 + 鼠标滚轮） ---------- */
function updateTabArrows() {
  const bar = $('#titleTabs');
  if (!bar) return;
  const overflow = bar.scrollWidth > bar.clientWidth + 4;
  const l = $('#tabScrollLeft'), r = $('#tabScrollRight');
  // 不溢出时箭头彻底不占宽度，标签就能紧贴左侧 Logo
  [l, r].forEach(b => {
    if (!b) return;
    b.style.visibility = overflow ? 'visible' : 'hidden';
  });
  if (l) l.style.width = overflow ? '18px' : '0px';
  if (r) r.style.width = overflow ? '18px' : '0px';
  if (l) l.disabled = bar.scrollLeft <= 2;
  if (r) r.disabled = bar.scrollLeft + bar.clientWidth >= bar.scrollWidth - 2;
}
$('#tabScrollLeft').addEventListener('click', () => $('#titleTabs').scrollBy({ left: -240, behavior: 'smooth' }));
$('#tabScrollRight').addEventListener('click', () => $('#titleTabs').scrollBy({ left: 240, behavior: 'smooth' }));
$('#titleTabs').addEventListener('scroll', updateTabArrows, { passive: true });
$('#titleTabs').addEventListener('wheel', (e) => {
  const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
  if (!d) return;
  e.preventDefault();
  $('#titleTabs').scrollLeft += d;
}, { passive: false });
window.addEventListener('resize', updateTabArrows);

/* ---------- 配置备份导出 / 导入 ---------- */
const CONFIG_KEYS = ['ngaSettings', 'ngaBoards', 'ngaMe', 'ngaUserTags', 'ngaAccounts', 'ngaHistory', 'ngaHideSubF', 'ngaLastFid'];
/* 创建桌面快捷方式：名称与图标自动跟随任务栏当前显示
 * （标题替换开启 → 假文档名；图标替换开启 → 替换图标；未开启 → Navega Desktop / 默认 exe 图标） */
if ($('#createShortcutBtn')) $('#createShortcutBtn').addEventListener('click', async () => {
  const fish = settings.fish || {};
  const titleOn = fishOn('title');
  const name = titleOn
    ? (FISH_RUNTIME.lastDoc || (fish.customDoc && String(fish.customDoc).trim()) || 'Navega Desktop')
    : 'Navega Desktop';
  const iconOn = FISH_RUNTIME.lastIcon;
  try {
    const res = await window.nga.createDesktopShortcut({
      name,
      iconData: iconOn ? (fish.iconData || '') : '',
      iconId: iconOn ? (fish.iconId || '') : ''
    });
    if (!res || !res.ok) { toast('创建失败：' + ((res && res.err) || '未知错误')); return; }
    await uiConfirm('桌面快捷方式「' + name + '」已创建。\n\n⚠ 重要提醒：如果之后移动、重命名软件主体（Navega Desktop 的可执行文件），该快捷方式会失效。移动后请一定回到这里重新创建快捷方式。');
  } catch (err) { toast('创建失败：' + err.message); }
});

$('#exportCfgBtn').addEventListener('click', async () => {
  const cfg = { _app: 'Navega Desktop', _version: APP_VERSION, _exportedAt: new Date().toISOString(), data: {} };
  CONFIG_KEYS.forEach(k => { const v = localStorage.getItem(k); if (v != null) cfg.data[k] = JSON.parse(v); });
  try {
    const res = await window.nga.exportConfig(cfg);
    if (res && res.ok) toast('配置备份已导出，请妥善保存');
    else toast('导出失败：' + ((res && res.error) || '未知错误'));
  } catch (err) { toast('导出失败：' + err.message); }
});
$('#importCfgBtn').addEventListener('click', async () => {
  try {
    const cfg = await window.nga.importConfig();
    if (!cfg) return;
    const data = cfg.data && typeof cfg.data === 'object' ? cfg.data : cfg;
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('备份文件格式不正确');
    if (!(await uiConfirm('导入备份会覆盖当前配置（收藏、设置、标签、历史等），并重启软件。确定继续吗？'))) return;
    CONFIG_KEYS.forEach(k => {
      if (k in data) localStorage.setItem(k, JSON.stringify(data[k]));
    });
    toast('导入成功，正在重启…');
    setTimeout(() => location.reload(), 600);
  } catch (err) { toast('导入失败：' + err.message); }
});

/* ---------- 打标签备份 / 恢复 ---------- */
function refreshTagBackupState() {
  const el = $('#tagBackupState');
  if (!el) return;
  const st = tagBackupState();
  el.textContent = st.lastDay ? ('上次备份 ' + st.lastDay) : '从未备份';
}
$('#backupTagsBtn') && $('#backupTagsBtn').addEventListener('click', async () => {
  try {
    const r = await doTagBackup({});
    if (!r.ok) toast('备份失败：' + (r.error || '未知错误'));
    else refreshTagBackupState();
  } catch (e) { toast('备份失败：' + e.message); }
});
$('#restoreTagsBtn') && $('#restoreTagsBtn').addEventListener('click', async () => {
  try {
    const r = await restoreTagBackup();
    if (r.canceled) return;
    if (!r.ok) { toast('恢复失败：' + (r.error || '未知错误')); return; }
    try { if (typeof applyTagVisuals === 'function') applyTagVisuals(); } catch (e) {}
    if (typeof tagNotice === 'function') tagNotice(`标签恢复完成：共 ${r.users} 个用户，更新 ${r.changed} 个。\n来源：${r.name || '备份文件'}`);
    else toast(`标签恢复完成：共 ${r.users} 个用户，更新 ${r.changed} 个`);
  } catch (e) { toast('恢复失败：' + e.message); }
});
refreshTagBackupState();
setTimeout(() => {
  autoTagBackupIfNeeded().then(r => {
    if (r && r.ok) refreshTagBackupState();
  }).catch(() => {});
}, 2500);

/* ---------- 用户历史发帖/回复（供“我的发言”共用） ---------- */
function stripBBCode(s) {
  return String(s == null ? '' : s)
    .replace(/\[\/?[a-zA-Z][^\]]*\]/g, ' ')
    .replace(/\[s:[\s\S]*?\]/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}
function arrOf(v) {
  if (!v) return [];
  return Array.isArray(v) ? v : Object.keys(v).map(k => v[k]);
}
// DEAD_ROW_RE 已搬至 profile.js（随搬：仅被 normalizeUserRow 引用）
// normalizeUserRow() 已搬至 profile.js（随搬：仅被 fetchUserHistory 引用）
// histCacheKey() 已搬至 profile.js
// sleep 已搬至 profile.js（随搬：仅被 fetchUserHistory 引用）
// fetchUserHistory() 已搬至 profile.js
// forumName() 已搬至 profile.js
// historyRowsHtml() 已搬至 profile.js
// bindHistoryRows() 已搬至 profile.js
// pidPageCache 已搬至 profile.js（随搬：仅被 resolvePidPage 引用）
// resolvePidPage() 已搬至 profile.js
// openUserRecord() 已搬至 profile.js

/* ---------- 左栏用户记录（通用：我的发言 / 某用户的发帖回复，可切换） ---------- */
const leftPostsState = { uid: null, name: '', kind: 'topic', page: 1, rows: [] };
$('#newTopicBtn').addEventListener('click', () => {
  if (activeFid == null) { toast('请先选择一个板块'); return; }
  openComposer('new', { fid: activeFid });
});
// openMyPosts() 已搬至 profile.js
// openLeftPosts() 已搬至 profile.js
// loadLeftPosts() 已搬至 profile.js
// renderLeftPosts() 已搬至 profile.js
$('#myPostsCloseBtn').addEventListener('click', () => $('#myPostsModal').classList.add('hidden'));
$('#myPostsModal').addEventListener('click', (e) => {
  if (e.target.id === 'myPostsModal') $('#myPostsModal').classList.add('hidden');
});
$('#myPostsModal').querySelectorAll('.prof-tab').forEach(btn => {
  btn.addEventListener('click', () => {
    $('#myPostsModal').querySelectorAll('.prof-tab').forEach(x => x.classList.remove('active'));
    btn.classList.add('active');
    if (me && me.uid) openLeftPosts(me.uid, me.nick, btn.dataset.kind);
  });
});
$('#myPostsMoreBtn').addEventListener('click', () => { leftPostsState.page++; loadLeftPosts(false); });
$('#myPostsSearch').addEventListener('input', () => { /* 左栏记录搜索由资料浮窗内搜索承担 */ });

/* ---------- 用户资料浮窗：标签 / 历史 ---------- */
/* profTab / profHistory 已收拢到 store.js */
// refreshContentIfOpen2() 已搬至 profile.js（随搬：仅被 renderProfTags/addProfTags 引用）
// renderProfTags() 已搬至 profile.js（原第二处定义）
// addProfTags() 已搬至 profile.js
$('#profTagAddBtn').addEventListener('click', addProfTags);

// switchProfTab() 已搬至 profile.js
$('#profTabs').querySelectorAll('.prof-tab').forEach(btn => {
  btn.addEventListener('click', () => switchProfTab(btn.dataset.tab));
});
// loadProfHistory() 已搬至 profile.js
// renderProfList() 已搬至 profile.js
$('#profSearch').addEventListener('input', () => {
  if (profTab === 'topics' || profTab === 'replies') renderProfList();
});

// deepFindKey() 已搬至 profile.js
// pctBar() 已搬至 profile.js

// hourBucket() 已搬至 profile.js
// pct() 已搬至 profile.js

// openProfile 重写：重置分栏，资料用本地卡片渲染（不再用 webview，避免错位/空白/Array）
const origOpenProfile = openProfile;
openProfile = function (uid, name, postEl) {
  origOpenProfile(uid, name, postEl);
  profHistory = { topics: null, replies: null };
  $('#profSearch').value = '';
  switchProfTab('info');
  loadProfileInfo(uid);
  const self = String(uid) === String(me && me.uid);
  const tagInput = $('#profTagInput');
  const tagBtn = $('#profTagAddBtn');
  if (tagInput) { tagInput.disabled = self; tagInput.placeholder = self ? '不能给自己打标签' : '输入标签，多个用逗号/空格分隔'; }
  if (tagBtn) tagBtn.disabled = self;
};

/* ================= v1.6 消息中心：私信收发 + 回复提醒 =================
 * 数据来源（全部是 NGA 自己的接口，只读自己的数据）：
 *   私信列表  nuke.php?__lib=message&__act=message&act=list
 *   私信会话  ...&act=read&mid=X
 *   发起会话  ...&act=new      （POST：to / subject / content）
 *   回复会话  ...&act=reply    （POST：mid / subject / content）
 *   提醒汇总  app_api.php?__lib=notify&__act=list  → reply / msg / sys + unread_cnt
 *   提醒兜底  nuke.php?__lib=noti&__act=get_all&raw=3
 */
// MSG_POLL_MS 已搬至 msg-data.js（仅被 startMsgPoll 引用）
// MSG_SEEN_MAX 已搬至 msg-data.js（仅被 saveSeen 引用）

const MSG = {
  pm: [], pmPage: 1, pmMore: false, pmLoading: false, pmLoaded: false,
  reply: [], sys: [],
  counts: { pm: 0, reply: 0, sys: 0 },
  convMid: null, convSubject: '', convRows: [],
  timer: null, prompted: null, polling: false, tab: 'reply'
};

/* 提醒方式（v1.9.2）：顶部提示条 / 右下角弹窗可同时勾选（数组存储）；
 * 「只显示红点」选项已移除——红点始终显示，都不勾选时即只亮红点 */
if (!settings.noti || typeof settings.noti !== 'object') settings.noti = {};
if (typeof settings.noti.enabled !== 'boolean') settings.noti.enabled = true;
if (!Array.isArray(settings.noti.modes)) {
  // 老配置迁移：单选 mode → 数组；「只显示红点」→ 都不勾（保持原来的纯红点行为）
  const old = settings.noti.mode;
  settings.noti.modes = old === 'toast' ? ['toast']
    : old === 'dot' ? []
    : ['popup'];
  delete settings.noti.mode;
} else {
  settings.noti.modes = settings.noti.modes.filter(m => m === 'toast' || m === 'popup');
}

/* ---------- 已读提醒去重（本地记录，避免重复弹同一条） ---------- */
/* msgSeen 已收拢到 store.js */
// ensureSeen() 已搬至 msg-data.js
// saveSeen() 已搬至 msg-data.js

/* ---------- 消息删除 / 全部已读（与手机版同一套本地记录） ---------- */
// NOTI_DEL_MAX 已搬至 msg-data.js（仅被 saveDelSet 引用）
/* notiDelCache / pmDelCache 已收拢到 store.js */
// loadDelSet() 已搬至 msg-data.js
// saveDelSet() 已搬至 msg-data.js
// notiDelSet() 已搬至 msg-data.js
// pmDelSet() 已搬至 msg-data.js
// notiKeyOf() 已搬至 msg-data.js
// notiDelete() 已搬至 msg-data.js
// pmDelete() 已搬至 msg-data.js
// markAllMsgRead() 已搬至 msg-data.js

/* ---------- 接口：私信 ---------- */
// parseJsonBody() 已搬至 thread-parse.js
// apiErrOf() 已搬至 thread-parse.js

// fetchPmList() 已搬至 msg-data.js

/* 会话内容：allmsgs 是按时间正序的消息数组；参与者信息在每条的 data 字段里 */
// fetchPmConv() 已搬至 msg-data.js

// sendPmNew() 已搬至 msg-data.js
// sendPmReply() 已搬至 msg-data.js
// sendResultOf() 已搬至 msg-data.js

/* ---------- 接口：提醒 ---------- */
/* 提醒条目在不同通道下可能是「对象」也可能是「按下标排列的数组」，这里统一成固定结构。
 * 字段名以常见命名为准，取不到时退回下标位置，最大程度兼容服务端改动。 */
// isIndexedBlob() 已搬至 msg-data.js
// blobGet() 已搬至 msg-data.js
/* nuke noti/get_all 每条提醒是 11 个位置字段：
 *   [1]作者uid [2]作者名 [3]被回复人uid [4]被回复人名 [5]标题
 *   [6]tid [7]回复pid [8]我的pid [9]时间戳 [10]页码
 * 旧版把 [8] 当正文、也没存页码，列表里只显示一串数字、点进去只能停在第 1 页。 */
// normNotiRow() 已搬至 msg-data.js
/* nuke 的 data 里有时是一条带 js 标记前缀的「伪 JSON」字符串：
 *   {"data":["<js标记>{\"0\":[{ 9:1796305016, 0:2, 1:41354116, ...}],\"unread\":0}"],...}
 * 对象的键没有引号，直接 JSON.parse 会失败；把裸数字键补上引号再解析。 */
// parseLooseJson() 已搬至 thread-parse.js

/* 提醒集合可能是数组、数字键对象，或再包几层；统一摊平成行 */
// collectNotiRows() 已搬至 msg-data.js
// fetchNoti() 已搬至 msg-data.js

/* ---------- 提醒分类：带引用块的是「引用了我」，否则是「回复了我」 ---------- */
// notiKindOf() 已搬至 msg-data.js

/* ---------- UI：红点与提示 ---------- */
// msgTotalUnread() 已搬至 msg-data.js
// refreshMsgBadge() 已搬至 msg-data.js
/* 摸鱼开着的时候一律静音：老板走过来看到右下角弹「有人回复了你」比什么都糟 */
// notiMuted() 已搬至 msg-data.js
// pushNotiCard() 已搬至 msg-data.js
// notifyUser() 已搬至 msg-data.js

/* ---------- 轮询 ---------- */
// pollMsg() 已搬至 msg-data.js
// startMsgPoll() 已搬至 msg-data.js
// stopMsgPoll() 已搬至 msg-data.js

/* ---------- 每日自动签到（v1.0.1） ----------
 * 走 NGA 官方签到接口 nuke.php（__lib=check_in），与会话 cookie 同源，
 * 主进程 nga-fetch 的 UA（NGA_WP_JW）满足"认证客户端"要求。
 * 成功：data[0]=提示语，data[1]={uid,continued,sum,last_time}
 * 已签：顶层 error[0] 含「已经签到」（视为成功，状态兜底 get_stat 拿） */
const CHECKIN_KEY = 'ngaCheckin';          // {date:'YYYY-MM-DD', ok, msg, continued, sum, ts}
const CHECKIN_AUTO_KEY = 'ngaAutoCheckin'; // '0'=关闭自动；默认开启
// checkinDateStr() 已搬至 checkin.js
// getCheckinRec() 已搬至 checkin.js
// setCheckinRec() 已搬至 checkin.js
// autoCheckinOn() 已搬至 checkin.js

// ngaCheckinCall() 已搬至 checkin.js

/* 查询签到状态（只读，不触发签到） */
// fetchCheckinStat() 已搬至 checkin.js

/* 执行签到（幂等：已签到视为成功）。silent=启动时静默跑 */
// doCheckin() 已搬至 checkin.js

/* 启动自动签到：今天还没签过就静默签一次 */
// autoCheckin() 已搬至 checkin.js

/* 设置页签到状态文案 */
// updateCheckinUI() 已搬至 checkin.js
$('#checkinBtn').addEventListener('click', () => {
  const btn = $('#checkinBtn');
  if (btn) { btn.disabled = true; btn.textContent = '签到中…'; }
  doCheckin(false).finally(() => {
    if (btn) { btn.disabled = false; btn.textContent = '立即签到'; }
  });
});
$('#autoCheckinToggle').addEventListener('change', (e) => {
  localStorage.setItem(CHECKIN_AUTO_KEY, e.target.checked ? '1' : '0');
  toast(e.target.checked ? '已开启每日自动签到' : '已关闭每日自动签到');
});

/* ---------- UI：私信列表 ---------- */
// pmAvatarHtml() 已搬至 msg-ui.js
// renderPmList() 已搬至 msg-ui.js
// loadPmList() 已搬至 msg-ui.js

/* ---------- UI：私信会话详情 ---------- */
// convAvatar() 已搬至 msg-ui.js
// renderConv() 已搬至 msg-ui.js
// openConv() 已搬至 msg-ui.js
// closeConv() 已搬至 msg-ui.js

/* ---------- UI：回复提醒列表 ---------- */
// renderReplyList() 已搬至 msg-ui.js
// renderSysList() 已搬至 msg-ui.js

/* ---------- UI：面板切换 ---------- */
// switchMsgTab() 已搬至 msg-ui.js
// openMsgModal() 已搬至 msg-ui.js
// closeMsgModal() 已搬至 msg-ui.js

/* ---------- UI：发送私信（新建会话） ---------- */
// openPmCompose() 已搬至 msg-ui.js
// doSendPm() 已搬至 msg-ui.js

/* ---------- UI：设置同步 ---------- */
// applyNotiUI() 已搬至 msg-ui.js

/* ---------- 事件绑定 ---------- */
$('#msgBtn').addEventListener('click', () => {
  if ($('#msgModal').classList.contains('hidden')) openMsgModal('reply');
  else $('#msgModal').classList.add('hidden');
});
$('#msgCloseBtn').addEventListener('click', closeMsgModal);
$('#msgModal').addEventListener('click', (e) => { if (e.target.id === 'msgModal') closeMsgModal(); });
$('#msgTabs').querySelectorAll('.msg-tab').forEach(b => {
  b.addEventListener('click', () => switchMsgTab(b.dataset.tab));
});
$('#msgRefreshBtn').addEventListener('click', async () => {
  MSG.pmLoaded = false;
  await loadPmList(1, false);
  await pollMsg(true);
  renderReplyList();
  renderSysList();
  toast('已刷新消息');
});
$('#msgReadAllBtn').addEventListener('click', () => markAllMsgRead());
$('#pmMoreBtn').addEventListener('click', () => loadPmList(MSG.pmPage + 1, true));
$('#convBackBtn').addEventListener('click', closeConv);
$('#convSendBtn').addEventListener('click', async () => {
  const mid = MSG.convMid;
  const txt = $('#convInput').value.trim();
  const hint = $('#convHint');
  if (!mid) return;
  if (!txt) { hint.textContent = '内容不能为空'; return; }
  const btn = $('#convSendBtn');
  btn.disabled = true;
  hint.textContent = '发送中…';
  try {
    const res = await sendPmReply(mid, MSG.convSubject || '', txt);
    if (res.ok) {
      $('#convInput').value = '';
      hint.textContent = '已发送';
      const now = Math.floor(Date.now() / 1000);
      MSG.convRows.push({ id: 0, subject: '', content: txt, from: Number(me && me.uid) || 0, time: now });
      renderConv();
      LOGX('info', 'msg', '私信回复成功', { mid });
    } else {
      hint.textContent = '发送失败：' + res.msg;
      toast('回复失败：' + res.msg, 4000);
    }
  } catch (e) {
    hint.textContent = '发送失败：' + e.message;
  } finally {
    btn.disabled = false;
  }
});
$('#convInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('#convSendBtn').click(); }
});
$('#profPmBtn').addEventListener('click', () => {
  const uid = profCurrentUid;
  if (!uid) return;
  const name = $('#profName').textContent;
  openPmCompose(uid, name);
});
$('#pmComposeCloseBtn').addEventListener('click', () => $('#pmComposeModal').classList.add('hidden'));
$('#pmComposeModal').addEventListener('click', (e) => {
  if (e.target.id === 'pmComposeModal') $('#pmComposeModal').classList.add('hidden');
});
$('#pmSendBtn').addEventListener('click', doSendPm);
$('#notiEnabled').addEventListener('change', (e) => {
  settings.noti.enabled = e.target.checked;
  saveSettings();
  if (settings.noti.enabled) startMsgPoll(); else { stopMsgPoll(); MSG.counts = { pm: 0, reply: 0, sys: 0 }; refreshMsgBadge(); }
  toast(settings.noti.enabled ? '已开启消息提醒' : '已关闭消息提醒（红点也会隐藏）');
});
[['#notiToastChk', 'toast'], ['#notiPopupChk', 'popup']].forEach(([id, mode]) => {
  const el = $(id);
  if (!el) return;
  el.addEventListener('change', () => {
    const modes = new Set(Array.isArray(settings.noti.modes) ? settings.noti.modes : []);
    if (el.checked) modes.add(mode); else modes.delete(mode);
    settings.noti.modes = Array.from(modes);
    saveSettings();
    const names = { toast: '顶部提示条', popup: '右下角弹窗' };
    toast(el.checked ? `提醒方式：${names[mode]}已开启` : `提醒方式：${names[mode]}已关闭`);
    if (mode === 'popup' && el.checked) pushNotiCard('reply', '提醒方式已开启', '以后有新回复会像这样在右下角弹出');
  });
});

/* ================= 消息中心结束 ================= */

/* ================= 转发：复制链接 + 生成手机长图 ================= */
const FWD = { tid: 0, dataUrl: '', busy: false };

// threadUrl() 已搬至 forward.js
// copyThreadLink() 已搬至 forward.js

// backToOp() 已搬至 forward.js

// fwdTokens() 已搬至 forward.js
// fwdCss() 已搬至 forward.js
// forwardAuthorName() 已搬至 forward.js
// fwdPostBody() 已搬至 forward.js
// fwdLinkQrs() 已搬至 forward.js
// squeezeQuotesInHtml() 已搬至 forward.js
// fwdReplyBody() 已搬至 forward.js
// buildForwardHtml() 已搬至 forward.js

// FWD_WIDE_MIN_W 已搬至 forward.js（仅被 fwdWideMark 引用）
// fwdWideMark() 已搬至 forward.js
// measureFwdImgs() 已搬至 forward.js

// forwardPosts() 已搬至 forward.js
// loadImgEl() 已搬至 forward.js
// stitchSlices() 已搬至 forward.js

// closeFwdPreview() 已搬至 forward.js
// forwardQuick() 已搬至 forward.js
$('#fwdPreviewCloseBtn').addEventListener('click', closeFwdPreview);
$('#fwdPreviewModal').addEventListener('click', (e) => { if (e.target.id === 'fwdPreviewModal') closeFwdPreview(); });
$('#fwdCopyBtn').addEventListener('click', async () => {
  if (!FWD.dataUrl) { toast('图片还没生成好'); return; }
  const ok = await window.nga.copyImageData(FWD.dataUrl);
  toast(ok ? '图片已复制到剪贴板' : '复制失败，可改用「保存图片」');
});
$('#fwdSaveBtn').addEventListener('click', async () => {
  if (!FWD.dataUrl) { toast('图片还没生成好'); return; }
  const title = ($('.c-title') && $('.c-title').textContent || '帖子').slice(0, 24).replace(/[\\/:*?"<>|]/g, ' ');
  const r = await window.nga.saveImageData({ dataUrl: FWD.dataUrl, name: `Navega-${title}-${FWD.tid || ''}.png` });
  if (r && r.ok) toast('图片已保存：' + (r.filePath || ''));
  else if (r && r.error === '已取消') { /* 用户取消 */ }
  else toast('保存失败：' + ((r && r.error) || '未知错误'));
});

/* ---------- 帮助 / 关于 ---------- */
$('#helpBtn').addEventListener('click', () => {
  $('#helpModal').classList.remove('hidden');
  const l = document.querySelector('#helpModal .help-list');
  if (l) l.scrollTop = 0;
});
$('#helpCloseBtn').addEventListener('click', () => $('#helpModal').classList.add('hidden'));
$('#helpModal').addEventListener('click', (e) => {
  if (e.target.id === 'helpModal') $('#helpModal').classList.add('hidden');
});
$('#aboutBtn').addEventListener('click', () => {
  $('#aboutVersion').textContent = 'v' + APP_VERSION;
  $('#aboutModal').classList.remove('hidden');
  const ab = document.querySelector('#aboutModal .about-box');
  if (ab) ab.scrollTop = 0;
});
$('#aboutCloseBtn').addEventListener('click', () => $('#aboutModal').classList.add('hidden'));
$('#aboutModal').addEventListener('click', (e) => {
  if (e.target.id === 'aboutModal') $('#aboutModal').classList.add('hidden');
});
/* 开源仓库：点击复制 */
$('#repoCopyBtn').addEventListener('click', () => {
  const btn = $('#repoCopyBtn');
  /* 分段胶囊：文案拆成「地址 + 复制块」，取地址走 data-url，别再读 textContent */
  const url = btn.dataset.url || btn.textContent.trim();
  const actTxt = btn.querySelector('.repo-act-txt');
  const done = () => {
    toast('已复制开源仓库地址');
    btn.classList.add('repo-done');
    if (actTxt) actTxt.textContent = '已复制';
    setTimeout(() => {
      btn.classList.remove('repo-done');
      if (actTxt) actTxt.textContent = '复制';
    }, 1200);
  };
  const fallback = () => {
    const ta = document.createElement('textarea');
    ta.value = url;
    ta.style.cssText = 'position:fixed;opacity:0;top:-999px';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { toast('复制失败，请手动复制'); }
    ta.remove();
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(done, fallback);
  } else fallback();
});

/* ---------- 初始化 ---------- */
applySettings();
LOGX('info', 'boot', '渲染层就绪', {
  version: APP_VERSION,
  theme: settings.theme,
  fs: settings.fs,
  boards: boards.length,
  ua: navigator.userAgent
});
renderTabs();
resetPager();
$('#aboutVersion').textContent = 'v' + APP_VERSION;
loadMyInfo().then(() => { setTimeout(() => pollMsg(true), 1200); autoCheckin(); }).catch(() => {});
applyNotiUI();
startMsgPoll();
const lastFid = parseInt(localStorage.getItem('ngaLastFid') || '0', 10);
if (lastFid && boards.some(b => b.fid === lastFid)) {
  selectBoard(lastFid);
}
