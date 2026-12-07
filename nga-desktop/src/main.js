const { app, BrowserWindow, ipcMain, session, shell, clipboard, nativeImage, Tray, Menu, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const https = require('https');
const logger = require('./logger');
const LOG = logger.log;

const PARTITION = 'persist:nga';
const LOGIN_URL = 'https://bbs.nga.cn/nuke.php?__lib=login&__act=account&login';
const HOME_URL = 'https://bbs.nga.cn/';

/* ---------- 接入点域名（主进程侧） ----------
 * 默认 bbs.nga.cn；渲染层在设置页可改，改完通过 set-api-domain 同步过来。
 * 主进程落一份到 userData/api-domain.json：启动早期（渲染层还没加载时）
 * hasLogin / 延迟监测就要用正确域名，不能只靠 IPC 传。 */
function normalizeApiHome(v) {
  let s = String(v == null ? '' : v).trim();
  if (!s) return HOME_URL.replace(/\/$/, '');
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  return s.replace(/\/+$/, '');
}
const API_DOMAIN_FILE = path.join(app.getPath('userData'), 'api-domain.json');
let API_HOME = HOME_URL.replace(/\/$/, '');
try {
  if (fs.existsSync(API_DOMAIN_FILE)) {
    API_HOME = normalizeApiHome(JSON.parse(fs.readFileSync(API_DOMAIN_FILE, 'utf8')).api);
  }
} catch (e) {}
function apiOrigin() { return API_HOME; }
function saveApiDomain(v) {
  API_HOME = normalizeApiHome(v);
  try { fs.writeFileSync(API_DOMAIN_FILE, JSON.stringify({ api: API_HOME })); } catch (e) {}
}
ipcMain.handle('set-api-domain', (e, url) => { saveApiDomain(url); return API_HOME; });
ipcMain.handle('get-api-domain', () => API_HOME);

/* 品牌名（Navega Desktop） */
const BRAND = 'Navega Desktop';

/* 换品牌名会改变 userData 目录（登录态 / 配置 / 日志都在里面）。
 * 新目录不存在时，从旧版本的目录整份迁移过来，避免用户重新登录、丢设置。 */
function setupUserData() {
  if (!app.isPackaged && process.env.NAVE_USERDATA) { app.setPath('userData', process.env.NAVE_USERDATA); return; } // 仅开发自检用
  try {
    const appData = app.getPath('appData');
    const target = path.join(appData, BRAND);
    if (fs.existsSync(target)) { app.setPath('userData', target); return; }
    const legacy = ['NG.alive', 'NGA-Community', 'NGA社区', 'nga-community-desktop'];
    for (const name of legacy) {
      const src = path.join(appData, name);
      if (fs.existsSync(src)) {
        try { fs.cpSync(src, target, { recursive: true }); } catch (e) {}
        break;
      }
    }
    app.setPath('userData', target);
  } catch (e) {}
}

let loginWin = null;
let mainWin = null;
let pollTimer = null;
let tray = null;
let switchingToMain = false; // 登录成功后切换窗口期间，禁止 closed 回调退出应用

/* 摸鱼模式状态（窗口标题 / 图标；摸鱼仅 WPS 皮肤可用）
 * theme: 当前皮肤，任务栏/托盘图标跟随它；minToTray: 最小化/关闭时缩到托盘 */
const fishState = { on: false, kind: 'wps', doc: '客户资料', theme: 'blue', minToTray: false, icon: false, iconId: '', iconData: '' };
function fakeTitle() {
  /* 任务栏 / Alt+Tab 显示的文字与设置里的假名完全一致（不再拼「- WPS 表格」后缀） */
  return fishState.doc;
}
function iconForTheme(theme) {
  // WPS 皮肤下托盘/任务栏用 WPS 图标；其余皮肤统一用 Navega Desktop 图标
  const file = theme === 'wps' ? 'icon-wps.png' : 'icon-ngalive.png';
  const img = nativeImage.createFromPath(path.join(__dirname, 'assets', file));
  return img.isEmpty() ? undefined : img;
}
/* 摸鱼图标替换：自定义上传 > 内置图标（WPS/Excel/Word…） */
const FISH_ICON_IDS = ['wps', 'excel', 'word', 'ppt', 'pdf', 'txt', 'folder', 'calc', 'mail', 'browser'];
function fishIconImage() {
  if (!fishState.icon) return null;
  if (fishState.iconData) {
    try {
      const img = nativeImage.createFromDataURL(fishState.iconData);
      if (!img.isEmpty()) return img;
    } catch (e) {}
  }
  const id = FISH_ICON_IDS.includes(fishState.iconId) ? fishState.iconId : '';
  if (!id) return null;
  const img = nativeImage.createFromPath(path.join(__dirname, 'assets', 'fish', id + '.png'));
  return img.isEmpty() ? null : img;
}
function currentIcon() {
  const fish = fishIconImage();
  return fish || iconForTheme(fishState.theme);
}

function ngaSession() {
  return session.fromPartition(PARTITION);
}

async function hasLogin() {
  try {
    const cks = await ngaSession().cookies.get({ url: apiOrigin() + '/' });
    return cks.some(c => c.name === 'ngaPassportUid') &&
           cks.some(c => c.name === 'ngaPassportCid');
  } catch (e) {
    return false;
  }
}

function createLoginWindow() {
  loginWin = new BrowserWindow({
    width: 460,
    height: 985,
    resizable: false,
    title: '登录 ' + BRAND,
    icon: iconForTheme('wechat'),
    autoHideMenuBar: true,
    backgroundColor: '#f2f4f6',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      webviewTag: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  loginWin.loadFile(path.join(__dirname, 'login.html'));
  loginWin.on('closed', () => {
    loginWin = null;
    // 若用户直接关闭登录窗口且主窗口不存在，退出应用
    // 注意：登录成功后切换到主窗口时不能退出（此处曾有竞态导致闪退）
    if (!mainWin && !switchingToMain) app.quit();
  });
  startLoginPolling();
}

function startLoginPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(async () => {
    if (!loginWin) {
      clearInterval(pollTimer);
      pollTimer = null;
      return;
    }
    if (await hasLogin()) {
      clearInterval(pollTimer);
      pollTimer = null;
      try { loginWin.webContents.send('login-success'); } catch (e) {}
      // 稍等片刻让登录窗口展示成功提示
      setTimeout(() => {
        switchingToMain = true;
        if (loginWin) {
          // 先摘掉 closed 监听器，避免 destroy 的同步 closed 事件误触发 app.quit()
          try { loginWin.removeAllListeners('closed'); } catch (e) {}
          try { loginWin.destroy(); } catch (e) {}
          loginWin = null;
        }
        if (mainWin && !mainWin.isDestroyed()) {
          // 主窗口常驻：登录成功后只刷新它，不再重复新建窗口
          try { mainWin.webContents.send('login-success'); } catch (e) {}
          try { mainWin.reload(); } catch (e) {}
        } else {
          // 兼容 logout 后销毁主窗口的场景
          createMainWindow();
        }
        switchingToMain = false;
      }, 900);
    }
  }, 1200);
}

function createMainWindow() {
  mainWin = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1080,
    minHeight: 640,
    title: BRAND,
    icon: iconForTheme('wechat'),
    autoHideMenuBar: true,
    backgroundColor: '#f4f5f6',
    /* 自绘标题栏：功能按钮 / 延迟 / 网络状态要放进「最小化最大化关闭那一行」，
     * 系统原生标题栏网页渲染不进去，只能 frame:false 自己画一行。 */
    frame: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      webviewTag: true, // 帖子 JSON 异常时降级为内嵌网页查看
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  mainWin.loadFile(path.join(__dirname, 'index.html'));
  // 摸鱼模式开启时锁定窗口标题（防止页面 title 把假名覆盖回品牌名）
  mainWin.on('page-title-updated', (e) => {
    if (fishState.on) { e.preventDefault(); mainWin.setTitle(fakeTitle()); }
  });
  // 最小化到托盘：勾选后，点最小化/关闭都缩进托盘而不是退出
  mainWin.on('minimize', (e) => {
    if (fishState.minToTray) {
      e.preventDefault();
      mainWin.hide();
      ensureTray();
    }
  });
  mainWin.on('close', (e) => {
    if (fishState.minToTray && !app.isQuitting) {
      e.preventDefault();
      mainWin.hide();
      ensureTray();
    }
  });
  mainWin.on('closed', () => { mainWin = null; });
  ensureTray();
  // 标题栏最大化状态同步（图标在 最大化/还原 间切换）
  mainWin.on('maximize', () => { try { mainWin.webContents.send('win-max-changed', true); } catch (e) {} });
  mainWin.on('unmaximize', () => { try { mainWin.webContents.send('win-max-changed', false); } catch (e) {} });
  // 网络延迟监测：窗口就绪后启动，10s 一次
  mainWin.webContents.once('did-finish-load', () => { startNetLatency(); });
  if (!app.isPackaged && process.env.NAVE_CHECK) {
    mainWin.webContents.once('did-finish-load', async () => {
      try {
        const { runCheck } = require('../dev-check');
        const r = await runCheck(mainWin);
        LOG.info('check', '自检完成', r || {});
      } catch (e) {
        LOG.error('check', '自检失败', { error: String(e && e.message || e) });
      } finally {
        app.isQuitting = true;
        app.quit();
      }
    });
  }
}

/* ---------- 托盘（常驻；图标跟随当前皮肤；右键可做简单设置） ---------- */
function trayTooltip() {
  return fishState.on ? fishState.doc : BRAND;
}
function buildTrayMenu() {
  return Menu.buildFromTemplate([
    { label: fishState.on ? fishState.doc : '显示主窗口', click: showMainWindow },
    { label: '隐藏窗口（老板键）', click: () => { if (mainWin) mainWin.hide(); } },
    { type: 'separator' },
    {
      label: '最小化到托盘（点关闭/最小化时）',
      type: 'checkbox',
      checked: fishState.minToTray,
      click: (item) => {
        fishState.minToTray = !!item.checked;
        // 同步回渲染层的设置面板
        if (mainWin) { try { mainWin.webContents.send('min-tray-changed', fishState.minToTray); } catch (e) {} }
        tray.setContextMenu(buildTrayMenu());
      }
    },
    {
      label: '摸鱼模式（仅 WPS 皮肤）',
      type: 'checkbox',
      checked: fishState.on,
      click: () => {
        // 交给渲染层切换：渲染层会校验皮肤并保存设置
        if (mainWin) { try { mainWin.webContents.send('tray-fish-toggle'); } catch (e) {} }
      }
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        app.isQuitting = true;
        if (tray) { try { tray.destroy(); } catch (e) {} tray = null; }
        app.quit();
      }
    }
  ]);
}
function ensureTray() {
  if (tray) {
    try { tray.setImage(currentIcon()); tray.setToolTip(trayTooltip()); tray.setContextMenu(buildTrayMenu()); } catch (e) {}
    return;
  }
  tray = new Tray(currentIcon());
  tray.setToolTip(trayTooltip());
  tray.setContextMenu(buildTrayMenu());
  tray.on('click', showMainWindow);
}
function showMainWindow() {
  if (!mainWin) return;
  if (mainWin.isMinimized()) mainWin.restore();
  mainWin.show();
  mainWin.focus();
}
function applyFishUI() {
  if (!mainWin) return;
  try {
    mainWin.setTitle(fishState.on ? fakeTitle() : BRAND);
    mainWin.setIcon(currentIcon());
  } catch (e) {}
  if (tray) {
    try {
      tray.setImage(currentIcon());
      tray.setToolTip(trayTooltip());
      tray.setContextMenu(buildTrayMenu());
    } catch (e) {}
  }
}

// 广告/统计域名拦截（JSON 请求 + 降级 webview 双保险）
const AD_FILTER = {
  urls: [
    '*://adam.nga.cn/*',
    '*://g.nga.cn/jx/*',
    '*://statics.nga.cn/*',
    '*://*.baidu.com/hm.js*',
    '*://pos.baidu.com/*',
    '*://cbjs.baidu.com/*',
    '*://*.google-analytics.com/*',
    '*://*.googlesyndication.com/*',
    '*://*.doubleclick.net/*',
    '*://*.cnzz.com/*',
    '*://*.umeng.com/*'
  ]
};
function setupAdBlock(ses) {
  try {
    ses.webRequest.onBeforeRequest(AD_FILTER, (details, callback) => callback({ cancel: true }));
  } catch (e) {}
}

// 主进程代理请求（自动带上已登录会话的 Cookie）
// opts.raw=true 时返回 base64 原始字节，供渲染层自行做 GBK 解码
// opts.method='POST' 且 opts.form={...} 时以 application/x-www-form-urlencoded 发送（发帖/回帖用）
ipcMain.handle('nga-fetch', async (e, url, opts) => {
  const t0 = Date.now();
  try {
    // 与 LumaGA / NGA 官方 WP 客户端保持一致的请求头形状：
    // 1) UA 用完整的 `NGA_WP_JW/(;WINDOWS)`（只写 NGA_WP_JW 时服务端会按更老的接口分支处理）
    // 2) 同时带上 X-User-Agent（服务端优先读它）
    // 3) Referer 用请求 URL 本身，而不是固定的首页
    const WP_UA = 'NGA_WP_JW/(;WINDOWS)';
    const init = {
      headers: {
        'User-Agent': WP_UA,
        'X-User-Agent': WP_UA,
        'Referer': url,
        'Accept': '*/*',
        'Accept-Language': 'zh-CN,zh;q=0.9'
      }
    };
    if (opts && opts.method === 'POST' && opts.form) {
      init.method = 'POST';
      init.headers['Content-Type'] = 'application/x-www-form-urlencoded';
      init.body = new URLSearchParams(opts.form).toString();
    }
    const res = await ngaSession().fetch(url, init);
    const brief = url.replace(/^https?:\/\/[^/]+/, '').replace(/[?&]__r=\d+/, '');
    if (opts && opts.raw) {
      const buf = await res.arrayBuffer();
      LOG.debug('net', 'GET ' + brief, { st: res.status, ms: Date.now() - t0, bytes: buf.byteLength, raw: 1 });
      return { ok: res.ok, status: res.status, b64: Buffer.from(buf).toString('base64') };
    }
    const text = await res.text();
    LOG.debug('net', 'GET ' + brief, { st: res.status, ms: Date.now() - t0, bytes: text.length });
    return { ok: res.ok, status: res.status, body: text };
  } catch (err) {
    LOG.warn('net', 'GET 失败 ' + String(url).replace(/^https?:\/\/[^/]+/, ''), {
      ms: Date.now() - t0, error: String(err && err.message || err)
    });
    return { ok: false, status: 0, body: '', error: String(err && err.message || err) };
  }
});

ipcMain.handle('check-login', async () => hasLogin());

/* 顶栏「账号登录」：从主窗口主动打开登录窗口；主窗口保持常驻 */
ipcMain.handle('open-login', () => {
  if (loginWin && !loginWin.isDestroyed()) {
    try { loginWin.focus(); } catch (e) {}
    return true;
  }
  createLoginWindow();
  return true;
});

/* ---------- 运行日志 IPC ---------- */
ipcMain.handle('log-event', (e, level, tag, msg, extra) => {
  try { logger.log[level] ? logger.log[level](tag, msg, extra) : LOG.info(tag, msg, extra); } catch (err) {}
  return true;
});
ipcMain.handle('log-get', () => logger.getOptions());
ipcMain.handle('log-set', (e, opts) => {
  logger.setOptions(opts);
  LOG.info('log', '日志设置已更新', logger.getOptions());
  return logger.getOptions();
});
ipcMain.handle('log-open-dir', async () => {
  try {
    const dir = logger.dirPath();
    await fs.promises.mkdir(dir, { recursive: true });
    const err = await shell.openPath(dir);
    return { ok: !err, dir, error: err || '' };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});
ipcMain.handle('log-export', async (e, extra) => {
  try {
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: '导出诊断报告',
      defaultPath: BRAND + '诊断报告-' + logger.stamp().replace(/[: ]/g, '-') + '.txt',
      filters: [{ name: '文本文件', extensions: ['txt'] }]
    });
    if (canceled || !filePath) return { ok: false, error: '已取消' };
    const text = logger.diagnostics(extra || {});
    fs.writeFileSync(filePath, text, 'utf8');
    LOG.info('log', '诊断报告已导出', { filePath, bytes: text.length });
    return { ok: true, filePath };
  } catch (err) {
    LOG.error('log', '导出诊断报告失败', { error: String(err && err.message || err) });
    return { ok: false, error: String(err && err.message || err) };
  }
});

