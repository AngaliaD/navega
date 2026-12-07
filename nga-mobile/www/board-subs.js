/* board-subs.js —— 板块列表 / 图标 / 订阅 / 头像 / 列表加载域（v1.0.83 A第6轮自 renderer.js 搬入，逐字原样） */
const INDEX_URL = 'https://img4.nga.cn/proxy/cache_attach/bbs_index_data.js';
function saveBoards() { localStorage.setItem('ngaBoards', JSON.stringify(boards)); if (window.__ngaBoardName) rememberBoardNames(boards); }
function iconUrl(fid) { return `https://img4.nga.cn/proxy/cache_attach/ficon/${fid}u.png`; }
/* ============================================================
 * 板块图标高清化（hdIcon）
 * NGA 图床只提供 40×40 的 ficon。直接显示到 42dp（3x 屏 = 126px）
 * 会明显发虚。这里：
 *   1) 用 native HTTP 取原始字节（同源，不会污染 canvas）
 *   2) canvas 用 high 质量插值放大到 3x 目标尺寸
 *   3) 做一次轻量 unsharp mask（锐化），补回放大丢掉的边缘
 *   4) 结果缓存到 localStorage（按 fid + 尺寸），下次直接命中
 * 失败时静默回退到原图，不影响显示。
 * ============================================================ */
const HD_ICON_CACHE = 'ngaHdIconsV1';
let _hdMem = null;
function hdCacheGet() {
  if (_hdMem) return _hdMem;
  try { _hdMem = JSON.parse(localStorage.getItem(HD_ICON_CACHE) || '{}') || {}; } catch (e) { _hdMem = {}; }
  return _hdMem;
}
let _hdSaveTimer = null;
function hdCachePut(key, url) {
  const c = hdCacheGet();
  c[key] = url;
  const keys = Object.keys(c);
  if (keys.length > 220) keys.slice(0, 60).forEach(k => delete c[k]);
  clearTimeout(_hdSaveTimer);
  _hdSaveTimer = setTimeout(() => {
    try { localStorage.setItem(HD_ICON_CACHE, JSON.stringify(c)); } catch (e) {}
  }, 800);
}
/* 锐化：3x3 拉普拉斯增强。
 * IMPORTANT：只对「完全不透明」的像素锐化。图标是带透明通道的 PNG，
 * 在透明/半透明边缘做锐化会产生红/青色彩噪点（过冲），必须避开。 */
function sharpenCanvas(cv, amount) {
  try {
    const ctx = cv.getContext('2d');
    const w = cv.width, h = cv.height;
    const src = ctx.getImageData(0, 0, w, h);
    const d = src.data;
    const out = new Uint8ClampedArray(d);
    const a = amount == null ? 0.5 : amount;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = (y * w + x) * 4;
        /* 边缘像素一律不动 */
        if (d[i + 3] < 250) continue;
        if (d[i - 4 + 3] < 250 || d[i + 4 + 3] < 250) continue;
        if (d[i - w * 4 + 3] < 250 || d[i + w * 4 + 3] < 250) continue;
        for (let ch = 0; ch < 3; ch++) {
          const c = d[i + ch];
          const up = d[i - w * 4 + ch], dn = d[i + w * 4 + ch];
          const lf = d[i - 4 + ch], rt = d[i + 4 + ch];
          const lap = 4 * c - up - dn - lf - rt;
          out[i + ch] = c + lap * a;
        }
      }
    }
    ctx.putImageData(new ImageData(out, w, h), 0, 0);
  } catch (e) {}
}

