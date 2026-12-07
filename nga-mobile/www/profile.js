/* profile.js —— 用户资料 / 历史域（v1.0.83 A第9轮自 renderer.js 搬入，逐字原样） */

/* ---------- 用户资料浮窗 + 打标签 ---------- */
/* profCurrentUid —— 已搬入 store.js */
function renderProfTags() {
  const box = $('#profTags');
  const tags = tagsOf(profCurrentUid);
  box.innerHTML = '';
  tags.forEach((t, i) => {
    const chip = document.createElement('span');
    chip.className = 'tag-chip';
    chip.innerHTML = `${esc(t)}<span class="tag-x" data-i="${i}" title="删除标签">×</span>`;
    chip.querySelector('.tag-x').addEventListener('click', () => {
      const all = getUserTags();
      all[String(profCurrentUid)].splice(i, 1);
      if (!all[String(profCurrentUid)].length) delete all[String(profCurrentUid)];
      saveUserTags(all);
      renderProfTags();
      toast('已删除标签，重新打开帖子后生效');
    });
    box.appendChild(chip);
  });
  /* v1.24：没标签时不占一行（「＋ 标签」按钮已经说明怎么加），
     空容器配合 #profTags:empty 自动收起 */
  if (!tags.length) box.innerHTML = '';
}
function openProfile(uid, name, postEl) {
  profCurrentUid = String(uid);
  const shownName = aliasName(uid, prettyName(name)) || ('UID ' + uid);
  $('#profName').textContent = shownName;
  /* 游客/接口没给昵称时，名字本身就是「UID xxx」，下面那行 UID 不再重复一遍 */
  const uidEl = $('#profUid');
  if (uidEl) {
    const dup = /^UID[:\s]/i.test(String(shownName).trim());
    uidEl.textContent = dup ? '' : 'UID ' + uid;
    uidEl.style.display = dup ? 'none' : '';
  }
  const av = $('#profAvatar');
  let avSrc = '';
  if (postEl) {
    const img = postEl.querySelector('.avatar img');
    avSrc = img ? img.src : '';
  }
  if (avSrc) { av.src = avSrc; av.classList.remove('hidden'); }
  else av.classList.add('hidden');
  /* 换人时头部签名先清空，等资料接口回来再填，避免串到上一个人 */
  const sg = $('#profSign');
  if (sg) { sg.textContent = ''; sg.classList.add('hidden'); }
  const tb = $('#profTagBar');
  if (tb) tb.classList.add('hidden');
  renderProfTags();
  setProfLoc('', '');   // 清掉上一个人的属地，避免串号
  $('#profileMask').classList.remove('hidden');
  const panel = document.querySelector('.prof-panel');
  if (panel) panel.scrollTop = 0;
}
/* 头像点击 → 看大头像（复用图片查看器，能缩放拖动） */
(function () {
  const av = $('#profAvatar');
  if (!av) return;
  av.addEventListener('click', () => {
    const src = av.getAttribute('src');
    if (!src || av.classList.contains('hidden')) { toast('这位用户没有设置头像'); return; }
    openLightboxAt(av, originalImageSrc(src));
  });
})();
/* UID 那行的「＋ 标签」：展开/收起打标签输入条 */
(function () {
  const tg = $('#profTagToggle'), bar = $('#profTagBar'), inp = $('#profTagInput');
  if (!tg || !bar) return;
  tg.addEventListener('click', () => {
    if (String(profCurrentUid) === String(me && me.uid)) { toast('不能给自己打标签'); return; }
    const show = bar.classList.contains('hidden');
    bar.classList.toggle('hidden', !show);
    if (show && inp) setTimeout(() => inp.focus(), 30);
  });
})();
function closeProfile() {
  $('#profileMask').classList.add('hidden');
  // 只是翻了翻资料/记录、没点开任何帖子 → 左栏退回原板块
  const lb = leftBackOnProfileClose;
  leftBackOnProfileClose = null;
  if (lb && !lb.opened && leftMode === 'posts' && lb.fid != null) selectBoard(lb.fid);
}
$('#profCloseBtn').addEventListener('click', closeProfile);
$('#profileMask').addEventListener('click', (e) => {
  if (e.target.id === 'profileMask') closeProfile();
});
$('#profTagInput').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const val = e.target.value.trim();
  if (!val || !profCurrentUid) return;
  if (String(profCurrentUid) === String(me && me.uid)) { toast('不能给自己打标签'); return; }
  if (val.length > 20) { toast('标签最长 20 个字'); return; }
  const all = getUserTags();
  const arr = all[String(profCurrentUid)] || [];
  if (arr.includes(val)) { toast('已有这个标签'); return; }
  if (arr.length >= 10) { toast('最多 10 个标签'); return; }
  arr.push(val);
  all[String(profCurrentUid)] = arr;
  saveUserTags(all);
  e.target.value = '';
  renderProfTags();
  toast(`已打标签「${val}」，TA 的发言都会显示`);
});
/* IP 只做掩码展示：NGA 公开的是「IP 属地」，个别账号资料里若带回 IP 也隐去后两段 */
function maskIp(ip) {
  const s = String(ip == null ? '' : ip).trim();
  if (!s) return '';
  if (s.includes(':')) {
    const p = s.split(':').filter(Boolean);
    return p.slice(0, 2).join(':') + ':*';
  }
  const p = s.split('.');
  if (p.length === 4) return `${p[0]}.${p[1]}.*.*`;
  return s;
}
/* 资料浮窗头部：UID 下面一行展示 IP 属地 / 地区
 * force=true 时即使查不到也显示「未公开」，避免看起来像没这个功能 */