/* ---------- 摸鱼模式 IPC ---------- */
// 老板键：一键隐藏到托盘
ipcMain.handle('boss-hide', async () => {
  ensureTray();
  if (mainWin) mainWin.hide();
  return true;
});

/* ---------- 自绘标题栏：窗口控制 ---------- */
ipcMain.handle('win-minimize', () => { if (mainWin && !mainWin.isDestroyed()) mainWin.minimize(); return true; });
ipcMain.handle('win-toggle-max', () => {
  if (!mainWin || mainWin.isDestroyed()) return false;
  if (mainWin.isMaximized()) mainWin.unmaximize(); else mainWin.maximize();
  return mainWin.isMaximized();
});
ipcMain.handle('win-close', () => { if (mainWin && !mainWin.isDestroyed()) mainWin.close(); return true; });
ipcMain.handle('win-is-max', () => !!(mainWin && !mainWin.isDestroyed() && mainWin.isMaximized()));

/* ---------- 网络延迟监测 ----------
 * 每 10 秒对 NGA 主站发一次 HEAD 计时（同类网络诊断/加速器多为 5~15s 一档，取 10s）。
 * 测的是完整 HTTPS 往返（DNS+TCP+TLS+响应头），贴近实际发帖/读帖体感。
 * 结果推给渲染层，按阈值判定「流畅 / 一般 / 卡顿」。 */