/* 取一张 ficon 并高清化，返回 data URL（失败返回 ''） */
async function makeHdIcon(fid, targetPx) {
  const size = targetPx || 126;
  const key = fid + '@' + size;
  const cached = hdCacheGet()[key];
  if (cached) return cached;
  try {
    const raw = await window.nga.fetch(iconUrl(fid), { raw: true });
    if (!raw || !raw.b64) return '';
    const dataUrl = 'data:' + (raw.b64.slice(0, 8) === 'iVBORw0K' ? 'image/png' : 'image/jpeg') + ';base64,' + raw.b64;
    const im = await new Promise((res, rej) => {
      const x = new Image();
      x.onload = () => res(x);
      x.onerror = rej;
      x.src = dataUrl;
    });
    const cv = document.createElement('canvas');
    cv.width = size; cv.height = size;
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(im, 0, 0, size, size);
    /* 锐化强度按放大倍数自适应：源图 40px → 目标越小放大倍数越低，可以锐一点；
       放大到 200px 以上（页头大图标）时锐化会放大毛边，降到 0.5 更稳。 */
    var _amt = size <= 140 ? 0.9 : (size <= 180 ? 0.7 : 0.5);
    sharpenCanvas(cv, _amt);
    const out = cv.toDataURL('image/png');
    if (out && out.length > 200) hdCachePut(key, out);
    return out;
  } catch (e) { return ''; }
}
/* 高清位图目标尺寸：跟随「板块图标大小」设置（dp × 3 = 3x 屏物理像素） */
function hdIconPx() {
  const dp = Number(settings && settings.iconSize) || 42;
  return Math.round(dp * 3);
}
/* 把页面上所有板块图标替换成高清版（幂等，可重复调用） */
const _hdDone = new WeakSet();
async function upgradeBoardIcons(root, targetPx) {
  const scope = root || document;
  const px = targetPx || hdIconPx();
  const imgs = scope.querySelectorAll('img');
  const todo = [];
  imgs.forEach(im => {
    if (_hdDone.has(im)) return;
    const src = im.getAttribute('src') || '';
    const m = src.match(/ficon\/([-\d]+)u\.png/);
    if (!m) return;
    _hdDone.add(im);
    todo.push({ im, fid: m[1] });
  });
  for (const job of todo) {
    const hd = await makeHdIcon(job.fid, px);
    if (hd && job.im.isConnected) job.im.src = hd;
  }
}
try { window.upgradeBoardIcons = upgradeBoardIcons; window.makeHdIcon = makeHdIcon; window.hdIconPx = hdIconPx; } catch (e) {}
/* CDN 静态目录（GBK）。缺点：快照会滞后，676 条里缺「汽车俱乐部」「优惠信息 购物指南」，
   个别 fid 名字还是旧的（-343809 在 CDN 里叫「寂寞的车」，官方叫「汽车俱乐部」）。
   所以只当兜底 / 补分类用，主清单走 forum.php。 */
async function fetchCdnBoardIndex() {
  const res = await window.nga.fetch(INDEX_URL, { raw: true });
  if (!res.ok || !res.b64) throw new Error(`目录加载失败 (HTTP ${res.status})`);
  const bytes = b64ToBytesFast(res.b64);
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
/* 官方全站清单：forum.php?__output=11&page=N，每页 100 条，实测 8 页 797 个板块
   （含汽车俱乐部 -343809、优惠信息 购物指南 570）。游客也能拿到名字，够做目录用。 */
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
/* 目录统一入口：forum.php 全量 ∪ CDN 快照，结果缓存 3 天。
   v1.0.12 修：两个来源各有缺口，只取其一必然缺板块。
   - forum.php（797 条，名字最新，含汽车俱乐部 -343809）**不含综合大区版块**，
     「网事杂谈」fid -7 就完全不在里面 —— 上一版以它为主清单，导致网事杂谈消失；
   - CDN 快照（375 条）里有 -7 网事杂谈等，但名字滞后（-343809 还叫「寂寞的车」）。
   所以按 fid 取并集：forum 的名字优先，CDN 只补 forum 没有的 fid。 */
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
    if (overwriteName) cur.name = name;              /* forum 名字更新，覆盖 CDN 的旧名 */
    if (!cur.parent && b.parent) cur.parent = b.parent;
  };
  (forum || []).forEach(b => put(b, true));          /* 主清单：顺序 = forum 顺序 */
  (cdn || []).forEach(b => put(b, false));           /* 只补 forum 缺失的 fid（如 -7 网事杂谈） */
  let items = Array.from(merged.values());
  if (!items.length && cached && Array.isArray(cached.items)) items = cached.items;
  if (items.length) {
    try { localStorage.setItem(BOARD_DIR_CACHE, JSON.stringify({ ts: Date.now(), items })); } catch (e) {}
  }
  rememberBoardNames(items);
  return items;
}