function setProfLoc(ipLoc, region, force) {
  const el = $('#profLoc');
  if (!el) return;
  const a = String(ipLoc || '').trim();
  const b = String(region || '').trim();
  const chips = [];
  if (a) chips.push(`<span class="pl-chip">IP 属地 <b>${esc(a)}</b></span>`);
  else if (force) chips.push('<span class="pl-chip">IP 属地 <b>未公开</b></span>');
  if (b && b !== a) chips.push(`<span class="pl-chip">地区 <b>${esc(b)}</b></span>`);
  el.innerHTML = chips.join('');
}
async function loadProfileInfo(uid) {
  const pane = $('#profPaneInfo');
  pane.innerHTML = '<div class="loading">正在加载用户资料…</div>';
  try {
    const res = await window.nga.fetch(`${API}/nuke.php?__lib=ucp&__act=get&uid=${uid}&__output=11`);
    let j;
    try { j = JSON.parse(res.body); } catch (e) { j = null; }
    // NGA 对 ucp 接口有短时限流，返回 error 时字段全是空 —— 单独提示，避免看起来像资料缺失
    const apiErr = j && j.error ? String(Array.isArray(j.error) ? j.error[0] : j.error) : '';
    const d = (j && (j.data || j)) || {};
    const g = (...keys) => {
      for (const k of keys) { const v = deepFindKey(d, k); if (v != null && v !== '') return v; }
      return null;
    };
    const first = (v) => Array.isArray(v) ? (v[0] || '') : v;
    const nickname = first(g('nickname', 'nickName', 'uname')) || $('#profName').textContent;
    const regdate = g('regdate', 'regdate_ts');
    const posts = g('posts', 'postnum');
    const rvrc = g('rvrc', 'reputation');
    const fame = g('fame');
    const gold = g('gold');
    const signature = stripBBCode(String(first(g('signature', 'sign')) || ''));
    // IP 属地 / 地区：NGA 公开字段是 ipLoc（如“上海”“中国香港”），其余键名做兼容兜底
    const normLoc = (v) => {
      const s = String(v == null ? '' : v).trim();
      return /^(尚无记录|暂无|未知|无|保密|隐藏)$/.test(s) ? '' : s;
    };
    const ipLoc = normLoc(first(g('ipLoc', 'iploc', 'ip_location', 'ipLocation')));
    const region = normLoc(first(g('location', 'from', 'area', 'region', 'hometown')));
    const ipMasked = maskIp(first(g('ip', 'ipaddr', 'lastip')));
    setProfLoc(ipLoc, region, true);
    /* 头部签名行：资料接口拿到的签名写进头像下面那一行（单行省略，点开看全文） */
    const signEl = $('#profSign');
    if (signEl) {
      if (signature) {
        /* 签名是 BBCode（常见 [img]…[/img] + 图片路径），以前直接当纯文本塞进去，
           结果把 [img] 里的 URL 原样露在界面上，看着像乱码。
           这里走一次 BBCode→HTML：图片换成占位符（签名图不铺开），
           其余标签正常解析，再由 CSS 做两行截断。 */
        const rawSign = String(signature);
        signEl.innerHTML = convertNGA(rawSign).replace(/<img\b[^>]*>/gi, '<span class="ps-ph">［图片］</span>');
        signEl.title = rawSign.replace(/\[\/?[a-z]+(?:=[^\]]*)?\]/gi, '').replace(/\s+/g, ' ').trim();
        signEl.classList.remove('hidden');
      } else {
        signEl.textContent = '';
        signEl.classList.add('hidden');
      }
    }
    const card = (label, val) => `<div class="pi-card"><span>${esc(label)}</span><b>${esc(val != null && val !== '' ? val : '未知')}</b></div>`;
    const regTxt = regdate ? (typeof regdate === 'number' && regdate > 1e8 ? fmtTime(regdate) : String(regdate)) : '';
    /* 概览里不再列 IP 属地/地区：头部 UID 那一行已经展示，重复一遍只是占格子 */
    pane.innerHTML = `
      <div class="pi-overview">
        <div class="pi-overview-t">账号概览${regTxt ? '<em>注册于 ' + esc(regTxt) + '</em>' : ''}</div>
        <div class="pi-grid">
          ${card('发言数', posts)}${card('威望', rvrc)}${card('声望', fame)}${card('金币', gold)}
        </div>
      </div>
      ${ipMasked ? '<div class="pi-note"><span>🛡</span> 最近登录 IP：' + esc(ipMasked) + '（已隐去后两段）</div>' : ''}
      ${apiErr ? '<div class="pi-note"><span>⚠</span> 接口返回：' + esc(apiErr) + '（短时间内请求过多会被限流，稍后再打开一次即可）</div>' : ''}
      <div class="pi-note"><span>💡</span> 资料与 IP 属地来自 NGA 公开接口（该字段由平台按属地展示，不提供完整 IP）；可切换上方「发帖记录 / 回复记录」查看该用户公开发言。</div>`;
  } catch (e) {
    pane.innerHTML = '<div class="error-box">资料加载失败：' + esc(e.message) + '</div>';
  }
}

