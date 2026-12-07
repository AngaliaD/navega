/* images.js —— 图片域：缩放 / 长图查看器 / 列表预览（v1.0.83 A第3轮自 renderer.js 搬入，逐字原样） */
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
        /* 手机版：图放在标题下方、作者行上方（桌面版是右侧绝对定位，走 appendChild） */
        const _meta = item.querySelector('.t-meta');
        if (_meta) item.insertBefore(img, _meta); else item.appendChild(img);
      };
      if (cached) { apply(cached); return; }
      previewQueue.push({ tid, apply });
      previewWorker();
    });
  }, { root: listEl, rootMargin: '200px 0px' });
  listEl.querySelectorAll('.thread-item:not(.subforum)').forEach(el => previewIO.observe(el));
}

/* ---------- 图片查看器 ---------- */
/* 取原图地址：去掉 NGA 缩略图后缀（.medium.jpg 等）与缩略图查询参数 */
function originalImageSrc(src) {
  if (!src) return src;
  const clean = stripNgaThumb(src);
  try {
    const u = new URL(clean, location.href);
    u.searchParams.delete('thumb');
    u.searchParams.delete('w');
    u.searchParams.delete('h');
    return u.toString();
  } catch (e) { return clean; }
}
/* ===== 图片查看器 v1.0.11 =====
 * 重做原因：旧实现用「面板尺寸 × 缩放 + 偏移」两层几何，面板尺寸又依赖 img.offsetWidth，
 * 而 img 受 max-width 约束 —— 缩放时尺寸反复回馈，捏合锚点公式也没算面板居中，
 * 结果图片乱飘、手指稍微一动就跑很远。
 * 新做法：面板固定铺满视口（纯容器，不参与几何），图片只算一次基准尺寸（fit 视口），
 * 之后所有手势都只改 img 的 translate + scale，锚点用「屏幕点 → 图片内坐标」反算，
 * 数学上严格跟手，且不触发任何重排。 */
let lbScale = 1;
let lbX = 0, lbY = 0;            /* 平移（屏幕中心为原点） */
let lbList = [], lbIdx = -1;     /* 同楼层图片列表 + 当前序号 */
let lbBaseW = 0, lbBaseH = 0;    /* 图片基准显示尺寸（fit 后，只算一次） */
let lbMoved = false;             /* 本次手势是否发生过移动（防误触发关闭） */
let lbGesture = null;
let lbClosedAt = 0;              /* 关闭时刻：拦掉关闭点按合成的穿透 click（防查看器闪一下） */