let netLatencyTimer = null;
function measureNgALatency() {
  return new Promise((resolve) => {
    const started = Date.now();
    let done = false;
    const finish = (ms) => { if (!done) { done = true; resolve(ms); } };
    try {
      let probe = 'bbs.nga.cn';
      try { probe = new URL(apiOrigin()).hostname; } catch (e2) {}
      const req = https.request({
        host: probe, port: 443, path: '/', method: 'HEAD', timeout: 6000,
        headers: { 'User-Agent': 'Navega/' + app.getVersion(), 'Accept': '*/*' }
      }, (res) => { res.resume(); finish(Date.now() - started); });
      req.on('timeout', () => { req.destroy(); });
      req.on('error', () => { finish(-1); });
      req.end();
    } catch (e) { finish(-1); }
    setTimeout(() => finish(-1), 7000);
  });
}
function classifyLatency(ms) {
  if (ms < 0) return { level: 'off', text: '离线', color: '#c0392b' };
  if (ms < 120) return { level: 'good', text: '流畅', color: '#1aad19' };
  if (ms < 300) return { level: 'fair', text: '一般', color: '#e6a23c' };
  return { level: 'poor', text: '卡顿', color: '#c0392b' };
}
async function startNetLatency() {
  const push = async () => {
    if (!mainWin || mainWin.isDestroyed()) return;
    const ms = await measureNgALatency();
    const c = classifyLatency(ms);
    try { mainWin.webContents.send('net-latency', { ms, ...c }); } catch (e) {}
  };
  await push();
  if (netLatencyTimer) clearInterval(netLatencyTimer);
  netLatencyTimer = setInterval(push, 10000);
  netLatencyTimer.unref && netLatencyTimer.unref();
}
// 手动刷新延迟（点状态区时调用）
ipcMain.handle('net-latency-refresh', async () => {
  const ms = await measureNgALatency();
  const c = classifyLatency(ms);
  if (mainWin && !mainWin.isDestroyed()) { try { mainWin.webContents.send('net-latency', { ms, ...c }); } catch (e) {} }
  return { ms, ...c };
});
// 摸鱼/皮肤状态同步：改窗口标题 + 任务栏/托盘图标 + 托盘菜单
// st: { on, kind, doc, theme, minToTray, icon, iconId, iconData }
ipcMain.handle('fish-ui', (e, st) => {
  if (!st || typeof st !== 'object') return false;
  fishState.on = !!st.on;
  fishState.kind = 'wps'; // 摸鱼仅 WPS 皮肤
  fishState.doc = typeof st.doc === 'string' && st.doc ? st.doc : '客户资料';
  fishState.theme = ['blue', 'yellow', 'yellowfull', 'wps', 'wechat'].includes(st.theme) ? st.theme : 'wechat';
  fishState.minToTray = !!st.minToTray;
  fishState.icon = !!st.icon;
  fishState.iconId = typeof st.iconId === 'string' ? st.iconId : '';
  fishState.iconData = typeof st.iconData === 'string' ? st.iconData : '';
  ensureTray();
  applyFishUI();
  return true;
});

