/* 皮肤/设置应用模块 —— v1.0.8 A第3轮自 renderer.js 搬入，逐字原样 */
function fishAvailable() { return settings.theme === 'wps'; }
function fishOn(flag) {
  const f = settings.fish || {};
  if (FISH_GLOBAL.includes(flag)) return !!f[flag];
  if (!fishAvailable()) return false;
  return !!f[flag];
}
function fishAnyOn() {
  if (!fishAvailable()) return false;
  const f = settings.fish || {};
  return !!(f.master || f.custom || FISH_FLAGS.some(k => f[k] && !FISH_GLOBAL.includes(k)));
}
function aliasName(uid, realName) {
  if (!fishOn('alias') || uid == null || uid === '') return realName;
  let h = 0x811c9dc5;
  const s = String(uid);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
    h ^= h >>> 13;
  }
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  return FISH_NAMES[h % FISH_NAMES.length];
}
function syncFishIconGrid() {
  const grid = $('#fishIconGrid');
  if (!grid) return;
  const custom = (settings.fish && settings.fish.iconData) || '';
  const picked = (settings.fish && settings.fish.iconId) || 'wps';
  grid.innerHTML = '';
  FISH_ICONS.forEach(ic => {
    const el = document.createElement('div');
    el.className = 'fish-icon-item' + (!custom && picked === ic.id ? ' picked' : '');
    el.dataset.id = ic.id;
    el.innerHTML = `<img src="assets/fish/${ic.id}.png" alt="${esc(ic.name)}"><span>${esc(ic.name)}</span>`;
    el.addEventListener('click', () => {
      settings.fish.iconId = ic.id;
      settings.fish.iconData = '';
      settings.fish.icon = true;
      saveSettings();
      applySettings();
      toast('图标已切换为「' + ic.name + '」');
    });
    grid.appendChild(el);
  });
  const tip = $('#fishIconTip');
  if (tip) tip.textContent = custom ? '已使用自定义图标' : '支持 PNG / JPG / ICO / WEBP，会自动裁成 256×256';
  const clear = $('#fishIconClear');
  if (clear) clear.classList.toggle('hidden', !custom);
}
function applyFishUI() {
  document.body.classList.toggle('fish', fishAnyOn());
  document.body.classList.toggle('fish-mono', fishOn('mono'));
  document.body.classList.toggle('fish-nosmile', fishOn('noSmile'));
  document.body.classList.toggle('fish-imgph', fishOn('imgPh'));
  // 问题5：WPS 皮肤下底部假状态栏自动开启（不再受子开关控制）
  document.body.classList.toggle('fish-status', settings.theme === 'wps');
  // 同步到主进程：窗口标题 + 任务栏/托盘图标（跟随皮肤或图标替换）+ 托盘菜单状态
  const on = fishOn('title');
  const cd = (settings.fish.customDoc || '').trim();
  const doc = cd || FISH_DOCS[Math.floor(Math.random() * FISH_DOCS.length)];
  window.nga.setFishState({
    on, kind: 'wps', doc: on ? doc : '客户资料',
    theme: settings.theme, minToTray: !!settings.minToTray,
    icon: fishOn('icon'),
    iconId: settings.fish.iconId || 'wps',
    iconData: settings.fish.iconData || ''
  }).catch(() => {});
  FISH_RUNTIME.lastDoc = on ? doc : '';   // 记录当前任务栏标题，桌面快捷方式跟随它
  FISH_RUNTIME.lastIcon = fishOn('icon');
}
function syncFishControls() {
  const ok = fishAvailable();
  const locked = ok && !!(settings.fish && settings.fish.master);
  ['fishMaster', 'fishCustom'].forEach(id => {
    const el = $('#' + id);
    if (el) {
      el.disabled = !ok;
      if (el.parentElement) el.parentElement.classList.toggle('fish-disabled', !ok);
    }
  });
  Object.keys(FISH_ID_KEY).forEach(id => {
    const el = $('#' + id);
    if (!el) return;
    const global = FISH_GLOBAL.includes(FISH_ID_KEY[id]);
    const off = global ? locked : (!ok || locked);
    el.disabled = off;
    if (el.parentElement) el.parentElement.classList.toggle('fish-disabled', off);
  });
}
function applyPreviewSize() {
  const k = clampScale(settings.previewScale, 1);
  const [w, h, pad] = PREVIEW_BASE.map(v => Math.round(v * k));
  const root = document.documentElement.style;
  root.setProperty('--tprev-w', w + 'px');
  root.setProperty('--tprev-h', h + 'px');
  root.setProperty('--tprev-pad', pad + 'px');
  root.setProperty('--tprev-minh', (h + 22) + 'px');
  const pv = $('#previewScaleRange');
  if (pv) pv.value = k;
  const pvVal = $('#pvScaleVal');
  if (pvVal) pvVal.textContent = k.toFixed(1) + '×';
}
function applySidebarScale() {
  const k = clampScale(settings.sidebarScale, 1);
  document.documentElement.style.setProperty('--sidebar-w', Math.round(400 * k) + 'px');
  const el = $('#sidebarScaleRange');
  if (el) el.value = k;
  const val = $('#sidebarScaleVal');
  if (val) val.textContent = k.toFixed(1) + '×';
}
function applySettings() {
  document.body.classList.remove(...THEMES.map(t => 'theme-' + t));
  document.body.classList.remove('theme-blue');
  document.body.classList.add('theme-' + (THEMES.includes(settings.theme) ? settings.theme : 'wechat'));
  /* 官方图片逻辑：正文长图不再压到 560px 高，全高铺开（由 CSS body.img-official 控制） */
  document.body.classList.toggle('img-official', settings.imgLogic === 'official');
  document.documentElement.style.setProperty('--content-fs', settings.fs + 'px');
  applyFishUI();
  document.body.classList.toggle('disguise-noav', fishOn('hideAv'));
  const pv = $('#previewToggle');
  if (pv) pv.checked = !!settings.preview;
  applyPreviewSize();
  applySidebarScale();
  const isR = $('#imgScaleRange');
  if (isR) isR.value = settings.imgScale;
  const isVal = $('#imgScaleVal');
  if (isVal) isVal.textContent = Number(settings.imgScale).toFixed(1) + '×';
  const fm = $('#fishMaster');
  if (fm) fm.checked = !!(settings.fish && settings.fish.master);
  const fc = $('#fishCustom');
  if (fc) fc.checked = !!(settings.fish && settings.fish.custom);
  Object.keys(FISH_ID_KEY).forEach(id => {
    const el = $('#' + id);
    if (el) el.checked = !!(settings.fish && settings.fish[FISH_ID_KEY[id]]);
  });
  const mtt = $('#minTrayToggle');
  if (mtt) mtt.checked = !!settings.minToTray;
  const fd = $('#fishDocInput');
  if (fd) fd.value = settings.fish.customDoc || '';
  syncFishControls();
  syncFishIconGrid();
  invalidateBodyCache();
}