/* v1.0.4：全站 fid → 板块名 映射。
   「所有版块」里点进一个没收藏的板块时，收藏列表 boards 里查不到名字，
   以前标题栏会退化成「fid 39205669」这种数字；现在这里兜底。 */
window.__ngaBoardNameMap = window.__ngaBoardNameMap || {};
function rememberBoardNames(list) {
  if (!window.__ngaBoardNameMap) window.__ngaBoardNameMap = {};
  (list || []).forEach(b => { if (b && b.fid != null && b.name) window.__ngaBoardNameMap[String(b.fid)] = b.name; });
}
/* ---------- 帖子列表（置顶/子板块分流 + 无限滚动 + 预览图） ---------- */
function classifyTopics(topics) {
  const normal = [], pinned = [], subf = [];
  topics.forEach(t => {
    const tmv = t.topic_misc_var;
    let v1 = null, v3 = null;
    if (tmv && typeof tmv === 'object') {
      v1 = tmv['1'] != null ? Number(tmv['1']) : null;
      v3 = tmv['3'] != null ? Number(tmv['3']) : null;
    }
    const isEntry = v1 === 32 || v1 === 33;
    const isPinned = t.topic_misc != null && t.topic_misc !== '' && t.topic_misc !== '0' && !isEntry;
    if (isEntry) { t._entryKind = v1; t._entryId = v3; subf.push(t); }
    else if (isPinned) pinned.push(t);
    else normal.push(t);
  });
  return { normal, pinned, subf };
}
function hideSubFid(fid) {
  const o = JSON.parse(localStorage.getItem('ngaHideSubF') || '{}');
  return !!o[String(fid)];
}
function setSubFidHidden(fid, hidden) {
  const o = JSON.parse(localStorage.getItem('ngaHideSubF') || '{}');
  if (hidden) o[String(fid)] = 1; else delete o[String(fid)];
  localStorage.setItem('ngaHideSubF', JSON.stringify(o));
}
/* ---------- 子板块订阅（勾选后把子版块的帖子并进大板块列表） ----------
 * 存成 { 父板块fid: { 子fid: 1 } }，跟 LumaNGA 的「订阅子版块话题」一致：
 * 开关打开 = 该子版块的帖子出现在父板块列表里；关闭 = 不出现。 */
function subSelMap() {
  try { return JSON.parse(localStorage.getItem('ngaSubSel') || '{}'); } catch (e) { return {}; }
}
function subSelHas(fid, sub) {
  if (fid == null) return false;
  const m = subSelMap();
  const o = m[String(fid)] || {};
  return !!o[String(sub)];
}
function setSubSel(fid, sub, on) {
  if (fid == null || !sub) return;
  const m = subSelMap();
  const k = String(fid);
  const o = m[k] || {};
  if (on) o[String(sub)] = 1; else delete o[String(sub)];
  if (Object.keys(o).length) m[k] = o; else delete m[k];
  localStorage.setItem('ngaSubSel', JSON.stringify(m));
}
function subSelList(fid) {
  if (fid == null) return [];
  const o = subSelMap()[String(fid)] || {};
  return Object.keys(o).map(Number).filter(Boolean);
}
/* 把订阅的子版块第 1 页帖子并进列表（按 tid 去重，加「子」标签） */
let subMergeSeq = 0;
async function mergeSubThreads(parentFid, only) {
  const subs = (only && only.length) ? only : subSelList(parentFid);
  if (!subs.length) return;
  const listEl = $('#threadList');
  if (!listEl) return;
  const seq = ++subMergeSeq;
  const have = new Set(Array.prototype.map.call(listEl.querySelectorAll('.thread-item'), el => String(el.dataset.tid)));
  let first = true;
  for (const sf of subs) {
    let data;
    try { data = await ngaGet('thread.php', { fid: sf, page: 1 }, { noCache: false }); } catch (e) { continue; }
    if (seq !== subMergeSeq || String(activeFid) !== String(parentFid)) return;
    let topics = data.__T || [];
    if (!Array.isArray(topics)) topics = [topics];
    const { normal } = classifyTopics(topics);
    const subName = (data.__F && data.__F.name) || ('子版块 ' + sf);
    if (!normal.length) continue;
    if (first) {
      const dv = document.createElement('div');
      dv.className = 'list-divider sub-divider';
      dv.dataset.subhead = '1';
      dv.innerHTML = '<span class="ld-n">以下来自订阅的子版块</span>';
      listEl.appendChild(dv);
      first = false;
    }
    const frag = document.createDocumentFragment();
    normal.forEach(t => {
      if (have.has(String(t.tid))) return;
      have.add(String(t.tid));
      const node = threadItemNode(t, false);
      node.classList.add('from-sub');
      node.dataset.sub = String(sf);
      const meta = node.querySelector('.t-meta');
      if (meta) meta.insertAdjacentHTML('afterbegin', `<span class="t-subtag">${esc(subName)}</span>`);
      frag.appendChild(node);
    });
    listEl.appendChild(frag);
  }
  if (!first) setupListPreview(listEl);
}
/* ---------- 列表头像缓存 ----------
 * thread.php 不返回作者头像，只能按 uid 去 ucp 接口取（有严格限流）。
 * 策略：先用本地缓存；缓存没有就先显示首字，再按 450ms 间隔慢慢补齐，
 * 拿到后写缓存并就地替换。第二次打开列表基本不再发请求。 */