/* ---------- 创建桌面快捷方式 ----------
 * 名称用「假名」（摸鱼标题），图标用当前任务栏显示的图标：
 * 自定义上传图标 > 内置替换图标 > 默认 exe 图标。
 * 目标固定为当前 exe，移动软件后快捷方式会失效——渲染层负责弹确认提醒。 */
ipcMain.handle('create-desktop-shortcut', async (e, opts) => {
  try {
    const o = opts || {};
    const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim() : BRAND;
    const exe = app.isPackaged ? process.execPath : process.execPath; // portable 下 execPath 就是 exe 本身
    const desktop = app.getPath('desktop');
    const linkPath = path.join(desktop, name.replace(/[\\/:*?"<>|]/g, '_') + '.lnk');

    // 决定图标：自定义 dataURL 图标落临时 .ico，其次内置替换图标，最后 exe 默认图标
    let iconPath = '';
    let tmpIcon = '';
    try {
      if (o.iconData && /^data:image\//.test(o.iconData)) {
        const img = nativeImage.createFromDataURL(o.iconData);
        if (!img.isEmpty()) {
          tmpIcon = path.join(app.getPath('userData'), '_shortcut_icon.png');
          fs.writeFileSync(tmpIcon, img.toPNG());
          iconPath = tmpIcon;
        }
      }
      if (!iconPath && typeof o.iconId === 'string' && o.iconId) {
        const p = path.join(__dirname, 'assets', 'fish', o.iconId + '.png');
        if (fs.existsSync(p)) iconPath = p;
      }
    } catch (ie) {}

    const ok = shell.writeShortcutLink(linkPath, {
      target: exe,
      args: '',
      cwd: path.dirname(exe),
      description: name + '（' + BRAND + ' 桌面快捷方式）',
      icon: iconPath || exe,
      iconIndex: 0
    });
    LOG.info('[shortcut]', '创建桌面快捷方式', { name, linkPath, icon: iconPath || 'exe', ok });
    return { ok: !!ok, linkPath, err: ok ? '' : 'writeShortcutLink 返回 false' };
  } catch (err) {
    LOG.error('[shortcut]', '创建失败', { err: String(err && err.message || err) });
    return { ok: false, err: String(err && err.message || err) };
  }
});

/* ---------- 打标签备份：我的文档（静默）/ 手动另存 ----------
 * 标签数据在 localStorage 的 ngaUserTags，纯本地；这里只负责落盘。 */
function tagBackupName() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `navega-tags-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.json`;
}
ipcMain.handle('backup-tags', async (e, payload) => {
  try {
    const name = (payload && payload.name) || tagBackupName();
    const text = (payload && payload.text) || '';
    /* 默认「我的文档」，可用 backupDir 指定；静默写入不弹框 */
    const dir = (payload && payload.backupDir) || app.getPath('documents');
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
    const full = path.join(dir, name);
    fs.writeFileSync(full, text, 'utf8');
    return { ok: true, path: full, dir: dir };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});
ipcMain.handle('backup-tags-as', async (e, payload) => {
  try {
    const name = (payload && payload.name) || tagBackupName();
    const text = (payload && payload.text) || '';
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: '保存打标签备份',
      defaultPath: path.join(app.getPath('documents'), name),
      filters: [{ name: 'JSON 标签备份', extensions: ['json'] }]
    });
    if (canceled || !filePath) return { ok: false, canceled: true };
    fs.writeFileSync(filePath, text, 'utf8');
    return { ok: true, path: filePath, dir: path.dirname(filePath) };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});
ipcMain.handle('read-tags-backup', async () => {
  try {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: '恢复打标签备份',
      properties: ['openFile'],
      filters: [{ name: 'JSON 标签备份', extensions: ['json'] }]
    });
    if (canceled || !filePaths || !filePaths.length) return { ok: false, canceled: true };
    const text = fs.readFileSync(filePaths[0], 'utf8');
    return { ok: true, text: text, name: path.basename(filePaths[0]) };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});

/* ---------- 配置备份导出 / 导入 ---------- */
ipcMain.handle('export-config', async (e, cfg) => {
  try {
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: '导出配置备份',
      defaultPath: BRAND + '配置备份.json',
      filters: [{ name: 'JSON 配置文件', extensions: ['json'] }]
    });
    if (canceled || !filePath) return { ok: false, error: '已取消' };
    fs.writeFileSync(filePath, JSON.stringify(cfg, null, 2), 'utf8');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});