function lbVpW() { return window.innerWidth; }
function lbVpH() { return window.innerHeight; }
function lbCenter() { return { x: lbVpW() / 2, y: lbVpH() / 2 }; }
function lbClampScale(v) { return Math.max(0.7, Math.min(6, v)); }
function lbApply(animate) {
  const img = $('#lightboxImg');
  if (!img) return;
  img.style.transition = animate ? 'transform .16s cubic-bezier(.22,.61,.36,1)' : 'none';
  img.style.transform = `translate3d(${lbX.toFixed(1)}px, ${lbY.toFixed(1)}px, 0) scale(${lbScale.toFixed(4)})`;
}
function lbClampOff() {
  const c = lbCenter();
  /* 图片放大到超出视口时才有可平移空间；没超出就锁在中间，避免「一碰就跑」 */
  const availX = Math.max(0, lbBaseW * lbScale - lbVpW());
  const availY = Math.max(0, lbBaseH * lbScale - lbVpH());
  lbX = Math.max(-availX / 2, Math.min(availX / 2, lbX));
  lbY = Math.max(-availY / 2, Math.min(availY / 2, lbY));
  return c;
}
/* 以某个屏幕点为锚点缩放（锚点下的图片内容保持不动） */
function lbZoomAt(px, py, nextScale, animate) {
  const c = lbCenter();
  const s0 = lbScale;
  const s1 = lbClampScale(nextScale);
  if (!lbBaseW) return;
  const ux = (px - c.x - lbX) / s0;
  const uy = (py - c.y - lbY) / s0;
  lbScale = s1;
  lbX = px - c.x - ux * s1;
  lbY = py - c.y - uy * s1;
  lbClampOff();
  lbApply(!!animate);
}
function setLbScale(v) {
  const c = lbCenter();
  lbZoomAt(c.x, c.y, v, true);
}
function lbFitSize(nw, nh) {
  /* 左右各留 5px（原来是各 10px）：宽图点开后基本贴满屏宽，只留一道细缝 */
  const vw = Math.max(220, lbVpW() - 10);
  const vh = Math.max(220, lbVpH() - 92);
  const k = Math.min(1, vw / nw, vh / nh);   /* 小图不放大，大图缩到完整可见 */
  return { w: Math.max(1, Math.round(nw * k)), h: Math.max(1, Math.round(nh * k)) };
}
function lbSyncHint() {
  const hint = $('#lbHint');
  if (!hint) return;
  const n = lbList.length;
  if (n > 1) hint.textContent = `第 ${lbIdx + 1}/${n} 张 · 左右滑动切换 · 双指缩放`;
  else hint.textContent = '双指缩放 · 轻点关闭';
}
function lbShow(idx) {
  if (idx < 0 || idx >= lbList.length) return;
  lbIdx = idx;
  const img = $('#lightboxImg');
  if (!img) return;
  lbScale = 1; lbX = 0; lbY = 0; lbMoved = false; lbGesture = null;
  img.style.transition = 'none';
  img.style.transform = '';
  img.style.opacity = '.35';
  const prev = img.src;
  img.onload = () => {
    const nw = img.naturalWidth || 300, nh = img.naturalHeight || 200;
    const s = lbFitSize(nw, nh);
    lbBaseW = s.w; lbBaseH = s.h;
    img.style.width = s.w + 'px';
    img.style.height = s.h + 'px';
    lbScale = 1; lbX = 0; lbY = 0;
    lbApply(false);
    img.style.transition = 'opacity .14s ease-out';
    img.style.opacity = '1';
    setTimeout(() => { if (img.style.opacity === '1') img.style.transition = 'none'; }, 180);
    lbSyncHint();
  };
  img.onerror = () => { img.style.opacity = '1'; lbSyncHint(); };
  const next = originalImageSrc(lbList[idx]);
  img.src = next;
  /* 命中缓存时 onload 可能已经错过 */
  if (img.complete && img.naturalWidth) img.onload();
  lbSyncHint();
}
function openLightbox(src) {
  $('#lightbox').classList.remove('hidden');
  lbShow(0);
}
/* 从点击处收集同一楼层的图片列表，再打开查看器 */
function openLightboxAt(el, src) {
  const scope = el.closest && (el.closest('.p-body') || el.closest('.hot-body'));
  const nodes = scope
    ? Array.from(scope.querySelectorAll('img.nga-img, .img-ph[data-imgsrc]'))
    : [el];
  lbList = nodes
    .map(n => n.classList.contains('img-ph') ? n.dataset.imgsrc : n.src)
    .filter(Boolean);
  if (!lbList.length) lbList = [src];
  lbIdx = Math.max(0, lbList.indexOf(src));
  $('#lightbox').classList.remove('hidden');
  lbShow(lbIdx);
}
/* 桌面：按住左键拖动（放大后才有意义），滚轮以指针为锚点缩放 */
let lbDragging = false, lbDragStart = null;
$('#lightboxPanel').addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  if (e.target.closest('.lb-tools')) return;
  if (lbScale <= 1.02) return;
  lbDragging = true; lbMoved = false;
  lbDragStart = { x: e.clientX - lbX, y: e.clientY - lbY };
  $('#lightboxImg').style.cursor = 'grabbing';
  e.preventDefault();
});
document.addEventListener('mousemove', (e) => {
  if (!lbDragging) return;
  lbX = e.clientX - lbDragStart.x;
  lbY = e.clientY - lbDragStart.y;
  if (Math.abs(lbX) + Math.abs(lbY) > 3) lbMoved = true;
  lbClampOff();
  lbApply(false);
});
document.addEventListener('mouseup', () => {
  if (!lbDragging) return;
  lbDragging = false;
  $('#lightboxImg').style.cursor = '';
});
/* 关闭查看器的那次点按会合成一个 click：查看器已隐藏，click 落在底下的原帖图片
 * 或可点元素上，把查看器再次打开（表现为「闪一下」，甚至会打开另一张图）。
 * 捕获阶段拦掉关闭后 400ms 内的所有 click（stopPropagation + preventDefault）。 */