const AVA_KEYS = 'ngaAvatarCache';
let AVA_MAP = null;
function avaLoad() {
  if (AVA_MAP) return AVA_MAP;
  try { AVA_MAP = JSON.parse(localStorage.getItem(AVA_KEYS) || '{}') || {}; } catch (e) { AVA_MAP = {}; }
  return AVA_MAP;
}
function avaSave() { try { localStorage.setItem(AVA_KEYS, JSON.stringify(AVA_MAP)); } catch (e) {} }
function avatarOf(uid) {
  if (uid == null) return '';
  const m = avaLoad()[String(uid)];
  if (!m) return '';
  if (!m.t || Date.now() - m.t > 7 * 86400000) return '';
  return m.u || '';
}
function setAvatar(uid, url) {
  if (uid == null) return;
  const m = avaLoad();
  m[String(uid)] = { u: url || '', t: Date.now() };
  if (Object.keys(m).length > 400) {
    const ks = Object.keys(m).sort((a, b) => (m[a].t || 0) - (m[b].t || 0));
    ks.slice(0, 100).forEach(k => delete m[k]);
  }
  avaSave();
}
async function fetchAvatar(uid) {
  try {
    const r = await window.nga.fetch(`${API}/nuke.php?__lib=ucp&__act=get&uid=${uid}&__output=11`);
    const j = JSON.parse(r.body);
    const d = Array.isArray(j.data) ? j.data[0] : (j.data || {});
    const a = d && d.avatar;
    return a ? absImg(a) : '';
  } catch (e) { return ''; }
}
/* 给列表里还没有头像的行补头像：限速串行，失败就停，避免触发限流 */
let avaHydrateSeq = 0;
async function hydrateListAvatars(listEl) {
  if (!listEl || !document.body.classList.contains('theme-chatfull')) return;
  const seq = ++avaHydrateSeq;
  const todo = [];
  listEl.querySelectorAll('.thread-item .ti-ava:not(.has-img)').forEach(el => {
    const item = el.closest('.thread-item');
    const uid = item && item.dataset.uid;
    if (uid && !todo.some(x => String(x.uid) === String(uid))) todo.push({ uid, el: null });
  });
  let done = 0;
  for (const job of todo.slice(0, 16)) {
    if (seq !== avaHydrateSeq) return;
    if (document.hidden) return;
    let url = avatarOf(job.uid);
    if (!url) {
      url = await fetchAvatar(job.uid);
      if (!url) { setAvatar(job.uid, ''); done++; }
      else setAvatar(job.uid, url);
      await new Promise(r => setTimeout(r, 450));
    }
    if (seq !== avaHydrateSeq) return;
    if (!url) continue;
    listEl.querySelectorAll(`.thread-item[data-uid="${job.uid}"] .ti-ava`).forEach(el => {
      el.classList.add('has-img');
      el.innerHTML = `<img src="${esc(url)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentElement.classList.remove('has-img');this.remove()">`;
    });
    if (++done >= 16) break;
  }
}
/* ---------- 子版块（跟 LumaNGA 同一份数据源） ----------
 * thread.php 响应里的 __F.sub_forums 就是官方 app 用的那份清单：
 *   { "722": [722, "手机研究所", "手机讨论", 21838381, 4654], "t44967500": [44967500, "千星奇域", null, 44967500, 542] }
 *   下标 0=id 1=名称 2=简介 3=filter_id 4=attributes
 * key 以 t 开头的是「合集(stid)」，不能合并进板块列表，只能点进去看。
 * attributes > 40 的是可过滤（活动/任务类）子版块，LumaNGA 用这个值决定能不能订阅。 */