ipcMain.handle('import-config', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: '导入配置备份',
    properties: ['openFile'],
    filters: [{ name: 'JSON 配置文件', extensions: ['json'] }]
  });
  if (canceled || !filePaths.length) return null;
  const txt = fs.readFileSync(filePaths[0], 'utf8');
  const obj = JSON.parse(txt);
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('备份文件格式不正确');
  return obj;
});

// 从登录 cookie 直接读自己的 uid（比提醒接口可靠，不依赖是否有未读消息）
ipcMain.handle('get-uid', async () => {
  try {
    const cks = await ngaSession().cookies.get({ url: apiOrigin() + '/' });
    const c = cks.find(x => x.name === 'ngaPassportUid');
    return c && c.value ? String(c.value).replace(/[^0-9a-zA-Z]/g, '') : '';
  } catch (e) {
    return '';
  }
});

// 右键复制帖子图片到剪贴板
ipcMain.handle('copy-image', async (e, url) => {
  try {
    if (!/^https?:\/\//i.test(url)) return false;
    const res = await ngaSession().fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Referer': HOME_URL }
    });
    const buf = Buffer.from(await res.arrayBuffer());
    const ni = nativeImage.createFromBuffer(buf);
    if (ni.isEmpty()) return false;
    clipboard.writeImage(ni);
    return true;
  } catch (err) {
    return false;
  }
});

