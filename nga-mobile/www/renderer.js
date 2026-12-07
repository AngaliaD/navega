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

/* 接入点域名：默认 bbs.nga.cn，设置页可改（设置 → 数据 → 接入点域名）。
 * API 是全局 let，改完设置立即生效；bridge（nga-bridge.js）通过 __ngaSetApi 同步。 */
const API_DEFAULT = 'https://bbs.nga.cn';
function normalizeApiUrl(v) {
  let s = String(v == null ? '' : v).trim();
  if (!s) return API_DEFAULT;
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  return s.replace(/\/+$/, '');
}
let API = normalizeApiUrl(settings.api);
settings.api = API;
/* INDEX_URL —— 已搬入 board-subs.js（v1.0.83 A第6轮） */
/* SMILE_BASE —— 已搬入 format.js（v1.0.83 A第1轮） */
/* 关于页 / 日志里显示的版本号。必须与 android/app/build.gradle 的
 * versionName 保持一致 —— 原生桥接没暴露版本号，这里是唯一来源。
 * 每次发版同步递增，否则用户「关于本软件」里会看到旧号。 */
const APP_VERSION = '1.1.24';
/* renderEpoch / BODY_CACHE / invalidateBodyCache / convertCached —— 已搬入 thread-parse.js（v1.0.83 A第2轮） */
/* QUOTE_PID_INDEX / QUOTE_INDEX_MAX / rememberQuotePosts / quoteDigest —— 已搬入 thread-parse.js（v1.0.83 A第2轮） */
/* ---------- 微信气泡皮肤：正文按图片切成多段 ----------
 * 微信里图片是单独一条消息，不会挤在文字气泡里。这里把 .p-body 的子节点
 * 按「图片节点」切开：文字段各自成一个气泡，图片段单独成块（放大到接近满宽）。
 * 只在 theme-chat 下生效；其他皮肤原样不动。 */