document.addEventListener('click', (e) => {
  if (Date.now() - lbClosedAt < 400) { e.stopPropagation(); e.preventDefault(); }
}, true);
document.addEventListener('click', (e) => {
  const ph = e.target.closest && e.target.closest('.img-ph[data-imgsrc]');
  if (ph) { openLightboxAt(ph, ph.dataset.imgsrc); return; }
  const img = e.target.closest && e.target.closest('img.nga-img');
  if (img && img.src) openLightboxAt(img, img.src);
});
$('#lightboxImg').addEventListener('wheel', (e) => {
  e.preventDefault();
  lbZoomAt(e.clientX, e.clientY, lbScale * (e.deltaY < 0 ? 1.12 : 1 / 1.12), false);
}, { passive: false });
/* 手机端手势：双指捏合缩放 / 放大后单指拖动 / 未放大时左右滑动换图 / 轻点关闭
 * 关键点：所有手势都只改 img 的 translate + scale，不再动面板尺寸，也不再依赖 offsetWidth，
 * 因此不会出现「尺寸回馈 → 图片自己乱跑」。捏合锚点用图片内坐标反算，严格跟手。 */
const lbPanelEl = $('#lightboxPanel');
function lbDist(t) { return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) || 1; }
function lbMid(t) { return { x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 }; }

lbPanelEl.addEventListener('touchstart', (e) => {
  if (e.target.closest && e.target.closest('.lb-tools')) return;
  lbMoved = false;
  if (e.touches.length >= 2) {
    const c = lbCenter();
    const mid = lbMid(e.touches);
    lbGesture = {
      mode: 'pinch',
      d0: lbDist(e.touches),
      s0: lbScale,
      /* 手势开始时中点对应的「图片内坐标」（相对图片中心、未缩放） */
      ux: (mid.x - c.x - lbX) / lbScale,
      uy: (mid.y - c.y - lbY) / lbScale,
      t: Date.now()
    };
    if (e.cancelable) e.preventDefault();
  } else if (e.touches.length === 1) {
    const t = e.touches[0];
    lbGesture = { mode: 'swipe', x0: t.clientX, y0: t.clientY, bx: lbX, by: lbY, dx: 0, dy: 0, t: Date.now() };
  }
}, { passive: false });