// 动图（GIF）nativeImage 解不了：由渲染层用 canvas 转成 PNG dataURL 再走这里
ipcMain.handle('copy-image-data', async (e, dataUrl) => {
  try {
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return false;
    const ni = nativeImage.createFromDataURL(dataUrl);
    if (ni.isEmpty()) return false;
    clipboard.writeImage(ni);
    return true;
  } catch (err) {
    return false;
  }
});

// 复制纯文本（转发链接用；file:// 下 navigator.clipboard 不可靠）
ipcMain.handle('copy-text', (e, text) => {
  try {
    clipboard.writeText(String(text == null ? '' : text));
    return true;
  } catch (err) {
    return false;
  }
});

/* 转发长图：在隐藏窗口里按当前皮肤渲染 HTML 再截图。
 * v2.4 提速要点：
 *  1) 隐藏窗口复用（连续生成不再反复 new BrowserWindow，省掉最大的一笔启动开销）；
 *  2) 把窗口高度直接设成「内容总高」，绝大多数转发图一次 capturePage 就能截全，
 *     不再滚动分片 —— 原来每片都要 scrollTo + 双 rAF + PNG 编码，片一多就明显慢；
 *  3) 只有内容超过安全高度（纹理上限）时才回退到分片；
 *  4) 返回每片的实际像素尺寸，渲染层只有一片时可直接用，连 canvas 拼接都省了。 */
let fwdWin = null;
let fwdWinIdle = null;
const FWD_PROBE_H = 900;      // 探测用窗口高度
const FWD_SAFE_H = 7000;      // 单次截图的最大内容高度（2x 位图 14000px，安全）
const FWD_MAX_H = 16000;      // 总内容硬上限

function ensureFwdWin(width, height) {
  if (fwdWin && !fwdWin.isDestroyed()) {
    try { fwdWin.setContentSize(width, height); return fwdWin; } catch (err) {}
  }
  fwdWin = new BrowserWindow({
    width,
    height,
    show: false,
    useContentSize: true,
    backgroundColor: '#ffffff',
    webPreferences: {
      partition: PARTITION,
      backgroundThrottling: false,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      offscreen: false
    }
  });
  return fwdWin;
}
function scheduleFwdWinIdle() {
  if (fwdWinIdle) clearTimeout(fwdWinIdle);
  // 闲置 45 秒后回收隐藏窗口，避免常驻占内存；下一次生成会重新创建
  fwdWinIdle = setTimeout(() => {
    fwdWinIdle = null;
    if (fwdWin && !fwdWin.isDestroyed()) { try { fwdWin.destroy(); } catch (err) {} }
    fwdWin = null;
  }, 45000);
}

ipcMain.handle('capture-long-html', async (e, payload) => {
  const width = Math.min(1200, Math.max(320, Number(payload && payload.width) || 760));
  let win = null;
  try {
    win = ensureFwdWin(width, FWD_PROBE_H);
    try { win.webContents.setZoomFactor(1); } catch (err) {}
    const html = String((payload && payload.html) || '');
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    // 等图片解码完再截，避免转发图里出现空白图片框；超时压到 2.5s（原来 8s 太拖）
    await win.webContents.executeJavaScript(`new Promise(function(res){
      var imgs = [].slice.call(document.images);
      if (!imgs.length) return res(1);
      var left = imgs.length, done = false;
      var fin = function(){ if (--left <= 0 && !done) { done = true; res(1); } };
      imgs.forEach(function(im){
        if (im.complete) fin();
        else { im.addEventListener('load', fin); im.addEventListener('error', fin); }
      });
      setTimeout(function(){ if (!done) { done = true; res(1); } }, 2500);
    })`, true);
    const total = Math.ceil(Number(await win.webContents.executeJavaScript(
      'Math.max(document.documentElement.scrollHeight, document.body.scrollHeight, window.innerHeight)', true)) || 0);
    const H = Math.max(1, Math.min(total, FWD_MAX_H));
    const slices = [];
    const sizes = [];

    if (H <= FWD_SAFE_H) {
      /* 一次截全图：把视口拉到和内容一样高，capturePage 的 rect 就不会超出视口 */
      try { win.setContentSize(width, H); } catch (err) {}
      await win.webContents.executeJavaScript(
        'new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ r(1); }); }); })', true);
      const vh = Math.ceil(Number(await win.webContents.executeJavaScript('window.innerHeight', true)) || H);
      const h = Math.min(H, vh);
      const img = await win.webContents.capturePage({ x: 0, y: 0, width, height: h });
      if (img && !img.isEmpty()) {
        const sz = img.getSize();
        slices.push(img.toDataURL());
        sizes.push({ w: sz.width, h: sz.height });
      }
    } else {
      /* 超长回退：窗口高度固定为安全高度，按实际 scrollY 修正截取矩形 */
      try { win.setContentSize(width, FWD_SAFE_H); } catch (err) {}
      await win.webContents.executeJavaScript(
        'new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ r(1); }); }); })', true);
      const vh = Math.ceil(Number(await win.webContents.executeJavaScript('window.innerHeight', true)) || FWD_SAFE_H);
      const step = Math.max(200, Math.min(FWD_SAFE_H, vh));
      for (let y = 0; y < H; y += step) {
        const h = Math.min(step, H - y);
        const sy = Number(await win.webContents.executeJavaScript(
          `(window.scrollTo(0, ${y}), new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ r(window.scrollY || window.pageYOffset || 0); }); }); }))`, true)) || 0;
        const rectY = Math.max(0, Math.min(Math.max(0, vh - h), Math.round(y - sy)));
        const img = await win.webContents.capturePage({ x: 0, y: rectY, width, height: h });
        if (!img || img.isEmpty()) continue;
        const sz = img.getSize();
        slices.push(img.toDataURL());
        sizes.push({ w: sz.width, h: sz.height });
      }
    }
    scheduleFwdWinIdle();
    return { ok: slices.length > 0, slices, sizes, width, height: H, truncated: total > FWD_MAX_H, error: slices.length ? '' : '截图失败' };
  } catch (err) {
    // 复用窗口异常时销毁，下次重建，避免坏状态一直复用
    if (fwdWin && !fwdWin.isDestroyed()) { try { fwdWin.destroy(); } catch (e) {} }
    fwdWin = null;
    LOG.error('fwd', '生成转发长图失败', { error: String(err && err.message || err) });
    return { ok: false, slices: [], sizes: [], error: String(err && err.message || err) };
  }
});

