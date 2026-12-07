/* 图片/灯箱模块 —— v1.0.8 A第4轮自 renderer.js 搬入，逐字原样 */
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
function updateLbPanel() {
  const img = $('#lightboxImg');
  const panel = $('#lightboxPanel');
  if (!img || !panel) return;
  const pad = 80;
  const baseW = img.offsetWidth || img.naturalWidth || 300;
  const baseH = img.offsetHeight || img.naturalHeight || 200;
  const w = Math.round(baseW * lbScale) + pad;
  const h = Math.round(baseH * lbScale) + pad;
  panel.style.width = w + 'px';
  panel.style.height = h + 'px';
  const keep = 80;   // 至少保留这么多像素在视口里
  const maxX = Math.max(0, (w + window.innerWidth) / 2 - keep);
  const maxY = Math.max(0, (h + window.innerHeight) / 2 - keep);
  lbOffX = Math.max(-maxX, Math.min(maxX, lbOffX));
  lbOffY = Math.max(-maxY, Math.min(maxY, lbOffY));
  panel.style.transform = `translate(${lbOffX}px, ${lbOffY}px)`;
  const hint = $('#lbHint');
  if (hint) hint.textContent = `滚轮放大 / 缩小（${Math.round(lbScale * 100)}%）· 按住拖动`;
}
function lbSyncNav() {
  const has = lbList.length > 1;
  const p = $('#lbPrevBtn'), n = $('#lbNextBtn');
  if (p) p.classList.toggle('hidden', !has || lbIdx <= 0);
  if (n) n.classList.toggle('hidden', !has || lbIdx >= lbList.length - 1);
  const hint = $('#lbHint');
  if (hint && has) hint.textContent = `第 ${lbIdx + 1}/${lbList.length} 张 · ← → 切换 · 滚轮缩放 / 按住拖动`;
  else if (hint) hint.textContent = '滚轮放大 / 缩小 · 按住拖动';
}
function lbShow(idx) {
  if (idx < 0 || idx >= lbList.length) return;
  lbIdx = idx;
  const img = $('#lightboxImg');
  img.src = originalImageSrc(lbList[idx]);
  img.style.transform = 'scale(1)';
  lbScale = 1; lbOffX = 0; lbOffY = 0; lbMoved = false;
  const panel = $('#lightboxPanel');
  if (panel) { panel.style.width = ''; panel.style.height = ''; panel.style.transform = ''; }
  const done = () => { img.style.transform = 'scale(1)'; updateLbPanel(); };
  if (img.complete && img.naturalWidth) done();
  else img.onload = done;
  lbSyncNav();
}
function openLightbox(src) {
  $('#lightbox').classList.remove('hidden');
  lbShow(0);
}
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
function setLbScale(v) {
  lbScale = Math.max(0.3, Math.min(8, v));
  $('#lightboxImg').style.transform = 'scale(' + lbScale + ')';
  updateLbPanel();
}
function closeLightbox() {
  $('#lightbox').classList.add('hidden');
  $('#lightboxImg').src = '';
  $('#lightboxImg').style.transform = 'scale(1)';
  $('#lightboxImg').style.cursor = 'zoom-in';
  $('#lightboxPanel').style.width = '';
  $('#lightboxPanel').style.height = '';
  $('#lightboxPanel').style.transform = '';
  lbScale = 1; lbOffX = 0; lbOffY = 0;
  lbList = []; lbIdx = -1;
}
function imageMimeOf(src) {
  if (/\.gif/i.test(src)) return 'image/gif';
  if (/\.png/i.test(src)) return 'image/png';
  if (/\.jpe?g/i.test(src)) return 'image/jpeg';
  if (/\.webp/i.test(src)) return 'image/webp';
  if (/\.bmp/i.test(src)) return 'image/bmp';
  return '';
}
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
function sizeThreadImg(img) {
  /* 表情包（.nga-smile）不算图片：尺寸由 em 规则控制，不参与宽度适配/拉宽 */
  if (img.classList && img.classList.contains('nga-smile')) return;
  if (img.dataset.sized) return;
  if (!img.complete || !img.naturalWidth) return;
  img.dataset.sized = '1';
  /* 引用块里的图片由样式表缩成缩略图（v1.0.12 起全部皮肤生效），
   * 这里直接跳过——否则写出的内联样式会盖过样式表 */
  if (img.closest && img.closest('.nga-quote')) return;
  const pb = img.closest('.p-body') || img.parentElement;
  if (!pb || !pb.clientWidth) return;
  const cs = getComputedStyle(pb);
  const contW = Math.max(120, pb.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0));
  const nw = img.naturalWidth, nh = img.naturalHeight;
  /* 官方网页逻辑：图片是发帖人上传时选定的服务器缩放版（.medium/.thumb 等），
   * 原样显示——只有宽于栏宽才缩到栏宽，不做 560 高度压扁、不参与显示倍率 */
  if (settings.imgLogic === 'official') {
    delete img.dataset.fitW;
    if (nw > contW + 1) {
      img.style.maxWidth = '100%';
      img.style.maxHeight = 'none';
      img.style.width = '100%';
      img.style.height = 'auto';
    } else {
      img.style.maxWidth = 'none';
      img.style.maxHeight = 'none';
      img.style.width = nw + 'px';
      img.style.height = 'auto';
    }
    img.classList.remove('nga-img-overflow');
    return;
  }
  /* 宽度超出版面的图：完整显示优先，直接按可用宽度等比缩放，倍率不参与 */
  if (nw > contW + 1) {
    img.style.maxWidth = '100%';
    img.style.maxHeight = 'none';
    img.style.width = '100%';
    img.style.height = 'auto';
    img.classList.remove('nga-img-overflow');
    img.dataset.fitW = '1';
    return;
  }
  delete img.dataset.fitW;
  if (nw <= contW && nh <= 560) {
    /* 原图本来就这么大：原尺寸显示，倍率不参与 */
    img.style.maxWidth = 'none';
    img.style.maxHeight = 'none';
    img.style.width = nw + 'px';
    img.style.height = 'auto';
    img.classList.remove('nga-img-overflow');
    return;
  }
  /* 1.0× 对应旧版 1.3× 的实际显示尺寸：基准常数 1.3 吸收在公式里，
   * 用户看到的倍率读数改为 1.0×，但图片大小维持不变 */
  const scale = (settings.imgScale || 1) * 1.3;
  const wCap = Math.min(nw, Math.round(contW * scale));
  const hCap = Math.min(nh, Math.round(560 * scale));
  let dispW = wCap;
  if (nh > 560 * scale) dispW = Math.min(dispW, Math.round(nw * (hCap / nh)));
  img.style.maxWidth = 'none';
  img.style.maxHeight = 'none';
  img.style.width = dispW + 'px';
  img.style.height = 'auto';
  img.classList.toggle('nga-img-overflow', dispW > contW + 2);
}
function reapplyImgSizes() {
  document.querySelectorAll('img.nga-img').forEach(img => {
    delete img.dataset.sized;
    img.style.width = ''; img.style.maxWidth = ''; img.style.maxHeight = '';
    img.classList.remove('nga-img-overflow');
    if (img.complete && img.naturalWidth) sizeThreadImg(img);
  });
}
