/* forward.js —— 转发 / 长图分享域（v1.0.83 A第12轮自 renderer.js 搬入，逐字原样） */

/* ================= 转发：复制链接 + 生成手机长图 ================= */
const FWD = { tid: 0, dataUrl: '', busy: false };

function threadUrl(tid) {
  return `${API}/read.php?tid=${tid || activeTid || ''}`;
}
async function copyThreadLink(tid) {
  const url = threadUrl(tid);
  try {
    const ok = window.nga.copyText ? await window.nga.copyText(url) : false;
    if (ok) { toast('已复制链接'); LOGX('info', 'fwd', '复制帖子链接', { tid }); return; }
  } catch (e) {}
  try {
    await navigator.clipboard.writeText(url);
    toast('已复制链接');
  } catch (e) {
    toast('复制失败，可手动复制：' + url, 5200);
  }
}

/* 图片配色直接取当前皮肤的 CSS 变量，保证转发图和软件里看到的一致 */
function fwdTokens() {
  const cs = getComputedStyle(document.body);
  const v = (n, d) => {
    const x = cs.getPropertyValue(n).trim();
    return x || d;
  };
  const dark = v('--fwd-hero', v('--nga-dark', '#ededed'));
  const titleFg = v('--fwd-hero-fg', v('--title-fg', '#191919'));
  /* 二维码/提示文字配色跟随标题栏底色明暗：深色底（NGA黄/绿/夜）用白色，
   * 浅色底（微信灰）白色会看不见，自动回落成标题文字色 */
  const lumOf = (hex) => {
    const m = /#([0-9a-f]{6})\b/i.exec(hex || '');
    if (!m) return 0;
    const n = parseInt(m[1], 16);
    return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  };
  const heroLight = lumOf(dark) > 0.78;
  return {
    skin: settings.theme || 'chatfull',
    bg: v('--fwd-page', v('--bg', '#f5f5f5')),
    panel: v('--fwd-card', v('--panel', '#ffffff')),
    line: v('--line', '#e7e7e7'),
    text: v('--text', '#191919'),
    text2: v('--text-2', '#797979'),
    text3: v('--text-3', '#a6a6a6'),
    blue: v('--nga-blue', '#576b95'),
    accent: v('--nga-accent', '#576b95'),
    dark,
    titleFg,
    heroLight,
    qrFg: heroLight ? titleFg : '#ffffff',
    qrTip: heroLight ? 'rgba(0,0,0,.62)' : 'rgba(255,255,255,.9)',
    quote: v('--quote-bg', '#f0f0f0'),
    quoteLine: v('--quote-line', '#d5d5d5'),
    hotBadge: v('--hot-badge', '#e8622f'),
    hotHead: v('--hot-head-bg', '#fff2e8'),
    hotLine: v('--hot-head-line', '#f2d3bf'),
    secBg: v('--fwd-sec-bg', '#eef2f5'),
    secLine: v('--fwd-sec-line', '#dde4ea'),
    likeBg: v('--fwd-like-bg', '#fbeeec'),
    likeFg: v('--fwd-like-fg', '#c0392b'),
    fs: Number(settings.fs) || 17
  };
}
function fwdCss(t) {
  const fs = t.fs;
  /* 字体整体加大一倍：转发图主要在手机上看，760px 宽度下 15px 的字太小 */
  const K = 2;
  const px = (n) => Math.round(n * K) + 'px';
  const F = px(fs);
  return `
*{margin:0;padding:0;box-sizing:border-box}
/* 宽度交给窗口：写死 760px 会在出现竖向滚动条时挤出横向滚动条，
 * 截图就会把滚动条也拍进去、底部被压掉一行 */
html,body{width:100%;background:${t.bg};overflow-x:hidden}
::-webkit-scrollbar{width:0;height:0;display:none}
body{font-family:"Microsoft YaHei","PingFang SC","Segoe UI",sans-serif;color:${t.text};font-size:${F};line-height:1.7}
img{max-width:100%;height:auto}
/* 页面左右/顶部边距收半（用户要求：卡片两侧更贴近图片边缘），
 * 顶部标题卡片左上/右上做大圆角 */
.fwd-wrap{width:100%;padding:${px(8)} ${px(7)} ${px(12)}}
/* 顶部标题卡片整体紧凑化：留白收小、字号降一档，信息密度更高 */
.fwd-hero{position:relative;background:${t.dark};color:${t.titleFg};border-radius:12px;padding:${px(9)} ${px(12)} ${px(8)};margin-bottom:${px(8)}}
.fwd-brand{display:flex;align-items:center;gap:${px(6)};margin-bottom:${px(3)}}
.fwd-src{font-size:${px(10)};opacity:.75}
.fwd-title{font-size:${px(16)};font-weight:700;line-height:1.4}
.fwd-meta{display:flex;gap:${px(10)};flex-wrap:wrap;font-size:${px(10.5)};opacity:.82;margin-top:${px(3)}}
/* 二维码放在 flex 正常流里（原来是 absolute 会穿出 hero 掉到下方卡片），
 * 尺寸收小一档，整块始终待在顶栏内部 */
.fwd-hero.has-qr{display:flex;align-items:center;gap:${px(10)}}
.fwd-hero-main{flex:1;min-width:0}
/* 二维码放大一档（118px 码面）；底框背景与标题卡片同色，
 * 深色标题栏时码点和提示文字用白色；浅色（微信灰）自动回落成深色保证能看清 */
.fwd-qr{flex:none;width:130px;padding:6px 6px 5px;background:${t.dark};border-radius:10px;text-align:center}
.fwd-qr img{display:block;width:118px;height:118px;margin:0 auto}
.fwd-qr-tip{font-size:12px;line-height:1.35;color:${t.qrTip};margin-top:4px;white-space:nowrap}
/* 卡片边距也同步收半，帖子里的图片拉满可用宽度（高度等比放大），手机上看清楚 */
.fwd-card{background:${t.panel};border:1px solid ${t.line};border-radius:12px;padding:${px(12)} ${px(14)};margin-bottom:${px(8)};--fwd-img-bleed:${px(14)}}
/* 分组标题栏：底色比卡片深一档，图里一眼能看出「这一段是什么」。
   标题栏顶到卡片上缘（padding-top 归零 + 负 margin 拉满），
   之前顶部留了一条卡片底色的白边，看起来像断开的空条 */
.fwd-group,.fwd-hot{padding-top:0;overflow:hidden}
.fwd-group .fwd-sec-title{background:${t.secBg};margin:0 -${px(14)} ${px(10)};padding:${px(10)} ${px(14)};border-bottom:1px solid ${t.secLine};border-radius:11px 11px 0 0}
.fwd-group .fwd-sec-sub{color:${t.text2};font-weight:600}
.fwd-k{font-size:${px(11)};color:${t.text3};margin-bottom:${px(3)}}
.fwd-url{font-size:${px(11.5)};color:${t.blue};word-break:break-all}
/* 每条评论：头像 + 昵称/时间 + 正文（气泡由各皮肤决定） */
.fwd-row{display:flex;gap:${px(10)};align-items:flex-start}
.fwd-avatar{flex:none;display:block;width:40px;height:40px;border-radius:6px;overflow:hidden;background:rgba(128,128,128,.18);position:relative}
.fwd-avatar img{display:block;width:100%;height:100%;object-fit:cover}
.fwd-avatar-fb{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:${px(13)};color:${t.text2}}
.fwd-avatar img + .fwd-avatar-fb{display:none}
.fwd-main{flex:1;min-width:0}
.fwd-head{display:flex;align-items:center;gap:${px(8)};margin-bottom:${px(4)};font-size:${px(11.5)};color:${t.text3}}
.fwd-who{color:${t.blue};font-weight:600;font-size:${px(12.5)}}
.fwd-tag{background:${t.quote};border:1px solid ${t.line};color:${t.accent};border-radius:4px;padding:0 ${px(5)};font-size:${px(10.5)}}
.fwd-like{margin-left:auto;color:${t.likeFg};background:${t.likeBg};border:1px solid ${t.secLine};border-radius:999px;padding:0 ${px(9)};font-size:${px(11)};font-weight:600;white-space:nowrap}
.fwd-body{font-size:${F};line-height:1.7;color:${t.text};word-break:break-word}
/* 帖子里的图片：未拉宽楼层（动图 / 表情包 / 小图）按原始尺寸显示，不拉伸 */
.fwd-body img{border-radius:8px;margin:${px(6)} 0;display:block;width:auto;max-width:100%;height:auto}
/* 带静态大图的楼层（截图前由脚本标 fwd-wide）：整层拉宽——
 * 头像+昵称独占一行，正文占满整层宽度；只有真正合格的静态大图(img.fwd-img-wide)
 * 才向两边溢出到卡片/气泡边缘，按原比例放大。
 * 同楼层里的表情包(.nga-smile)、动图、小图都保持原始尺寸，不参与拉宽 */
/* 楼层拉宽后行变 block：头像浮动到左上、和昵称/时间保持同一行，
 * 正文 clear 后从头像下方起占满整层宽度 */
.fwd-row.fwd-wide{display:block}
.fwd-row.fwd-wide .fwd-avatar{float:left;margin-right:${px(10)}}
.fwd-row.fwd-wide .fwd-main{width:100%}
.fwd-row.fwd-wide .fwd-body{clear:both}
/* 静态大图向两边溢出到卡片/气泡边缘；max-width:none 解开基础规则的 100% 上限。
 * --fwd-img-shrink 让图片左右各收一点、居中显示（默认 10px，可在自检里对比） */
.fwd-row.fwd-wide .fwd-body img.fwd-img-wide{width:calc(100% + var(--fwd-img-bleed, 0px) * 2 - var(--fwd-img-shrink, 10px));max-width:none;margin-left:calc(var(--fwd-img-shrink, 10px) / 2 - var(--fwd-img-bleed, 0px));margin-right:calc(var(--fwd-img-shrink, 10px) / 2 - var(--fwd-img-bleed, 0px))}
/* 正文里每个链接旁边的小二维码（黑码白底保证任何皮肤都能扫） */
.fwd-body .fwd-link-qr{display:inline-block;width:${px(22)};height:${px(22)};vertical-align:middle;margin:0 ${px(4)};border-radius:${px(3)}}
/* 转发图底部结束标识 */
.fwd-end{text-align:center;color:${t.text3};font-size:${px(11)};letter-spacing:${px(3)};margin:${px(12)} 0 ${px(4)}}
.fwd-body .nga-smile{display:inline-block;width:${px(20)};height:${px(20)};vertical-align:-4px;margin:0}
.fwd-body .nga-quote{display:block;margin:${px(8)} 0;padding:${px(8)} ${px(12)};background:${t.quote};border-left:3px solid ${t.quoteLine};border-radius:6px;color:${t.text2};font-size:${px(fs - 1)}}
.fwd-body .q-head{color:${t.blue};font-size:${px(11.5)};font-weight:600;display:block;margin-bottom:${px(3)}}
.fwd-body .q-who{color:${t.blue};font-size:${px(11.5)};margin-right:${px(4)}}
.fwd-body .q-jump{display:none}
.fwd-body a{color:${t.blue};text-decoration:none}
.fwd-body .nga-video,.fwd-body .video-fallback{display:none}
.fwd-body .img-ph{color:${t.text3};border:1px dashed ${t.line};padding:1px ${px(6)};border-radius:4px}
.fwd-body .nga-collapse summary{color:${t.text2};font-size:${px(12)}}
.fwd-sec-title{display:flex;align-items:center;gap:${px(8)};margin-bottom:${px(8)}}
.fwd-hot .fwd-sec-title{background:${t.hotHead};margin:0 -${px(14)} 0;padding:${px(9)} ${px(14)};border-bottom:1px solid ${t.hotLine};border-radius:11px 11px 0 0}
.fwd-hot-badge{background:${t.hotBadge};color:#fff;font-size:${px(12)};font-weight:700;border-radius:6px;padding:${px(2)} ${px(9)}}
.fwd-sec-name{font-size:${px(13.5)};font-weight:700;color:${t.text}}
.fwd-sec-sub{font-size:${px(11)};color:${t.text3}}
.fwd-cmt{padding:${px(9)} 0;border-top:1px dashed ${t.line}}
.fwd-cmt:first-of-type{border-top:none;padding-top:2px}
.fx-empty{color:${t.text3}}
${(t.skin === 'wechat' || t.skin === 'chatfull') ? `
/* 微信聊天风格：照用户提供的微信截图取色——
   背景 #fafafa（浅灰）、别人消息气泡 #eeeef0（中灰）、文字 #19191a、次要文字 #9f9fa6、
   微信绿 #07c160 只作点缀。整张图就像一段微信聊天记录。
   气泡拉宽到几乎贴到两边（只留窄边），图片填满气泡，手机看图更清楚 */
body{background:#fafafa;letter-spacing:.1px;color:#19191a}
.fwd-hero{background:#f1f1f3;border:none;box-shadow:none;color:#19191a}
.fwd-src{opacity:.72;color:#9f9fa6}
.fwd-title{color:#19191a}
.fwd-meta{color:#9f9fa6;opacity:1}
/* 卡片退场：整页就是聊天流，分组标题是唯一的绿色段落条 */
.fwd-card{background:#fafafa;border:none;box-shadow:none;padding:${px(4)} 0;margin-bottom:${px(4)};--fwd-img-bleed:0px}
.fwd-group .fwd-sec-title{background:#dcefe2;border-bottom-color:#bfe0cc;border-radius:10px;margin:0 0 ${px(10)}}
.fwd-group .fwd-sec-name,.fwd-group .fwd-sec-sub{color:#1c7a43}
/* 热评标题条：贴住下面的评论（下方间距归零，去掉白色间隔）、高度压低、字号略小——只调微信皮肤这一条 */
.fwd-hot .fwd-sec-title{background:#dcefe2;border-bottom-color:#bfe0cc;border-radius:8px;margin:${px(2)} 0 0;padding:${px(4)} ${px(11)};border-bottom:none}
.fwd-hot .fwd-cmt:first-of-type{padding-top:0}
.fwd-hot .fwd-hot-badge{font-size:${px(11)};padding:${px(1)} ${px(8)}}
.fwd-hot .fwd-sec-name{font-size:${px(12)}}
.fwd-hot .fwd-sec-sub{font-size:${px(10)}}
.fwd-who{color:#06ad56}
.fwd-url{color:#07c160}
.fwd-tag{background:rgba(7,193,96,.10);border-color:rgba(7,193,96,.35);color:#06ad56}
.fwd-time{color:#9f9fa6}
/* 消息气泡：中灰色 #eeeef0，左侧头像 + 昵称在上；气泡几乎拉满整行宽度 */
.fwd-row .fwd-body{display:block;background:#eeeef0;border-radius:4px 12px 12px 12px;padding:${px(6)} ${px(8)};max-width:100%;--fwd-img-bleed:${px(8)}}
/* 动图 / 表情包楼层：图按原始尺寸显示（不再拉宽变形），只有静态大图楼层才拉满 */
.fwd-row .fwd-body img{margin:${px(3)} 0;border-radius:6px}
.fwd-row .fwd-head{margin-bottom:${px(3)}}
.fwd-avatar{width:44px;height:44px;border-radius:6px}
.fwd-body .nga-quote{background:#e2e2e4;border-left-color:#c8c8c8;color:#55555a}
.fwd-body .q-head,.fwd-body .q-who{color:#576b95}
.fwd-cmt{border-top-color:#ececec}
/* 气泡宽度按内容自适应（用户 2026-12-06）：文字楼层气泡随字数收放，
   不再固定拉满整行；含静态大图的楼层（fwd-wide）保持拉宽到两边 */
.fwd-row .fwd-body{width:fit-content;min-width:${px(72)}}
/* wide 层拉满只作用于图片块：文字气泡在图文楼里仍随字数收放
   （切段后一行有多个 .fwd-body，整层 100% 会把短文字也拉满整行） */
.fwd-row.fwd-wide .fwd-body{width:fit-content}
.fwd-row.fwd-wide .fwd-body.fwd-imgseg{width:100%}
/* 引用/回复块贴气泡左上角：负外边距往左上拉，留约 3px 小边距
   （与帖子页微信皮肤同款做法，只对气泡开头的引用块生效） */
.fwd-row .fwd-body .nga-quote:first-child{margin:-${px(3)} 0 ${px(6)} -${px(5)}}
/* 正文按图片切段（用户 2026-12-06）：文字段各成一条气泡、图片独立成块。
   图片块不带气泡底、不拉宽；相邻气泡之间留 6px 间距 */
.fwd-main .fwd-body + .fwd-body{margin-top:${px(6)}}
.fwd-row .fwd-body.fwd-imgseg{background:none;padding:0;width:auto;min-width:0;max-width:100%}
/* 行内表情（fwdChatifyBlocks 打了 .nga-inline-img）：图片默认 block 会被顶到下一行、
   看着像跑出气泡，这里按行内元素跟着文字排 */
.fwd-row .fwd-body img.nga-inline-img{display:inline-block;vertical-align:middle;margin:0 2px}
/* wide 楼层（含静态大图）走 float 布局，正文默认 clear:both 贴到最左，
   和昵称、其他楼层对不齐；这里补上与「头像 + gap」相同的左缩进。
   图片块同样缩进（用户 2026-12-07：有的图片没有左边缩进），大图改为占满气泡宽度 */
.fwd-row.fwd-wide .fwd-body:not(.fwd-imgseg){margin-left:calc(44px + ${px(10)})}
.fwd-row.fwd-wide .fwd-body.fwd-imgseg{margin-left:calc(44px + ${px(10)});width:auto;max-width:calc(100% - 44px - ${px(10)})}
.fwd-row.fwd-wide .fwd-body.fwd-imgseg img.fwd-img-wide{width:100%;max-width:100%;margin-left:0;margin-right:0}
` : ''}
`;
}
function forwardAuthorName(p, users) {
  const u = (users && users[p.authorid]) || {};
  const real = prettyName(u.nickname || u.username || p._name || ('UID:' + p.authorid)) || ('UID:' + p.authorid);
  return aliasName(p.authorid, real);
}
/* 转发图引用块补齐（用户 2026-12-06：所有被引用/被回复的楼层统一显示引用块）：
 * NGA 原生「回复 XXX」的楼层正文里没有 [quote]，帖子页靠 fillQuotePreviews 合成
 * 灰色引用块，转发图原来只跑 convertNGA，所以图里这类楼层没有引用块、
 * 和帖子页对不上（这就是「有的楼有引用块、有的没有」的根因之一）。
 * 这里用和帖子页同款的合成逻辑补齐：回复头 + 被回复楼层摘要包进 .nga-quote.q-auto。
 * 数据源是 buildForwardHtml 传入的整帖楼层（fwdPostsIdx），跨页缺失时自然跳过。 */
let fwdPostsIdx = [];
function fwdFillReplyQuotes(html) {
  let box;
  try {
    box = document.createElement('div');
    box.innerHTML = String(html || '');
  } catch (e) { return String(html || ''); }
  box.querySelectorAll('.q-who[data-qpid]').forEach(el => {
    if (el.closest && el.closest('.nga-quote')) return;   // 已在引用块里，不重复补
    const src = fwdPostsIdx.find(p => p && String(p.pid) === String(el.dataset.qpid));
    if (!src) return;
    let text = '';
    try { text = quoteDigest(src.content) || ''; } catch (e) {}
    if (!text) return;
    const wrap = document.createElement('span');
    wrap.className = 'nga-quote q-auto';
    if (el.parentNode) el.parentNode.insertBefore(wrap, el);
    wrap.appendChild(el);                                 // 回复头挪进块内，和帖子页一致
    const s = document.createElement('span');
    s.className = 'q-quote-preview';
    s.textContent = text;
    wrap.appendChild(s);
  });
  return box.innerHTML;
}
function fwdPostBody(p) {
  try {
    const html = convertNGA(String(p.content || ''));
    return fwdFillReplyQuotes(fwdLinkQrs(html && html.trim() ? html : '<span class="fx-empty">（空）</span>'));
  } catch (e) {
    return '<span class="fx-empty">（正文解析失败）</span>';
  }
}
/* 正文里每个链接旁附一个独立小二维码（黑码白底，保证任何皮肤都能扫）。
 * 同一链接只生成一次，避免长帖重复刷屏；data-href 里的 HTML 实体先还原 */
function fwdLinkQrs(html) {
  if (!window.QrCode) return html;
  const seen = new Set();
  return String(html || '').replace(/(<a class="nga-link"[^>]*data-href="([^"]+)"[^>]*>[\s\S]*?<\/a>)/gi, (m, a, href) => {
    const url = String(href || '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"');
    if (!/^https?:\/\//i.test(url) || seen.has(url)) return m;
    seen.add(url);
    try {
      const qr = window.QrCode.toDataUrl(url, { scale: 5, quiet: 2 });
      return a + `<img class="fwd-link-qr" src="${qr}" alt="链接二维码">`;
    } catch (e) { return m; }
  });
}
/* 转发图里把长引用压成一行：整段引用别人的楼层会把图撑得很长，
 * 而且被引用的内容往往就是热评/其他楼层里已经出现过的同一段话。
 * 这里在解析后的 HTML 上裁剪，表情图/链接都保留，只截文字长度。 */
function squeezeQuotesInHtml(html, n) {
  const limit = Math.max(10, Number(n) || 40);
  let box;
  try {
    box = document.createElement('div');
    box.innerHTML = String(html || '');
  } catch (e) {
    return String(html || '');
  }
  box.querySelectorAll('.nga-quote').forEach(q => {
    let left = limit;
    const walk = (node) => {
      Array.from(node.childNodes).forEach(child => {
        if (left <= 0) { child.parentNode.removeChild(child); return; }
        if (child.nodeType === 3) {
          const t = String(child.nodeValue || '').replace(/\s+/g, ' ');
          if (t.length <= left) { left -= t.length; child.nodeValue = t; return; }
          child.nodeValue = t.slice(0, left).replace(/\s+$/, '') + '…';
          left = 0;
          return;
        }
        if (child.nodeType !== 1) return;
        if (child.classList.contains('q-head') || child.classList.contains('q-who') || child.classList.contains('q-jump')) return;
        if (child.tagName === 'IMG') { left -= 1; return; }
        walk(child);
      });
    };
    walk(q);
  });
  return box.innerHTML;
}
function fwdReplyBody(p) {
  return squeezeQuotesInHtml(fwdPostBody(p), 44);
}
/* 转发图微信皮肤：正文按图片切段（用户 2026-12-06，与帖子页 chatifyBody 同款规则）：
 * 文字段各成一条独立气泡，图片独立成块（不带气泡底）。
 * 段首尾的空行/空格削掉，纯空段整条丢弃（防空白气泡）。
 * 没有图片的楼层原样返回单个气泡；引用块/表情/链接二维码都留在文字段里。 */
function fwdChatifyBlocks(html, sizes) {
  const wrap = (h) => `<div class="fwd-body">${h}</div>`;
  let box;
  try {
    box = document.createElement('div');
    box.innerHTML = String(html || '');
  } catch (e) { return wrap(html); }
  const isImgNode = n => n.nodeType === 1 && n.matches &&
    (n.matches('img.nga-img') || n.matches('.img-ph') ||
     (n.matches('a') && !!(n.querySelector && n.querySelector('img'))));
  const blankNode = n => (n.nodeType === 3 && !String(n.textContent || '').replace(/\u00a0/g, '').trim()) ||
                         (n.nodeType === 1 && n.tagName === 'BR');
  const kids = Array.prototype.slice.call(box.childNodes);
  if (!kids.some(isImgNode)) return wrap(html);
  const segs = []; let cur = [];
  const imgOf = n => (n.matches && n.matches('img') ? n : (n.querySelector && n.querySelector('img')));
  /* 判据与帖子页 chatifyBody 共用 ngaImgKind：表情（官方表情 / 贴表情地址的 [img] /
   * 不超过 200px 的小贴图）留在气泡里行内排，段首也一样；图片一律独立成块。
   * 转发图的 html 是离屏字符串，尺寸由 measureFwdImgs() 预先测好放进 sizes，
   * 这里直接查表——查不到就按图片处理（长图为常态，不会把长图塞进气泡）。 */
  kids.forEach(n => {
    if (isImgNode(n)) {
      const im = imgOf(n);
      const size = im ? (sizes && sizes[im.getAttribute('src') || im.src]) : null;
      if (ngaImgKind(im, size) === 'smile') {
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
  const made = [];
  segs.forEach(seg => {
    const el = document.createElement('div');
    seg[1].forEach(n => el.appendChild(n));
    while (el.firstChild && blankNode(el.firstChild)) el.removeChild(el.firstChild);
    while (el.lastChild && blankNode(el.lastChild)) el.removeChild(el.lastChild);
    if (el.firstChild && el.firstChild.nodeType === 3) {
      el.firstChild.textContent = String(el.firstChild.textContent || '').replace(/^[\s\u00a0]+/, '');
    }
    if (el.lastChild && el.lastChild.nodeType === 3) {
      el.lastChild.textContent = String(el.lastChild.textContent || '').replace(/[\s\u00a0]+$/, '');
    }
    if (seg[0] === 't') {
      const txt = (el.textContent || '').replace(/\s/g, '');
      if (!txt && !el.querySelector('img,.nga-quote,.nga-smile,.fwd-link-qr,.img-ph,.nga-collapse')) return;
      made.push('<div class="fwd-body">' + el.innerHTML + '</div>');
    } else {
      made.push('<div class="fwd-body fwd-imgseg">' + el.innerHTML + '</div>');
    }
  });
  return made.length ? made.join('') : wrap(html);
}
function buildForwardHtml(tid, opt, posts, meta, users, rows, sizes) {
  fwdPostsIdx = Array.isArray(posts) ? posts : [];   // 引用块补齐的数据源
  const t = fwdTokens();
  const esc2 = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const title = decodeLite(String((meta && meta.subject) || '(无标题)'));
  const url = threadUrl(tid);
  const op = posts.find(p => Number(p.lou) === 0) || posts[0] || null;
  const replies = posts.filter(p => p !== op && Number(p.lou) > 0)
    .sort((a, b) => (Number(a.lou) || 0) - (Number(b.lou) || 0));
  const hot = op ? hotListOf(op) : [];
  const scoreOf = (p) => Math.max(0, Number(p && p.score) || 0);
  const nameOf = (p) => forwardAuthorName(p, users);
  /* 每个ID的头像：NGA 用户数据里有 avatar（相对路径要拼 img.nga.cn），
     加载失败时显示名字首字母的占位块 */
  const avatarOf = (p) => {
    const u = (users && users[p.authorid]) || {};
    const av = (typeof u.avatar === 'string' && u.avatar) ? absImg(u.avatar) : '';
    const nm = nameOf(p) || 'N';
    const fb = esc2(nm.charAt(0).toUpperCase());
    return `<span class="fwd-avatar">${av ? `<img src="${esc2(av)}" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}<span class="fwd-avatar-fb">${fb}</span></span>`;
  };
  // 接口偶尔不给 replies 字段，用总楼层数兜底（总楼层 - 主楼）
  const replyCount = Number(meta && meta.replies) || Math.max(0, (Number(rows) || posts.length) - 1);
  // 热评的引用/回复块与普通楼层保持一致（用户 2026-12-06：所有楼层统一显示
  // 引用回复块，不再剥掉——以前热评剥引用导致图里有的楼有块有的没有）。
  // 长引用照旧压成一行，避免整段引用把图撑长。
  const hotBody = (h) => fwdReplyBody(h);
  /* 微信风格皮肤：正文按图片切成多气泡（用户 2026-12-06）——
   * 文字段各成一条独立气泡、图片独立成块；其他皮肤保持整段一个气泡 */
  const isChatSkin = (t.skin === 'wechat' || t.skin === 'chatfull');
  const bodyBlocks = (p, hot) => {
    const html = hot ? hotBody(p) : fwdPostBody(p);
    return isChatSkin ? fwdChatifyBlocks(html, sizes) : `<div class="fwd-body">${html}</div>`;
  };
  const seen = new Set();
  /* 只有图里真的显示热评时，才把热评楼层排除出回复列表，避免重复；
     不显示热评时让「最多赞的 10 条」把高赞楼层取满。 */
  if (opt.hot) hot.forEach(h => seen.add('p' + Number(h.pid)));
  const parts = [];

  /* 右上角二维码：长按识别直接打开原帖，省得再复制链接 */
  let qrImg = '';
  if (opt.qr !== false && window.QrCode) {
    /* 码点颜色与顶栏配套（深色顶栏=白色码点），底色透明让标题栏底色透出来 */
    try { qrImg = window.QrCode.toDataUrl(url, { scale: 8, quiet: 2, dark: t.qrFg, light: 'rgba(0,0,0,0)' }); } catch (e) { qrImg = ''; }
  }

  parts.push(`<div class="fwd-hero${qrImg ? ' has-qr' : ''}">
    <div class="fwd-hero-main">
      <div class="fwd-brand"><span class="fwd-src">内容来源：NGA玩家社区（bbs.nga.cn）</span></div>
      <div class="fwd-title">${esc2(title)}</div>
      <div class="fwd-meta">
        ${op ? `<span>楼主：${esc2(nameOf(op))}</span>` : (meta && meta.author ? `<span>楼主：${esc2(prettyName(meta.author))}</span>` : '')}
        ${op ? `<span>${esc2(fmtTime(op.postdatetimestamp || op.postdate))}</span>` : ''}
        <span>回复 ${replyCount}</span>
      </div>
    </div>
    ${qrImg ? `<div class="fwd-qr"><img src="${qrImg}" alt="帖子链接二维码"><div class="fwd-qr-tip">长按识别二维码<br>即可复制帖子链接</div></div>` : ''}
  </div>`);

  if (opt.link) {
    parts.push(`<div class="fwd-card"><div class="fwd-k">帖子链接（复制到浏览器打开）</div><div class="fwd-url">${esc2(url)}</div></div>`);
  }
  if (opt.op && op) {
    parts.push(`<div class="fwd-card">
      <div class="fwd-row">${avatarOf(op)}
        <div class="fwd-main">
          <div class="fwd-head"><span class="fwd-who">${esc2(nameOf(op))}</span><span class="fwd-tag">楼主</span>
            <span class="fwd-time">${esc2(fmtTime(op.postdatetimestamp || op.postdate))}</span><span class="fwd-like">赞 ${scoreOf(op)}</span></div>
          ${bodyBlocks(op, false)}
        </div>
      </div>
    </div>`);
  }
  if (opt.hot && hot.length) {
    parts.push(`<div class="fwd-card fwd-hot">
      <div class="fwd-sec-title"><span class="fwd-hot-badge">🔥 热评</span><span class="fwd-sec-sub">共 ${hot.length} 条 · 按赞数排序</span></div>
      ${hot.map(h => `<div class="fwd-cmt">
        <div class="fwd-row">${avatarOf(h)}
          <div class="fwd-main">
            <div class="fwd-head"><span class="fwd-who">${esc2(forwardAuthorName(h, users))}</span>
              <span class="fwd-time">#${Number(h.lou) || 0} · ${esc2(fmtTime(h.postdatetimestamp || h.postdate))}</span>
              <span class="fwd-like">赞 ${scoreOf(h)}</span></div>
            ${bodyBlocks(h, true)}
          </div>
        </div>
      </div>`).join('')}
    </div>`);
  }
  const groups = [];
  /* 取 n 条不重复的楼层：同一 pid 在 posts 里可能出现两次（翻页追加 / 引用解析），
     旧的 filter→forEach(add) 写法对批次内的重复无效，所以这里边选边记 */
  const pick = (arr, n) => {
    const out = [];
    for (const p of arr) {
      if (out.length >= n) break;
      const key = p.pid ? 'p' + Number(p.pid) : 'l' + Number(p.lou);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(p);
    }
    return out;
  };
  if (opt.latest) {
    const rows = pick(replies, 10);
    if (rows.length) groups.push({ title: '底下 10 条回复', sub: '按楼层顺序', rows });
  }
  if (opt.top) {
    const rows = pick(replies.slice().sort((a, b) => scoreOf(b) - scoreOf(a)), 10);
    if (rows.length) groups.push({ title: '最多赞的 10 条回复', sub: '按赞数排序', rows });
  }
  groups.forEach(g => {
    parts.push(`<div class="fwd-card fwd-group">
      <div class="fwd-sec-title"><span class="fwd-sec-name">${esc2(g.title)}</span><span class="fwd-sec-sub">${esc2(g.sub)} · ${g.rows.length} 条</span></div>
      ${g.rows.map(p => `<div class="fwd-cmt">
        <div class="fwd-row">${avatarOf(p)}
          <div class="fwd-main">
            <div class="fwd-head"><span class="fwd-who">${esc2(nameOf(p))}</span>
              <span class="fwd-time">#${Number(p.lou) || 0} · ${esc2(fmtTime(p.postdatetimestamp || p.postdate))}</span>
              <span class="fwd-like">赞 ${scoreOf(p)}</span></div>
            ${bodyBlocks(p, true)}
          </div>
        </div>
      </div>`).join('')}
    </div>`);
  });
  if (!parts.length) parts.push('<div class="fwd-card">（没有可显示的内容）</div>');
  /* 底部结束标识（用户选定文案前的默认写法） */
  parts.push('<div class="fwd-end">— END —</div>');

  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer">` +
    `<style>${fwdCss(t)}</style></head><body><div class="fwd-wrap">${parts.join('')}</div></body></html>`;
}

/* ---------- 转发图宽图逻辑 ----------
 * 两套规则（头像不参与判断）：
 * 1) 楼层里有「静态大图」（非 GIF 且原宽 ≥ 300px）：整层标 fwd-wide 拉宽到两边，图片按原图比例放大；
 * 2) 楼层只有文字 + 动图/表情包：保持原聊天样式，表情包按原始尺寸显示。
 * 图片尺寸在主窗口里预加载测得（生成前已预热进缓存，几乎零耗时）。 */
const FWD_WIDE_MIN_W = 300;
function fwdWideMark(html, sizes) {
  let doc;
  try {
    doc = new DOMParser().parseFromString(html, 'text/html');
  } catch (e) { return html; }
  doc.querySelectorAll('.fwd-row').forEach(row => {
    /* 微信皮肤切段后一行有多个 .fwd-body（文字气泡 + 图片块），
       必须扫全部气泡；只扫第一个会把「文字在前、大图在后」的楼层漏掉，
       大图就再也不触发整层拉宽（2026-12-06 实测确认） */
    const imgs = Array.from(row.querySelectorAll('.fwd-body img'))
      .filter(im => !im.classList.contains('nga-smile') && !im.closest('.fwd-avatar'));
    if (!imgs.length) return;
    let anyWide = false;
    imgs.forEach(im => {
      const src = im.getAttribute('src') || '';
      if (/\.gif(\?|#|$)/i.test(src)) return; // 动图不算
      const s = sizes[src];
      /* 只给合格的静态大图打标记：同楼层里的表情包/小图保持原尺寸，
       * 不会被整层拉宽规则误伤 */
      if (s && s.w >= FWD_WIDE_MIN_W) { im.classList.add('fwd-img-wide'); anyWide = true; }
    });
    if (anyWide) row.classList.add('fwd-wide');
  });
  return '<!DOCTYPE html>' + doc.documentElement.outerHTML;
}
function measureFwdImgs(srcs) {
  const out = {};
  return Promise.all(srcs.map(u => new Promise((res) => {
    const im = new Image();
    im.referrerPolicy = 'no-referrer';
    let done = false;
    const fin = (ok) => { if (done) return; done = true; out[u] = ok ? { w: im.naturalWidth, h: im.naturalHeight } : null; res(); };
    im.onload = () => fin(true);
    im.onerror = () => fin(false);
    setTimeout(() => fin(false), 8000);
    im.src = u;
  }))).then(() => out);
}

/* 取当前帖子已加载的楼层；如果主楼不在（翻到了后面几页），补拉第 1 页 */
async function forwardPosts(tid) {
  let list = (readState && readState.tid === tid && Array.isArray(readState.posts)) ? readState.posts.slice() : [];
  let meta = (readState && readState.tid === tid && readState.meta) || {};
  let users = (readState && readState.tid === tid && readState.users) || {};
  let rows = (readState && readState.tid === tid && readState.rows) || 0;
  if (!list.some(p => Number(p.lou) === 0)) {
    const model = await loadThreadData(tid, 1, { noCache: true });
    const map = new Map();
    model.posts.forEach(p => { p._tid = tid; map.set(p.pid ? 'p' + p.pid : 'l' + p.lou, p); });
    list.forEach(p => { p._tid = tid; if (!map.has(p.pid ? 'p' + p.pid : 'l' + p.lou)) map.set(p.pid ? 'p' + p.pid : 'l' + p.lou, p); });
    list = Array.from(map.values());
    meta = model.meta || meta;
    users = Object.assign({}, model.users, users);
    rows = Math.max(rows, model.rows || 0);
  }
  const seen = new Set();
  const out = [];
  list.slice().sort((a, b) => (Number(a.lou) || 0) - (Number(b.lou) || 0)).forEach(p => {
    const k = p.pid ? 'p' + p.pid : 'l' + p.lou;
    if (seen.has(k)) return;
    seen.add(k);
    out.push(p);
  });
  return { posts: out, meta, users, rows };
}
function loadImgEl(src) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error('分片解码失败'));
    im.src = src;
  });
}
async function stitchSlices(slices, sizes) {
  if (!slices || !slices.length) throw new Error('截图数据为空');
  /* 一次截全图时主进程已经把整张 PNG 编好并带回尺寸：直接用，
   * 不再解码 + canvas 重绘 + 二次 PNG 编码（这是原来最慢的一步）。 */
  if (slices.length === 1 && sizes && sizes[0] && sizes[0].w && sizes[0].h) {
    return { url: slices[0], w: sizes[0].w, h: sizes[0].h };
  }
  // 多片时并行解码（串行解码是分片模式的瓶颈）
  const imgs = (await Promise.all(slices.map(s => loadImgEl(s).catch(() => null)))).filter(Boolean);
  if (!imgs.length) throw new Error('截图数据为空');
  const w = Math.max(...imgs.map(i => i.naturalWidth)) || 760;
  const h = imgs.reduce((a, i) => a + i.naturalHeight, 0);
  if (h > 32000) throw new Error('图片过长（' + h + 'px），请减少勾选内容后重试');
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  let y = 0;
  imgs.forEach(im => { ctx.drawImage(im, 0, y); y += im.naturalHeight; });
  return { url: cv.toDataURL('image/png'), w, h };
}

function closeFwdPreview() {
  $('#fwdPreviewModal').classList.add('hidden');
  $('#fwdPreviewBody').innerHTML = '';
  FWD.dataUrl = '';
}
/* 点「图片转发」：不再弹选项，直接生成「主楼 + 最多赞的 10 条回复」并复制到剪贴板 */
async function forwardQuick(tid) {
  tid = tid || activeTid;
  if (!tid) { toast('请先打开一个帖子'); return; }
  if (FWD.busy) return;
  FWD.busy = true;
  const btn = document.querySelector('#fwdImgBtn');
  const oldLabel = btn ? btn.textContent : '';
  if (btn) btn.textContent = '🖼 生成中…';
  /* 全程「正在生成」提示：不设短超时，生成结束后由后续 toast 覆盖 */
  toast('正在生成转发图…首次生成要等图片下载完，请稍候', 300000);
  const t0 = Date.now();
  try {
    const data = await forwardPosts(tid);
    let html = buildForwardHtml(tid, { op: true, top: true, qr: true }, data.posts, data.meta, data.users, data.rows);
    /* 提速：先把正文里的图片并发预热进会话 HTTP 缓存（截图窗口与主窗口共用同一缓存），
     * 之前最慢的一步是隐藏窗口里等图片逐张下载完 */
    const srcs = Array.from(new Set(((html.match(/<img[^>]+?src="(https?:\/\/[^"]+)"/g) || [])
      .map(s => s.replace(/^.*?src="/, '').replace(/"$/, '')))));
    if (srcs.length) {
      await Promise.allSettled(srcs.slice(0, 60).map(u => window.nga.fetch(u, { raw: true }).catch(() => null)));
    }
    /* 宽图分类：测出每张图的自然尺寸，静态大图所在楼层标 fwd-wide 拉宽到两边 */
    let html2 = html;
    try {
      const sizes = await measureFwdImgs(srcs);
      /* 有了尺寸再建一遍：紧跟文字的大图也要独立成图片块，不能塞进文字气泡 */
      html = buildForwardHtml(tid, { op: true, top: true, qr: true }, data.posts, data.meta, data.users, data.rows, sizes);
      html2 = fwdWideMark(html, sizes);
    } catch (e) { html2 = html; }
    const r = await window.nga.captureLongHtml({
      /* lazy 图在截图窗口视口外永远不会触发加载，只能干等超时——全部改成 eager */
      html: html2.replace(/loading="lazy"/g, 'loading="eager"').replace(/decoding="async"/g, 'decoding="sync"'),
      width: 760
    });
    if (!r || !r.ok) throw new Error((r && r.error) || '长图渲染失败');
    const merged = await stitchSlices(r.slices, r.sizes);
    FWD.dataUrl = merged.url;
    FWD.tid = tid;
    const img = new Image();
    img.src = merged.url;
    $('#fwdPreviewBody').innerHTML = '';
    $('#fwdPreviewBody').appendChild(img);
    $('#fwdPreviewSub').textContent = `宽 ${merged.w}px · 高 ${merged.h}px` +
      (r.truncated ? ' · 内容过长已截断' : '') + ` · 生成用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`;
    $('#fwdPreviewModal').classList.remove('hidden');
    $('#fwdPreviewBody').scrollTop = 0;   // 每次打开都回到长图顶部（display:none 期间旧滚动偏移不会被清零）
    const ok = await window.nga.copyImageData(FWD.dataUrl);
    toast(ok ? '已复制图片，可直接粘贴发送' : '图片已生成，复制失败，可点「再复制一次」', ok ? 2600 : 4200);
    LOGX('info', 'fwd', '生成并复制转发图片', { tid, height: r.height, slices: r.slices.length, ms: Date.now() - t0, copied: !!ok });
  } catch (err) {
    toast('生成失败：' + (err && err.message ? err.message : err), 4200);
    LOGX('warn', 'fwd', '生成转发图片失败', { tid, error: String(err && err.message || err) });
  } finally {
    FWD.busy = false;
    if (btn) btn.textContent = oldLabel || '🖼 图片转发';
  }
}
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
/* 一键转发微信：把图片交给系统分享（直连微信包名，未装则弹分享面板） */
$('#fwdWechatBtn').addEventListener('click', async () => {
  if (!FWD.dataUrl) { toast('图片还没生成好'); return; }
  const title = ($('.c-title') && $('.c-title').textContent || '帖子').slice(0, 24).replace(/[\\/:*?"<>|]/g, ' ');
  const btn = $('#fwdWechatBtn');
  btn.disabled = true;
  try {
    const r = await window.nga.shareImage({ dataUrl: FWD.dataUrl, name: `Navega-${title}-${FWD.tid || ''}.png` });
    if (r && r.ok) toast('已调起微信，选择聊天发送即可', 2600);
    else toast('转发失败：' + ((r && r.error) || '未找到可用的分享应用'), 3600);
  } catch (e) {
    toast('转发失败：' + (e && e.message || e));
  }
  btn.disabled = false;
});