/* ---------- 浏览历史 ---------- */
function getHistory() { return JSON.parse(localStorage.getItem('ngaHistory') || '[]'); }
function recordHistory(tid, subject, fid) {
  if (!tid) return;
  let h = getHistory();
  h = h.filter(x => x.tid !== tid);
  const b = boards.find(x => x.fid === fid);
  h.unshift({ tid, subject, fid, fname: b ? b.name : '', ts: Date.now() });
  if (h.length > 200) h.length = 200;
  localStorage.setItem('ngaHistory', JSON.stringify(h));
}
function openHistoryModal() {
  const list = $('#historyList');
  const h = getHistory();
  $('#historyStatus').textContent = h.length ? `共 ${h.length} 条` : '';
  if (!h.length) {
    list.innerHTML = '<div class="placeholder">还没有浏览记录</div>';
  } else {
    list.innerHTML = '';
    h.forEach(item => {
      const row = document.createElement('div');
      row.className = 'history-item';
      row.innerHTML = `
        <span class="h-title">${fmtSubject(item.subject)}</span>
        <span class="h-meta">${esc(item.fname || '')} · ${esc(fmtTime(Math.floor(item.ts / 1000)))}</span>`;
      row.addEventListener('click', () => {
        $('#historyModal').classList.add('hidden');
        openThread(item.tid);
      });
      list.appendChild(row);
    });
  }
  $('#historyList').scrollTop = 0;
  $('#historyModal').classList.remove('hidden');
}
$('#historyCloseBtn').addEventListener('click', () => $('#historyModal').classList.add('hidden'));
$('#historyModal').addEventListener('click', (e) => {
  if (e.target.id === 'historyModal') $('#historyModal').classList.add('hidden');
});
$('#historyClearBtn').addEventListener('click', async () => {
  if (!(await uiConfirm('清空全部浏览历史？'))) return;
  localStorage.removeItem('ngaHistory');
  openHistoryModal();
});