lbPanelEl.addEventListener('touchmove', (e) => {
  if (!lbGesture) return;
  if (lbGesture.mode === 'pinch') {
    if (e.touches.length < 2) return;
    if (e.cancelable) e.preventDefault();
    const c = lbCenter();
    const mid = lbMid(e.touches);
    const s = lbClampScale(lbGesture.s0 * (lbDist(e.touches) / lbGesture.d0));
    lbScale = s;
    lbX = mid.x - c.x - lbGesture.ux * s;
    lbY = mid.y - c.y - lbGesture.uy * s;
    lbClampOff();
    lbApply(false);
    lbMoved = true;
    return;
  }
  if (e.touches.length !== 1) return;
  const t = e.touches[0];
  const dx = t.clientX - lbGesture.x0;
  const dy = t.clientY - lbGesture.y0;
  lbGesture.dx = dx; lbGesture.dy = dy;
  if (Math.abs(dx) > 3 || Math.abs(dy) > 3) lbMoved = true;
  if (lbScale > 1.02) {
    /* 放大状态：单指平移，1:1 跟手 + 边界限制（超出部分直接夹住，不再越拖越远） */
    if (e.cancelable) e.preventDefault();
    lbX = lbGesture.bx + dx;
    lbY = lbGesture.by + dy;
    lbClampOff();
    lbApply(false);
    return;
  }
  /* 未放大：横向滑动换图，给一点点跟手位移（最多 46px），纵向不响应 */
  if (lbList.length > 1 && Math.abs(dx) > Math.abs(dy) * 1.2) {
    if (e.cancelable) e.preventDefault();
    lbX = Math.max(-46, Math.min(46, dx));
    lbY = 0;
    lbApply(false);
  }
}, { passive: false });

lbPanelEl.addEventListener('touchend', (e) => {
  const g = lbGesture;
  if (!g) return;
  if (g.mode === 'pinch') {
    if (e.touches.length >= 2) return;
    lbGesture = null;
    if (lbScale < 1) { lbScale = 1; lbX = 0; lbY = 0; lbApply(true); }
    else { lbClampOff(); lbApply(true); }
    return;
  }
  if (e.touches.length > 0) return;   /* 还有别的手指没抬起 */
  lbGesture = null;
  const dx = g.dx || 0, dy = g.dy || 0;
  /* 未放大时横向甩动 → 上一张 / 下一张 */
  if (lbScale <= 1.02 && lbList.length > 1 &&
      Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(dy) * 1.2) {
    const to = dx < 0 ? lbIdx + 1 : lbIdx - 1;
    if (to >= 0 && to < lbList.length) { lbShow(to); return; }
  }
  lbX = 0; lbY = 0;
  lbApply(true);
  /* 轻点（没移动、时间短）关闭查看器：关闭按钮已按要求去掉 */
  if (!lbMoved && Date.now() - g.t < 320) closeLightbox();
}, { passive: true });

lbPanelEl.addEventListener('touchcancel', () => {
  if (lbGesture && lbGesture.mode === 'pinch') { lbClampOff(); lbApply(true); }
  lbGesture = null;
}, { passive: true });

const lbResetBtn = $('#lbResetBtn');
if (lbResetBtn) lbResetBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  lbScale = 1; lbX = 0; lbY = 0;
  lbApply(true);
});
function closeLightbox() {
  lbClosedAt = Date.now();
  $('#lightbox').classList.add('hidden');
  const img = $('#lightboxImg');
  if (img) {
    img.onload = null; img.onerror = null;
    img.style.transform = '';
    img.style.width = ''; img.style.height = '';
    img.style.opacity = '1';
    img.src = '';
  }
  lbScale = 1; lbX = 0; lbY = 0;
  lbBaseW = 0; lbBaseH = 0;
  lbList = []; lbIdx = -1;
  lbGesture = null;
}
/* 鼠标（桌面）：点空白处关闭 */
$('#lightbox').addEventListener('click', (e) => {
  if (lbMoved) { lbMoved = false; return; }
  if (e.target.id === 'lightbox' || e.target.id === 'lightboxPanel') closeLightbox();
});
const lbCloseBtn = $('#lbCloseBtn');
if (lbCloseBtn) lbCloseBtn.addEventListener('click', (e) => { e.stopPropagation(); closeLightbox(); });

/* 右键帖子图片：复制到剪贴板。
 * Electron 的 nativeImage 只解 PNG/JPEG，GIF 会解出空图，
 * 这里用渲染进程的 canvas 先把 GIF 转成 PNG 再交给主进程。 */
