/* format.js —— BBCode→HTML 转换域（v1.0.83 A第1轮自 renderer.js 搬入，逐字原样） */
const SMILE_BASE = 'https://img4.nga.cn/ngabbs/post/smile/';

function fmtTime(ts) {
  if (!ts) return '';
  // 兼容：Unix 秒 / 毫秒 / "2026-12-02 17:04" 字符串（截断数据里常见），避免出现 NaN-NaN-NaN
  let sec = Number(ts);
  if (!isFinite(sec)) {
    const m = String(ts).match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{1,2})/);
    if (!m) return '';
    sec = Math.floor(new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() / 1000);
  } else if (sec > 1e12) {
    sec = Math.floor(sec / 1000);
  }
  const d = new Date(sec * 1000);
  if (isNaN(d.getTime())) return '';
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const hm = `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return d.getFullYear() === now.getFullYear() ? hm : `${d.getFullYear()}-${hm}`;
}
/* NGA 的 alterinfo（楼层被编辑过才有）原始形如「[E1796610328 0 0]\t」，
 * 直接输出就是一串没意义的方括号数字。E 后面那个是最后编辑时间戳，
 * 这里解析成「10:25 编辑」；跨天补日期，解析不出来就返回空串（宁可不显示，
 * 也不把原始串露出来）。多段时取最后（最大）那个时间。
 * 传入 postTs 时：编辑与发帖同一天就不重复写日期（只写「23:47 编辑」），
 * 这样既好读，也能在 320dp 窄屏塞进底栏一行。 */
function fmtAlter(info, postTs) {
  const s = String(info == null ? '' : info);
  const ts = [];
  const re = /\[\s*E?(\d{9,11})\b[^\]]*\]/g;
  let m;
  while ((m = re.exec(s)) !== null) ts.push(Number(m[1]));
  if (!ts.length) {
    const bare = s.replace(/[\[\]\s]/g, '').replace(/^E/i, '');
    if (!/^\d{9,11}$/.test(bare)) return '';
    ts.push(Number(bare));
  }
  const sec = Math.max.apply(null, ts);
  const d = new Date(sec * 1000);
  if (isNaN(d.getTime()) || sec < 1e9) return '';
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  /* 发帖时间（可能是秒 / 毫秒 / "2026-12-06 21:10" 字符串），用来判断是否同一天 */
  let pd = null;
  {
    let n = Number(postTs);
    if (isFinite(n) && n > 1e9) {
      if (n > 1e12) n = Math.floor(n / 1000);
      pd = new Date(n * 1000);
    } else if (typeof postTs === 'string' && postTs) {
      const pm = postTs.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{1,2})/);
      if (pm) pd = new Date(+pm[1], +pm[2] - 1, +pm[3], +pm[4], +pm[5]);
    }
    if (pd && isNaN(pd.getTime())) pd = null;
  }
  const sameAsPost = !!pd && pd.getFullYear() === d.getFullYear() && pd.getMonth() === d.getMonth() && pd.getDate() === d.getDate();
  if (sameDay || sameAsPost) return `${hm} 编辑`;
  const md = `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`;
  return d.getFullYear() === now.getFullYear() ? `${md} 编辑` : `${d.getFullYear()}-${md} 编辑`;
}
function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
/* 只解常见 HTML 实体（NGA 的 subject 里常有 &#39; &amp; 等）。
 * 不用 innerHTML 解析，避免正文里裸的 < > 被当标签吞掉 */
function decodeLite(s) {
  return String(s == null ? '' : s).replace(/&(amp|lt|gt|quot|apos|nbsp|#0*\d{1,7}|#[xX][0-9a-fA-F]{1,6});/g, (m, g) => {
    if (g === 'amp') return '&';
    if (g === 'lt') return '<';
    if (g === 'gt') return '>';
    if (g === 'quot') return '"';
    if (g === 'apos') return "'";
    if (g === 'nbsp') return ' ';
    const code = (g[1] === 'x' || g[1] === 'X') ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
    if (!code || code > 0x10ffff) return m;
    try { return String.fromCodePoint(code); } catch (e) { return m; }
  });
}
/* 标题里的 [板块名]/[分类] 前缀做减浅显示，与正文标题区分 */
function fmtSubject(s) {
  const str = esc(decodeLite(s || '(无标题)'));
  return str.replace(/^\[([^\[\]]{1,24})\]/, '<span class="title-tag">[$1]</span>');
}

/* ---------- 匿名 ID 转换（官方算法，5 组测试向量验证） ---------- */
const ANONY_T1 = '甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥';
const ANONY_T2 = '王李张刘陈杨黄吴赵周徐孙马朱胡林郭何高罗郑梁谢宋唐许邓冯韩曹曾彭萧蔡潘田董袁于余叶蒋杜苏魏程吕丁沈任姚卢傅钟姜崔谭廖范汪陆金石戴贾韦夏邱方侯邹熊孟秦白江阎薛尹段雷黎史龙陶贺顾毛郝龚邵万钱严赖覃洪武莫孔汤向常温康施文牛樊葛邢安齐易乔伍庞颜倪庄聂章鲁岳翟殷詹申欧耿关兰焦俞左柳甘祝包宁尚符舒阮柯纪梅童凌毕单季裴霍涂成苗谷盛曲翁冉骆蓝路游辛靳管柴蒙鲍华喻祁蒲房滕屈饶解牟艾尤阳时穆农司卓古吉缪简车项连芦麦褚娄窦戚岑景党宫费卜冷晏席卫米柏宗瞿桂全佟应臧闵苟邬边卞姬师和仇栾隋商刁沙荣巫寇桑郎甄丛仲虞敖巩明佘池查麻苑迟邝';
function anonyName(hex) {
  try {
    const v = (x) => parseInt(x, 16);
    let s = '';
    s += ANONY_T1.charAt(v('0x0' + hex.charAt(0)));
    s += ANONY_T2.charAt(v('0x' + hex.substr(1, 2)));
    s += ANONY_T2.charAt(v('0x' + hex.substr(3, 2)));
    s += ANONY_T1.charAt(v('0x0' + hex.charAt(6)));
    s += ANONY_T2.charAt(v('0x' + hex.substr(7, 2)));
    s += ANONY_T2.charAt(v('0x' + hex.substr(9, 2)));
    return s;
  } catch (e) { return ''; }
}
function prettyName(n) {
  const s = String(n == null ? '' : n);
  /* NGA 匿名楼层实际写作 #anony_<hash>（带前导 #），以前只认不带 # 的，
   * 导致整串哈希被当成昵称原样显示成「乱码」。两种写法都转成中文匿名昵称 */
  const m = s.match(/^#?anony_([0-9a-f]{16,})$/i);
  if (m) return anonyName(m[1]) || '匿名用户';
  return s;
}

/* ---------- 用户标签 ---------- */
function getUserTags() { return JSON.parse(localStorage.getItem('ngaUserTags') || '{}'); }
function saveUserTags(t) { localStorage.setItem('ngaUserTags', JSON.stringify(t)); }
function tagsOf(uid) { return getUserTags()[String(uid)] || []; }
function tagChipsHtml(uid) {
  const tags = tagsOf(uid);
  if (!tags.length) return '';
  return tags.map(t => `<span class="tag-chip">${esc(t)}</span>`).join('');
}


/* 顶层图片显示：摸鱼模式下变占位符，点击弹出查看 */
function imgHtml(src) {
  /* 统一走 fixNgaImgUrl：老帖里 http://img.nga.178.com 这类死域名会被换到 img.nga.cn，
     否则加载不出来只剩一个破损图片图标（正文末尾的旧表情最常见） */
  const u = fixNgaImgUrl(src);
  /* [img] 里贴的也可能是表情图片地址：渲染时就定性打标（data-kind + nga-smile class），
   * 后面排版不用再猜；class 也带上，表情缩放规则才生效，和官方表情显示一样大 */
  const kind = isSmileUrl(u) ? 'smile' : 'photo';
  const cls = kind === 'smile' ? 'nga-img nga-smile' : 'nga-img';
  if (fishOn('imgPh')) {
    return `<span class="img-ph" data-kind="${kind}" data-imgsrc="${esc(u)}" title="点击查看图片">【图片】</span>`;
  }
  return `<img class="${cls}" data-kind="${kind}" src="${esc(u)}" referrerpolicy="no-referrer" loading="lazy" decoding="async">`;
}

/* 找最后一个「完整闭合的值」的位置：用它截断可以丢掉被切了一半的楼层对象，
 * 避免出现「没有 content / 没有 lou / 时间是字符串」的残缺楼层（v2.3 修复） */
function lastSafeCut(s) {
  let inStr = false, esc = false, last = -1;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '}' || ch === ']') last = i + 1;
  }
  return last;
}
function tryRepairJson(s) {
  if (!s || !s.startsWith('{')) return null;
  const closeTail = (t) => {
    // 补齐被截断的括号（字符串外统计）
    const stack = [];
    let inStr = false, esc = false;
    for (const ch of t) {
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === '{' || ch === '[') stack.push(ch);
      else if (ch === '}' || ch === ']') stack.pop();
    }
    while (stack.length) t += stack.pop() === '{' ? '}' : ']';
    return t;
  };
  const tidy = (t) => t.replace(/,\s*$/, '').replace(/"[^"]*"\s*:\s*$/, '').replace(/,\s*$/, '');
  const attempt = (t) => {
    try {
      const j = JSON.parse(closeTail(t));
      return j && (j.data || j.error) ? j : null;
    } catch (e) { return null; }
  };
  // 1) 优先在最后一个完整值处截断（保留所有完整楼层，丢弃残缺楼层）
  const cut = lastSafeCut(s);
  if (cut > 0) {
    const r = attempt(tidy(s.slice(0, cut)));
    if (r) return r;
  }
  // 2) 退化：按最后一个未闭合字符串截断
  let inStr = false, esc = false, qStart = -1;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; qStart = i; }
  }
  let t = (inStr && qStart >= 0) ? s.slice(0, qStart) : s;
  t = tidy(t);
  const r1 = attempt(t);
  if (r1) return r1;
  const base = t;
  for (let i = 1; i <= 300; i++) {
    const r = attempt(tidy(base.slice(0, base.length - i)));
    if (r) return r;
  }
  return null;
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
function smileFile(group, name) {
  const S = window.NGA_SMILES || {};
  const g = S[group];
  if (g && g.map && g.map[name]) return g.map[name];
  return null;
}
function smileHtml(group, name) {
  // 问题7：隐藏表情包时用文字表达代替（如 [笑]）
  if (fishOn('noSmile')) return `<span class="nga-smile-txt" data-kind="smile">[${esc(name)}]</span>`;
  const f = smileFile(group, name);
  if (f) return `<img class="nga-smile" data-kind="smile" src="${SMILE_BASE}${f}" referrerpolicy="no-referrer" loading="lazy">`;
  return null;
}

/* ---------- 表情白名单（NGA 官方表情是定量的，共 7 组） ----------
 * 由 smiles.js 的 NGA_SMILES 现场摊平成「文件名集合」，判图时按地址反查：
 * 命中就是表情，不命中就是帖子图片。比按尺寸猜可靠 —— 尺寸要等图片加载，
 * 懒加载期间长图会被误判成表情塞进文字气泡（48056562 一楼那种）。
 * 有人把表情图片地址直接写在 [img] 里（老帖常见 img.nga.178.com/ngabbs/post/smile/…），
 * 路径和文件名两条都能认出来。 */
const SMILE_PATH_RE = /\/ngabbs\/post\/smile\/|\/post\/smile\/|\/smilies\//i;
let _smileFileSet = null;
function smileFileSet() {
  if (_smileFileSet) return _smileFileSet;
  const set = new Set();
  const all = window.NGA_SMILES || {};
  for (const g in all) {
    const map = all[g] && all[g].map;
    for (const k in (map || {})) set.add(String(map[k]).toLowerCase());
  }
  _smileFileSet = set;
  return set;
}
/* 是否表情：官方表情目录 / 表情文件名白名单 */
function isSmileUrl(u) {
  const s = String(u == null ? '' : u);
  if (!s) return false;
  if (SMILE_PATH_RE.test(s)) return true;
  const base = (s.split(/[?#]/)[0].split('/').pop() || '').toLowerCase();
  return !!base && smileFileSet().has(base);
}

/* ---------- 图片 vs 表情：统一判据（帖子页 chatifyBody 与转发图 fwdChatifyBlocks 共用）---------
 * 之前只靠「段首 + 尺寸 ≤200」猜，两个方向都会错：
 *   段首的表情被切成独立图片块（看着像跑出聊天框）；懒加载未完成的长图被当表情塞进气泡。
 * 现在按来源定性，尺寸只做兜底：
 *   1) [s:组:名] 或 data-kind="smile" → 表情；
 *   2) 地址命中表情白名单 → 表情；
 *   3) 其余 → 图片，永远独立成块（长图为常态，不等加载就知道）；
 *   4) 兜底：量出来不超过 SMILE_MAX_PX 的小图，是用户拿 [img] 贴的「表情包」，
 *      仍归表情，留在气泡里行内排（加载完由 inlineTinyImg 把它搬回气泡）。 */
const SMILE_MAX_PX = 200;
/* 把一张图正式标记为表情：data-kind + class 双标。
 * 官方表情生成时就带标记；[img] 贴的老表情包图（附件小图）在判据命中时才补标。
 * 补标后样式层按表情缩放（.nga-smile 的 em 高度），和官方表情显示一样大，
 * 也不再参与图片宽度适配/拉宽——新旧表情包大小从此统一。 */
function markSmile(img) {
  if (!img || !img.classList || !img.setAttribute) return;
  img.setAttribute('data-kind', 'smile');
  img.classList.add('nga-smile');
}
function ngaImgKind(im, size) {
  if (!im) return 'photo';
  const cls = im.classList;
  if (cls && cls.contains('nga-smile')) return 'smile';
  if (im.getAttribute && im.getAttribute('data-kind') === 'smile') return 'smile';
  if (isSmileUrl(im.getAttribute ? (im.getAttribute('src') || im.src || '') : '')) { markSmile(im); return 'smile'; }
  let w = 0, h = 0;
  if (size) { w = size.w | 0; h = size.h | 0; }
  if (!w || !h) { w = im.naturalWidth | 0; h = im.naturalHeight | 0; }
  if (w && h && Math.max(w, h) <= SMILE_MAX_PX) { markSmile(im); return 'smile'; }
  return 'photo';
}
/* 老帖里的图片域名已经停用：img.nga.178.com 现在 DNS 直接 NXDOMAIN（不是 404），
 * *.ngacn.cc 同理。正文里凡是这个域名的表情/附件都会显示成破损图片图标。
 * 路径结构与 img.nga.cn 完全一致（/attachments/…），换域名即可正常加载（实测 200）。
 * 顺带把 http:// 升到 https://：正文里大量 http 老地址，在 https 页面下会被当混合内容拦掉。 */
function fixNgaImgUrl(u) {
  let s = String(u == null ? '' : u).replace(/\\/g, '/').trim();
  s = s.replace(/^(?:https?:)?\/\/(?:[^/]+\.)?(?:nga\.178\.com|ngacn\.cc)\//i, 'https://img.nga.cn/');
  if (/^\/\/(?:[^/]+\.)?nga\.cn\//i.test(s)) s = 'https:' + s;
  else if (/^http:\/\/(?:[^/]+\.)?nga\.cn\//i.test(s)) s = s.replace(/^http:/i, 'https:');
  return s;
}
/* NGA 正文里的图片 URL 常带缩略图后缀（.medium.jpg / .thumb.jpg / .640x0.jpg 等），
 * 网页版靠 JS 换成原图；第三方客户端必须自己去掉，否则显示和点开都是模糊小图
 * （实测 .medium.jpg=640px，原图 .webp=2970px）。
 * 只处理 NGA 自身图片（相对路径或 img.nga.cn 域名），外链图片原样保留。 */
function stripNgaThumb(u) {
  let s = fixNgaImgUrl(u);
  const isNga = /^\.?\//.test(s) || /^https?:\/\/(?:[^/]+\.)?nga\.cn\//i.test(s);
  if (!isNga) return s;
  return s
    .replace(/\.(medium|thumb|small|big)\.(jpg|jpeg|png|gif|webp)(?=$|[?#])/i, '')
    .replace(/\.\d+x\d+\.(jpg|jpeg|png|gif|webp)(?=$|[?#])/i, '');
}
function absImg(u) {
  let src = stripNgaThumb(u);
  if (/^https?:\/\//i.test(src)) return src;
  src = src.replace(/^\.\//, '').replace(/^\/+/, '');
  return 'https://img.nga.cn/attachments/' + src;
}
/* NGA 的 read.php JSON 会被服务端截断（根因见 loadThreadData 注释），网页版 HTML 永远完整。
 * 网页里的 #postcontentN 放的是 BBCode 源码（class 是 ubbcode），浏览器靠 JS 渲染，
 * 所以这里把 <br> 还原成换行、剥掉外层标签后交回 BBCode 渲染器，图片/引用/颜色全都还在。 */
function extractUbb(el) {
  if (!el) return '';
  let s = el.innerHTML
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, '');
  return decodeEntities(s);
}
/* 视频附件：NGA 客户端上传的视频以 [flash=video]xxx.mp4[/flash] 形式出现在正文里，
 * 以前被当成普通 BBCode 丢掉，只剩一行路径文字（网页版能播、客户端不显示）→ 现在直接内嵌播放器 */
function videoHtml(src) {
  return `<video class="nga-video" controls preload="none" playsinline src="${esc(src)}"></video>` +
    `<a class="video-fallback" data-href="${esc(src)}" href="javascript:void 0">▶ 视频播不了？用浏览器打开</a>`;
}
const VIDEO_RE = /\.(?:mp4|m4v|webm|mov|avi)(?:\?|#|$)/i;

function convertNGA(raw) {
  if (raw == null) return '';
  let t = String(raw);
  t = t.replace(/<script[\s\S]*?<\/script>/gi, '')
       .replace(/<style[\s\S]*?<\/style>/gi, '')
       .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '');
  t = t.replace(/<br\s*\/?>/gi, '\x00BR\x00');
  t = t.replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  t = t.replace(/\x00BR\x00/g, '<br>');
  t = t.replace(/&amp;(gt|lt|quot|#\d+|#x[0-9a-f]+|nbsp);/gi, '&$1;');
  // 引用回复头（带 pid，可跳转）：兼容 [pid=X] 与 [pid=X,Y,Z]；
  // 真实写法是 [b]Reply to [pid=…]Reply[/pid] Post by [uid=…]名[/uid] (时间)[/b]，
  // 前面的 [b]Reply to 和 pid 里的 Reply 都必须吃掉，否则正文会残留一股 "Reply to"
  t = t.replace(/(?:\[b\]\s*)?(?:Reply\s*to\s*|Reply\s*)?\[pid=(\d+)(?:,(\d+))?(?:,(\d+))?[^\]]*\]\s*(?:Reply(?:\s*to)?|引用)?\s*\[\/pid\]\s*(?:\[b\])?\s*(?:Reply\s*(?:to\s*)?)?Post\s*by\s*\[uid=(\d+)\]([\s\S]*?)\[\/uid\]\s*\(([^)]*)\)\s*:?\s*(?:\[\/b\])?(?:<br>\s*)*/gi,
    (m, pid, rtid, rlou, uid, name, date) => {
      // [pid=X,tid,lou]：第三段是楼层号，第二段是主题 tid → 可精确跳到引用楼层
      /* 无论有没有 tid 都带上被回复楼层的 pid —— 补预览、点「跳到该楼层」都靠它；
         原来只有无 tid 分支才输出 data-qpid，导致带 tid 的回复头拿不到被回复楼层。 */
      const attr = ` data-qpid="${pid}"` + (rtid ? ` data-rtid="${rtid}" data-rlou="${rlou || 0}"` : '') + ` data-ruid="${uid}"`;
      return `<span class="q-who${rtid ? ' q-ref' : ''}"${attr}>回复 <b>${name}</b><span class="q-jump">↗ 跳到该楼层</span></span>`;
    });
  // 引用楼层头：[tid=123]Topic[/tid] [b]Post by [uid=..]name[/uid] (时间)[/b]  → 可跳转引用头（合并为一行）
  t = t.replace(/(?:\[b\]\s*)?(?:Reply\s*to\s*)?\[tid=(\d+)\](?:Topic|主题)\[\/tid\]\s*(?:\[b\])?\s*(?:Reply\s*(?:to\s*)?)?Post\s*by\s*\[uid=(\d+)\]([\s\S]*?)\[\/uid\]\s*\(([^)]*)\)\s*:?\s*(?:\[\/b\])?(?:<br>\s*)*/gi,
    (m, tid, uid, name, date) =>
      `<span class="q-who q-ref" data-rtid="${tid}" data-ruid="${uid}">引用 <b>${name}</b><span class="q-jump">↗ 跳转楼层</span></span>`);
  t = t.replace(/\[tid=(\d+)\](?:Topic|主题)\[\/tid\]/gi, (m, tid) =>
    `<span class="q-who q-ref" data-rtid="${tid}">引用主题<span class="q-jump">↗ 跳转楼层</span></span>`);
  // @用户
  t = t.replace(/\[uid=\d+\]([\s\S]*?)\[\/uid\]/gi, (m, n) => `<span class="nga-at">@${n}</span>`);
  // 引用块（嵌套展开）
  // 收紧引用标记前后的换行/空行，避免引用块与正文之间出现大片空白
  t = t.replace(/\[\/(quote|reply)\]\s*(?:<br>\s*)+/gi, '[/$1]');
  t = t.replace(/(?:<br>\s*)+\s*\[(quote|reply)([=\]])/gi, '[$1$2');
  t = t.replace(/\s*(?:<br>\s*)+\s*\[\/(quote|reply)\]/gi, '[/$1]');
  for (let i = 0; i < 6; i++) {
    t = t.replace(/\[quote=([^\]]*)\]((?:(?!\[quote|\[\/quote\])[\s\S])*)\[\/quote\]/gi,
      (m, head, body) => `<span class="nga-quote"><span class="q-head">引用 ${head.split(',')[0] || ''}</span>${body.replace(/^(?:\s|<br>)+/, '').replace(/(?:\s|<br>)+$/, '')}</span>`);
    t = t.replace(/\[quote\]([\s\S]*?)\[\/quote\]/gi, (m, body) => {
      body = body.replace(/^(?:\s|<br>)+/, '').replace(/(?:\s|<br>)+$/, '');
      // q-who 已含「引用 xxx」信息，直接合并进同一行，不再单独生成 q-head
      if (/<span class="q-who/.test(body)) return `<span class="nga-quote">${body}</span>`;
      return `<span class="nga-quote"><span class="q-head">引用</span>${body}</span>`;
    });
    t = t.replace(/\[reply\]([\s\S]*?)\[\/reply\]/gi,
      '<span class="nga-quote"><span class="q-head">回复</span>$1</span>');
    if (!/\[quote|\[reply/.test(t)) break;
  }
  t = t.replace(/\[collapse(?:=[^\]]*)?\]([\s\S]*?)\[\/collapse\]/gi,
    '<details class="nga-collapse"><summary>展开折叠内容</summary>$1</details>');
  // NGA 官方表情图：[s:组:名字] / [s:名字]
  t = t.replace(/\[s:([a-z0-9]+):([^\]\[\s]{1,24})\]/gi, (m, g, n) =>
    smileHtml(g.toLowerCase(), n.trim()) || EMOJI[n.trim()] || '🙂');
  t = t.replace(/\[s:([^\]:\[\]]{1,24})\]/gi, (m, n) => {
    n = n.trim();
    for (const g in (window.NGA_SMILES || {})) {
      const h = smileHtml(g, n);
      if (h) return h;
    }
    return EMOJI[n] || '🙂';
  });
  /* 有些楼层直接写 [哭1]、[doge] 这种省掉 s: 的老写法：只认表情表里有的名字，其余原样保留 */
  t = t.replace(/\[([^\s\[\]<>]{1,10})\]/g, (m, n) => EMOJI[n] || m);
  t = t.replace(/\[img(?:=[^\]]*)?\](.*?)\[\/img\]/gi, (m, u) => {
    const src = absImg(u.trim());
    if (VIDEO_RE.test(src)) return videoHtml(src); // 少数视频被包在 [img] 里
    return imgHtml(src);
  });
  t = t.replace(/(^|[\s>(])((?:https?:\/\/)[^\s<>()\u4e00-\u9fff]+(?:\.(?:png|jpe?g|gif|webp))(?:\?[^\s<>()\u4e00-\u9fff]*)?)/gi,
    (m, p, u) => `${p}${imgHtml(u)}`);
  // 视频：[flash=video]path.mp4[/flash] / [video]…[/video] / 裸 mp4 路径
  t = t.replace(/\[flash(?:=[^\]]*)?\]([\s\S]*?)\[\/flash\]/gi, (m, inner) => {
    const raw = String(inner).replace(/(?:<br>|\s)+/gi, '').trim();
    if (!raw) return '';
    if (VIDEO_RE.test(raw)) return videoHtml(absImg(raw));
    return '';
  });
  t = t.replace(/\[video(?:=[^\]]*)?\]([\s\S]*?)\[\/video\]/gi, (m, inner) => {
    const raw = String(inner).replace(/(?:<br>|\s)+/gi, '').trim();
    if (VIDEO_RE.test(raw)) return videoHtml(absImg(raw));
    return '';
  });
  t = t.replace(/(^|[\s>(])((?:\.\/|\/)?[^\s<>"'<>]+\.(?:mp4|m4v|webm)(?:[?#][^\s<>"']*)?)/gi,
    (m, p, u) => `${p}${videoHtml(absImg(u))}`);
  t = inlineTags(t);
  // 兜底：NGA 历史帖里常有写错/不配对的 BBCode（如 [b] 与 [/b] 被引用头吃掉），
  // 再跑一遍行内标签，最后把剩下的已知标签全部抹掉，保证正文里不会露出 [xxx] 原文
  t = inlineTags(t);
  t = t.replace(/\[\/?(?:b|i|u|del|s|color|size|font|align|center|left|right|quote|reply|collapse|url|img|flash|video|list|td|tr|table|pid|uid|tid|h|code|indent|album|br|hr|sup|sub|tt|pre)(?:=[^\]]{0,300})?\]/gi, '');
  t = t.replace(/\[\*\]/g, '· ');
  t = t.replace(/\[s:[^\]\[]{0,40}\]/gi, '');
  // 收敛连续空行：3 个及以上 <br> 收敛为 2 个（最多保留一个空行，间距适中）
  t = t.replace(/(?:<br>\s*){3,}/gi, '<br><br>');
  return t;
}
/* 行内 BBCode（可重复调用，已转换过的 HTML 不受影响） */
function ngaAbsUrl(u) {
  const href = String(u || '').replace(/<br\s*\/?>/gi, '').trim();
  if (!href) return '';
  if (/^(?:https?:)?\/\//i.test(href)) return href.replace(/^\/\//, 'https://');
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return '';   // javascript: 等一律拒绝
  return 'https://bbs.nga.cn' + (href.startsWith('/') ? '' : '/') + href;
}
function inlineTags(t) {
  t = t.replace(/\[url=([^\]]+)\]([\s\S]*?)\[\/url\]/gi, (m, u, x) => {
    const href = ngaAbsUrl(u);
    if (!href) return x || '';
    return `<a class="nga-link" data-href="${esc(href)}" href="javascript:void 0">${x || esc(href)}</a>`;
  });
  t = t.replace(/\[url\]\s*([^\[\]\s]+)\s*\[\/url\]/gi, (m, u) => {
    const href = ngaAbsUrl(u);
    return href ? `<a class="nga-link" data-href="${esc(href)}" href="javascript:void 0">${esc(href)}</a>` : '';
  });
  t = t.replace(/\[color=([#a-zA-Z0-9]+)\]([\s\S]*?)\[\/color\]/gi, (m, c, body) => {
    // NGA 的 bg* 是背景色写法（bgdarkblue 等），这里按文字色近似处理
    const name = /^bg([a-z]+)$/i.test(c) ? c.slice(2) : c;
    return /^#[0-9a-f]{3,8}$/i.test(name) || /^[a-z]{3,20}$/i.test(name)
      ? `<span style="color:${name}">${body}</span>` : body;
  });
  // 字号：NGA 用户常写 [size=120%]（相对字号，跟随设置里的正文字号缩放），
  // 也有 [size=150%] / [size=14px] / [size=3] 等写法，统一换算
  t = t.replace(/\[size=([\d.]+)\s*(%|px|em|pt|rem)?\]([\s\S]*?)\[\/size\]/gi, (m, v, unit, body) => {
    const n = parseFloat(v);
    if (!isFinite(n) || n <= 0) return body;
    const u = (unit || '').toLowerCase();
    let css;
    if (u === '%') css = (Math.min(n, 300) / 100).toFixed(2) + 'em';
    else if (u === 'em' || u === 'rem') css = Math.min(n, 3) + 'em';
    else if (u === 'pt') css = Math.min(n, 40) + 'pt';
    else css = Math.min(n, 48) + 'px';   // px 或纯数字
    return `<span style="font-size:${css}">${body}</span>`;
  });
  t = t.replace(/\[b\]([\s\S]*?)\[\/b\]/gi, '<b>$1</b>');
  t = t.replace(/\[i\]([\s\S]*?)\[\/i\]/gi, '<i>$1</i>');
  t = t.replace(/\[u\]([\s\S]*?)\[\/u\]/gi, '<u>$1</u>');
  t = t.replace(/\[del\]([\s\S]*?)\[\/del\]/gi, '<del>$1</del>');
  t = t.replace(/\[align=(left|center|right)\]([\s\S]*?)\[\/align\]/gi, '<div style="text-align:$1">$2</div>');
  return t;
}

const _entityBox = document.createElement('textarea');
function decodeEntities(s) { _entityBox.innerHTML = String(s == null ? '' : s); return _entityBox.value; }

function stripBBCode(s) {
  return String(s == null ? '' : s)
    .replace(/\[\/?[a-zA-Z][^\]]*\]/g, ' ')
    .replace(/\[s:[\s\S]*?\]/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}