ipcMain.handle('save-image-data', async (e, payload) => {
  try {
    const dataUrl = String((payload && payload.dataUrl) || '');
    if (!dataUrl.startsWith('data:image/')) return { ok: false, error: '图片数据无效' };
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: '保存转发图片',
      defaultPath: (payload && payload.name) || (BRAND + '-转发-' + Date.now() + '.png'),
      filters: [{ name: 'PNG 图片', extensions: ['png'] }]
    });
    if (canceled || !filePath) return { ok: false, error: '已取消' };
    const b64 = dataUrl.replace(/^data:image\/[a-z+]+;base64,/, '');
    fs.writeFileSync(filePath, Buffer.from(b64, 'base64'));
    return { ok: true, filePath };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});

/* 保存帖子图片到磁盘（右键菜单「保存图片」）：
 * 渲染层已经把图片抓成 base64 传过来，这里弹保存框。
 * defaultDir = 上次保存的目录（记忆位置），没记过则用「下载」目录。 */
ipcMain.handle('save-image-file', async (e, payload) => {
  try {
    const b64 = String((payload && payload.b64) || '');
    if (!b64) return { ok: false, error: '图片数据为空' };
    const name = String((payload && payload.name) || '');
    const ext = (/\.([a-z0-9]{2,5})$/i.exec(name) || [])[1]
      || String((payload && payload.ext) || '')
      || 'png';
    const base = (name.replace(/\.[a-z0-9]{2,5}$/i, '') || BRAND + '-图片-' + Date.now()).slice(0, 60);
    const defDir = (payload && payload.dir) || app.getPath('downloads');
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: '保存图片',
      defaultPath: (require('path').join(defDir, base + '.' + ext)),
      filters: [{ name: '图片文件', extensions: [ext] }]
    });
    if (canceled || !filePath) return { ok: false, error: '已取消' };
    fs.writeFileSync(filePath, Buffer.from(b64, 'base64'));
    LOG.info('img', '图片已保存', { filePath, bytes: b64.length });
    return { ok: true, filePath, dir: require('path').dirname(filePath) };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err) };
  }
});

/* 上传图片/附件到 NGA（发帖编辑器）：
 * multipart 走 session.fetch（自动带登录 Cookie），响应为 GBK 编码的 JS 变量。
 * 注意：Electron 的 session.fetch（Chromium 网络栈）不接受 Node 的 FormData，
 * 必须按 multipart 规范手工拼 body（boundary 分隔）。
 * payload: { url, fields:{..}, fileField, fileName, mime, b64 } */