function parseSubForums(F) {
  const out = [];
  const m = F && F.sub_forums;
  if (!m || typeof m !== 'object') return out;
  Object.keys(m).forEach(k => {
    const v = m[k];
    if (!Array.isArray(v)) return;
    const isStid = /^t\d+$/.test(k);
    const id = Number(v[0] != null ? v[0] : k.replace(/^t/, ''));
    if (!id) return;
    const attr = Number(v[4]) || 0;
    const name = String(v[1] || '').trim() || (isStid ? '合辑 ' + id : 'fid ' + id);
    const info = String(v[2] == null ? '' : v[2]).trim();
    out.push({
      key: k,
      id: id,
      fid: isStid ? null : id,
      stid: isStid ? id : null,
      name: name,
      info: info,
      attributes: attr,
      filterable: attr > 40,
      selected: [7, 558, 542, 2606, 2590, 4654].indexOf(attr) >= 0
    });
  });
  /* 排序照抄 LumaNGA：可订阅的在前，默认选中的靠前，其余按名称 */
  out.sort((a, b) => (a.filterable - b.filterable) || (b.selected - a.selected) || a.name.localeCompare(b.name, 'zh'));
  return out;
}
async function selectBoard(fid, page = 1, opts = {}) {
  /* 每次请求领一个序号。响应回来时如果已经有更新的请求了，这份结果直接丢掉，
     否则先发的慢请求会把后发的快请求覆盖掉，列表停在一个和页码对不上的地方。 */
  const seq = ++boardSeq;
  boardLoadingSince = Date.now();
  setLeftMode('board');
  lastBoardFid = fid;
  activeFid = opts.stid ? null : fid;
  threadPage = page;
  listState = null;
  if (!opts.stid) localStorage.setItem('ngaLastFid', String(fid));
  const b = (typeof boards !== 'undefined' && boards) ? boards.find(x => x.fid === fid) : null;
  const fallbackTitle = opts.name || (b ? b.name : (fid != null ? `fid ${fid}` : '合辑'));
  $('#boardTitle').textContent = fallbackTitle;
  $('#fxContent').textContent = fallbackTitle;
  const ic = $('#boardIcon');
  if (opts.stid) {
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
    const q = opts.stid ? { stid: opts.stid, page } : { fid, page };
    const data = await ngaGet('thread.php', q, opts);
    /* 等接口期间用户又切了板块 / 翻了页：这次的响应已经过期，丢弃 */
    if (seq !== boardSeq) return;
    /* 合集页(stid)返回的 __F.name 是所属大板块，别拿它覆盖合辑名 */
    if (!opts.stid && data.__F && data.__F.name) {
      const name = data.__F.name;
      $('#boardTitle').textContent = name;
      $('#fxContent').textContent = name;
      const bi = b;
      if (bi && bi.name !== name && bi.name !== String(fid)) {
        bi.name = name;
        saveBoards();
        renderTabs();
      }
    }
    document.body.classList.toggle('no-compose', !!opts.stid);
    let topics = data.__T || [];
    if (!Array.isArray(topics)) topics = [topics];
    const { normal, pinned, subf } = classifyTopics(topics);
    const rows = data.__ROWS || normal.length;
    const per = data.__R__ROWS_PAGE || 25;
    /* 子版块清单以 __F.sub_forums 为准（官方 app 同源），列表里的入口主题只当兜底 */
    const subs = parseSubForums(data.__F);
    listState = { fid, page, startPage: page, totalPages: Math.max(1, Math.ceil(rows / per)), loading: false, loadingPrev: false, per, rows, _pinned: pinned, _subf: subf, _subs: subs, _stid: opts.stid || null };
    $('#threadCount').textContent = normal.length ? `共 ${rows} 主题` : '';
    listEl.innerHTML = '';
    /* 翻页 / 切换板块后从新一页的顶部开始，不要把上一页残留的滚动位置带过来 */
    listEl.scrollTop = 0;
    /* 子版块入口不再混在帖子列表里（点「子板块」按钮看清单），
       列表只放帖子；订阅过的子版块帖子随后并进来。 */
    normal.forEach(t => listEl.appendChild(threadItemNode(t, false)));
    if (!normal.length && !subf.length && !pinned.length) {
      listEl.innerHTML = '<div class="placeholder">该板块暂无帖子（或需要登录）</div>';
    } else {
      setupListInfinite(listEl);
      setupListPreview(listEl);
      /* 第 1 页合并订阅的子版块帖子（其它页不重复拉，避免列表被灌水） */
      if (page === 1 && subSelList(fid).length) mergeSubThreads(fid);
    }
    updateStatusBar();
    syncListPager();
  } catch (err) {
    if (seq !== boardSeq) return;   /* 过期请求的失败不要拿出来吓人 */
    listEl.innerHTML = `<div class="error-box">加载失败：${esc(err.message)}</div>`;
    resetPager();
  } finally {
    /* 只有最后一个请求才有资格把「加载中」摘掉 */
    if (seq === boardSeq) boardLoadingSince = 0;
  }
}
/* 列表无限滚动：版区默认就是「滚到底自动接下一页」，不用手动点分页。
   监听器只挂一次（以前每次 selectBoard 都挂一个，切几次板块后同一次滚动会
   触发好几遍，翻页变慢还会跳页）。 */