/* ---------- 用户历史发帖/回复（供“我的发言”共用） ---------- */
/* stripBBCode —— 已搬入 format.js（v1.0.83 A第1轮） */
function arrOf(v) {
  if (!v) return [];
  return Array.isArray(v) ? v : Object.keys(v).map(k => v[k]);
}
/* NGA 的「回复搜索」返回结构和「发帖搜索」不同：
 *   发帖：{tid, fid, subject, postdate, ...}
 *   回复：{tid, fid, subject, __P:{tid, pid, content, postdate, postdatetimestamp, denied}}
 * 回复的 pid / 正文 / 时间都在 __P 里，顶层没有；另外站点会给已过期/无权限的帖子返回
 * 「帖子发布或回复时间超过限制」「帐号声望不足」这类占位行，tid 是伪造的小数字（134/250…），
 * 点进去必然 2048:找不到主题，所以这里统一识别并丢弃。 */
const DEAD_ROW_RE = /^(帖子发布或回复时间超过限制|帐号声望不足|帖子被删除|无权限|主题不存在)/;
function normalizeUserRow(r) {
  if (!r || typeof r !== 'object') return null;
  const p = (r.__P && typeof r.__P === 'object') ? r.__P : null;
  const subject = String((p && p.subject) || r.subject || r.title || '');
  // 占位行：站点明确标记 denied 或没有发布时间，一律不可打开
  if (DEAD_ROW_RE.test(subject)) return null;
  if (p && (p.denied === true || !p.postdate)) return null;
  if (!p && r.denied === true) return null;
  const tid = Number(r.tid || r.t || (p && p.tid) || 0);
  const pid = Number((p && p.pid) || r.pid || r.p || 0);
  if (!tid && !pid) return null;
  const content = String((p && p.content) || r.content || r.message || '');
  const lou = Number((p && p.lou != null) ? p.lou : (r.lou != null ? r.lou : (r.floor != null ? r.floor : 0))) || 0;
  const dateRaw = (p && (p.postdate || p.postdatetimestamp)) || r.postdatetimestamp || r.postdate || r.timestamp || 0;
  const nums = typeof dateRaw === 'string' ? dateRaw.replace(/[^\d]/g, '') : dateRaw;
  return {
    tid, pid,
    lou,
    fid: Number(r.fid || (p && p.fid) || 0),
    subject,
    content,
    postdate: nums || 0,
    forum: String(r.fname || r.forum_name || ''),
    isReply: !!p
  };
}
// histCache —— 已搬入 store.js（用户记录请求缓存，防 NGA 风控 503）
function histCacheKey(uid, kind, page) { return uid + '|' + kind + '|' + page; }
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function fetchUserHistory(uid, kind, page = 1) {
  const key = histCacheKey(uid, kind, page);
  const cached = histCache.get(key);
  if (cached && Date.now() - cached.t < 60000) return cached.rows;
  const params = new URLSearchParams({ authorid: String(uid), page: String(page), __output: '11', __inchst: 'UTF8' });
  if (kind === 'reply') params.set('searchpost', '1');
  // NGA 对 authorid 接口有风控：503 时退避重试一次，仍失败给出明确提示
  let res = null, j = null, lastErr = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    res = await window.nga.fetch(`${API}/thread.php?${params}`);
    try { j = JSON.parse(res.body); } catch (e) { j = null; }
    if (res.status === 503 && attempt === 0) { await sleep(900); continue; }
    if (res.ok && !j) { await sleep(500); continue; }
    break;
  }
  if (!res || !res.ok) throw new Error(res && res.status === 503 ? 'NGA 查询过于频繁（503），请稍后再试' : 'HTTP ' + (res ? res.status : 0));
  if (!j) throw new Error('返回数据解析失败');
  if (j.error && j.error[0]) {
    const msg = String(j.error[1] || '接口错误');
    if (/登录|未登录|登陆|2048/.test(msg)) throw new Error('请先登录后再查看用户记录');
    throw new Error(msg);
  }
  const d = j.data || {};
  const rows = arrOf(d.__T).concat(arrOf(d.__R));
  const seen = new Set();
  const out = [];
  rows.forEach(r => {
    const x = normalizeUserRow(r);
    if (!x) return;
    const key2 = x.tid + '_' + x.pid;
    if (seen.has(key2)) return;
    seen.add(key2);
    out.push(x);
  });
  histCache.set(key, { t: Date.now(), rows: out });
  return out;
}
function forumName(fid) {
  const b = boards.find(x => x.fid === fid);
  return b ? b.name : (fid ? 'fid ' + fid : '');
}
function historyRowsHtml(rows, filter) {
  const kw = (filter || '').trim().toLowerCase();
  const list = kw ? rows.filter(r => (r.subject + r.content + forumName(r.fid)).toLowerCase().includes(kw)) : rows;
  if (!list.length) return '<div class="placeholder">' + (kw ? '没有匹配的记录' : '暂无记录') + '</div>';
  return list.slice(0, 200).map(r => {
    const title = decodeLite(r.subject || stripBBCode(r.content).slice(0, 60) || '(无标题)');
    const snippet = r.subject ? decodeLite(stripBBCode(r.content)).slice(0, 90) : '';
    const tag = r.lou > 0 ? ('#' + r.lou + ' · ') : (r.pid ? '↩ 回复 · ' : '');
    return `<div class="history-item" data-tid="${r.tid}" data-pid="${r.pid || 0}" data-lou="${r.lou || 0}" title="${r.lou ? '第 ' + r.lou + ' 楼' : (r.pid ? '点击跳转到该楼' : '')}">
      <span class="h-title">${fmtSubject(title)}${snippet ? '<span class="h-snippet">' + esc(snippet) + '</span>' : ''}</span>
      <span class="h-meta">${tag}${esc(forumName(r.fid))} · ${esc(fmtTime((Number(r.postdate) > 1e12 ? Math.floor(Number(r.postdate) / 1000) : Number(r.postdate)) || 0))}</span>
    </div>`;
  }).join('');
}
function bindHistoryRows(container, rows, filter, opts = {}) {
  container.querySelectorAll('.history-item[data-tid]').forEach(el => {
    el.addEventListener('click', () => {
      const tid = parseInt(el.dataset.tid, 10);
      const pid = parseInt(el.dataset.pid, 10);
      const lou = parseInt(el.dataset.lou, 10);
      if (!tid) return;
      // v2.3：点记录后关闭资料浮窗/弹窗，只保留主界面；左栏联动显示该用户记录
      if (leftBackOnProfileClose) leftBackOnProfileClose.opened = true;
      closeProfile();
      closeSettings();
      $('#myPostsModal').classList.add('hidden');
      closeSearchPanel();
      $('#historyModal').classList.add('hidden');
      $('#subModal').classList.add('hidden');
      if (opts.leftUid != null) openLeftPosts(opts.leftUid, opts.leftName, opts.leftKind);
      openUserRecord(tid, pid, lou);
    });
  });
}
/* 打开用户记录：优先按楼层精确跳转；只有 pid 时用二分法定位它在第几页（帖内 pid 递增） */
const pidPageCache = new Map();   // tid|pid -> {page, lou}，同一回复重复点击时免去二次探测
async function resolvePidPage(tid, pid) {
  const target = Number(pid);
  if (!target) return null;
  const ck = tid + '|' + target;
  const cached = pidPageCache.get(ck);
  if (cached) return cached;
  const probe = async (p) => {
    const m = await loadThreadData(tid, p, { noCache: p > 1 });
    return m;
  };
  const first = await probe(1);
  const hit1 = first.posts.find(x => Number(x.pid) === target);
  if (hit1) { const r = { page: 1, lou: hit1.lou }; pidPageCache.set(ck, r); return r; }
  const pages = Math.max(1, first.totalPages || 1);
  if (pages <= 1) return null;
  let lo = 2, hi = pages;
  let guard = 0;
  while (lo <= hi && guard++ < 12) {
    const mid = Math.floor((lo + hi) / 2);
    const m = await probe(mid);
    const hit = m.posts.find(x => Number(x.pid) === target);
    if (hit) { const r = { page: m.page || mid, lou: hit.lou }; pidPageCache.set(ck, r); return r; }
    const firstPid = Number(m.posts[0] && m.posts[0].pid) || 0;
    if (!firstPid) break;
    if (target < firstPid) hi = mid - 1; else lo = mid + 1;
  }
  return null;
}
async function openUserRecord(tid, pid, lou) {
  if (tid == null) return;
  if (Number(lou) > 0) {
    openThreadPage(tid, Math.floor(Number(lou) / 20) + 1, Number(lou));
    return;
  }
  if (pid) {
    // 回复记录只带 pid，没有楼层号：先用二分法在帖内定位它在第几页（pid 随楼层递增）
    const pane = $('#contentPane');
    activeTid = tid;
    pane.innerHTML = '<div class="placeholder">正在定位该回复所在楼层…</div>';
    try {
      const hit = await resolvePidPage(tid, pid);
      if (hit) { openThreadPage(tid, hit.page, hit.lou); return; }
    } catch (e) {}
    // 解析不出来就退回：打开第 1 页并尽量高亮（不会卡住）
    openThread(tid, { targetPid: pid });
    return;
  }
  openThread(tid);
}

