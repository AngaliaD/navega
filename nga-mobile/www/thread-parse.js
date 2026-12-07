/* thread-parse.js —— 帖子数据解析域（v1.0.83 A第2轮自 renderer.js 搬入，逐字原样） */

/* 正文渲染缓存：同一楼来回滚动/重渲染时不重复跑 40+ 次正则。
 * key 带 renderEpoch，改皮肤或摸鱼设置时整批作废（imgPh / mono 会改变输出）。 */
let renderEpoch = 0;
const BODY_CACHE = new Map();
function invalidateBodyCache() { renderEpoch++; BODY_CACHE.clear(); }
/* 正文指纹：编辑楼层后同一 pid 的 content 变了必须重新渲染
   （key 只带 pid 时，编辑后刷新仍命中旧渲染结果——重启才恢复，v1.1.21 前的坑） */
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
/* ---------- 回复楼层预览：把「回复」模板只带 pid、不带原文的楼层补上被回复文字 ----------
 * NGA 存在两套模板：
 *   ① 回复：[b]Reply to [pid=X,tid,lou][/pid] Post by [uid=…]名[/uid] (时间)[/b]  ← 只有头部，没有原文
 *   ② 引用：[quote][pid=X,tid,lou][/pid] [b]Post by …[/b] 原文[/quote]            ← 原文在 quote 里
 * 所以同一帖里有的楼层能看到被引用内容，有的只有一行「回复 xxx」。②不用管，
 * 这里针对①：用本页已加载楼层的 pid 建索引，渲染楼层卡片时把被回复楼层的正文
 * 摘要补到回复头下面。跨页的 pid 索引里没有，就不补（不额外发请求，免得被 NGA 限流）。 */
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
    /* 被引原文带图：取第一张 [img] 生成小缩略图（点击走原有大图查看器）。
     * 与桌面端 fillQuotePreviews 同规则——以前手机端只在摘要里留「[图片]」字样，
     * 引用块里看不到图（48053887 15楼 / 48056562 9楼），这里补上。 */
    const im = /\[img(?:=[^\]]*)?\]([^\[\]]+)\[\/img\]/i.exec(String(src.content || ''));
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

/* 楼层字段兜底：NGA 偶尔返回被截断的残缺楼层（没有 lou / content，时间还是字符串），
 * 以前会渲染成「楼主 + NaN-NaN-NaN + 空正文」的假楼层，这里统一补齐/丢弃 */
function normPost(p, idx) {
  const q = Object.assign({}, p);
  const n = Number(q.lou);
  q.lou = (q.lou == null || q.lou === '' || isNaN(n)) ? idx : n;
  if (!q.postdatetimestamp && q.postdate) {
    const m = String(q.postdate).match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{1,2})/);
    if (m) q.postdatetimestamp = Math.floor(new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() / 1000);
  }
  if (typeof q.content !== 'string') q.content = q.content == null ? '' : String(q.content);
  if (q.authorid == null) q.authorid = 0;
  return q;
}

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

/* ---------- 帖子数据加载：JSON 优先，被截断时用网页解析补齐（v2.3） ---------- */
function threadModel(data, page) {
  const tid = (data.__T && data.__T.tid) || 0;
  const posts = arrOf(data.__R).map(normPost).map(p => { p._tid = tid; return p; });
  /* 本页楼层入索引：回复头只有 pid，靠它找回被回复楼层的正文 */
  rememberQuotePosts(posts);
  const meta = data.__T || {};
  const per = Number(data.__R__ROWS_PAGE) || (posts.length || 20);
  const rows = Number(data.__ROWS) || posts.length;
  const totalPages = Number(data.__totalPages) || Math.max(1, Math.ceil(rows / per));
  return {
    posts, meta, users: data.__U || {}, per, rows, totalPages,
    page: Number(data.__PAGE) || Number(page) || 1,
    html: !!data.__HTML
  };
}
/* _entityBox / decodeEntities —— 已搬入 format.js（v1.0.83 A第1轮） */
/* 网页里有一段 //userinfostart 的脚本：commonui.userInfo.setAll({uid:{username,avatar,…}})，
 * 作者昵称、头像其实都在这里面（<a id=postauthorN> 是空标签，靠前端 JS 填），
 * 以前没解析它，导致网页解析出来的楼主显示成 UID:xxx。 */
