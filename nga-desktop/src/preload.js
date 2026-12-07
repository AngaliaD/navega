const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nga', {
  fetch: (url, opts) => ipcRenderer.invoke('nga-fetch', url, opts),
  checkLogin: () => ipcRenderer.invoke('check-login'),
  openLogin: () => ipcRenderer.invoke('open-login'),
  getUid: () => ipcRenderer.invoke('get-uid'),
  copyImage: (url) => ipcRenderer.invoke('copy-image', url),
  copyImageData: (dataUrl) => ipcRenderer.invoke('copy-image-data', dataUrl),
  copyText: (text) => ipcRenderer.invoke('copy-text', text),
  captureLongHtml: (payload) => ipcRenderer.invoke('capture-long-html', payload),
  saveImageData: (payload) => ipcRenderer.invoke('save-image-data', payload),
  logout: () => ipcRenderer.invoke('logout'),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  exportCookies: () => ipcRenderer.invoke('export-cookies'),
  importCookies: (cookies) => ipcRenderer.invoke('import-cookies', cookies),
  bossHide: () => ipcRenderer.invoke('boss-hide'),
  setFishState: (st) => ipcRenderer.invoke('fish-ui', st),
  exportConfig: (cfg) => ipcRenderer.invoke('export-config', cfg),
  importConfig: () => ipcRenderer.invoke('import-config'),
  backupTags: (payload) => ipcRenderer.invoke('backup-tags', payload),
  backupTagsAs: (payload) => ipcRenderer.invoke('backup-tags-as', payload),
  readTagsBackup: () => ipcRenderer.invoke('read-tags-backup'),
  onTrayFishToggle: (cb) => ipcRenderer.on('tray-fish-toggle', () => cb()),
  onMinTrayChanged: (cb) => ipcRenderer.on('min-tray-changed', (e, v) => cb(v)),
  onLoginSuccess: (cb) => ipcRenderer.on('login-success', () => cb()),
  /* 运行日志：渲染层的错误/关键动作写到主进程日志文件 */
  logEvent: (level, tag, msg, extra) => ipcRenderer.invoke('log-event', level, tag, msg, extra).catch(() => {}),
  getLogSettings: () => ipcRenderer.invoke('log-get').catch(() => null),
  setLogSettings: (opts) => ipcRenderer.invoke('log-set', opts).catch(() => null),
  openLogDir: () => ipcRenderer.invoke('log-open-dir').catch(() => ({ ok: false })),
  exportDiagnostics: (extra) => ipcRenderer.invoke('log-export', extra).catch(() => ({ ok: false })),
  /* 自绘标题栏：窗口控制 + 网络延迟 */
  winMinimize: () => ipcRenderer.invoke('win-minimize'),
  winToggleMax: () => ipcRenderer.invoke('win-toggle-max'),
  winClose: () => ipcRenderer.invoke('win-close'),
  winIsMax: () => ipcRenderer.invoke('win-is-max'),
  netLatencyRefresh: () => ipcRenderer.invoke('net-latency-refresh').catch(() => null),
  onNetLatency: (cb) => ipcRenderer.on('net-latency', (e, v) => cb(v)),
  onWinMaxChanged: (cb) => ipcRenderer.on('win-max-changed', (e, v) => cb(v)),
  /* 编辑器上传图片/附件（multipart 走主进程，带登录 Cookie） */
  ngaUpload: (payload) => ipcRenderer.invoke('nga-upload', payload),
  /* 右键保存图片（主进程弹保存框，支持记忆上次目录） */
  saveImageFile: (payload) => ipcRenderer.invoke('save-image-file', payload),
  /* 创建桌面快捷方式（名称=假名，图标=当前替换图标） */
  createDesktopShortcut: (opts) => ipcRenderer.invoke('create-desktop-shortcut', opts),
  /* 接入点域名：渲染层启动/改设置时同步到主进程（cookie/延迟监测跟随） */
  setApiDomain: (url) => ipcRenderer.invoke('set-api-domain', url).catch(() => null),
  getApiDomain: () => ipcRenderer.invoke('get-api-domain').catch(() => null)
});