/* ---------- 左栏用户记录（通用：我的发言 / 某用户的发帖回复，可切换） ---------- */
const leftPostsState = { uid: null, name: '', kind: 'topic', page: 1, rows: [] };

/* 「我的发言」从账号菜单进入（原顶栏按钮已收进昵称菜单） */
function openMyPosts() {
  if (!me || !me.uid) { toast('请先登录'); return; }
  openLeftPosts(me.uid, me.nick, 'topic');
}
function openLeftPosts(uid, name, kind) {
  if (uid == null || uid === '') return;
  const st = leftPostsState;
  const self = String(uid) === String(me && me.uid);
  st.uid = String(uid);
  st.name = name || '';
  st.kind = (kind === 'reply') ? 'reply' : 'topic';
  // 只在「当前不在用户发言视图」时记来源，避免在同一视图里切来切去把板块覆盖掉
  if (leftMode !== 'posts') leftBackOnProfileClose = { fid: lastBoardFid, opened: false };
  setLeftMode('posts', self ? '我的发言' : (st.name || '用户') + '的发言');
  loadLeftPosts(true);
}
async function loadLeftPosts(reset = true) {
  const st = leftPostsState;
  if (st.uid == null) { toast('请先登录'); return; }
  if (reset) { st.page = 1; st.rows = []; }
  try {
    const rows = await fetchUserHistory(st.uid, st.kind, st.page);
    st.rows = st.rows.concat(rows);
    renderLeftPosts();
    /* v1.0.8：切换「我的发帖/我的回复」或重新进入时，列表必须滚回最上面。
       否则沿用上一次的 scrollTop，第一条记录会从 sticky 标签栏上方露出、被标题栏切掉半截
       （就是截图里那条「透明横条」）。 */
    if (reset) { try { const lv = $('#leftPostsView'); if (lv) lv.scrollTop = 0; } catch (e) {} }
  } catch (err) {
    const left = $('#leftPostsView');
    left.innerHTML = '<div class="left-view-head">📝 用户发言</div><div class="error-box">' + esc(err.message) + '</div>';
  }
}
function renderLeftPosts() {
  const st = leftPostsState;
  const left = $('#leftPostsView');
  const self = String(st.uid) === String(me && me.uid);
  const label = self ? '我的发言' : esc(st.name || ('UID ' + st.uid)) + '的发言';
  const head = '<div class="left-view-head lp-head">' +
    '<div class="lp-title">📝 ' + label + '</div>' +
    '<div class="lp-tabs">' +
      '<button class="lp-tab' + (st.kind === 'topic' ? ' active' : '') + '" data-kind="topic">我的发帖</button>' +
      '<button class="lp-tab' + (st.kind === 'reply' ? ' active' : '') + '" data-kind="reply">我的回复</button>' +
    '</div>' +
    '<div class="lp-count">共 ' + st.rows.length + ' 条</div>' +
  '</div>';
  const more = '<div class="lp-more"><button class="tool-btn" id="leftPostsMoreBtn"><svg class="mb-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4.5v13"/><path d="m6.2 12.2 5.8 5.8 5.8-5.8"/></svg>加载更多</button></div>';
  left.innerHTML = head + historyRowsHtml(st.rows, '') + more;
  bindHistoryRows(left, st.rows, '', { keepLeft: true });
  left.querySelectorAll('.lp-tab').forEach(btn => btn.addEventListener('click', () => {
    if (st.kind === btn.dataset.kind) return;
    st.kind = btn.dataset.kind;
    loadLeftPosts(true);
  }));
  const mb = $('#leftPostsMoreBtn');
  if (mb) mb.addEventListener('click', () => { st.page++; loadLeftPosts(false); });
}
$('#myPostsCloseBtn').addEventListener('click', () => $('#myPostsModal').classList.add('hidden'));
$('#myPostsModal').addEventListener('click', (e) => {
  if (e.target.id === 'myPostsModal') $('#myPostsModal').classList.add('hidden');
});
$('#myPostsModal').querySelectorAll('.prof-tab').forEach(btn => {
  btn.addEventListener('click', () => {
    $('#myPostsModal').querySelectorAll('.prof-tab').forEach(x => x.classList.remove('active'));
    btn.classList.add('active');
    if (me && me.uid) openLeftPosts(me.uid, me.nick, btn.dataset.kind);
  });
});
$('#myPostsMoreBtn').addEventListener('click', () => { leftPostsState.page++; loadLeftPosts(false); });
$('#myPostsSearch').addEventListener('input', () => { /* 左栏记录搜索由资料浮窗内搜索承担 */ });