function parseHtmlUsers(html) {
  const out = {};
  const tag = 'commonui.userInfo.setAll(';
  const at = html.indexOf(tag);
  if (at < 0) return out;
  const start = html.indexOf('{', at + tag.length);
  if (start < 0) return out;
  let depth = 0, inStr = false, esc2 = false, end = -1;
  for (let k = start; k < html.length; k++) {
    const ch = html[k];
    if (inStr) {
      if (esc2) esc2 = false;
      else if (ch === '\\') esc2 = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (!depth) { end = k; break; } }
  }
  if (end < 0) return out;
  try {
    const obj = JSON.parse(html.slice(start, end + 1));
    Object.keys(obj).forEach(k => {
      const u = obj[k] || {};
      if (!u.uid && !/^\d+$/.test(k)) return;
      const uid = Number(u.uid || k);
      out[uid] = {
        uid,
        username: String(u.username || u.nickname || ''),
        avatar: String(u.avatar || ''),
        signature: String(u.signature || '')
      };
    });
  } catch (e) {}
  return out;
}
/* 网页里还有 var __PAGE = {0:'当前地址',1:总页数,2:当前页,3:每页条数}，比翻链接找最大页码准确 */
function parseHtmlPageInfo(html, fallbackPage, fallbackPer) {
  let totalPages = 1, curPage = fallbackPage || 1, per = fallbackPer || 20;
  const m = /var\s+__PAGE\s*=\s*\{([\s\S]{0,400}?)\}\s*;/.exec(html);
  if (m) {
    const kv = {};
    m[1].split(/,(?=\s*\d+\s*:)/).forEach(seg => {
      const mm = /^\s*(\d+)\s*:\s*([\s\S]*?)\s*$/.exec(seg);
      if (mm) kv[mm[1]] = mm[2].replace(/^['"]|['"]$/g, '');
    });
    if (Number(kv[1]) > 0) totalPages = Number(kv[1]);
    if (Number(kv[2]) > 0) curPage = Number(kv[2]);
    if (Number(kv[3]) > 0) per = Number(kv[3]);
  }
  return { totalPages, curPage, per };
}
/* 网页兜底解析：NGA 的 read.php JSON 有时会被服务端截断（约 15% 的帖子），
 * 但同一帖子的 HTML 页面始终完整，这里把楼层/作者/时间/楼层号全部解析出来 */
/* 从网页里的 commonui.postArg.proc(...) 调用提取每层楼的真实元数据。
 * 这是 NGA 前端自己用的数据源，比从 DOM 里猜 a[name=l#] 精确：
 * 参数 [0]=楼层 [10]=pid [11]=类型 [13]=作者uid [14]=发帖时间戳 [16]=正文长度 */
function splitJsArgs(raw) {
  const out = [];
  let depth = 0, inStr = false, qq = '', esc2 = false, cur = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inStr) {
      cur += ch;
      if (esc2) esc2 = false;
      else if (ch === '\\') esc2 = true;
      else if (ch === qq) inStr = false;
      continue;
    }
    if (ch === '"' || ch === "'") { inStr = true; qq = ch; cur += ch; continue; }
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.map(x => x.trim());
}
function jsLiteral(v) {
  const t = String(v == null ? '' : v).trim();
  const pi = /^parseInt\s*\(\s*['"]([^'"]*)['"]/.exec(t);
  if (pi) return pi[1];
  if ((t.startsWith("'") && t.endsWith("'")) || (t.startsWith('"') && t.endsWith('"'))) return t.slice(1, -1);
  return t;
}
function parsePostArgs(html) {
  const out = {};
  const marker = 'commonui.postArg.proc(';
  let pos = 0, guard = 0;
  while ((pos = html.indexOf(marker, pos)) !== -1 && guard++ < 4000) {
    const start = pos + marker.length;
    let depth = 1, i = start, inStr = false, qq = '', esc2 = false;
    for (; i < html.length; i++) {
      const ch = html[i];
      if (inStr) {
        if (esc2) esc2 = false;
        else if (ch === '\\') esc2 = true;
        else if (ch === qq) inStr = false;
        continue;
      }
      if (ch === '"' || ch === "'") { inStr = true; qq = ch; continue; }
      if (ch === '(') depth++;
      else if (ch === ')') { depth--; if (!depth) break; }
    }
    const raw = html.slice(start, i);
    pos = i + 1;
    const args = splitJsArgs(raw);
    if (args.length < 17) continue;
    const key = jsLiteral(args[0]);
    if (!/^\d+$/.test(key)) continue;   // 楼中楼/热评的 key 形如 __579222658
    out[Number(key)] = {
      lou: Number(key),
      pid: Number(jsLiteral(args[10])) || 0,
      uid: Number(jsLiteral(args[13])) || 0,
      ts: Number(jsLiteral(args[14])) || 0,
      type: Number(jsLiteral(args[11])) || 0
    };
  }
  return out;
}
/* base64 → 字节：Uint8Array.from(atob(x), fn) 要给每个字节回调一次 JS 函数，
 * 500KB 的整页数据就是 50 万次函数调用，在手机上能吃掉几十毫秒。
 * 这里用一个 plain for 循环，快一个量级。 */
function b64ToBytesFast(b64) {
  const bin = atob(b64 || '');
  const n = bin.length;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = bin.charCodeAt(i);
  return out;
}
/* 网页版整页解析：只有在 JSON 被截断/楼层不足时才走这条路（v1.0.14 起不再每页并发） */
/* 同一页的网页版请求可能被三处同时触发（当前页、相邻页预取、滑过去的那一下），
 * 以前是各发各的，一次翻页能打出 3 个同样的 read.php。这里做在途去重：
 * 同一个 tid:page 只发一次，谁先进来谁负责，后来者直接复用同一个 Promise。 */
const _htmlInflight = new Map();
function fetchThreadHtml(tid, page, authorid) {
  const k = tid + ':' + page + ':' + (authorid || 0);
  const hit = _htmlInflight.get(k);
  if (hit) return hit;
  const pr = fetchThreadHtmlOnce(tid, page, authorid).finally(() => { _htmlInflight.delete(k); });
  _htmlInflight.set(k, pr);
  return pr;
}
async function fetchThreadHtmlOnce(tid, page, authorid) {
  const q = `${API}/read.php?tid=${tid}&page=${page}` + (authorid ? `&authorid=${authorid}` : '');
  const res = await window.nga.fetch(q, { raw: true });
  if (!res.ok && res.status !== 200) throw new Error('HTTP ' + res.status);
  const bytes = b64ToBytesFast(res.b64);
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
/* v1.0.6 翻页加速：
 * 旧逻辑是「先 JSON，截断/缺楼再串行抓网页」，NGA 的 read.php JSON 经常被服务端截断，
 * 于是每次翻页几乎都要等两次网络往返，慢就慢在这里。
 * 现在 JSON 与网页两条通道同时发起：
 *   - JSON 完整且不缺楼 → 立刻返回（网页那条已在后台跑，不阻塞、不浪费往返）
 *   - JSON 截断/缺楼 → 网页那条早已在跑，直接 await 现成结果，不再多等一轮 RTT
 * 另外加一层短时内存缓存：同一 tid+页刚取过就直接用，重复翻页/返回不再走网络。 */
const _threadCache = new Map();          // key = tid:page:authorid → {t, model}
/* v1.0.14：缓存 60 秒 → 10 分钟。
   原来 60 秒的 TTL 是「翻页必转圈」的头号原因：一页帖正常要看一分多钟，
   后台预取的相邻页早就过期了，一滑过去必然 miss 走网络。 */
const THREAD_CACHE_TTL = 10 * 60 * 1000;
const THREAD_CACHE_MAX = 30;             // 最多留 30 页，超出淘汰最久未用的
const _truncTids = new Set();            // 已知会被服务端截断的帖（带附件的那些）
function threadCacheKey(tid, page, opUid) { return tid + ':' + page + ':' + (opUid || 0); }
/* LRU 写入：Map 按插入顺序迭代，重新 set 前先 delete 就等于「刷新使用时间」 */
function threadCacheSet(key, model) {
  _threadCache.delete(key);
  _threadCache.set(key, { t: Date.now(), model });
  while (_threadCache.size > THREAD_CACHE_MAX) {
    const oldest = _threadCache.keys().next().value;
    if (oldest === undefined) break;
    _threadCache.delete(oldest);
  }
}
/* 把重活排到浏览器空闲时：requestIdleCallback 优先，没有就退化成延后 setTimeout */
function scheduleIdle(fn, delay) {
  const run = () => { try { fn(); } catch (e) {} };
  if (typeof requestIdleCallback === 'function') {
    setTimeout(() => requestIdleCallback(run, { timeout: 2500 }), delay || 0);
  } else {
    setTimeout(run, (delay || 0) + 120);
  }
}
async function loadThreadData(tid, page, opts = {}) {
  const opUid = opts.authorid ? Number(opts.authorid) : 0;
  const key = threadCacheKey(tid, page, opUid);
  const cached = !opts.noCache && _threadCache.get(key);
  if (cached && (Date.now() - cached.t) < THREAD_CACHE_TTL) return cached.model;

  let lastErr = null;
  let model = null;
  let truncated = false;
  /* v1.0.14 quiet：后台预取只走轻量 JSON，绝不在这里解析网页版。
     另一半关键改动：网页版（read.php 整页 HTML）不再跟 JSON 并发「先挂着」。
     以前那条虽然不 await，但请求照样跑完 —— base64 → atob → 逐字节转
     Uint8Array → GBK 转码 → DOMParser 解析整张桌面页（几百 KB、上千节点），
     全部压在主线程，正好和滑动动画抢帧，这才是「左滑卡顿」的直接来源。
     现在只有 JSON 真的不够（被截断 / 楼层数不足）才去补网页版。 */
  if (!opts.forceHtml) {
    /* 首次进帖（不是翻页）时允许网页版请求跟 JSON 并发，把首屏等时压到最短；
       但「只请求、不解析」——只有 JSON 真不够时才 threadModel()，避免白跑一次
       DOMParser。翻页（smoothTurn）一律不并发，见下面的说明。 */
    /* 只有「已知会截断的帖」（比如带附件的）才并发网页版：新帖第一次仍然只发一个请求，
       把无谓的重复请求压掉一半，避免被 NGA 判定「查询过于频繁」。 */
    const parallelHtml = (!opts.quiet && _truncTids.has(String(tid)))
      ? fetchThreadHtml(tid, page, opUid).catch(e => { lastErr = lastErr || e; return null; })
      : null;
    try {
      const q = opUid ? { tid, page, authorid: opUid } : { tid, page };
      const data = await ngaGet('read.php', q, opts);
      if (data && arrOf(data.__R).length) {
        model = threadModel(data, page);
        truncated = !!data.__TRUNC;
      } else {
        lastErr = new Error('NGA 返回数据不完整');
        truncated = true;
      }
      if (truncated) _truncTids.add(String(tid));   /* 记住这个帖会截断，下次值得并发 */
    } catch (err) {
      lastErr = err;
      if (err.code === 'LOGIN' || err.code === 'PERM') throw err;
      truncated = err.code === 'PARSE';
    }
    const short = !!(model && model.page < model.totalPages && model.posts.length < model.per);
    if (short) _truncTids.add(String(tid));      /* 楼层给不满也归到「这帖缺数据」里 */
    if (model && !truncated && !short) {
      if (parallelHtml) parallelHtml.catch(() => {});
      threadCacheSet(key, model);
      return model;                       // JSON 完整：立刻返回，网页版不解析
    }
    /* 网页版只在「JSON 真不够」时才拉；预取路径（quiet）干脆不拉，
       交给 prefetchAdjacentPages 排到 idle 去补，别在用户滑动时抢主线程 */
    if (!opts.quiet) {
      try {
        const html = parallelHtml ? await parallelHtml : await fetchThreadHtml(tid, page, opUid);
        if (html) {
          const htmlModel = threadModel(html, page);
          const merged = mergeModels(model, htmlModel);
          threadCacheSet(key, merged);
          return merged;
        }
      } catch (e) { lastErr = lastErr || e; }
    }
  } else {
    try {
      const htmlModel = threadModel(await fetchThreadHtml(tid, page, opUid), page);
      threadCacheSet(key, htmlModel);
      return htmlModel;
    } catch (e) { lastErr = e; }
  }
  if (model) return model;
  throw lastErr || new Error('帖子内容加载失败');
}
/* v1.0.7 相邻页预取：官方 App 左右滑翻页零延迟的关键是「提前把相邻页握在手里」。
 * 当前页渲染完后台把 ±1 页静默拉进缓存（只走 JSON、不触发网页那条并发请求），
 * 这样 turnPage 命中缓存即可瞬间换页，不再每次等网络。 */
function prefetchAdjacentPages(tid, page, opUid) {
  if (!tid || !page) return;
  [page - 1, page + 1].forEach(p => {
    if (p < 1) return;
    const key = threadCacheKey(tid, p, opUid || 0);
    const hit = _threadCache.get(key);
    if (hit && (Date.now() - hit.t) < THREAD_CACHE_TTL) return;
    const baseOpts = opUid ? { authorid: opUid, quiet: true } : { quiet: true };
    loadThreadData(tid, p, baseOpts).then((partial) => {
      /* v1.0.14：JSON 完整的页已经进缓存了，收工；被截断的页（带附件的帖几乎必截）
         以前是「拿不到完整页就不缓存」，结果滑过去必然 miss —— 预取等于白做。
         现在把已经拿到的部分留在手里，排到浏览器空闲时补网页版并合并。
         解析发生在用户静止看帖时，不跟滑动动画抢帧；滑过去时缓存是热的。
         注意这里直接用 partial 合并，不重新请求一次 JSON，省一个往返。 */
      const got = _threadCache.get(key);
      if (got && (Date.now() - got.t) < THREAD_CACHE_TTL) return;
      scheduleIdle(() => {
        if (activeTid !== tid) return;
        const again = _threadCache.get(key);
        if (again && (Date.now() - again.t) < THREAD_CACHE_TTL) return;
        fetchThreadHtml(tid, p, opUid)
          .then(h => threadModel(h, p))
          .then(htmlModel => {
            if (activeTid !== tid) return;
            threadCacheSet(key, mergeModels(partial, htmlModel));
          })
          .catch(() => {});
      }, 300);
    }).catch(() => {});
  });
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
