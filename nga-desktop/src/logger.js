/* ================= 运行日志（主进程） =================
 * 目标：出问题不用让用户复现，拿到日志就能定位。
 * - 按天分文件：logs/app-2026-12-02.log
 * - 单文件超 2MB 滚动：app-2026-12-02.1.log / .2.log / .3.log，最多 3 个分片
 * - 自动清理 7 天前的日志
 * - 总量封顶 20MB：即使某天日志狂刷，整个目录也不会无限增长
 * - 异步追加写，写失败静默丢弃，绝不因为日志把程序搞崩
 * - 强制脱敏：cookie / token / 密码永远不落盘
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };
const MAX_SIZE = 2 * 1024 * 1024;
const KEEP_DAYS = 7;
const MAX_SHARD = 3;
const TOTAL_MAX = 20 * 1024 * 1024;   // 整个日志目录的总容量上限

const state = {
  dir: '',
  enabled: true,
  level: 'info',
  date: '',
  size: 0,
  queue: [],
  writing: false,
  dropped: 0,
  boot: Date.now()
};

/* 敏感字段一律打码，只保留长度，避免日志泄露账号凭证 */
const SECRET_KEYS = [
  'cookie', 'set-cookie', 'authorization', 'access_token', 'accesstoken',
  'token', 'password', 'passwd', 'ngaPassportCid', 'ngaPassportUid', 'ngaPassportUidSafe'
];
const SECRET_RE = new RegExp('((?:' + SECRET_KEYS.join('|') + ')\\s*[:=]\\s*)([^\\s;&,\\]\\}\\)]{2,})', 'gi');

function mask(text) {
  let out = String(text == null ? '' : text);
  out = out.replace(SECRET_RE, (m, p1, val) => p1 + '<hidden:' + val.length + '>');
  // 单独出现的 32/40 位十六进制串（多半是 token）也打掉
  out = out.replace(/\b[0-9a-f]{32,64}\b/gi, (m) => '<hidden:' + m.length + '>');
  return out;
}

function pad(n, w) {
  let s = String(n);
  while (s.length < w) s = '0' + s;
  return s;
}
function stamp(d) {
  const t = d || new Date();
  return t.getFullYear() + '-' + pad(t.getMonth() + 1, 2) + '-' + pad(t.getDate(), 2) +
    ' ' + pad(t.getHours(), 2) + ':' + pad(t.getMinutes(), 2) + ':' + pad(t.getSeconds(), 2) +
    '.' + pad(t.getMilliseconds(), 3);
}
function dayKey(d) {
  const t = d || new Date();
  return t.getFullYear() + '-' + pad(t.getMonth() + 1, 2) + '-' + pad(t.getDate(), 2);
}
function fileFor(date, shard) {
  return path.join(state.dir, 'app-' + date + (shard ? '.' + shard : '') + '.log');
}

function prune() {
  if (!state.dir) return;
  try {
    const now = Date.now();
    const files = [];
    fs.readdirSync(state.dir).forEach(f => {
      if (!/^app-\d{4}-\d{2}-\d{2}(\.\d)?\.log$/.test(f)) return;
      const p = path.join(state.dir, f);
      try {
        const st = fs.statSync(p);
        // 1) 先按天数删过期文件
        if (now - st.mtimeMs > KEEP_DAYS * 864e5) { try { fs.unlinkSync(p); } catch (e) {} return; }
        files.push({ p, mtime: st.mtimeMs, size: st.size });
      } catch (e) {}
    });
    // 2) 再按总容量封顶：从最旧的开始删，直到总量回到上限以内。
    //    正在写的当天文件 mtime 最新，永远排在最后，不会被自己删掉。
    let total = files.reduce((a, b) => a + b.size, 0);
    if (total > TOTAL_MAX) {
      files.sort((a, b) => a.mtime - b.mtime);
      for (const f of files) {
        if (total <= TOTAL_MAX) break;
        try { fs.unlinkSync(f.p); total -= f.size; } catch (e) {}
      }
    }
  } catch (e) {}
}

function rotateIfNeeded(date) {
  // 单日文件超限 → 依次后移成 .1 .2 .3，超出 MAX_SHARD 的最老分片直接丢弃
  if (state.size < MAX_SIZE) return;
  try {
    const oldest = fileFor(date, MAX_SHARD);
    if (fs.existsSync(oldest)) { try { fs.unlinkSync(oldest); } catch (e) {} }
    for (let i = MAX_SHARD - 1; i >= 1; i--) {
      const from = fileFor(date, i);
      if (!fs.existsSync(from)) continue;
      try { fs.renameSync(from, fileFor(date, i + 1)); } catch (e) {}
    }
    const cur = fileFor(date, 0);
    if (fs.existsSync(cur)) fs.renameSync(cur, fileFor(date, 1));
    state.size = 0;
  } catch (e) {
    state.size = 0;
  }
}