ipcMain.handle('nga-upload', async (e, payload) => {
  try {
    const boundary = '----Navega' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const chunks = [];
    const push = (s) => chunks.push(Buffer.from(s, 'utf8'));
    Object.keys((payload && payload.fields) || {}).forEach(k => {
      push(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${String(payload.fields[k])}\r\n`);
    });
    const fileBuf = Buffer.from(String((payload && payload.b64) || ''), 'base64');
    const fileName = String(payload.fileName || 'file').replace(/["\r\n]/g, '_');
    push(`--${boundary}\r\nContent-Disposition: form-data; name="${String(payload.fileField || 'attachment_file1')}"; filename="${fileName}"\r\nContent-Type: ${String(payload.mime || 'application/octet-stream')}\r\n\r\n`);
    chunks.push(fileBuf);
    push(`\r\n--${boundary}--\r\n`);
    const body = Buffer.concat(chunks);
    const WP_UA = 'NGA_WP_JW/(;WINDOWS)';
    /* session.fetch（Chromium）对 multipart body / 自定义 Origin 有限制（ERR_FAILED），
     * 改用 net.request：header 完全可控，并挂到 NGA 会话自动带 Cookie */
    const { net } = require('electron');
    const r2 = net.request({
      method: 'POST',
      url: String(payload.url),
      session: ngaSession()
    });
    r2.setHeader('User-Agent', WP_UA);
    r2.setHeader('X-User-Agent', WP_UA);
    r2.setHeader('Referer', 'https://bbs.nga.cn/');
    r2.setHeader('Origin', 'https://bbs.nga.cn');
    r2.setHeader('Content-Type', 'multipart/form-data; boundary=' + boundary);
    const result = await new Promise((resolve, reject) => {
      const chunks2 = [];
      r2.on('response', (resp) => {
        resp.on('data', (c) => chunks2.push(c));
        resp.on('end', () => resolve({ status: resp.statusCode, buf: Buffer.concat(chunks2) }));
      });
      r2.on('error', reject);
      r2.write(body);
      r2.end();
    });
    let txt;
    try { txt = new TextDecoder('gb18030').decode(result.buf); } catch (err) { txt = result.buf.toString('latin1'); }
    LOG.info('net', 'UPLOAD ' + String(payload.url).replace(/^https?:\/\/[^/]+/, ''), { st: result.status, bytes: result.buf.length, head: txt.slice(0, 300) });
    return { ok: result.status >= 200 && result.status < 300, status: result.status, body: txt };
  } catch (err) {
    LOG.warn('net', '上传失败', { error: String(err && err.message || err) });
    return { ok: false, error: String(err && err.message || err) };
  }
});

ipcMain.handle('logout', async () => {
  try {
    await ngaSession().clearStorageData({ storages: ['cookies', 'localstorage'] });
  } catch (e) {}
  if (mainWin) { try { mainWin.destroy(); } catch (e) {} mainWin = null; }
  createLoginWindow();
  return true;
});

ipcMain.handle('open-external', (e, url) => {
  if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  return true;
});

// 账号切换：导出/导入登录 cookie（多账号保存在渲染层 localStorage）
ipcMain.handle('export-cookies', async () => {
  try {
    const cks = await ngaSession().cookies.get({ url: apiOrigin() + '/' });
    return cks
      .filter(c => c.value && (c.name.startsWith('ngaPassport') || c.name === 'ngasid' || c.name === 'cn_nga_sid' || c.name === 'cn_nga_tracecid' || c.name === 'cf_use_tail' || c.name === 'guestid'))
      .map(c => ({
        name: c.name, value: c.value, domain: c.domain,
        path: c.path || '/', secure: !!c.secure, httpOnly: !!c.httpOnly,
        expirationDate: c.expirationDate || undefined
      }));
  } catch (err) {
    return [];
  }
});

ipcMain.handle('import-cookies', async (e, cookies) => {
  const ses = ngaSession();
  let n = 0;
  for (const c of (cookies || [])) {
    try {
      const url = `${c.secure ? 'https' : 'http'}://${String(c.domain).replace(/^\./, '')}${c.path || '/'}`;
      await ses.cookies.set({
        url,
        name: c.name,
        value: c.value,
        domain: c.domain,
        path: c.path || '/',
        secure: !!c.secure,
        httpOnly: !!c.httpOnly,
        expirationDate: c.expirationDate
      });
      n++;
    } catch (err) {}
  }
  return n;
});

/* 日志目录放在 userData 下，卸载/换版本都不会丢；先于窗口创建初始化 */
function initLogger() {
  try {
    logger.init(path.join(app.getPath('userData'), 'logs'));
  } catch (e) {}
}
function setupCrashLogging() {
  process.on('uncaughtException', (err) => {
    LOG.error('crash', '未捕获异常：' + (err && err.message || err), { stack: err && err.stack });
  });
  process.on('unhandledRejection', (reason) => {
    LOG.error('crash', '未处理的 Promise 拒绝：' + String(reason && reason.message || reason), { stack: reason && reason.stack });
  });
  app.on('render-process-gone', (e, contents, details) => {
    LOG.error('crash', '渲染进程退出', { reason: details && details.reason, code: details && details.exitCode });
  });
  app.on('child-process-gone', (e, details) => {
    LOG.error('crash', '子进程退出', { type: details && details.type, reason: details && details.reason });
  });
  app.on('web-contents-created', (e, contents) => {
    contents.on('did-fail-load', (ev, code, desc, url) => {
      if (code === -3) return; // 主动取消不算错误
      LOG.warn('page', '页面加载失败', { code, desc, url: String(url).slice(0, 200) });
    });
    contents.on('console-message', (ev, level, message, line, sourceId) => {
      if (level < 2) return;
      const msg = String(message);
      // Electron 自带的 CSP 安全提示每次启动都刷一遍，属于固定噪音，不记
      if (/Electron Security Warning|Insecure Content-Security-Policy/.test(msg)) return;
      LOG.warn('ui', msg.slice(0, 600), { line, src: String(sourceId || '').split('/').pop() });
    });
    contents.on('preload-error', (ev, preloadPath, err) => {
      LOG.error('ui', 'preload 脚本出错', { preloadPath, error: String(err && err.message || err) });
    });
  });
}
setupUserData();   // 必须先于 logger.init：日志目录取自 userData
initLogger();
setupCrashLogging();

app.whenReady().then(async () => {
  LOG.info('boot', 'whenReady，准备创建窗口', { brand: BRAND });
  // 任务栏分组 / 通知 / 图标归属都认这个 ID，必须和打包 appId 一致
  try { app.setAppUserModelId('com.angalia.desktop'); } catch (e) {}
  setupAdBlock(ngaSession());
  setupAdBlock(session.defaultSession);
  // 启动直接进入主界面；登录改由用户在顶栏点「账号登录」主动触发
  createMainWindow();
});

app.on('before-quit', () => {
  LOG.info('boot', '========== 应用退出 ==========');
  app.isQuitting = true;
  if (tray) { try { tray.destroy(); } catch (e) {} tray = null; }
});

app.on('window-all-closed', () => {
  // 登录窗口 -> 主窗口切换期间不要退出
  if (switchingToMain) return;
  app.quit();
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWin) {
      if (mainWin.isMinimized()) mainWin.restore();
      mainWin.focus();
    } else if (loginWin) {
      loginWin.focus();
    }
  });
}
