/* skin.js —— 皮肤 / 设置应用域（v1.0.83 A第5轮自 renderer.js 搬入，逐字原样） */

/* 皮肤顺序：微信 → NGA 黄 → NGA 黄·全局 → WPS 伪装
   WPS 仍由 mobile-ui.js 的 stripPCOnly() 在手机端移除。 */
const THEMES = ['chatfull', 'yellow'];
const FISH_DEFAULTS = { master: false, custom: false, noSmile: true, alias: true, imgPh: true, mono: true, title: false, hideAv: false, icon: false, iconId: 'wps', iconData: '', customDoc: '客户资料' };
const FISH_FLAGS = ['noSmile', 'alias', 'imgPh', 'mono', 'title', 'hideAv', 'icon'];
/* 运行时伪装状态镜像（跟随任务栏当前显示的标题/图标，供桌面快捷方式使用） */
const FISH_RUNTIME = { lastDoc: '', lastIcon: false };
const FISH_ID_KEY = { fishTitle: 'title', fishMono: 'mono', fishAlias: 'alias', fishImgPh: 'imgPh', fishNoSmile: 'noSmile', fishHideAv: 'hideAv', fishIcon: 'icon' };
/* 图标伪装可选图标（assets/fish/*.png） */
const FISH_ICONS = [
  { id: 'wps', name: '绿色表格' },
  { id: 'excel', name: '电子表格' },
  { id: 'word', name: '蓝色文档' },
  { id: 'ppt', name: '演示文稿' },
  { id: 'pdf', name: '阅读文档' },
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

/* 列表预览图基准尺寸（宽, 高, 内边距）：大小由倍率统一调节，不再分小/中/大档 */
const PREVIEW_BASE = [92, 66, 104];

function saveSettings() { localStorage.setItem('ngaSettings', JSON.stringify(settings)); }

/* ---------- 皮肤与字号 + 摸鱼模式 ---------- */
// 摸鱼功能：窗口标题伪装 / 图标伪装对所有皮肤可用，其余（脱敏/占位/文字图标…）仅 WPS 伪装皮肤
const FISH_GLOBAL = ['title', 'icon'];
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
/* imgHtml —— 已搬入 format.js（v1.0.83 A第1轮） */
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
  // 同步到主进程：窗口标题 + 任务栏/托盘图标（跟随皮肤或图标伪装）+ 托盘菜单状态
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
/* 摸鱼区控件可用性（v2.4）：
 * - 窗口标题 / 图标伪装：所有皮肤都能勾选（总开关开启时锁定）
 * - 其余伪装项：仅 WPS 伪装皮肤可用
 * - 总开关开启：子开关全部勾选并锁定（取消总开关即可解锁） */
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
/* 左侧侧栏宽度倍率：0.5~2.0（默认 1.0 = 400px），改 CSS 变量即时生效 */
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
  document.body.classList.remove('theme-blue', 'theme-chat');
  const _th = THEMES.includes(settings.theme) ? settings.theme : 'chatfull';
  document.body.classList.add('theme-' + _th);
  /* 「微信·气泡·全局」复用气泡皮肤的全部规则：同时挂 theme-chat，
     再靠 theme-chatfull 追加主页/列表/设置等页面的样式 */
  if (_th === 'chatfull') document.body.classList.add('theme-chat');
  /* 换皮肤后标题栏底色变了：状态栏跟着改（原生侧按亮度自动切深浅图标） */
  try { if (window.__ngaSyncStatusBar) setTimeout(window.__ngaSyncStatusBar, 30); } catch (e) {}
  document.documentElement.style.setProperty('--content-fs', settings.fs + 'px');
  document.documentElement.style.setProperty('--m-icon-size', settings.iconSize + 'px');
  applyFishUI();
  document.body.classList.toggle('disguise-noav', fishOn('hideAv'));
  try { if (window.__ngaSyncSettingsLayout) window.__ngaSyncSettingsLayout(); } catch (e) {}
  const _ver = $('#setVerTxt');
  if (_ver) _ver.textContent = 'v' + APP_VERSION;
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

/* 图标伪装：上传自定义图标（统一裁成 256×256 PNG，避免 localStorage 过大） */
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