function flush() {
  if (state.writing || !state.queue.length) return;
  if (!state.dir) {
    state.queue.length = 0;
    return;
  }
  const chunk = state.queue.join('');
  state.queue.length = 0;
  state.writing = true;
  const date = state.date || dayKey();
  state.size += Buffer.byteLength(chunk);
  rotateIfNeeded(date);
  const target = fileFor(date, 0);
  fs.appendFile(target, chunk, 'utf8', () => {
    state.writing = false;
    if (state.queue.length) flush();
  });
}

function stringifyExtra(extra) {
  if (extra == null) return '';
  if (typeof extra === 'string') return ' ' + extra;
  try {
    const s = JSON.stringify(extra);
    if (!s || s === '{}') return '';
    return ' ' + (s.length > 1200 ? s.slice(0, 1200) + '…' : s);
  } catch (e) {
    return ' ' + String(extra);
  }
}

function write(level, tag, msg, extra) {
  if (!state.enabled) return;
  if (LEVELS[level] == null) level = 'info';
  if (LEVELS[level] > LEVELS[state.level]) return;
  const now = new Date();
  const d = dayKey(now);
  if (d !== state.date) {
    state.date = d;
    state.size = 0;
    prune();
  }
  let line = stamp(now) + ' [' + level.toUpperCase() + '] [' + (tag || 'app') + '] ' + mask(msg);
  line += mask(stringifyExtra(extra));
  if (line.length > 4000) line = line.slice(0, 4000) + '…';
  state.queue.push(line + '\n');
  if (state.queue.length > 5000) {
    state.dropped += state.queue.length - 1000;
    state.queue = state.queue.slice(-1000);
  }
  flush();
}

const log = {
  error: (tag, msg, extra) => write('error', tag, msg, extra),
  warn: (tag, msg, extra) => write('warn', tag, msg, extra),
  info: (tag, msg, extra) => write('info', tag, msg, extra),
  debug: (tag, msg, extra) => write('debug', tag, msg, extra)
};

function init(dir) {
  state.dir = dir;
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
  state.date = dayKey();
  try {
    const p = fileFor(state.date, 0);
    if (fs.existsSync(p)) state.size = fs.statSync(p).size;
  } catch (e) {}
  prune();
  write('info', 'boot', '========== 应用启动 ==========', {
    version: process.env.APP_VERSION || '',
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    arch: process.arch,
    win: os.release(),
    locale: process.env.LANG || '',
    appVersionFromPkg: true
  });
}

function setOptions(opts) {
  if (!opts) return;
  if (typeof opts.enabled === 'boolean') {
    if (!opts.enabled) write('info', 'boot', '日志已关闭');
    state.enabled = opts.enabled;
  }
  if (opts.level && LEVELS[opts.level] != null) state.level = opts.level;
}

function getOptions() {
  return { enabled: state.enabled, level: state.level, dir: state.dir, size: state.size, dropped: state.dropped };
}

function dirPath() { return state.dir; }

/* 读取最近日志（供导出 / 界面预览），按时间顺序拼接 */
function readRecent(maxLines) {
  const limit = maxLines || 1200;
  if (!state.dir) return '';
  let files = [];
  try {
    files = fs.readdirSync(state.dir)
      .filter(f => /^app-\d{4}-\d{2}-\d{2}(\.\d)?\.log$/.test(f))
      .sort();
  } catch (e) { return ''; }
  let text = '';
  for (let i = files.length - 1; i >= 0 && text.split('\n').length < limit; i--) {
    try {
      const s = fs.readFileSync(path.join(state.dir, files[i]), 'utf8');
      text = '# ===== ' + files[i] + ' =====\n' + s + '\n' + text;
    } catch (e) {}
  }
  const lines = text.split('\n');
  if (lines.length > limit) text = lines.slice(lines.length - limit).join('\n');
  return text;
}

/* 诊断报告：系统信息 + 最近日志，用户发这一个文件就能定位问题 */
function diagnostics(extra) {
  const info = {
    time: stamp(),
    appVersion: (extra && extra.appVersion) || '',
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    v8: process.versions.v8,
    platform: process.platform + ' ' + process.arch,
    osRelease: os.release(),
    totalMemGB: Math.round(os.totalmem() / 1073741824 * 10) / 10,
    freeMemGB: Math.round(os.freemem() / 1073741824 * 10) / 10,
    cpus: os.cpus().length,
    locale: Intl.DateTimeFormat().resolvedOptions().locale,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    uptimeSec: Math.round((Date.now() - state.boot) / 1000),
    logDropped: state.dropped,
    state: (extra && extra.state) || null
  };
  const head = [
    'NGA 社区客户端 · 诊断报告',
    '----------------------------------------',
    JSON.stringify(info, null, 2),
    '----------------------------------------',
    ''
  ].join('\n');
  return head + readRecent(2000);
}

module.exports = { init, setOptions, getOptions, dirPath, readRecent, diagnostics, log, mask, stamp };