/* ---------- 用户资料浮窗：标签 / 历史 ---------- */
/* profTab / profHistory —— 已搬入 store.js */
function refreshContentIfOpen2() { refreshContentIfOpen(); }
function renderProfTags() {
  const box = $('#profTags');
  if (!profCurrentUid) return;
  const tags = tagsOf(profCurrentUid);
  box.innerHTML = '';
  tags.forEach((t, i) => {
    const chip = document.createElement('span');
    chip.className = 'tag-chip';
    chip.innerHTML = `${esc(t)}<span class="tag-x" data-i="${i}" title="删除标签">×</span>`;
    chip.querySelector('.tag-x').addEventListener('click', async () => {
      if (!(await uiConfirm(`删除标签「${t}」？`))) return;
      const all = getUserTags();
      const arr = all[String(profCurrentUid)] || [];
      arr.splice(i, 1);
      if (!arr.length) delete all[String(profCurrentUid)];
      saveUserTags(all);
      renderProfTags();
      refreshContentIfOpen2();
      toast('已删除标签，界面已刷新');
    });
    box.appendChild(chip);
  });
  /* v1.24：没标签时这一行整体收起，别白占一行 */
  if (!tags.length) box.innerHTML = '';
}
function addProfTags() {
  const input = $('#profTagInput');
  if (!profCurrentUid) return;
  if (String(profCurrentUid) === String(me && me.uid)) { toast('不能给自己打标签'); return; }
  const vals = input.value.split(/[,，、\s]+/).map(x => x.trim()).filter(Boolean);
  if (!vals.length) { toast('请输入标签'); return; }
  const all = getUserTags();
  const arr = all[String(profCurrentUid)] || [];
  let added = 0;
  vals.forEach(v => {
    if (v.length > 20) { toast('单个标签最长 20 个字'); return; }
    if (arr.includes(v) || arr.length >= 10) return;
    arr.push(v); added++;
  });
  if (!added) { toast('没有新增标签（可能重复或已达 10 个上限）'); return; }
  all[String(profCurrentUid)] = arr;
  saveUserTags(all);
  input.value = '';
  /* 加完就把输入条收起来，头部保持精简 */
  const tb = $('#profTagBar');
  if (tb) tb.classList.add('hidden');
  renderProfTags();
  refreshContentIfOpen2();
  toast(`已添加 ${added} 个标签，界面已刷新`);
}
$('#profTagAddBtn').addEventListener('click', addProfTags);