function setupListInfinite(listEl) {
  if (!listState) return;
  if (!listEl.__ngaInfBound) {
    listEl.__ngaInfBound = true;
    /* 手势判定挂在 document 上、按列表区域的坐标筛，不依赖 e.target：
       手指落点通常是某个楼层元素，事件不一定经过列表容器本身。
       更关键的是——列表已经贴在顶部时 scrollTop 恒为 0、位置没有变化，
       浏览器根本不会派发 scroll 事件，靠 scroll 永远等不到「还想看更早的内容」。 */
    let touchY = null;
    const inListArea = (t) => {
      if (!t) return false;
      const r = listEl.getBoundingClientRect();
      return t.clientX >= r.left && t.clientX <= r.right && t.clientY >= r.top && t.clientY <= r.bottom;
    };
    document.addEventListener('touchstart', (e) => {
      const t = e.touches && e.touches[0];
      /* 浮层打开时不记下拉起点：子板块抽屉等浮层的手势会冒泡到 document，
         否则在浮层里下滑会把底下板块列表翻到上一页。 */
      if (window.__ngaAnyLayerOpen && window.__ngaAnyLayerOpen()) { touchY = null; return; }
      touchY = (t && inListArea(t)) ? t.clientY : null;
    }, { passive: true });
    document.addEventListener('touchend', () => { touchY = null; }, { passive: true });
    document.addEventListener('touchcancel', () => { touchY = null; }, { passive: true });
    document.addEventListener('touchmove', (e) => {
      if (!listState || touchY == null) return;
      if (window.__ngaAnyLayerOpen && window.__ngaAnyLayerOpen()) { touchY = null; return; }
      if (!document.body.classList.contains('m-board')) return;
      const t = e.touches && e.touches[0];
      if (!t) return;
      const dy = t.clientY - touchY;
      /* 一次下拉只补一页，补完置空，要重新按下才会继续往上翻 */
      if (listEl.scrollTop <= 0 && dy > 18 && !listState.loadingPrev) {
        touchY = null;
        prependPrevListPage(listEl);
      }
    }, { passive: true });
    /* v1.1.2：上翻方向判定状态——列表页与帖子页同款修法 */
    let lsLastTop = 0, lsPrevAt = 0;
    listEl.addEventListener('scroll', () => {
      if (!listState) return;
      if (listEl.scrollTop + listEl.clientHeight >= listEl.scrollHeight - 120) {  /* v1.1.2：240 → 120 */
        appendNextListPage(listEl);
      }
      /* 从列表中部往上滚到顶（不是手势下拉）时，同样可以续上一页。
         v1.1.2：必须「正在往上滚 + 真贴顶 + 有冷却」——旧版只看 scrollTop < 200，
         向下滚经过 0~200px 区间也会误补上一页，锚定+手动补偿双份位移把视口甩到底。 */
      const top = listEl.scrollTop;
      const goingUp = top < lsLastTop - 2;
      lsLastTop = top;
      if (goingUp && top <= 24 && performance.now() - lsPrevAt > 600) {
        lsPrevAt = performance.now();
        prependPrevListPage(listEl);
      }
    }, { passive: true });
  }
  /* 首屏不够长（比如一页只有几条）时不会产生滚动事件：直接补下一页 */
  setTimeout(() => {
    if (!listState || listState.loading) return;
    if (listEl.scrollTop + listEl.clientHeight >= listEl.scrollHeight - 60) {
      appendNextListPage(listEl);
    }
  }, 260);
}
async function appendNextListPage(listEl) {
  if (!listState || listState.loading || listState.page >= listState.totalPages) return;
  if (listState.fid !== activeFid) return;
  listState.loading = true;
  const nextPage = listState.page + 1;
  const divider = document.createElement('div');
  divider.className = 'list-divider';
  divider.innerHTML = `<span class="ld-n">第 ${listState.page} 页</span><span class="ld-gap"></span><span class="ld-loading">正在加载第 ${nextPage} 页…</span><span class="ld-gap"></span><span class="ld-n">第 ${nextPage} 页</span>`;
  listEl.appendChild(divider);
  try {
    /* 合集页（stid）没有 fid：翻页参数要沿用 stid，否则会去请求「无 fid 的首页」 */
    const q = listState._stid ? { stid: listState._stid, page: nextPage } : { fid: listState.fid, page: nextPage };
    const data = await ngaGet('thread.php', q, { noCache: true });
    let topics = data.__T || [];
    if (!Array.isArray(topics)) topics = [topics];
    const { normal, subf } = classifyTopics(topics);
    /* 分隔线只留两个页标（第 N 页 ——— 第 N+1 页）。
       原来这里会写「↓ 继续滚动加载第 N+1 页」，和右侧页标重复成一句半截话。 */
    divider.querySelector('.ld-loading').textContent = '';
    const showSub = !hideSubFid(listState.fid);
    subf.forEach(t => { if (showSub && !document.body.classList.contains('m-board')) listEl.appendChild(threadItemNode(t, true)); });
    normal.forEach(t => listEl.appendChild(threadItemNode(t, false)));
    listState.page = nextPage;
    threadPage = nextPage;
    syncListPager();
    if (listState.fid === activeFid) setupListPreview(listEl);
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
/* 向上翻页：把 startPage-1 页补到列表最前面，和 appendNextListPage 对称。
   插完要补偿 scrollTop —— 上方凭空长出一屏内容，不补偿的话用户会被直接顶到新页底部。 */
async function prependPrevListPage(listEl) {
  if (!listState || listState.loading || listState.loadingPrev) return;
  if (listState.fid !== activeFid) return;
  /* 列表被切走（我的发言 / 搜索页）时元素仍在文档里但没有盒子，别在后台空拉数据 */
  if (!listEl.getClientRects().length) return;
  const startPage = listState.startPage || listState.page;
  if (startPage <= 1) return;
  listState.loadingPrev = true;
  const prevPage = startPage - 1;
  const beforeH = listEl.scrollHeight;
  const beforeTop = listEl.scrollTop;
  const divider = document.createElement('div');
  divider.className = 'list-divider';
  /* 这条分隔线落在「第 prevPage 页末尾 / 第 startPage 页开头」的位置，
     和向下追加时的分隔线保持同一套写法：左右各一个页标，中间虚线 */
  divider.innerHTML = `<span class="ld-n">第 ${prevPage} 页</span><span class="ld-gap"></span><span class="ld-loading">正在加载第 ${prevPage} 页…</span><span class="ld-gap"></span><span class="ld-n">第 ${startPage} 页</span>`;
  listEl.insertBefore(divider, listEl.firstChild);
  try {
    const q = listState._stid ? { stid: listState._stid, page: prevPage } : { fid: listState.fid, page: prevPage };
    const data = await ngaGet('thread.php', q, { noCache: true });
    /* 等接口的这几百毫秒里可能已经切板块了，旧的返回结果直接丢掉 */
    if (!listState || listState.fid !== activeFid || (listState.startPage || listState.page) !== startPage) {
      divider.remove();
      return;
    }
    let topics = data.__T || [];
    if (!Array.isArray(topics)) topics = [topics];
    const { normal } = classifyTopics(topics);
    /* 倒着 prepend 会打乱官方顺序：先装进 frag 再整体插到分隔线前面 */
    const frag = document.createDocumentFragment();
    normal.forEach(t => frag.appendChild(threadItemNode(t, false)));
    listEl.insertBefore(frag, divider);
    /* 分隔线只留一个页标，别和「↑ 上方是第 N 页」重复成两句话 */
    divider.querySelector('.ld-loading').textContent = '';
    listState.startPage = prevPage;
    if (listState.fid === activeFid) setupListPreview(listEl);
    syncListPager();
    updateStatusBar();
    const delta = listEl.scrollHeight - beforeH;
    if (delta > 0) listEl.scrollTop = beforeTop + delta;
  } catch (err) {
    /* 失败就把占位分隔线撤掉，下次贴到顶再重试，不留一条「正在加载」挂在那儿 */
    divider.remove();
  } finally {
    listState.loadingPrev = false;
  }
}
/* 置顶 / 子板块弹窗 */
function openSubModal(kind) {
  $('#subModalTitle').textContent = kind === 'top' ? '置顶帖子' : '子板块';
  $('#subModalSub').textContent = kind === 'top'
    ? '点击查看（主列表默认不显示置顶帖）'
    : '勾选框控制子板块条目是否显示在本板块列表中';
  const list = $('#subModalList');
  list.innerHTML = '';
  const pinned = (listState && listState._pinned) || [];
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
          <span class="r-meta">${esc(aliasName(t.authorid, prettyName(t.author || '')))} · ${REP_ICO}${t.replies || 0}</span>`;
        row.addEventListener('click', () => { $('#subModal').classList.add('hidden'); openThread(t.tid); });
        list.appendChild(row);
      });
    }
  } else {
    if (!subf.length) {
      list.innerHTML = '<div class="placeholder">本板块没有子板块</div>';
    } else {
      const fid = activeFid;
      subf.forEach(t => {
        const entryFid = t._entryKind === 32 ? t._entryId : null;
        const row = document.createElement('div');
        row.className = 'result-item';
        row.innerHTML = `
          <span class="r-title">📂 ${esc(t.subject || '(子板块)')}</span>
          <label class="sub-check"><input type="checkbox" ${hideSubFid(fid) ? '' : 'checked'}> 在本板块显示</label>
          <span class="r-meta">打开 ›</span>`;
        row.querySelector('.sub-check input').addEventListener('click', (e) => {
          e.stopPropagation();
          setSubFidHidden(fid, !e.target.checked);
          toast(e.target.checked ? '子板块条目将在列表中显示' : '子板块条目已从列表隐藏');
        });
        row.addEventListener('click', () => {
          $('#subModal').classList.add('hidden');
          if (entryFid) selectBoard(entryFid);
          else openThread(t.tid);
        });
        list.appendChild(row);
      });
    }
  }
  $('#subModalList').scrollTop = 0;
  $('#subModal').classList.remove('hidden');
}
function saveCustomSubs() {
  const f = settings.fish;
  const sub = {};
  FISH_FLAGS.forEach(k => { sub[k] = !!f[k]; });
  f.customSubs = sub;
}
function restoreCustomSubs() {
  const f = settings.fish;
  FISH_FLAGS.forEach(k => { f[k] = !!((f.customSubs || {})[k]); });
}