function chatifyBody(postEl) {
  try {
    if (!document.body.classList.contains('theme-chat')) return;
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
    /* 引用/回复块：微信另一种排法是把被引用的内容独立成一条灰消息、排在气泡下方，
       所以先从正文里摘出来，等气泡段都排好后统一追加到 .p-foot 之前。 */
    const quotes = Array.prototype.slice.call(body.querySelectorAll('.nga-quote'));
    quotes.forEach(q => { if (q.parentNode) q.parentNode.removeChild(q); });
    const attachQuotes = () => {
      if (!quotes.length) return;
      const main = postEl.querySelector('.p-main') || body.parentNode;
      const foot = postEl.querySelector('.p-foot');
      quotes.forEach(q => {
        tidyQuote(q);
        const w = document.createElement('div');
        w.className = 'chat-quote';
        w.appendChild(q);
        if (foot && foot.parentNode === main) main.insertBefore(w, foot);
        else main.appendChild(w);
      });
      clampQuotes(main);
    };
    const kids = Array.prototype.slice.call(body.childNodes);
    if (!kids.some(isImgNode)) { trimSeg(body); attachQuotes(); body.dataset.chatified = '1'; return; }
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
       以前第一个文字段为空时只是 return，原 .p-body 元素还留在 DOM 里，
       就成了「楼顶多出一个空白聊天框 + 一个孤零零的气泡尾巴」。 */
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
       * 第 3 段起会插到前一段前面，把「文字→图片→文字」搞成「文字→文字→图片」，
       * 主楼的聊天框就跑到图片上面去了（桌面端 v1.0.10 同款修复） */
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
    attachQuotes();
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
  if (Math.max(nw, nh) <= SMILE_MAX_PX) return;     /* 小图就该待在气泡里 */
  const body = img.closest && img.closest('.p-body');
  if (!body) return;
  let n = img.nextSibling, tail = '';
  while (n) {
    if (n.nodeType === 3) tail += n.textContent;
    else if (n.nodeType === 1 && n.tagName !== 'BR') tail += 'X';
    n = n.nextSibling;
  }
  if (tail.replace(/[\s\u00a0]/g, '')) return;      /* 后面还有正文，别拆 */
  const media = document.createElement('div');
  media.className = 'chat-media';
  img.classList.remove('nga-inline-img');
  media.appendChild(img);
  delete img.dataset.sized;
  img.style.width = ''; img.style.maxWidth = ''; img.style.maxHeight = '';
  img.classList.remove('nga-img-wide');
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
  if (Math.max(nw, nh) > SMILE_MAX_PX) return;              /* 大图就该独立成块 */
  if (img.closest('.p-body')) return;
  const media = img.closest && img.closest('.chat-media');
  if (!media) return;
  if (media.querySelectorAll('img').length !== 1) return;
  const inChat = el => !!el && el.classList && (el.classList.contains('p-body') || el.classList.contains('chat-media'));
  if (inChat(media.nextElementSibling)) return;             /* 后面还有段，别改顺序 */
  const prevBody = media.previousElementSibling;
  if (!prevBody || !prevBody.classList.contains('p-body')) return;
  /* 认出来是表情包就正式打标（data-kind + nga-smile class），样式层按表情缩放，
   * 和官方表情一样大，也不再参与图片宽度适配（sizeThreadImg 见到 smile 会跳过） */
  if (typeof markSmile === 'function') markSmile(img);
  else { img.setAttribute('data-kind', 'smile'); img.classList.add('nga-smile'); }
  img.classList.add('nga-inline-img');
  delete img.dataset.sized;
  img.style.width = ''; img.style.maxWidth = ''; img.style.maxHeight = '';
  img.classList.remove('nga-img-wide');
  prevBody.appendChild(img);
  media.remove();
}

/* 引用块收尾：① 清掉裸图片路径（NGA 有时把 [img] 标签丢了，只剩 ./mon_xxx.jpg，
 * 界面上就是一段「乱码」）；② 内容过长时收成固定高度并加省略标识。 */
function tidyQuote(q) {
  try {
    let cut = false;   /* 平台把引用内容截断了（NGA 接口最多回 ~400 字） */
    const walker = document.createTreeWalker(q, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(n => {
      const rawTxt = String(n.textContent || '');
      if (/(?:^|\s)(?:\.\/)?mon_[^\s<]*$/.test(rawTxt.trim()) || /\[img\][^\[]*$/.test(rawTxt)) cut = true;
      const t = String(n.textContent || '')
        /* NGA 有时把 [img] 标签丢了、路径还被服务端截断（只剩 ./mon_），
           所以不要求完整文件名，从 mon_ 开头一路吃到空白或标签结束 */
        .replace(/(?:https?:\/\/)?(?:[\w.-]+\.)?nga\.cn\/attachments\/\S*/gi, '')
        .replace(/(?:\.\/)?mon_[^\s<]*/gi, '')   /* 含被截断的 ./mon_ 残片 */
        .replace(/\[\/?img\]/gi, '')
        .replace(/\[\/?attach(?:=[^\]]*)?\]/gi, '');
      if (t !== n.textContent) n.textContent = t;
    });
    if (cut && !q.querySelector('.q-cut')) {
      const tip = document.createElement('span');
      tip.className = 'q-cut';
      tip.textContent = '（引用内容超出 NGA 接口长度上限，只能显示前一部分）';
      q.appendChild(tip);
    }
  } catch (e) {}
}
function clampQuotes(root) {
  const list = root.querySelectorAll('.chat-quote .nga-quote');
  if (!list.length) return;
  const run = () => {
    list.forEach(el => {
      el.classList.remove('is-clamped');
      const host = el.closest('.chat-quote');
      if (host) { const old = host.querySelector('.q-more'); if (old) old.remove(); }
      if (el.scrollHeight - el.clientHeight > 6) {
        el.classList.add('is-clamped');
        /* 末尾标识做成真按钮：点它跳到被引用楼层（点正文则是看全文） */
        if (host) {
          const who = el.querySelector('.q-who[data-qpid], .q-who[data-rtid]');
          const btn = document.createElement('button');
          btn.className = 'q-more';
          btn.type = 'button';
          btn.textContent = '更多 ›';
          if (who && who.dataset.qpid) btn.dataset.qpid = who.dataset.qpid;
          if (who && who.dataset.rtid) btn.dataset.rtid = who.dataset.rtid;
          if (who && who.dataset.rlou) btn.dataset.rlou = who.dataset.rlou;
          btn.title = '跳到被引用的楼层';
          host.appendChild(btn);
        }
      }
    });
  };
  if (window.requestAnimationFrame) requestAnimationFrame(run); else setTimeout(run, 30);
}

/* 引用全文弹层：点被引用的正文时打开，显示完整内容（不受气泡里的高度限制） */
function ensureQuoteSheet() {
  let mask = document.getElementById('quoteFullMask');
  if (!mask) {
    mask = document.createElement('div');
    mask.id = 'quoteFullMask';
    mask.className = 'qf-mask hidden';
    mask.innerHTML = '<div class="qf-card"><div class="qf-head"><span>引用内容</span>' +
      '<button class="qf-close" type="button" aria-label="关闭">×</button></div>' +
      '<div class="qf-body"></div></div>';
    document.body.appendChild(mask);
    mask.addEventListener('click', (ev) => {
      if (ev.target === mask || ev.target.closest('.qf-close')) mask.classList.add('hidden');
    });
  }
  return mask;
}
/* 剥掉正文里的 [quote]…[/quote]（支持任意层嵌套）：
 * 弹层只该显示那一楼自己的话，不要把它的引用再套一层带出来。 */
function stripQuoteBlocks(raw) {
  let t = String(raw == null ? '' : raw);
  const inner = /\[quote(?:=[^\]]*)?\]((?:(?!\[quote)[\s\S])*?)\[\/quote\]/gi;
  const innerReply = /\[reply(?:=[^\]]*)?\]((?:(?!\[reply)[\s\S])*?)\[\/reply\]/gi;
  let prev;
  do {
    prev = t;
    t = t.replace(inner, '').replace(innerReply, '');
  } while (t !== prev);
  return t.replace(/^(?:\s*<br\s*\/?>)+/gi, '').replace(/(?:<br\s*\/?>\s*)+$/gi, '').trim();
}
/* 点引用块：优先弹出「被引用那一楼」的完整正文。
 * NGA 接口对 [quote] 内的内容有长度上限（实测 ~400 字，超出直接截断），
 * 但当前页每一楼的正文我们是完整拿到的，所以直接从楼层索引里取原文重渲染，
 * 比展示被截断的引用片段可靠得多。取不到（跨页）才退回显示引用片段。 */
function openQuoteSource(qEl) {
  const who = qEl.querySelector('.q-who[data-qpid]');
  const pid = who && who.dataset.qpid;
  const src = pid ? QUOTE_PID_INDEX.get(String(pid)) : null;
  const mask = ensureQuoteSheet();
  const titleEl = mask.querySelector('.qf-head span');
  const body = mask.querySelector('.qf-body');
  if (!src) {                       /* 跨页 / 未加载：退回显示引用片段 */
    titleEl.textContent = '引用内容';
    body.innerHTML = '';
    body.appendChild(cloneQuoteFull(qEl));
    body.scrollTop = 0;
    mask.classList.remove('hidden');
    return;
  }
  titleEl.textContent = '引用的楼层' + (src.lou != null ? ' · ' + src.lou + '楼' : '');
  body.innerHTML = '';
  const box = document.createElement('div');
  box.className = 'qf-post';
  /* 去掉这一楼自己带的引用块（引用套娃），只留它自己的话 */
  const own = stripQuoteBlocks(src.content);
  if (!own) {
    box.innerHTML = '<span class="qf-empty">（这一楼只有引用内容，没有自己的发言）</span>';
  } else {
    /* 原始楼层里的换行可能是 \n 而不是 <br>，直接塞进 HTML 会被折叠成空格，
       这里统一转成 <br>，保证弹层里的分行和原楼层一致 */
    box.innerHTML = convertNGA(own).replace(/\r\n?/g, '\n').replace(/\n/g, '<br>');
  }
  body.appendChild(box);
  body.scrollTop = 0;
  mask.classList.remove('hidden');
}
function cloneQuoteFull(sourceEl) {
  const clone = sourceEl.cloneNode(true);
  clone.classList.remove('is-clamped');
  clone.style.setProperty('max-height', 'none', 'important');
  clone.style.setProperty('height', 'auto', 'important');
  clone.style.setProperty('overflow', 'visible', 'important');
  clone.style.setProperty('background', '#fff', 'important');
  clone.style.setProperty('color', '#1c1c1e', 'important');
  return clone;
}
function openQuoteFull(sourceEl) {
  const mask = ensureQuoteSheet();
  mask.querySelector('.qf-head span').textContent = '引用内容';
  const body = mask.querySelector('.qf-body');
  body.innerHTML = '';
  body.appendChild(cloneQuoteFull(sourceEl));
  body.scrollTop = 0;
  mask.classList.remove('hidden');
}

/* fillQuotePreviews —— 已搬入 thread-parse.js（v1.0.83 A第2轮） */
/* THEMES / FISH_DEFAULTS / FISH_FLAGS / FISH_RUNTIME / FISH_ID_KEY / FISH_ICONS / FISH_DOCS / FISH_NAMES —— 已搬入 skin.js（v1.0.83 A第5轮） */
/* DEFAULT_BOARDS / boards —— 已搬入 store.js（v1.0.83 B 方案） */

/* 一次性把板块列表恢复成「首次安装的默认板块」并按其顺序排列。
   只在第一次执行（有标记后不再重置），之后用户自己增删排序不受影响。 */
(function resetBoardsToDefaultOnce() {
  if (localStorage.getItem('ngaBoardsResetV122')) return;
  boards = DEFAULT_BOARDS.slice();
  try { localStorage.setItem('ngaBoards', JSON.stringify(boards)); } catch (e) {}
  try { localStorage.setItem('ngaBoardsResetV122', '1'); } catch (e) {}
})();
rememberBoardNames(boards);
/* SETTINGS_DEFAULTS / settings —— 已搬入 store.js（v1.0.83 B 方案） */
/* PREVIEW_BASE —— 已搬入 skin.js（v1.0.83 A第5轮） */
settings.fs = Number(settings.fs) || SETTINGS_DEFAULTS.fs;
  settings.iconSize = Number(settings.iconSize) || SETTINGS_DEFAULTS.iconSize;
/* 翻页方式：默认滚动到底自动加载；关掉后改为左右滑动手动翻页 */
settings.autoPage = settings.autoPage !== false;
settings.minToTray = settings.minToTray !== false;
if (settings.theme === 'excel') settings.theme = 'wps'; // Excel 皮肤已移除，老配置迁移为 WPS
/* v1.0.11：默认皮肤改为「NGA 黄」（用户要求）。
   老用户如果还停在旧默认值 wechat，一次性切到 yellow；之后用户自己选的皮肤不再被覆盖。 */
if (!localStorage.getItem('ngaThemeYellowDefault')) {
  if (!settings.theme || settings.theme === 'wechat') settings.theme = 'chatfull';
  try { localStorage.setItem('ngaSettings', JSON.stringify(settings)); } catch (e) {}
  localStorage.setItem('ngaThemeYellowDefault', '1');
}
/* v1.0.12：「微信皮肤桌面版」下线，正在使用它的用户切回 NGA 黄并落盘 */
if (settings.theme === 'wechatdesk') {
  settings.theme = 'chatfull';
  try { localStorage.setItem('ngaSettings', JSON.stringify(settings)); } catch (e) {}
}
/* 旧皮肤迁移：微信·气泡 / 微信聊天 / WPS 已下线，统一落到保留的两个 */
  if (settings.theme === 'chat') settings.theme = 'chatfull';
  if (settings.theme === 'wechat' || settings.theme === 'wps' || settings.theme === 'yellowfull') settings.theme = 'chatfull';
  if (!THEMES.includes(settings.theme)) settings.theme = 'chatfull';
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
/* activeFid/activeTid/threadPage/readState/listState —— 已搬入 store.js */
/* 版区列表请求的序号与「正在加载」时间戳。
   selectBoard 一进来就把 listState 清成 null，请求回来之前再点「上一页 / 下一页」
   会拿到空状态（弹「还没进入版区」）；连点还会并发多个请求，
   先发后到的响应会把后发的那页覆盖掉。序号用来丢弃过期响应，
   时间戳只用于让悬浮球箭头知道「此刻在加载，别报错」。 */
let boardSeq = 0;
let boardLoadingSince = 0;
let openSeq = 0;
let pickerCache = null;
let searchTimer = null;
/* hiddenFids / me —— 已搬入 store.js */
const reqCache = new Map();

/* saveBoards / iconUrl —— 已搬入 board-subs.js（v1.0.83 A第6轮） */
/* saveSettings —— 已搬入 skin.js（v1.0.83 A第5轮） */

/* HD_ICON_CACHE / _hdMem / hdCacheGet / _hdSaveTimer / hdCachePut / sharpenCanvas / makeHdIcon / hdIconPx / _hdDone / upgradeBoardIcons —— 已搬入 board-subs.js（v1.0.83 A第6轮） */
/* fmtTime / esc / decodeLite / fmtSubject —— 已搬入 format.js（v1.0.83 A第1轮） */
function toast(msg, ms = 2200) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.add('hidden'), ms);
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
/* 分页信息只在这里产出。首屏、向下追加、向上追加原来各写一套：
   一处写 `${page} / ${total}`（单页），一处写 `${startPage}-${page} / ${total}`（区间），
   加了向上加载之后同一次浏览里两种格式来回跳，看着像是页码错乱。 */
function syncListPager() {
  if (!listState) { resetPager(); return; }
  const s = listState.startPage || listState.page || 1;
  const p = listState.page || 1;
  const t = listState.totalPages || 1;
  const info = $('#tpInfo');
  if (info) info.textContent = (s !== p ? s + '-' + p : String(p)) + ' / ' + t;
  const prev = $('#tpPrev'), next = $('#tpNext');
  if (prev) prev.disabled = s <= 1;
  if (next) next.disabled = p >= t;
  if (window.__ngaSyncFabPager) window.__ngaSyncFabPager();
}

/* 发帖/回帖/编辑成功后作废该帖的全部本地缓存（帖子 10 分钟缓存 + 60s 请求缓存），
   保证之后不管从哪个入口（重进帖子/翻页/下拉）都拿到编辑后的内容 */
function invalidateThreadCache(tid) {
  if (tid == null) return;
  try {
    const pfx = String(tid) + ':';
    for (const k of Array.from(_threadCache.keys())) {
      if (String(k).startsWith(pfx)) _threadCache.delete(k);
    }
    for (const k of Array.from(reqCache.keys())) {
      if (k.includes('read.php') && new RegExp(`tid=${tid}(&|$)`).test(k)) reqCache.delete(k);
    }
  } catch (e) {}
}

/* ANONY_T1 / ANONY_T2 / anonyName / prettyName / getUserTags / saveUserTags / tagsOf / tagChipsHtml —— 已搬入 format.js（v1.0.83 A第1轮） */
/* ---------- 皮肤与字号 + 摸鱼模式 ----------
   fishAvailable / fishOn / fishAnyOn / aliasName / syncFishIconGrid / applyFishUI /
   syncFishControls / applyPreviewSize / applySidebarScale / applySettings
   —— 已搬入 skin.js（v1.0.83 A第5轮） ---------- */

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

/* lastSafeCut / tryRepairJson —— 已搬入 format.js（v1.0.83 A第1轮） */

/* fetchCdnBoardIndex / fetchForumBoardPages / BOARD_DIR_CACHE / fetchBoardIndex / rememberBoardNames —— 已搬入 board-subs.js（v1.0.83 A第6轮） */
window.__ngaBoardName = function (fid) {
  if (fid == null) return '';
  const key = String(Number(fid));
  try {
    if (Array.isArray(boards)) {
      const b1 = boards.find(x => Number(x.fid) === Number(fid));
      if (b1 && b1.name) return b1.name;
    }
  } catch (e) {}
  return window.__ngaBoardNameMap[key] || '';
};

/* EMOJI / smileFile / smileHtml / stripNgaThumb / absImg / extractUbb / videoHtml / VIDEO_RE —— 已搬入 format.js（v1.0.83 A第1轮） */
/* 帖子列表的回复图标：细线气泡 + 描边小尾巴、内部留空（不使用 emoji）
   stroke 用 currentColor，所以会跟着皮肤与行内文字颜色走 */
/* 回复图标：细线气泡 + 左下小尾巴，气泡内留空（方案⑧） */
const REP_ICO = '<svg class="t-rep-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4.2h10a4 4 0 0 1 4 4v4.6a4 4 0 0 1-4 4h-4.3l-3.1 3.5a.9.9 0 0 1-1.6-.6v-2.9H7a4 4 0 0 1-4-4V8.2a4 4 0 0 1 4-4Z"/></svg>';
try { window.REP_ICO = REP_ICO; } catch (e) {}

/* convertNGA / ngaAbsUrl / inlineTags —— 已搬入 format.js（v1.0.83 A第1轮） */

/* ---------- 登录用户昵称 + 账号快照 ---------- */
function walkFindNick(o, depth = 0) {
  let nick = '';
  (function rec(x, d) {
    if (!x || typeof x !== 'object' || d > 5 || nick) return;
    if (Array.isArray(x)) { x.forEach(v => rec(v, d + 1)); return; }
    if (x.nickname) nick = x.nickname;
    else if (x.username) nick = x.username;
    if (!nick) Object.values(x).forEach(v => rec(v, d + 1));
  })(o, depth);
  return nick;
}
async function loadMyInfo() {
  const el = $('#tbUser');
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
    const r = $('#userMenu').getBoundingClientRect();
    buildSwitchMenu(r.left, r.bottom + 4);
  } else if (act === 'relogin') {
    if (await uiConfirm('清除当前登录状态并重新登录（需要输入验证码）？')) {
      localStorage.removeItem('ngaMe');
      await window.nga.logout();
    }
  } else if (act === 'logout') {
    if (await uiConfirm('退出登录？当前账号信息会保存在本机，之后可从「切换账号」直接切回。')) {
      localStorage.removeItem('ngaMe');
      await window.nga.logout();
    }
  }
});
$('#tbUser').addEventListener('click', (e) => {
  e.stopPropagation();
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

/* classifyTopics / hideSubFid / setSubFidHidden —— 已搬入 board-subs.js（v1.0.83 A第6轮） */

/* subSelMap / subSelHas / setSubSel / subSelList / mergeSubThreads / subMergeSeq —— 已搬入 board-subs.js（v1.0.83 A第6轮） */
/* 开关即时生效：打开→拉该子版块并插入；关闭→从列表移除 */
window.__ngaSubToggle = function (fid, sf, on) {
  const listEl = $('#threadList');
  if (!listEl) return;
  if (on) {
    mergeSubThreads(fid, [Number(sf)]);
  } else {
    Array.prototype.forEach.call(listEl.querySelectorAll(`.thread-item[data-sub="${sf}"]`), el => el.remove());
    if (!listEl.querySelector('.thread-item[data-sub]')) {
      Array.prototype.forEach.call(listEl.querySelectorAll('.sub-divider'), el => el.remove());
    }
  }
};
/* AVA_KEYS / AVA_MAP / avaLoad / avaSave / avatarOf / setAvatar / fetchAvatar / avaHydrateSeq / hydrateListAvatars —— 已搬入 board-subs.js（v1.0.83 A第6轮） */

/* 开关：用独立 span 画外观，原生 checkbox 透明覆盖在上层负责点击。
   这样外观尺寸/位置完全由 span 决定，不受 input 原生渲染影响。 */
function ensureSwitchEls(root) {
  if (!root) return;
  Array.prototype.forEach.call(root.querySelectorAll('.check-opt input[type="checkbox"]'), function (inp) {
    if (inp.dataset.swn) return;
    inp.dataset.swn = '1';
    const sw = document.createElement('span');
    sw.className = 'sw';
    inp.parentNode.insertBefore(sw, inp.nextSibling);
    inp.classList.add('sw-input');
    inp.addEventListener('change', function () { sw.classList.toggle('on', inp.checked); });
  });
  syncSwitchEls(root);
}
function syncSwitchEls(root) {
  if (!root) return;
  Array.prototype.forEach.call(root.querySelectorAll('.check-opt'), function (row) {
    const inp = row.querySelector('input[type="checkbox"]');
    const sw = row.querySelector('.sw');
    if (inp && sw) sw.classList.toggle('on', !!inp.checked);
  });
}

/* ---------- 设置页布局：仅「微信·气泡·全局」用目录+二级页 ----------
 * NGA 黄 等其它皮肤保持原来的 iOS 分组式设置，不动结构。
 * 切皮肤时会自动 build / restore，两边互不影响。 */
(function settingsPageLayout() {
  const PAGES = [
    ['appearance', '外观与皮肤'],
    ['reading', '阅读与翻页'],
    ['notify', '消息提醒'],
    ['data', '数据与日志'],
    ['about', '帮助与关于']
  ];
  const HIDDEN_PAGES = ['fish', 'desktop'];
  let origin = null;
  let savedSecs = null;       /* 目录模式搬走的分组引用，按占位符还原 */

  function ctx() {
    const modal = document.querySelector('#settingsModal');
    if (!modal) return null;
    const body = modal.querySelector('.settings-body');
    if (!body) return null;
    return { modal, body };
  }

  function build() {
    const c = ctx();
    if (!c) return;
    const { modal, body } = c;
    if (body.dataset.pager === 'on' && savedSecs) return;
    body.dataset.pager = 'on';
    const secs = Array.prototype.slice.call(body.querySelectorAll('.set-section'));
    if (!secs.length) return;
    /* 在每个分组原来的位置插一个不可见占位符，还原时按占位符插回，
       顺序绝对不会乱（比记数组更可靠） */
    savedSecs = secs.slice();
    secs.forEach(function (sec, i) {
      if (body.querySelector('.sec-holder[data-i="' + i + '"]')) return;
      const ph = document.createElement('div');
      ph.className = 'sec-holder';
      ph.dataset.i = String(i);
      ph.style.display = 'none';
      if (sec.parentNode) sec.parentNode.insertBefore(ph, sec);
    });
    const ver = body.querySelector('.set-version');
    const home = document.createElement('div');
    home.className = 'sp-home';
    home.innerHTML = PAGES.map(function (p) {
      return '<button type="button" class="sp-row" data-page="' + p[0] + '"><span>' + p[1] + '</span><i>›</i></button>';
    }).join('');
    const pages = {};
    PAGES.forEach(function (p) {
      const d = document.createElement('div');
      d.className = 'sp-page hidden';
      d.dataset.page = p[0];
      d.innerHTML = '<div class="sp-body"></div>';
      pages[p[0]] = d;
    });
    /* 纯分组标题（没有右侧值的那些，如「帖子翻页方式」）在二级页里藏掉，
       页面只留真正的设置项，避免多出一行莫名其妙的标题 */
    secs.forEach(function (sec) {
      const lb = sec.querySelector(':scope > .set-label');
      if (lb && !lb.querySelector('.set-val')) lb.classList.add('sp-label-plain');
    });
    secs.forEach(function (sec) {
      const k = sec.dataset.page || 'appearance';
      if (HIDDEN_PAGES.indexOf(k) >= 0) { sec.style.display = 'none'; return; }
      const host = (pages[k] || pages.appearance).querySelector('.sp-body');
      host.appendChild(sec);
    });
    body.innerHTML = '';
    body.appendChild(home);
    PAGES.forEach(function (p) { body.appendChild(pages[p[0]]); });
    if (ver) home.appendChild(ver);
    body.dataset.pager = 'on';

    /* 只有一个操作按钮：目录页 × 关闭，二级页 ‹ 返回 */
    body.addEventListener('click', function (e) {
      const row = e.target.closest && e.target.closest('.sp-row');
      if (row) show(row.dataset.page);
    });
    if (!window.__ngaSettingsCloseHook) {
      window.__ngaSettingsCloseHook = true;
      document.addEventListener('click', function (e) {
        const btn = e.target.closest && e.target.closest('#settingsCloseBtn');
        if (!btn) return;
        const mm = document.getElementById('settingsModal');
        if (!mm || mm.classList.contains('hidden')) return;
        if (!mm.querySelector('.sp-page:not(.hidden)')) return;
        e.stopPropagation();
        e.preventDefault();
        if (window.__ngaSettingsShowPage) window.__ngaSettingsShowPage('');
      }, true);
    }
    ensureSwitchEls(modal);
    window.__ngaSettingsShowPage = show;
    /* 统一返回入口：设置二级页打开时，任何返回动作都先回目录。
     * v1.0.96 根修：设置上面盖着别的弹窗（关于本软件/功能帮助/设定查阅——都
     * 从「帮助与关于」二级页点进去）时，返回必须先关那个弹窗，而不是收二级页。
     * 旧逻辑只看「二级页开没开」：从二级页点进弹窗后按系统返回，会把看不见的
     * 二级页收掉（弹窗还盖着，视觉＝没反应），第二次返回才关弹窗露出目录——
     * 就是「返回一次没反应、返回两次回到设置主界面」反复复发的根源。
     * 顶层判定走 __ngaTopModalMask（z-index→打开序→DOM序，与 closeTopLayer
     * 同一套口径），盖层包括同 z 的普通弹窗和 z 更高的自绘确认框。 */
    window.__ngaSettingsBack = function () {
      if (window.__ngaTopModalMask) {
        const top = window.__ngaTopModalMask();
        if (top && top !== modal) return false;
      }
      const pg = modal.querySelector('.sp-page:not(.hidden)');
      if (!pg) return false;
      show('');
      return true;
    };
    function show(k) {
      home.classList.toggle('hidden', !!k);
      PAGES.forEach(function (p) { pages[p[0]].classList.toggle('hidden', p[0] !== k); });
      const closeBtn = modal.querySelector('#settingsCloseBtn');
      if (closeBtn) closeBtn.textContent = k ? '\u2039' : '\u00d7';
      const t = modal.querySelector('.modal-title');
      if (t) t.textContent = k ? (PAGES.find(function (p) { return p[0] === k; }) || ['', '设置'])[1] : '设置';
      body.scrollTop = 0;
      setTimeout(function () { syncSwitchEls(modal); }, 0);
    }
  }

  function restore() {
    const c = ctx();
    if (!c) return;
    const { modal, body } = c;
    const holders = Array.prototype.slice.call(body.querySelectorAll('.sec-holder'));
    if (!holders.length) return;
    holders.sort(function (a, b) { return Number(a.dataset.i) - Number(b.dataset.i); });
    holders.forEach(function (ph) {
      const i = Number(ph.dataset.i);
      const sec = savedSecs && savedSecs[i];
      if (sec) {
        sec.style.display = '';
        sec.classList.remove('hidden');
        if (ph.parentNode) ph.parentNode.insertBefore(sec, ph);
      }
      if (ph.parentNode) ph.parentNode.removeChild(ph);
    });
    /* 兜底：没被占位符覆盖的 section 也放回 body */
    Array.prototype.slice.call(body.querySelectorAll('.set-section')).forEach(function (sec) {
      if (body !== sec.parentNode) { sec.style.display = ''; body.appendChild(sec); }
    });
    Array.prototype.forEach.call(body.querySelectorAll('.set-label'), function (lb) {
      lb.classList.remove('sp-label-plain');
      lb.style.display = '';
    });
    Array.prototype.forEach.call(body.querySelectorAll('.sp-page, .sp-home'), function (n) {
      if (n.parentNode) n.parentNode.removeChild(n);
    });
    body.dataset.pager = '';
    savedSecs = null;
    const closeBtn = modal.querySelector('#settingsCloseBtn');
    if (closeBtn) closeBtn.textContent = '\u00d7';
    const t = modal.querySelector('.modal-title');
    if (t) t.textContent = '设置';
  }

  window.__ngaSyncSettingsLayout = function () {
    /* 所有皮肤统一用「目录 + 二级页」这一套设置结构 */
    build();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', window.__ngaSyncSettingsLayout);
  else window.__ngaSyncSettingsLayout();
})();

/* 每次打开设置弹窗都按当前皮肤校正一次结构（防止切换皮肤后残留目录结构） */
(function watchSettingsOpen() {
  const mm = document.getElementById('settingsModal');
  if (!mm) return;
  new MutationObserver(function () {
    if (!mm.classList.contains('hidden') && window.__ngaSyncSettingsLayout) {
      setTimeout(window.__ngaSyncSettingsLayout, 0);
    }
  }).observe(mm, { attributes: true, attributeFilter: ['class'] });
})();

/* ============================================================
 * 帮助 / 关于 两个弹窗：自己装一个左上角返回按钮
 * 原来的关闭按钮被 .m-close-back 的 flex/伪元素规则反复干扰，
 * 出现「点一次没反应、点两次才关」。这里用内联样式固定几何 + 捕获阶段拦截，
 * 保证「看到的箭头」和「能点的热区」是同一个元素。
 * ============================================================ */
(function installBackButtons() {
  ['helpModal', 'aboutModal'].forEach(function (id) {
    const mask = document.getElementById(id);
    if (!mask || mask.dataset.nb) return;
    mask.dataset.nb = '1';
    const head = mask.querySelector('.modal-head');
    if (!head) return;
    head.style.position = 'relative';
    const old = head.querySelector('.modal-close');
    if (old) old.style.display = 'none';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nga-back-btn';
    btn.setAttribute('aria-label', '返回');
    btn.textContent = '\u2039';
    btn.setAttribute('style',
      'position:absolute;left:4px;top:50%;transform:translateY(-50%);' +
      'width:46px;height:46px;display:flex;align-items:center;justify-content:center;' +
      'border:0;background:transparent;padding:0;margin:0;' +
      'font-size:28px;line-height:1;font-family:inherit;z-index:9;cursor:pointer;color:inherit;');
    head.appendChild(btn);
    btn.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      mask.classList.add('hidden');
    }, true);
  });
})();

/* 列表 DOM 变化后自动补头像（防抖 400ms，只在气泡·全局皮肤下工作） */
(function watchListForAvatars() {
  const bind = () => {
    const el = document.getElementById('threadList');
    if (!el) return setTimeout(bind, 400);
    let t = 0;
    new MutationObserver(() => {
      clearTimeout(t);
      t = setTimeout(() => { try { hydrateListAvatars(el); } catch (e) {} }, 400);
    }).observe(el, { childList: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();

function threadItemNode(t, isSub) {
  const isRed = ((Number(t.type) || 0) & 0x200000) !== 0;
  const div = document.createElement('div');
  div.className = 'thread-item' + (isSub ? ' subforum' : '') + (t.tid === activeTid ? ' active' : '');
  div.dataset.tid = t.tid;
  if (t.authorid != null) div.dataset.uid = String(t.authorid);
  /* 作者首字头像：微信聊天列表每行都有头像，这里用昵称首字 + uid 散列色块
     （和主页板块图标同一套算法，不需要额外请求头像）。其他皮肤用 CSS 隐藏。 */
  const _anm = aliasName(t.authorid, prettyName(t.author || ''));
  const _ini = String(_anm).replace(/^UID:.*/, 'U').replace(/\s+/g, '').slice(0, 1) || '·';
  const _hue = (Math.abs(Number(t.authorid) || 0) * 47) % 360;
  div.innerHTML = `
    <div class="t-title${isRed ? ' is-red' : ''}">${fmtSubject(t.subject)}</div>
    <div class="t-meta">
      <span>${esc(_anm)}</span>
      ${isSub ? '' : `<span class="t-rep">${REP_ICO}${t.replies || 0}</span>`}
      <span class="ti-time">${esc(fmtTime(t.lastpost || t.postdate))}</span>
    </div>`;
  div.addEventListener('click', () => {
    if (isSub && t._entryKind === 32 && t._entryId) selectBoard(t._entryId);
    else if (isSub && t._entryKind === 33) openThread(t.tid);
    else openThread(t.tid);
  });
  return div;
}
/* ---------- 左栏视图：板块 / 搜索 / 我的发言 ---------- */
/* leftMode / lastBoardFid —— 已搬入 store.js */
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
/* parseSubForums —— 已搬入 board-subs.js（v1.0.83 A第6轮） */
/* selectBoard —— 已搬入 board-subs.js（v1.0.83 A第6轮） */
window.__ngaBoardLoading = function () { return !!boardLoadingSince; };
/* setupListInfinite / appendNextListPage / prependPrevListPage —— 已搬入 board-subs.js（v1.0.83 A第6轮） */

/* 列表预览域（previewIO/previewCacheGet/previewCacheSet/extractFirstImg/previewWorker/setupListPreview） —— 已搬入 images.js（v1.0.83 A第3轮） */

/* openSubModal —— 已搬入 board-subs.js（v1.0.83 A第6轮） */
$('#topListBtn').addEventListener('click', () => openSubModal('top'));
$('#subListBtn').addEventListener('click', () => {
  if (typeof window.__ngaSubSheet === 'function') window.__ngaSubSheet();
  else openSubModal('sub');
});
$('#subModalCloseBtn').addEventListener('click', () => $('#subModal').classList.add('hidden'));
$('#subModal').addEventListener('click', (e) => {
  if (e.target.id === 'subModal') $('#subModal').classList.add('hidden');
});

/* ---------- 帖子内容 ---------- */
/* normPost —— 已搬入 thread-parse.js（v1.0.83 A第2轮） */
/* ---------- 楼层赞 / 踩 ---------- */
/* VOTE_STORE/getVoteMap/voteStateOf/setVoteState/voteCounts/voteHtml/voteRespInfo/refreshVoteCounts/doVote 及赞踩点击监听 —— 已搬入 votes.js（v1.0.83 A第4轮） */

/* ---------- 楼层引用 / 回复（直接调起回帖编辑器） ---------- */
/* findPostByPid / buildQuoteBBCode —— 已搬入 thread-parse.js（v1.0.83 A第2轮） */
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
/* ---------- 编辑自己的楼层（1.1.19） ---------- */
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
/* hotListOf / stripQuoteBBCode / jumpToFloor —— 已搬入 thread-parse.js（v1.0.83 A第2轮） */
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
        /* v1.0.16：热评补上作者头像，与楼层保持一致；
           无头像时退回昵称首字，图片加载失败也退回首字（onerror 挂 .fb） */
        const avSrc = (typeof u.avatar === 'string' && u.avatar) ? absImg(u.avatar) : '';
        const avInitial = String(rawName).replace(/^UID:.*/, 'U').replace(/\s+/g, '').slice(0, 1) || 'U';
        const avHtml = `<span class="hot-av"><img src="${esc(avSrc)}" referrerpolicy="no-referrer" loading="lazy" ` +
          `onerror="this.parentElement.classList.add('fb')"><i>${esc(avInitial)}</i></span>`;
        return `<div class="hot-item" data-lou="${Number(h.lou) || 0}" data-pid="${h.pid}" data-uid="${h.authorid != null ? h.authorid : ''}">
          <div class="hot-side">${avSrc ? avHtml : `<span class="hot-av fb"><i>${esc(avInitial)}</i></span>`}</div>
          <div class="hot-main">
            <div class="hot-meta">
              <span class="hot-name p-name" data-uid="${h.authorid != null ? h.authorid : ''}" data-uname="${esc(rawName)}">${esc(name)}</span>
              <span class="hot-floor">${Number(h.lou) === 0 ? '楼主' : '#' + h.lou}</span>
              <span>${esc(fmtTime(h.postdatetimestamp || h.postdate))}</span>
              <span class="hot-like">赞 ${Math.max(0, Number(h.score) || 0)}</span>
            </div>
            <div class="hot-body">${body}${hadQuote ? '<span class="hot-qtip">（含引用回复）</span>' : ''}</div>
          </div>
        </div>`;
      }).join('')}`;
    wrap.querySelectorAll('.hot-item[data-lou]').forEach(el => {
      el.addEventListener('click', (ev) => {
        if (ev.target.closest('.hot-name')) return;   // 点名字走资料浮窗
        if (ev.target.closest('.hot-av') && el.dataset.uid) {   // 点头像看资料，不跳楼层
          const nm = el.querySelector('.hot-name');
          openProfile(el.dataset.uid, nm ? nm.dataset.uname : '');
          return;
        }
        jumpToFloor(tid, Number(el.dataset.lou) || 0, Number(el.dataset.pid) || 0, per);
      });
    });
  };
  render();
  return wrap;
}

/* v1.0.4：热评区和 1 楼之间的分层识别线 */
function hotSepNode() {
  const d = document.createElement('div');
  d.className = 'hot-sep';
  d.innerHTML = '<span class="hot-sep-t">以下为全部回复</span>';
  return d;
}
/* v1.0.4：帖子最后的 END 标识（只在读到最后一页时出现） */
function ensureThreadEnd() {
  const sc = document.querySelector('.content-scroll');
  if (!sc || sc.querySelector('.thread-end')) return;
  const d = document.createElement('div');
  d.className = 'thread-end';
  d.innerHTML = '<span class="te-line"></span><span class="te-t">· END ·</span><span class="te-line"></span>';
  const sent = document.getElementById('infiniteSentinel');
  if (sent && sent.parentNode === sc) sc.insertBefore(d, sent); else sc.appendChild(d);
}

function postNode(p, users, meta) {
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
   * 解析不出来就整段不显示（不要把方括号数字露给用户）。
   * 头部和底栏都是 nowrap，塞进去会挤掉昵称，所以正文下面单独一行。 */
  const alterTxt = fmtAlter(p.alterinfo, p.postdatetimestamp || p.postdate);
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
        <span class="p-head-right">
          <span class="p-time p-time-top">${esc(fmtTime(p.postdatetimestamp || p.postdate))}</span>
          <span class="p-floor">${lou === 0 ? '<em>楼主</em>' : lou + '楼'}</span>
          ${lou === 0 ? `<span class="p-rep-count">回复 ${(meta && meta.replies) || 0}</span>` : ''}
        </span>
      </div>
      <div class="p-body">${bodyHtml}</div>
      <div class="p-foot">
        ${voteHtml(p)}
        <button class="p-act-btn p-quote-btn" data-pid="${p.pid || ''}" data-lou="${lou}" title="引用该楼层并回帖">引用</button>
        <button class="p-act-btn p-reply-btn" data-pid="${p.pid || ''}" data-lou="${lou}" title="回复该楼层">回复</button>
        ${isMine && p.pid ? `<button class="p-act-btn p-edit-btn" data-pid="${p.pid}" data-lou="${lou}" title="编辑该楼层">编辑</button>` : ''}
        <span class="p-time">${esc(fmtTime(p.postdatetimestamp || p.postdate))}</span>
        ${alterTxt ? `<span class="p-alter">${alterTxt}</span>` : ''}
      </div>
    </div>`;
  /* 「回复」模板的楼层只有 pid、没有原文：按 pid 把被回复楼层摘要补到回复头下面 */
  try { fillQuotePreviews(div); } catch (e) {}
  /* 微信气泡皮肤：图片单独成块、正文按段切分 */
  chatifyBody(div);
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
/* threadModel / parseHtmlUsers / parseHtmlPageInfo / splitJsArgs / jsLiteral / parsePostArgs / b64ToBytesFast / fetchThreadHtml / fetchThreadHtmlOnce / mergeModels / _htmlInflight / mergeModels 缓存域 _threadCache / THREAD_CACHE_TTL / THREAD_CACHE_MAX / _truncTids / threadCacheKey / threadCacheSet / scheduleIdle / loadThreadData / prefetchAdjacentPages / showFallbackWebview —— 已搬入 thread-parse.js（v1.0.83 A第2轮） */
/* ---------- 页码 / 楼层选择面板（替代手输数字） ---------- */
function closeJumpPanel() {
  const p = $('#jumpPanel');
  if (p) p.remove();
  const m = $('#jumpMask');
  if (m) m.remove();
}
function openJumpPanel(tid, anchor, totalPages, rows, per, curPage) {
  const open = $('#jumpPanel');
  if (open && open.dataset.tid === String(tid)) { closeJumpPanel(); return; }
  closeJumpPanel();
  per = per || 20;
  const totalLou = Math.max(1, Math.min(Number(rows) || totalPages * per, totalPages * per));
  /* 手机是竖屏、手指粗：PC 上那个 470px 宽的浮动小面板在手机上会超出屏幕右侧
     （超出屏幕的楼层按钮点不到），所以手机改成底部抽屉：整屏宽、从底部升起、
     内容可滚动、按钮 ≥44px。桌面预览仍保留原来的浮层定位。 */
  const mobile = document.body.classList.contains('m-thread') ||
    (window.matchMedia && window.matchMedia('(max-width: 560px)').matches);
  if (mobile) {
    const mask = document.createElement('div');
    mask.className = 'jp-mask';
    mask.id = 'jumpMask';
    mask.addEventListener('click', closeJumpPanel);
    document.body.appendChild(mask);
  }
  const panel = document.createElement('div');
  panel.className = 'jump-panel' + (mobile ? ' jp-sheet' : '');
  panel.id = 'jumpPanel';
  panel.dataset.tid = String(tid);
  panel.innerHTML = `
    <div class="jp-head">
      <span>跳转</span>
      <span class="jp-x" title="关闭">${mobile ? '收起' : '×'}</span>
    </div>
    <div class="jp-label jp-info">第 <b>${curPage}</b> / ${totalPages} 页 · 共 ${totalLou} 楼</div>
    <div class="jp-label">页码</div>
    <div class="jp-pages" id="jpPages"></div>
    <div class="jp-label">楼层（点数字直接跳）</div>
    <div class="jp-floors" id="jpFloors"></div>
    <div class="jp-go">
      <input id="jpGoInput" type="number" inputmode="numeric" min="0" placeholder="输入楼层号直达，如 58">
      <button id="jpGoBtn">前往</button>
    </div>
    <div class="jp-foot"><span class="c-btn" id="jpMore"></span></div>`;
  document.body.appendChild(panel);
  if (!mobile) {
    const rect = anchor.getBoundingClientRect();
    const w = 470;
    panel.style.width = w + 'px';
    panel.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, Math.round(rect.left - 120))) + 'px';
    panel.style.top = Math.max(8, Math.min(window.innerHeight - 400, Math.round(rect.bottom + 6))) + 'px';
  }
  panel.querySelector('.jp-x').addEventListener('click', closeJumpPanel);

  /* 输入楼层直达：楼层很多时不用在网格里翻 */
  const goBtn = panel.querySelector('#jpGoBtn');
  const goInput = panel.querySelector('#jpGoInput');
  const goFloor = () => {
    const n = parseInt(String(goInput.value || '').replace(/[^\d]/g, ''), 10);
    if (!(n >= 1 && n < totalLou)) { if (window.toast) toast('楼层范围：1 - ' + (totalLou - 1)); return; }
    closeJumpPanel();
    const p = Math.floor(n / per) + 1;
    if (readState && readState.tid === tid && p >= readState.minPage && p <= readState.page) jumpToLou(n);
    else openThreadPage(tid, p, n);
  };
  goBtn.addEventListener('click', goFloor);
  goInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); goFloor(); } });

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
  /* v1.1.23 对齐 LumaGA/官方 App：新进入帖子一律现拉网络——
     重进帖子不再命中 10 分钟缓存（别人编辑/自己编辑后重进都能立刻看到新内容）。
     保留缓存的两类场景：① 会话内滑动翻页（smoothTurn，预取本来就是刚拉的新数据）；
     ② 显式 noCache:false 的调用（如「回到顶部」）。刷新类入口本来就显式传 noCache:true。 */
  if (opts.noCache === undefined && !opts.smoothTurn) opts = Object.assign({}, opts, { noCache: true });
  /* 手机版：进帖子前先把视图切到 m-thread。以前只有 openThread 那条路径会切，
     从通知/引用/刷新直接调 openThreadPage 时会按 PC 布局渲染出整条工具栏。 */
  try {
    if (window.__ngaSetView && !document.body.classList.contains('m-thread')) window.__ngaSetView('thread');
  } catch (e) {}
  /* 只看楼主：调用方没指定时沿用当前状态（翻页/刷新不丢过滤） */
  const keepOpUid = (readState && readState.onlyOp) ? Number(readState.opUid) || 0 : 0;
  const onlyOp = (opts.onlyOp !== undefined) ? !!opts.onlyOp : !!keepOpUid;
  const opUid = onlyOp ? (Number(opts.opUid) || keepOpUid || 0) : 0;
  /* 换帖时清空回复预览索引，避免上一帖的 pid 串到新帖 */
  if (String(activeTid == null ? '' : activeTid) !== String(tid)) QUOTE_PID_INDEX.clear();
  activeTid = tid;
  if (leftBackOnProfileClose) leftBackOnProfileClose.opened = true;
  document.querySelectorAll('.thread-item').forEach(el => {
    el.classList.toggle('active', parseInt(el.dataset.tid, 10) === tid);
  });
  const pane = $('#contentPane');
  /* v1.21：滑动翻页时不要把旧内容瞬间清空（会闪白、像失败），
     先淡化+轻微位移，等新页数据到手再整体替换 */
  const smoothTurn = !!(opts && opts.smoothTurn);
  /* v1.0.7：缓存命中（fast）时不加 turn-loading 半透明遮罩——多级动画叠加正是掉帧感来源；
     直接保留旧页一帧，新页数据同步到手后一次替换。未命中才淡出提示。 */
  if (smoothTurn && opts.fast && pane.firstChild) {
    pane.classList.remove('turn-loading');
  } else if (smoothTurn && pane.firstChild) {
    pane.style.setProperty('--turn-dx', (Number(opts.dir) > 0 ? -24 : 24) + 'px');
    pane.classList.add('turn-loading');
  } else {
    pane.classList.remove('turn-loading');
    pane.innerHTML = '<div class="placeholder">正在加载帖子内容…</div>';
  }
  readState = null;
  let model;
  try {
    model = await loadThreadData(tid, page, opUid ? Object.assign({}, opts, { authorid: opUid }) : opts);
  } catch (err) {
    pane.classList.remove('turn-loading');
    if (seq !== openSeq) return;
    if (err.code === 'PARSE' || err.code === 'LOGIN') {
      showFallbackWebview(tid, page, err.code === 'LOGIN' ? '登录状态可能已过期' : 'NGA 返回数据不完整');
    } else {
      const raw = String(err.message || '');
      const friendly = /2048|找不到主题/.test(raw)
        ? '该主题不存在、已被删除，或当前账号没有访问权限（多见于过期活动帖、权限版块）'
        : (/403/.test(raw) ? 'NGA 拒绝访问（403），可能查询过于频繁，稍后重试' : raw);
      // 403/503 等：给出浏览器降级入口，避免用户卡在错误页
      pane.innerHTML = `<div class="error-box">加载失败：${esc(friendly)}<br><br>可在账号菜单里重新登录后重试，或直接在浏览器打开：<br><a href="#" id="errOpenBrowser" style="color:var(--nga-blue);text-decoration:underline;display:inline-block;margin-top:8px">🌐 在浏览器中打开该帖</a></div>`;
      const eb = $('#errOpenBrowser');
      if (eb) eb.addEventListener('click', (ev) => { ev.preventDefault(); window.nga.openExternal(`${API}/read.php?tid=${tid}`); });
    }
    return;
  }
  if (seq !== openSeq) return;
  /* 「只看楼主」保险丝：万一服务端没按 authorid 过滤，本地再筛一遍，保证只显示楼主 */
  if (onlyOp && opUid) {
    const kept = model.posts.filter(x => String(x.authorid) === String(opUid));
    if (kept.length !== model.posts.length) model.posts = kept;
  }
  const posts = model.posts;
  const meta = model.meta;
  const users = model.users;
  const per = model.per;
  const rows = model.rows;
  const totalPages = model.totalPages;
  const curPage = model.page || page || 1;
  if (!posts.length) { pane.classList.remove('turn-loading'); showFallbackWebview(tid, page, '接口未返回楼层'); return; }
  const opPost = posts.find(p => p.lou === 0) || posts[0];
  readState = { tid, page: curPage, minPage: curPage, viewPage: curPage, totalPages, loading: false, loadingPrev: false, userScrolled: false, per, rows, html: model.html, pid0: opPost && opPost.pid ? opPost.pid : 0, posts: posts.slice(), users, meta, onlyOp, opUid };
  pageIndAt = 0;
  LOGX('info', 'thread', '打开帖子成功', {
    tid, page: curPage, posts: posts.length, totalPages,
    source: model.mixed ? 'json+html合并' : (model.html ? '网页解析' : '接口'),
    ms: Math.round(performance.now() - tOpen)
  });
  const topicTitle = meta.subject || (posts[0] && posts[0].subject) || '(无标题)';
  /* 从通知/引用直接进来时，顶部导航栏标题同步成这一帖的标题 */
  try {
    const bt = document.getElementById('mBarTitle');
    if (bt && document.body.classList.contains('m-thread')) bt.textContent = topicTitle;
  } catch (e) {}
  recordHistory(tid, topicTitle, activeFid);
  $('#fxContent').textContent = topicTitle === '(无标题)' ? '' : topicTitle;

  pane.classList.remove('turn-loading');
  pane.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'content-head';
  /* 手机版帖子头：标题只保留导航栏那一处（避免同屏重复两次），
     作者/回复/页码压成一行，操作做成一行大按钮（≥44px 可点区域）。
     PC 端才用的「在浏览器中打开」不再放进手机界面。 */
  /* 手机版：帖子头只留「回复数 + 一排小按钮」。
     作者名下面主楼里就有、页码挪到底部悬浮球，这两处重复信息一并去掉。 */
  const mHead = document.body.classList.contains('m-thread');
  /* v1.0.6：回复数不再显示在标题栏，改到主楼「楼主」下方（见 postNode .p-rep-count） */
  head.innerHTML = `
    ${mHead
      ? `<div class="th-title" id="thTitle">${fmtSubject(topicTitle)}</div>`
      : `<div class="c-title">${fmtSubject(topicTitle)}</div>`}
    ${mHead ? '' : `<div class="c-meta">
      <span class="c-author">楼主 ${esc(aliasName(meta.authorid, prettyName(meta.author || '')))}</span>
      <span class="c-replies">回复 <b>${meta.replies || 0}</b></span>
      <span class="c-page-ind" id="pageInd">第 ${curPage} / ${totalPages} 页</span>
    </div>`}
    ${mHead ? '' : `<div class="c-tools">
      <button class="c-tool" id="jumpBtn" title="选页码 / 楼层直达">⇅ 跳转</button>
      <button class="c-tool c-tool-ico" id="fwdLinkBtn" title="复制该帖链接">🔗 链接</button>
      <button class="c-tool c-tool-ico" id="fwdImgBtn" title="生成主楼 + 最多赞回复的长图">🖼 转发图</button>
      <button class="c-tool c-tool-main" id="replyBtn" title="回复该帖">✎ 回复</button>
    </div>`}`;
  /* 手机版：标题完整显示（长标题折行，最多 4 行，点一下展开全文），
     不再只塞进导航栏单行省略 —— 以前长标题在顶部会被截成「…」，根本看不全。 */
  const _thTitle = head.querySelector('#thTitle');
  if (_thTitle) {
    _thTitle.classList.add('clamp');
    requestAnimationFrame(() => {
      if (_thTitle.scrollHeight > _thTitle.clientHeight + 2) _thTitle.classList.add('is-clamped');
    });
    _thTitle.addEventListener('click', () => {
      const on = _thTitle.classList.toggle('open');
      _thTitle.classList.toggle('clamp', !on);
    });
  }
  /* 手机版：帖子头那排功能（只看楼主/跳转/链接/转发图/回复）全部搬进右下角悬浮球，
     头部只留标题 + 回复数，省出一整行高度；PC 端保持原样。 */
  if (!document.body.classList.contains('m-thread')) pane.appendChild(head);
  const _replyBtn = head.querySelector('#replyBtn');
  if (_replyBtn) _replyBtn.addEventListener('click', () =>
    openComposer('reply', { tid, fid: (meta.fid != null ? Number(meta.fid) : null) || activeFid, subject: topicTitle, pid0: readState.pid0 }));
  const _linkBtn = head.querySelector('#fwdLinkBtn');
  if (_linkBtn) _linkBtn.addEventListener('click', () => copyThreadLink(tid));
  const _imgBtn = head.querySelector('#fwdImgBtn');
  if (_imgBtn) _imgBtn.addEventListener('click', () => forwardQuick(tid));
  const _jumpBtn = head.querySelector('#jumpBtn');
  if (_jumpBtn) _jumpBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    openJumpPanel(tid, ev.currentTarget, totalPages, rows, per, (readState && readState.viewPage) || curPage);
  });

  // 接口被服务端截断时已在上层与网页版逐楼合并，用户无感；
  // 不再插「接口数据不完整」提示条（网页视图入口在顶部「在浏览器中打开」）
  const scroll = document.createElement('div');
  scroll.className = 'content-scroll';
  // 手机版：帖子头作为滚动内容的第一块，往上滑就跟着走掉
  if (document.body.classList.contains('m-thread')) scroll.appendChild(head);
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
      if (hb) { frag.appendChild(hb); frag.appendChild(hotSepNode()); hotDone = true; }
    }
  });
  scroll.appendChild(frag);
  /* 读到最后一页时补 END 标识（含首屏就是最后一页的短帖） */
  if (curPage >= (totalPages || 1)) ensureThreadEnd();
  const sentinel = document.createElement('div');
  sentinel.className = 'infinite-sentinel';
  sentinel.id = 'infiniteSentinel';
  scroll.appendChild(sentinel);
  pane.appendChild(scroll);
  /* 已经缓存好的图不会再触发 load：插入 DOM 后统一按原始宽度量一遍 */
  if (window.__ngaReflowImgs) window.__ngaReflowImgs(scroll);
  /* 翻页时按方向滑入一点，避免整页瞬间替换的突兀感 */
  if (opts && opts.dir) {
    scroll.classList.add(opts.dir > 0 ? 'page-in-next' : 'page-in-prev');
    setTimeout(() => scroll.classList.remove('page-in-next', 'page-in-prev'), 300);
  }
  updateSentinel(sentinel);
  syncTopHint();
  updatePageInd();
  topHint.addEventListener('click', () => {
    if (!settings.autoPage) { turnPage(-1); return; }
    if (readState && readState.minPage > 1) loadPrevPage(scroll, seq);
  });
  sentinel.addEventListener('click', () => {
    if (!settings.autoPage) { turnPage(1); return; }
    if (readState && readState.page < readState.totalPages) loadNextPage(scroll, seq);
  });

  /* 左右滑动翻页（v1.21 重写）：
   * 旧版只看「松手时位移 > 70px 且 700ms 内」，短促轻扫几乎必然失败，而且全程没有手感反馈。
   * 现在：先判方向 → 横向跟手位移 → 松手按「距离 or 速度」二选一判定 → 飞出动画后翻页；
   * 判定不通过就弹回原位。翻页加载中再滑，会记一次 pending，加载完自动接上。 */
  let swActive = false, swX = 0, swY = 0, swT = 0, swDx = 0, swDy = 0, swAxis = '', swScroll0 = 0;
  const swReset = () => {
    if (!scroll.style.transform) return;
    scroll.style.transition = 'transform .18s cubic-bezier(.22,1,.36,1)';
    scroll.style.transform = '';
    setTimeout(() => { if (!swActive) scroll.style.transition = ''; }, 220);
  };
  scroll.addEventListener('touchstart', (ev) => {
    const t = ev.touches && ev.touches[0];
    if (!t) return;
    swActive = true; swAxis = ''; swDx = 0; swDy = 0;
    swScroll0 = scroll.scrollTop;      // 手势起点：横向翻页时用它把竖向偏移抹掉
    swX = t.clientX; swY = t.clientY; swT = performance.now();
  }, { passive: true });
  scroll.addEventListener('touchmove', (ev) => {
    if (!swActive) return;
    const t = ev.touches && ev.touches[0];
    if (!t) return;
    swDx = t.clientX - swX; swDy = t.clientY - swY;
    if (!swAxis) {
      if (Math.abs(swDx) > 9 && Math.abs(swDx) > Math.abs(swDy) * 1.15) swAxis = 'x';
      else if (Math.abs(swDy) > 9) swAxis = 'y';
    }
    if (swAxis === 'x') {
      /* v1.26：判定为横向后彻底接管这一下手势。
         否则浏览器仍按 touch-action:pan-y 处理，手指稍微斜一点就会顺手把内容竖向滚几像素
         （翻页时看着就是「页面轻微上下移动」）。这里 preventDefault 锁住原生滚动，
         再把判定前已经发生的竖向偏移还原。 */
      if (ev.cancelable) ev.preventDefault();
      if (scroll.scrollTop !== swScroll0) scroll.scrollTop = swScroll0;
      /* 跟手阻尼：最多偏移 ±66px，让人明确感到「正在翻页」 */
      const off = Math.max(-66, Math.min(66, swDx * 0.32));
      scroll.style.transition = 'none';
      scroll.style.transform = 'translate3d(' + off + 'px,0,0)';
    }
  }, { passive: false });
  scroll.addEventListener('touchend', (ev) => {
    if (!swActive) return;
    swActive = false;
    const dt = Math.max(1, performance.now() - swT);
    const dx = swDx, dy = swDy;
    const v = Math.abs(dx) / dt;                 // px/ms
    const isX = swAxis === 'x';
    const near = Math.abs(dx) >= 46;             // 距离阈值：46px（原来 70px 太苛刻）
    const fast = v >= 0.32;                      // 或够快：轻扫也算
    const straight = Math.abs(dx) > Math.abs(dy) * 1.15;
    const tg = ev.target;
    const inWidget = tg && tg.closest && tg.closest('textarea, input, table, .lightbox, .lb-wrap, .img-view, .post-img-view');
    /* 左缘右滑留给「返回上一级」 */
    const edgeBack = dx > 0 && swX < 30;
    if (!isX || (!near && !fast) || !straight || inWidget || edgeBack) { swReset(); return; }
    const dir = dx < 0 ? 1 : -1;
    /* 已经在首页/末页：不做出「飞出去又弹回」的假动作，直接回弹并提示 */
    if (readState) {
      const cur = readState.viewPage || readState.page || 1;
      if ((dir > 0 && cur >= readState.totalPages) || (dir < 0 && cur <= 1)) {
        swReset();
        if (dir > 0) toast('已经是最后一页（第 ' + readState.totalPages + ' 页）');
        else toast('已经是第 1 页');
        return;
      }
    }
    /* v1.0.7：只做 transform（纯 GPU 合成），不再叠加整页 opacity 动画——
       20 楼大图层做 opacity 渐变是掉帧主因。位移收小、时间缩短，松手即换页。 */
    scroll.style.transition = 'transform .14s cubic-bezier(.32,.72,.3,1)';
    scroll.style.transform = 'translate3d(' + (dir * 42) + 'px,0,0)';
    setTimeout(() => {
      scroll.style.transition = '';
      scroll.style.transform = '';
      scroll.style.opacity = '';
      turnPage(dir);
    }, 90);
  }, { passive: true });
  scroll.addEventListener('touchcancel', () => { swActive = false; swReset(); }, { passive: true });

  // 滚动节流：一帧只处理一次，滚动时同步「当前可视页」与上下加载。
  // v1.1.2：上翻触发改为「方向 + 真贴顶 + 冷却」。旧版只看 scrollTop < 180，
  // 向下滚经过 0~180px 区间同样命中，翻页后轻滚一下就误补上一页；
  // 叠加 scroll anchoring + 手动补偿两份位移把视口甩到文档底部，再连带拼下一页，
  // 用户看到的就是「左滑到第 2 页后轻滚一下突然跳到第 3 页」。
  let scrollTick = false;
  scroll.addEventListener('wheel', (ev) => {
    // 直接打开第 N 页时停在顶部，只有用户真的向上滑才去取上一页，避免一进来就偷偷多请求。
    // 已经在顶部时滚轮不会再产生 scroll 事件，所以这里要直接触发。
    if (!readState) return;
    if (ev.deltaY < 0) {
      readState.userScrolled = true;
      if (scroll.scrollTop <= 0) loadPrevPage(scroll, seq);
    }
  }, { passive: true });
  let touchY = 0;
  scroll.addEventListener('touchstart', (ev) => {
    if (readState) readState.userScrolled = true;
    touchY = ev.touches && ev.touches[0] ? ev.touches[0].clientY : 0;
  }, { passive: true });
  scroll.addEventListener('touchmove', (ev) => {
    const y = ev.touches && ev.touches[0] ? ev.touches[0].clientY : 0;
    if (readState && y > touchY + 8 && scroll.scrollTop <= 0) loadPrevPage(scroll, seq);
    touchY = y;
  }, { passive: true });
  scroll.addEventListener('scroll', () => {
    if (readState && scroll.scrollTop > 60) readState.userScrolled = true;
    if (scrollTick) return;
    scrollTick = true;
    requestAnimationFrame(() => {
      scrollTick = false;
      const top = scroll.scrollTop;
      const goingUp = top < tpLast.top - 2;      // 方向：本次确实在往上滚
      tpLast.top = top;
      /* 上翻：正在往上滚 + 已经贴顶 + 有冷却。向下滚经过顶部区间不再误触发。 */
      if (goingUp && top <= 24 && performance.now() - tpLast.prevAt > 600) {
        tpLast.prevAt = performance.now();
        loadPrevPage(scroll, seq);
      }
      /* v1.1.1：预载提前量 320 → 160。必须真的滚到接近底部才预载。 */
      if (top + scroll.clientHeight >= scroll.scrollHeight - 160) loadNextPage(scroll, seq);
      updatePageInd();
    });
  }, { passive: true });
  const io = new IntersectionObserver((entries) => {
    if (entries.some(x => x.isIntersecting)) loadNextPage(scroll, seq);
  }, { root: scroll, rootMargin: '120px 0px' });   /* v1.1.2：500px 预判区太宽，短页天生命中 */
  io.observe(sentinel);
  /* v1.1.2：删掉 ioTop（rootMargin 300px 的顶部预载哨兵）——页面在顶部时它天然可见，
     是常驻误触发源；顶部提示条点击（#infiniteTop）与手势上翻已覆盖这条路径。 */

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
  /* v1.0.7 相邻页预取：当前页渲染完后空闲时把 ±1 页握进缓存，左右滑翻页秒开。
     延后到 200ms 且只在仍是本贴时执行，避免影响首屏渲染/快速连续翻页。 */
  /* v1.1.1：记下换页完成时刻，滚动预载（loadNextPage/loadPrevPage）在 700ms 内不启动，
     防止刚换页时短页被 scroll 事件立即级联拼接（「稍微一滚就跳第三页」的根因之一）。 */
  window.__ngaPageTurnAt = performance.now();
  /* v1.1.2：换页/直达后同步重置上翻方向判定（覆盖跳页入口，turnPage 只覆盖滑动翻页） */
  tpLast.top = 0;
  tpLast.prevAt = performance.now();
  setTimeout(() => {
    if (readState && String(readState.tid) === String(tid)) {
      prefetchAdjacentPages(tid, curPage, opUid);
    }
  }, 200);
  /* 翻页加载期间用户又滑了一下：新页就位后把这一下接上，别丢手势 */
  if (pendingTurnDir) {
    const d = pendingTurnDir;
    pendingTurnDir = 0;
    setTimeout(() => {
      if (readState && String(readState.tid) === String(tid)) turnPage(d);
    }, 320);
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
  /* 同帖且目标楼层还在 DOM 里：直接滚回去，不整帖重载。
     否则「跳到该楼层」是原地闪一下（没换页），返回时却把整帖重新拉一遍、
     滚动位置全丢，等于比不跳还难受。 */
  if (String(back.tid) === String(activeTid) && back.lou != null &&
      document.querySelector(`.post[data-lou="${back.lou}"]`)) {
    jumpToLou(back.lou);
    return;
  }
  await openThread(back.tid, {});
  if (back.lou != null) setTimeout(() => jumpToLou(back.lou), 120);
});
$('#refBackCloseBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  refBack = null;
  $('#refBackBtn').classList.add('hidden');
});
/* 离开帖子（回板块 / 主页）时，这个悬浮返回按钮必须一起消失，不能还漂在列表上 */
window.__ngaClearRefBack = function () {
  refBack = null;
  const b = $('#refBackBtn');
  if (b) b.classList.add('hidden');
};
/* 跳到楼层：目标是「楼层顶部贴住可视区上沿」，不是居中（用户 2026-12-05 要求） */
function scrollPostToTop(el) {
  if (!el) return;
  const sc = el.closest('.content-scroll') || document.querySelector('.content-scroll');
  if (!sc) { el.scrollIntoView({ block: 'start' }); return; }
  const top = el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - 6;
  try { sc.scrollTo({ top: Math.max(0, top), behavior: 'smooth' }); }
  catch (e) { sc.scrollTop = Math.max(0, top); }
}
function flashPost(el) {
  if (!el) return;
  scrollPostToTop(el);
  /* v1.24：只闪左侧一道竖条做定位提示，不再改背景色。
     之前用 background 动画，帖子列表带 content-visibility:auto，滑出屏幕时动画被暂停，
     回来就停在中间那帧，整楼看着一直发灰。 */
  el.classList.remove('floor-flash');
  void el.offsetWidth;
  el.classList.add('floor-flash');
  clearTimeout(el._flashTimer);
  el._flashTimer = setTimeout(() => el.classList.remove('floor-flash'), 1700);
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
/* 点击引用块：优先直接跳到被引用的那一楼（滚动 + 高亮），
   只有该楼层不在当前页里时才退回弹层看引用内容 */
function jumpToQuotedFloor(qEl) {
  const who = qEl && qEl.querySelector('.q-who[data-qpid]');
  const pid = who && who.dataset.qpid;
  if (pid && /^\d+$/.test(String(pid)) && document.querySelector(`.post[data-pid="${pid}"]`)) {
    jumpToPid(pid);
    return true;
  }
  return false;
}
document.addEventListener('click', (e) => {
  /* 引用块：点「更多」跳楼层，点正文看全文 */
  const moreBtn = e.target.closest && e.target.closest('.q-more');
  if (moreBtn) {
    /* 「更多 ›」= 直接触发引用头（gyp0803 / 回复 XXX）那一次点击，
       这样 pid 型和 tid 型（带 [tid]/[uid] 的引用头）都走同一套跳转逻辑 */
    const host = moreBtn.parentElement;
    const head = host && host.querySelector('.q-who');
    if (head) { head.click(); return; }
    const qEl = host && host.querySelector('.nga-quote');
    if (qEl && jumpToQuotedFloor(qEl)) return;
    toast('该楼层不在当前页，可翻到对应页查看');
    return;
  }
  /* 点引用块正文：不做任何事（用户要求「点击没反应」），
     跳楼层只由末尾的「更多 ›」触发 */
  const qbody = e.target.closest && e.target.closest('.chat-quote .nga-quote');
  if (qbody && !e.target.closest('.q-who')) {
    if (e.target.closest('.q-more')) return;   /* 「更多」交给上面的分支 */
    return;
  }
  const q = e.target.closest && e.target.closest('.q-who[data-qpid]');
  const qr = e.target.closest && e.target.closest('.q-ref[data-rtid]');
  /* 「跳到该楼层」类点击：先把来源楼主楼层记进 refBack 并亮出右下角悬浮返回球。
     这两行原来只在 q-ref 分支里执行，pid 原地跳转那条路会提前 return 把它绕过去，
     导致悬浮球不出现 —— 提到公共入口，两条路径保持一致。 */
  if (q || qr) {
    const srcPost = e.target.closest('.post');
    refBack = { tid: activeTid, lou: srcPost ? parseInt(srcPost.dataset.lou, 10) : 0 };
    const rb = $('#refBackBtn');
    if (rb) rb.classList.remove('hidden');
  }
  /* 回复头现在都带 data-qpid：被回复楼层就在已加载的 DOM 里 → 直接闪一下定位；
     不在 DOM 里但带 tid 的，交给下面的翻页跳转，不再弹「不在已加载页面」 */
  if (q && /^\d+$/.test(String(q.dataset.qpid)) && document.querySelector(`.post[data-pid="${q.dataset.qpid}"]`)) {
    jumpToPid(q.dataset.qpid); return;
  }
  if (q && !q.dataset.rtid) { jumpToPid(q.dataset.qpid); return; }
  if (qr) {
    const rtid = parseInt(qr.dataset.rtid, 10);
    if (!rtid) return;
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
  if (!settings.autoPage) {
    sentinel.className = 'infinite-sentinel is-more';
    sentinel.innerHTML = '<span class="is-arrow">←</span><span>向左滑 · 看第 ' + (readState.page + 1) + ' 页（点这里也行）</span>';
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
    el.innerHTML = settings.autoPage
      ? '<span class="ph-arrow">↑</span><span>继续上滑 · 加载第 ' + (readState.minPage - 1) + ' 页</span>'
      : '<span class="ph-arrow">←</span><span>向右滑 · 回到第 ' + (readState.minPage - 1) + ' 页（点这里也行）</span>';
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
let pageIndAt = 0;
function updatePageInd() {
  if (!readState) return;
  /* v1.21：滚动时每帧都遍历楼层量 rect 会掉帧，改成最多 100ms 量一次 */
  const now = performance.now();
  if (now - pageIndAt < 100) return;
  pageIndAt = now;
  const v = visiblePage();
  const ind = $('#pageInd');
  if (ind) {
    const txt = '第 ' + v + ' / ' + readState.totalPages + ' 页';
    if (ind.textContent !== txt) ind.textContent = txt;
  }
  /* 手机版：页码显示在底部悬浮球上（不再在帖子头重复一遍） */
  if (typeof window.__ngaFabPage === 'function') {
    try { window.__ngaFabPage(v, readState.totalPages); } catch (e) {}
  }
  syncTopHint();
}
/* 手动翻页：整页切换（左滑下一页 / 右滑上一页）。
 * v1.21：加载期间继续滑不再「丢手势」，记一次 pending，新页渲染完自动接着翻；
 * 同时用 smoothTurn 让旧内容在加载时保持可见（淡出/位移），不再瞬间变白。 */
let pendingTurnDir = 0;
let turnLockAt = 0;
/* v1.1.2：上翻方向判定状态（scroll 监听里用，turnPage 翻页时重置）。
 * 用模块级对象而不是闭包局部变量，因为 turnPage 在另一个作用域。 */
let tpLast = { top: 0, prevAt: 0 };
function turnPage(dir) {
  if (!readState) { pendingTurnDir = dir; return false; }
  const cur = readState.viewPage || readState.page || 1;
  const target = cur + dir;
  if (target < 1) { toast('已经是第 1 页'); return false; }
  if (target > readState.totalPages) { toast('已经是最后一页（第 ' + readState.totalPages + ' 页）'); return false; }
  /* 同一次翻页的动画尾部别重复触发（v1.0.7：110ms → 90ms，跟手更利落） */
  if (performance.now() - turnLockAt < 180) { pendingTurnDir = dir; return false; }
  turnLockAt = performance.now();
  /* v1.1.2：新页从顶部开始——方向基准归零，且翻页后 600ms 内不允许再触发上翻 */
  tpLast.top = 0;
  tpLast.prevAt = performance.now();
  const tid = readState.tid;
  /* v1.0.7：相邻页已预取进缓存，这里不再强制 noCache —— 命中即秒切，
     没命中才慢慢淡出。fast 标记让 openThreadPage 跳过 turn-loading 多级动画。 */
  const key = threadCacheKey(tid, target, readState.onlyOp ? readState.opUid : 0);
  const cached = _threadCache.get(key);
  const fast = !!(cached && (Date.now() - cached.t) < THREAD_CACHE_TTL);
  openThreadPage(tid, target, null, { dir, smoothTurn: true, fast });
  return true;
}
let _lastAppendAt = 0;   /* v1.1.2：下翻冷却打点 */
async function loadNextPage(scroll, seq) {
  if (!settings.autoPage) return;   /* 手动翻页模式下不再滚动加载 */
  /* v1.1.2：冷却——同一屏内不连补两页，短页快速下滑也只按用户滚动节奏一页一页补 */
  if (performance.now() - _lastAppendAt < 250) return;
  /* v1.1.1：刚换页（左滑/右滑/跳页）后 700ms 内不自动预载 —— 换页完成后内容替换
     会触发一次 scroll，短页（楼层少/图未加载）此时会立刻满足预载条件并级联拼接，
     用户看到的就是「翻到第二页，稍微一动就跳到第三页」。 */
  if (performance.now() - (window.__ngaPageTurnAt || 0) < 700) return;
  if (!readState || readState.loading || readState.page >= readState.totalPages) return;
  if (seq !== undefined && seq !== openSeq) return;
  readState.loading = true;
  const nextPage = readState.page + 1;
  const sentinel = $('#infiniteSentinel');
  updateSentinel(sentinel);
  try {
    const model = await loadThreadData(readState.tid, nextPage, { noCache: true, authorid: readState.onlyOp ? readState.opUid : 0 });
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
    if (window.__ngaReflowImgs) window.__ngaReflowImgs(scroll);
    readState.page = model.page || nextPage;
    readState.posts = (readState.posts || []).concat(model.posts);
    Object.assign(readState.users || (readState.users = {}), model.users || {});
    readState.per = model.per || readState.per;
    readState.rows = model.rows || readState.rows;
    readState.totalPages = Math.max(readState.totalPages, model.totalPages || 1);
    readState.loading = false;
    updateSentinel(sentinel);
    _lastAppendAt = performance.now();   /* v1.1.2：追加完成打点 */
    pageIndAt = 0;                       /* v1.1.2：绕过 100ms 节流立即刷页码，避免「2/5」与第 3 页内容短暂并存 */
    updatePageInd();
    /* 最后一页加载完：亮出 END 标识 */
    if (readState.page >= readState.totalPages) ensureThreadEnd();
    /* v1.1.1：删掉这里的级联递归。以前拼完一页立即检查并继续拼下一页，
       短页会一口气连拼 3、4、5 页，内容瞬间跳变 —— 用户感知就是「突然跳到第三页」。
       现在拼完就停，继续滚动了由 scroll 事件再触发下一页。 */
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
  if (!settings.autoPage) return;   /* 手动翻页模式下不再滚动加载 */
  /* v1.1.1：换页后同样的 grace 期，防止内容替换触发的 scroll 立刻往上拼旧页 */
  if (performance.now() - (window.__ngaPageTurnAt || 0) < 700) return;
  if (!readState || readState.loadingPrev || readState.minPage <= 1) return;
  if (!readState.userScrolled) return;   // 刚打开还在顶部：等用户自己往上滑
  if (seq !== undefined && seq !== openSeq) return;
  if (readState.loading) return;                 // 与向下加载互斥，避免两份数据交叉插入
  readState.loadingPrev = true;
  const prevPage = readState.minPage - 1;
  syncTopHint();
  try {
    const model = await loadThreadData(readState.tid, prevPage, { noCache: true, authorid: readState.onlyOp ? readState.opUid : 0 });
    if (seq !== openSeq) return;
    /* v1.1.4：插入锚点必须是「当前最上面那一页的首楼」，而且要插到它上面那条分隔条之前。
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
    pageIndAt = 0;   /* v1.1.2：绕过节流立即刷页码 */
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
/* renderProfTags / openProfile / closeProfile / maskIp / setProfLoc / loadProfileInfo 及资料浮窗事件绑定 —— 已搬入 profile.js（v1.0.83 A第9轮） */
/* profCurrentUid —— 已搬入 store.js */
/* 图片查看器域（originalImageSrc / lb 系列 / 图片右键菜单 / 帖子图片缩放） —— 已搬入 images.js（v1.0.83 A第3轮） */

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
/* getSearchKw / loadSearchHistory / saveSearchHistory / pushSearchHistory / renderSearchHistory / fillBoardSelect / openSearchPanel / closeSearchPanel / toggleSearchPanel / parseNgaTarget / doSearch / renderSearchLeft —— 已搬入 search.js（v1.0.83 A第7轮） */

/* openComposer / closeComposer / submitComposer / scrollToMyLatestReply / openPostModal / postNavWatch / onPostWebReady / closePostModal / fetchGbkJson / deepFind / COMPOSER_UP / fmtByteSize / composerAttsRender / composerResetUploads / fileToB64 / ngaPrepUpload / ngaUploadOne / composerInsertAtCursor / composerUploadFiles 及编辑器域事件绑定 —— 已搬入 composer.js（v1.0.83 A第8轮；composerCtx 此前已搬入 store.js） */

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
/* saveCustomSubs / restoreCustomSubs —— 已搬入 board-subs.js（v1.0.83 A第6轮） */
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

/* readIconFile —— 已搬入 skin.js（v1.0.83 A第5轮） */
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
/* getHistory / recordHistory / openHistoryModal 及历史弹窗事件绑定 —— 已搬入 profile.js（v1.0.83 A第9轮） */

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
  const range = $('#fontSizeRange');
  if (range) range.value = settings.fs;
  const fsv = $('#fsVal');
  if (fsv) fsv.textContent = settings.fs + 'px';
  if (window.__paintIconSize) window.__paintIconSize();
  const fso = $('#fsOut');
  if (fso) fso.textContent = settings.fs + 'px';
  const apiIn = $('#apiDomainInput');
  if (apiIn) apiIn.value = settings.api || API_DEFAULT;
  const apiVal = $('#apiDomainVal');
  if (apiVal) { try { apiVal.textContent = new URL(settings.api || API_DEFAULT).hostname; } catch (e) { apiVal.textContent = 'bbs.nga.cn'; } }
  const pvt = $('#previewToggle');
  if (pvt) pvt.checked = !!settings.preview;   /* 手机版已裁掉该选项 */
  const apt = $('#autoPageToggle');
  if (apt) {
    apt.checked = settings.autoPage !== false;
    const tip = $('#pageModeTip');
    if (tip) {
      tip.textContent = apt.checked
        ? '已开启：帖子滑到底会自动加载下一页。也可以在正文区左右滑动翻页。'
        : '已改为手动翻页：正文区左滑看下一页、右滑看上一页；页面顶部/底部的翻页提示也可以点。';
    }
  }
  const av = $('#aboutVersion');
  if (av) av.textContent = 'v' + APP_VERSION;
  syncLogControls();
  renderFavList();
  /* 打开设置前先按当前皮肤校正结构：NGA 黄 一定是原版分组列表，
     微信皮肤才是目录 + 二级页。这里同步执行，避免打开瞬间闪一下。 */
  try { if (window.__ngaSyncSettingsLayout) window.__ngaSyncSettingsLayout(); } catch (e) {}
  $('#settingsModal').classList.remove('hidden');
  const sb = document.querySelector('#settingsModal .settings-body');
  if (sb) sb.scrollTop = 0;
  /* v1.0.6：设置页背景色与状态栏同步 */
  try { if (window.__ngaSyncStatusBar) setTimeout(window.__ngaSyncStatusBar, 30); } catch (e) {}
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
function closeSettings() {
  $('#settingsModal').classList.add('hidden');
  /* 关掉设置页后状态栏恢复跟随当前页标题栏 */
  try { if (window.__ngaSyncStatusBar) setTimeout(window.__ngaSyncStatusBar, 30); } catch (e) {}
}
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
      wechat: '微信聊天（默认）', yellow: 'NGA 黄', yellowfull: 'NGA 黄·全局',
      wps: 'WPS 表格', blue: '深蓝'
    };
    toast('已切换皮肤：' + (names[r.value] || r.value) +
      (fishAutoOff ? '（WPS 专用细化项已自动取消，当前视图已刷新）' : ''));
  });
});
/* 板块图标大小分段选择 */
(function bindIconSize() {
  const seg = $('#iconSizeSeg');
  if (!seg) return;
  const paint = () => {
    seg.querySelectorAll('.sp-seg-btn').forEach(b => {
      b.classList.toggle('on', Number(b.dataset.size) === Number(settings.iconSize));
    });
  };
  seg.querySelectorAll('.sp-seg-btn').forEach(b => {
    b.addEventListener('click', () => {
      settings.iconSize = Number(b.dataset.size) || 42;
      saveSettings();
      applySettings();
      paint();
      var hint = $('#iconSizeHint');
      if (hint) {
        var dpv = Number(settings.iconSize) || 42;
        hint.textContent = '当前 ' + dpv + 'dp（' + (dpv * 3) + 'px @3x，放大 ' +
          (dpv * 3 / 40).toFixed(1) + '×）。NGA 图床只有 40×40 的图标，放得越大放大倍数越高、会越软。';
      }
      /* 尺寸变了 → 清掉旧尺寸的缓存位图，并重跑一次高清化 */
      try {
        _hdMem = {};
        localStorage.removeItem(HD_ICON_CACHE);
        document.querySelectorAll('img').forEach(function (im) { _hdDone.delete(im); });
        if (window.upgradeBoardIcons) window.upgradeBoardIcons(document);
      } catch (e) {}
      const o = $('#fsOut'); if (o) o.textContent = settings.fs + 'px';
    });
  });
  paint();
  window.__paintIconSize = paint;
})();
$('#fsResetBtn') && $('#fsResetBtn').addEventListener('click', () => {
  settings.fs = 19;
  const r = $('#fontSizeRange');
  if (r) r.value = 19;
  const v = $('#fsVal'); if (v) v.textContent = '19px';
  const o = $('#fsOut'); if (o) o.textContent = '19px';
  saveSettings();
  applySettings();
  toast('字号已恢复默认 19px');
});
$('#fontSizeRange').addEventListener('input', (e) => {
  settings.fs = parseInt(e.target.value, 10);
  const _fo = $('#fsOut'); if (_fo) _fo.textContent = settings.fs + 'px';
  saveSettings();
  applySettings();
});
/* ---------- 接入点域名（设置 → 数据） ----------
 * 默认 https://bbs.nga.cn；改完保存并重启生效。bridge 的 API 用 __ngaSetApi 同步。 */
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
  if (window.__ngaSetApi) window.__ngaSetApi(nv);
  saveSettings();
  if (_apiInput) _apiInput.value = nv;
  try { const _av = $('#apiDomainVal'); if (_av) _av.textContent = new URL(nv).hostname; } catch (e) {}
  if (!changed) { toast('已恢复默认接入点 ' + nv); return; }
  const ok = await uiConfirm('接入点已保存为 ' + nv + '。\n重启应用后生效（更换域名后可能需要重新登录），现在重启吗？');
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
/* 翻页方式开关：滚动到底自动加载（开） / 左右滑动手动翻页（关） */
const _autoPageToggle = $('#autoPageToggle');
if (_autoPageToggle) _autoPageToggle.addEventListener('change', (e) => {
  settings.autoPage = !!e.target.checked;
  saveSettings();
  const tip = $('#pageModeTip');
  if (tip) {
    tip.textContent = settings.autoPage
      ? '已开启：帖子滑到底会自动加载下一页。也可以在正文区左右滑动翻页。'
      : '已改为手动翻页：正文区左滑看下一页、右滑看上一页；页面顶部/底部的翻页提示也可以点。';
  }
  toast(settings.autoPage ? '已开启滚动翻页' : '已改为手动滑动翻页（左滑下一页 / 右滑上一页）');
  /* 当前正开着帖子时，立刻按新设置重排提示条 */
  if (document.body.classList.contains('m-thread') && readState) {
    const s = $('#infiniteSentinel'); if (s) updateSentinel(s);
    syncTopHint();
  }
});
$('#previewScaleRange').addEventListener('input', (e) => {  settings.previewScale = clampScale(e.target.value, 1);
  $('#pvScaleVal').textContent = settings.previewScale.toFixed(1) + '×';
  saveSettings();
  applyPreviewSize();
});
const _imgScaleRange = $('#imgScaleRange');
if (_imgScaleRange) _imgScaleRange.addEventListener('input', (e) => {
  settings.imgScale = clampScale(e.target.value, 1);
  const v = $('#imgScaleVal'); if (v) v.textContent = settings.imgScale.toFixed(1) + '×';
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
  if (activeFid != null) selectBoard(activeFid, threadPage, { noCache: bypassCache });
}
$('#refreshBtn').addEventListener('click', () => {
  if (activeFid != null || readState) {
    refreshCurrent(true);
    toast('已刷新');
  } else {
    toast('请先选择一个板块');
  }
});
/* 「上一页」的基准必须是已加载区间的最上面一页（startPage），不是最后一页（threadPage）：
   已加载 2-5 页时 threadPage-1 会跳到第 4 页，而上一页其实是第 1 页。 */
$('#tpPrev').addEventListener('click', () => {
  if (activeFid == null) return;
  const s = (listState && listState.startPage) || threadPage;
  if (s > 1) selectBoard(activeFid, s - 1);
});
$('#tpNext').addEventListener('click', () => { if (activeFid != null) selectBoard(activeFid, threadPage + 1); });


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
 * （标题替换开启 → 假文档名；图标替换开启 → 替换图标；未开启 → Navega Mobile / 默认图标） */
if ($('#createShortcutBtn')) $('#createShortcutBtn').addEventListener('click', async () => {
  const fish = settings.fish || {};
  const titleOn = fishOn('title');
  const name = titleOn
    ? (FISH_RUNTIME.lastDoc || (fish.customDoc && String(fish.customDoc).trim()) || 'Navega Mobile')
    : 'Navega Mobile';
  const iconOn = FISH_RUNTIME.lastIcon;
  try {
    const res = await window.nga.createDesktopShortcut({
      name,
      iconData: iconOn ? (fish.iconData || '') : '',
      iconId: iconOn ? (fish.iconId || '') : ''
    });
    if (!res || !res.ok) { toast('创建失败：' + ((res && res.err) || '未知错误')); return; }
    await uiConfirm('桌面快捷方式「' + name + '」已创建。\n\n⚠ 重要提醒：如果之后移动、重命名软件主体（Navega Mobile 的可执行文件），该快捷方式会失效。移动后请一定回到这里重新创建快捷方式。');
  } catch (err) { toast('创建失败：' + err.message); }
});

$('#exportCfgBtn').addEventListener('click', async () => {
  const cfg = { _app: 'Navega Mobile', _version: APP_VERSION, _exportedAt: new Date().toISOString(), data: {} };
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
/* arrOf / DEAD_ROW_RE / normalizeUserRow / histCacheKey / sleep / fetchUserHistory / forumName / historyRowsHtml / bindHistoryRows / pidPageCache / resolvePidPage / openUserRecord —— 已搬入 profile.js（v1.0.83 A第9轮） */
/* stripBBCode —— 已搬入 format.js（v1.0.83 A第1轮） */

/* leftPostsState —— 已搬入 profile.js（v1.0.83 A第9轮） */
$('#newTopicBtn').addEventListener('click', () => {
  if (activeFid == null) { toast('请先选择一个板块'); return; }
  openComposer('new', { fid: activeFid });
});
/* openMyPosts / openLeftPosts / loadLeftPosts / renderLeftPosts 及左栏记录事件绑定 —— 已搬入 profile.js（v1.0.83 A第9轮） */

/* ---------- 用户资料浮窗：标签 / 历史 ---------- */
/* refreshContentIfOpen2 / renderProfTags(第2处) / addProfTags / switchProfTab / loadProfHistory / renderProfList / deepFindKey / pctBar / hourBucket / pct / openProfile 重写(origOpenProfile) 及事件绑定 —— 已搬入 profile.js（v1.0.83 A第9轮） */
/* profTab / profHistory —— 已搬入 store.js */

/* ================= v1.6 消息中心：私信收发 + 回复提醒 =================
 * 数据来源（全部是 NGA 自己的接口，只读自己的数据）：
 *   私信列表  nuke.php?__lib=message&__act=message&act=list
 *   私信会话  ...&act=read&mid=X
 *   发起会话  ...&act=new      （POST：to / subject / content）
 *   回复会话  ...&act=reply    （POST：mid / subject / content）
 *   提醒汇总  app_api.php?__lib=notify&__act=list  → reply / msg / sys + unread_cnt
 *   提醒兜底  nuke.php?__lib=noti&__act=get_all&raw=3
 */
/* MSG_POLL_MS / MSG_SEEN_MAX / MSG —— 已搬入 msg-data.js（v1.0.83 A第10轮） */

/* 提醒方式（v1.9.2）：顶部提示条 / 右下角弹窗可同时勾选（数组存储）；
 * 「只显示红点」选项已移除——红点始终显示，都不勾选时即只亮红点 */
if (!settings.noti || typeof settings.noti !== 'object') settings.noti = {};
if (typeof settings.noti.enabled !== 'boolean') settings.noti.enabled = true;
/* 顶部提示条 / 右下角弹窗两种提醒方式已移除：红点常亮 + 系统通知，
   这里把旧配置里的 modes 一并清空，避免残留状态继续弹东西。 */
settings.noti.modes = [];
try { delete settings.noti.mode; } catch (e) {}

/* ensureSeen / saveSeen —— 已搬入 msg-data.js（v1.0.83 A第10轮） */

/* ---------- 消息删除 / 全部已读 ----------
 * 帖子通知与系统通知是 NGA 的实时提醒流，服务端没有「删除」接口：
 * 删除按 key 记在本地（ngaNotiDel），列表渲染时过滤掉；
 * 私信按 mid 记（ngaPmDel）。「全部已读」清空本地未读并把当前所有提醒登记为已看。 */
/* NOTI_DEL_MAX / loadDelSet / saveDelSet / notiDelSet / pmDelSet / notiKeyOf —— 已搬入 msg-data.js（v1.0.83 A第10轮） */
/* notiDelete / pmDelete / markAllMsgRead / notiKindOf / notiTagHtml / openNotiTarget / refreshMsgBadge
 * pushNotiCard / notifyUser / pmAvatarHtml / renderPmList / loadPmList / convAvatar / renderConv / openConv
 * closeConv / renderReplyList / renderSysList / switchMsgTab / openMsgModal / closeMsgModal / SEND_ICO
 * sendBtnHtml / openPmCompose / doSendPm / applyNotiUI 及消息中心事件绑定 —— 已搬入 msg-ui.js（v1.0.83 A第11轮） */

/* ================= 消息中心结束 ================= */

/* ================= 转发：复制链接 + 生成手机长图 =================
 * FWD / FWD_WIDE_MIN_W / threadUrl / copyThreadLink / fwdTokens / fwdCss / forwardAuthorName
 * fwdPostBody / fwdLinkQrs / squeezeQuotesInHtml / fwdReplyBody / buildForwardHtml / fwdWideMark
 * measureFwdImgs / forwardPosts / loadImgEl / stitchSlices / closeFwdPreview / forwardQuick
 * 及 fwdPreview / fwdCopy / fwdSave / fwdWechat 事件绑定 —— 已搬入 forward.js（v1.0.83 A第12轮） */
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
loadMyInfo().then(() => { setTimeout(() => pollMsg(true), 1200); }).catch(() => {});
/* applyNotiUI() 调用 —— 已随 applyNotiUI 搬入 msg-ui.js（v1.0.83 A第11轮） */
startMsgPoll();
/* 移动端启动固定落在主页，不按「上次看的板块」恢复：
   页面初始还没有 m-* 视图类，桌面三栏布局是可见的，这里 selectBoard 会把
   板块列表先画进 .col-threads，等 mobile-ui.js 的 setView('home') 再盖掉 ——
   中间那一两帧就是用户看到的「点开 App 先闪一下某个板区」。
   桌面端保持原行为不变。 */
const lastFid = window.__NGA_MOBILE__ ? 0 : parseInt(localStorage.getItem('ngaLastFid') || '0', 10);
if (lastFid && boards.some(b => b.fid === lastFid)) {
  selectBoard(lastFid);
}