function switchProfTab(tab) {
  profTab = tab;
  $('#profTabs').querySelectorAll('.prof-tab').forEach(x => x.classList.toggle('active', x.dataset.tab === tab));
  ['Info', 'Topics', 'Replies'].forEach(n => $('#profPane' + n).classList.add('hidden'));
  $('#profPane' + tab.charAt(0).toUpperCase() + tab.slice(1)).classList.remove('hidden');
  $('#profSearch').style.visibility = (tab === 'topics' || tab === 'replies') ? 'visible' : 'hidden';
  if ((tab === 'topics' || tab === 'replies') && profHistory[tab] == null) {
    // 按需加载单个分类（走 histCache，避免与 openLeftPosts 重复请求）；左栏由 openLeftPosts 同步
    loadProfHistory(tab);
  }
  if (tab === 'topics' || tab === 'replies') {
    renderProfList();
    /* 手机端资料浮窗是全屏浮层，自带 #profPaneTopics/#profPaneReplies 列表，
       不能再切底层左栏到 posts 模式：尤其从帖子进资料时，底层是帖子视图，
       一旦切了 posts，关掉浮窗后会卡在「xxx 的发言」页，返回直接掉回主页。
       桌面端左栏与浮窗联动，仍走 openLeftPosts。 */
    var isMobileView = /(^|\s)m-(home|board|thread|search|boards)(\s|$)/.test(document.body.className);
    if (!isMobileView && profCurrentUid != null) {
      openLeftPosts(profCurrentUid, $('#profName').textContent, tab === 'topics' ? 'topic' : 'reply');
    }
  }
}
$('#profTabs').querySelectorAll('.prof-tab').forEach(btn => {
  btn.addEventListener('click', () => switchProfTab(btn.dataset.tab));
});
async function loadProfHistory(kind) {
  const pane = kind === 'topics' ? $('#profPaneTopics') : $('#profPaneReplies');
  pane.innerHTML = '<div class="loading">正在加载公开记录…</div>';
  try {
    // 只拉第 1 页（NGA authorid 接口第 2 页极易 503）；走 fetchUserHistory 缓存避免重复请求
    const rows = await fetchUserHistory(profCurrentUid, kind === 'topics' ? 'topic' : 'reply', 1);
    profHistory[kind] = rows;
    if (profTab === kind) renderProfList();
  } catch (err) {
    profHistory[kind] = [];
    if (profTab === kind) pane.innerHTML = `<div class="error-box">加载失败：${esc(err.message)}</div>`;
  }
}
function renderProfList() {
  const pane = profTab === 'topics' ? $('#profPaneTopics') : $('#profPaneReplies');
  const rows = profHistory[profTab] || [];
  pane.innerHTML = historyRowsHtml(rows, $('#profSearch').value);
  bindHistoryRows(pane, rows, $('#profSearch').value, {
    leftUid: profCurrentUid,
    leftName: $('#profName').textContent,
    leftKind: profTab === 'topics' ? 'topic' : 'reply'
  });
}
$('#profSearch').addEventListener('input', () => {
  if (profTab === 'topics' || profTab === 'replies') renderProfList();
});

function deepFindKey(obj, key) {
  if (!obj || typeof obj !== 'object') return undefined;
  if (obj[key] !== undefined) return obj[key];
  for (const k of Object.keys(obj)) {
    const r = deepFindKey(obj[k], key);
    if (r !== undefined) return r;
  }
  return undefined;
}
let profCurrentName = '';


// openProfile 重写：重置分栏，资料用本地卡片渲染（不再用 webview，避免错位/空白/Array）
const origOpenProfile = openProfile;
openProfile = function (uid, name, postEl) {
  origOpenProfile(uid, name, postEl);
  profCurrentName = String(name || '');
  profHistory = { topics: null, replies: null };
  $('#profSearch').value = '';
  switchProfTab('info');
  loadProfileInfo(uid);
  const self = String(uid) === String(me && me.uid);
  const tagInput = $('#profTagInput');
  const tagBtn = $('#profTagAddBtn');
  if (tagInput) { tagInput.disabled = self; tagInput.placeholder = self ? '不能给自己打标签' : '输入标签，多个用逗号/空格分隔'; }
  if (tagBtn) tagBtn.disabled = self;
};