function imageMimeOf(src) {
  if (/\.gif/i.test(src)) return 'image/gif';
  if (/\.png/i.test(src)) return 'image/png';
  if (/\.jpe?g/i.test(src)) return 'image/jpeg';
  if (/\.webp/i.test(src)) return 'image/webp';
  if (/\.bmp/i.test(src)) return 'image/bmp';
  return '';
}
/* 通过主进程下载成 base64 → dataURL 交给 Image 解码，
 * 这样 canvas 不会被跨域污染（NGA 图片没有 CORS 头，直接 drawImage 会抛 SecurityError） */
async function copyViaCanvas(src) {
  let dataUrl = '';
  const mime = imageMimeOf(src);
  if (mime) {
    try {
      const r = await window.nga.fetch(src, { raw: true });
      if (r && r.b64) dataUrl = 'data:' + mime + ';base64,' + r.b64;
    } catch (e) {}
  }
  if (!dataUrl) return false;
  return new Promise((resolve) => {
    const el = new Image();
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    el.onload = () => {
      try {
        const w = el.naturalWidth || el.width;
        const h = el.naturalHeight || el.height;
        if (!w || !h) { finish(false); return; }
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(el, 0, 0);
        window.nga.copyImageData(cv.toDataURL('image/png')).then(finish).catch(() => finish(false));
      } catch (e) { finish(false); }
    };
    el.onerror = () => finish(false);
    el.src = dataUrl;
    setTimeout(() => finish(false), 10000);
  });
}
async function copyPostImage(src) {
  if (!src) return false;
  const isGif = /\.gif(?:\?|#|$)/i.test(src);
  if (isGif) {
    const ok = await copyViaCanvas(src);
    if (ok) return true;
  }
  const ok = await window.nga.copyImage(src);
  if (ok) return true;
  return copyViaCanvas(src);
}
/* 帖子图片右键菜单：复制图片 / 保存图片（记住上次保存目录） */
let ctxMenuSrc = '';
function hideImgCtxMenu() { const m = $('#imgCtxMenu'); if (m) m.classList.add('hidden'); }
async function savePostImage(src) {
  if (!src) return;
  toast('正在下载图片…');
  try {
    const mime = imageMimeOf(src) || 'image/png';
    let b64 = '';
    try {
      const r = await window.nga.fetch(src, { raw: true });
      if (r && r.b64) b64 = r.b64;
    } catch (e) {}
    if (!b64) { toast('下载图片失败'); return; }
    const name = (String(src).split('?')[0].split('#')[0].split('/').pop() || ('img-' + Date.now())).slice(0, 80);
    const r2 = await window.nga.saveImageFile({
      b64, name, ext: (mime.split('/')[1] || 'png').replace('jpeg', 'jpg'),
      dir: settings.lastSaveDir || ''
    });
    if (r2 && r2.ok) {
      if (r2.dir) { settings.lastSaveDir = r2.dir; saveSettings(); }
      toast('已保存到：' + r2.filePath, 3600);
    } else if (r2 && r2.error !== '已取消') {
      toast('保存失败：' + r2.error);
    }
  } catch (e) {
    toast('保存失败：' + e.message);
  }
}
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

/* ---------- 帖子图片尺寸逻辑（手机版：不支持倍率） ----------
 * 原则：整张图必须看得全。
 *  · 原图比正文宽 → 等比缩到正文宽度（左右到边），不裁切、不出横向滚动条；
 *  · 原图本来就窄 → 保持原始像素宽度居中显示，不再被硬拉成满宽（拉满只会变糊）。
 * 注意：这里只写内联样式，CSS 里对应的 width 不能用 !important，否则会把宽图撑出屏幕。 */
function threadImgAvailWidth(img) {
  var el = img.parentElement;
  while (el && el !== document.body) {
    var w = el.clientWidth;
    if (w > 80) {
      var cs = getComputedStyle(el);
      var pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      return Math.max(80, w - pad);
    }
    el = el.parentElement;
  }
  return Math.max(80, (document.documentElement.clientWidth || 360) - 32);
}
function sizeThreadImg(img) {
  /* 表情包（.nga-smile）不算图片：尺寸由 em 规则控制，不参与宽度适配/拉宽 */
  if (img.classList.contains('nga-smile')) return;
  if (!img.complete || !img.naturalWidth) return;
  if (img.dataset.sized) return;
  img.dataset.sized = '1';
  /* 引用块里的图片由样式表缩成缩略图，整块留在气泡里；这里直接跳过，
   * 否则写出的内联 width/height 会盖过样式表的缩略图规则 */
  if (img.closest && img.closest('.nga-quote')) return;
  var nw = img.naturalWidth || 0;
  var avail = threadImgAvailWidth(img);
  img.style.maxWidth = '100%';
  img.style.maxHeight = 'none';
  img.style.height = 'auto';
  if (nw > avail) {
    /* 宽图：等比铺满正文宽度，保证内容不被裁掉 */
    img.style.width = '100%';
    /* 再向左右各外扩 7px（见 style.css .nga-img-wide）：卡片内边距 14 吃掉一半，
       图片到屏幕边缘变成 12 + 7 = 19px，比原来的 26px 饱满，但不贴边。
       引用块里的缩略图不参与外扩，避免撑爆引用框。 */
    if (!(img.closest && img.closest('.nga-quote'))) img.classList.add('nga-img-wide');
  } else {
    /* 窄图：按图片自己的宽度完整显示（不超过容器） */
    img.style.width = nw ? nw + 'px' : 'auto';
    img.classList.remove('nga-img-wide');
  }
  img.classList.remove('nga-img-overflow');
}
/* 图片是懒加载的：用捕获阶段的 load 事件统一处理（load 不冒泡）。
 * 网页通道偶尔会塞进没有 nga-img 类的 <img>，只要在正文里就一并接管。 */
document.addEventListener('load', (e) => {
  const t = e.target;
  if (!t || t.tagName !== 'IMG') return;
  if (t.classList.contains('nga-smile')) return;   /* 表情包不算图片 */
  if (!t.classList.contains('nga-img')) {
    if (!(t.closest && t.closest('.p-body'))) return;
    t.classList.add('nga-img');
  }
  /* 先按尺寸纠正：小贴图搬回气泡、大图搬出气泡；再量尺寸——顺序反了会按旧容器算宽度 */
  if (typeof inlineTinyImg === 'function') inlineTinyImg(t);
  if (typeof uninlineBigImg === 'function') uninlineBigImg(t);
  sizeThreadImg(t);
}, true);
/* 图片还没加载完就先点开的、或懒加载被浏览器提前跳过的，插入后再补一次 */
function reflowThreadImgs(scope) {
  (scope || document).querySelectorAll('.p-body img').forEach(function (img) {
    if (img.classList.contains('nga-smile')) return;   /* 表情包不算图片 */
    if (!img.classList.contains('nga-img')) img.classList.add('nga-img');
    if (img.complete && img.naturalWidth) sizeThreadImg(img);
    else img.addEventListener('load', function () { sizeThreadImg(img); }, { once: true });
  });
}
window.__ngaReflowImgs = reflowThreadImgs;
/* 旋屏 / 分屏改宽度后重新量一次，避免宽图还按旧宽度缩 */
var _imgRzTimer = 0;
window.addEventListener('resize', function () {
  clearTimeout(_imgRzTimer);
  _imgRzTimer = setTimeout(function () {
    document.querySelectorAll('.p-body img.nga-img').forEach(function (img) {
      delete img.dataset.sized;
      img.style.width = '';
    });
    reflowThreadImgs(document);
  }, 220);
}, { passive: true });
function reapplyImgSizes() {
  document.querySelectorAll('img.nga-img').forEach(img => {
    delete img.dataset.sized;
    img.style.width = ''; img.style.maxWidth = ''; img.style.maxHeight = '';
    img.classList.remove('nga-img-overflow');
    if (img.complete && img.naturalWidth) sizeThreadImg(img);
  });
}
