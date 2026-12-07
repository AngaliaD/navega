/* 消息数据/轮询模块 —— v1.0.8 A第8轮自 renderer.js 搬入，逐字原样 */

const MSG_POLL_MS = 60000;      // 后台检查间隔
const MSG_SEEN_MAX = 600;       // 本地已读提醒最多记这么多条
const NOTI_DEL_MAX = 600;
function ensureSeen() {
  if (msgSeen) return msgSeen;
  try {
    const a = JSON.parse(localStorage.getItem('ngaMsgSeen') || '[]');
    msgSeen = new Set(Array.isArray(a) ? a : []);
  } catch (e) { msgSeen = new Set(); }
  return msgSeen;
}
function saveSeen() {
  try {
    const arr = Array.from(msgSeen || []);
    localStorage.setItem('ngaMsgSeen', JSON.stringify(arr.slice(-MSG_SEEN_MAX)));
  } catch (e) {}
}
function loadDelSet(key) {
  try {
    const a = JSON.parse(localStorage.getItem(key) || '[]');
    return new Set(Array.isArray(a) ? a : []);
  } catch (e) { return new Set(); }
}
function saveDelSet(key, set) {
  try { localStorage.setItem(key, JSON.stringify(Array.from(set).slice(-NOTI_DEL_MAX))); } catch (e) {}
}
function notiDelSet() { if (!notiDelCache) notiDelCache = loadDelSet('ngaNotiDel'); return notiDelCache; }
function pmDelSet() { if (!pmDelCache) pmDelCache = loadDelSet('ngaPmDel'); return pmDelCache; }
function notiKeyOf(r) { return r && r.key ? String(r.key) : ('t:' + (r && r.tid) + ':' + (r && r.ts)); }
function notiDelete(r) {
  if (!r) return;
  const s = notiDelSet();
  s.add(notiKeyOf(r));
  saveDelSet('ngaNotiDel', s);
  renderReplyList(); renderSysList(); refreshMsgBadge();
}
function pmDelete(mid) {
  const s = pmDelSet();
  s.add(String(mid));
  saveDelSet('ngaPmDel', s);
  MSG.pm = MSG.pm.filter(x => String(x.mid) !== String(mid));
  MSG.counts.pm = MSG.pm.filter(x => x.unread).length;
  renderPmList(); refreshMsgBadge();
}
function markAllMsgRead() {
  const seen = ensureSeen();
  MSG.reply.concat(MSG.sys).forEach(r => seen.add(notiKeyOf(r)));
  saveSeen();
  MSG.counts.reply = 0;
  MSG.counts.sys = 0;
  MSG.counts.pm = 0;
  MSG.pm.forEach(x => { x.unread = false; });
  refreshMsgBadge();
  renderPmList(); renderReplyList(); renderSysList();
  toast('已把全部消息标为已读');
}
async function fetchPmList(page) {
  const p = page || 1;
  const r = await window.nga.fetch(`${API}/nuke.php?__lib=message&__act=message&act=list&page=${p}&__output=11`);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = parseJsonBody(r);
  if (!j) throw new Error('返回数据解析失败');
  const err = apiErrOf(j);
  if (err) throw new Error(/登录|未登录/.test(err) ? '请先登录后再查看私信' : err);
  const box = (Array.isArray(j.data) ? j.data[0] : j.data) || {};
  const rows = [];
  Object.keys(box).forEach(k => {
    if (!/^\d+$/.test(k)) return;
    const v = box[k];
    if (!v || typeof v !== 'object') return;
    const bit = Number(v.bit) || 0;
    rows.push({
      mid: Number(v.mid) || 0,
      subject: String(v.subject || ''),
      from: Number(v.from) || 0,
      fromName: String(v.from_username || ''),
      lastFrom: Number(v.last_from) || 0,
      lastFromName: String(v.last_from_username || ''),
      posts: Number(v.posts) || 0,
      time: Number(v.last_modify || v.time) || 0,
      unread: (bit & 2) === 2,
      sys: Number(v.from) === 0
    });
  });
  rows.sort((a, b) => b.time - a.time);
  return { rows, next: !!box.nextPage, page: Number(box.currentPage) || p };
}
async function fetchPmConv(mid, page) {
  const p = page || 1;
  const r = await window.nga.fetch(`${API}/nuke.php?__lib=message&__act=message&act=read&mid=${mid}&page=${p}&__output=11`);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = parseJsonBody(r);
  if (!j) throw new Error('返回数据解析失败');
  const err = apiErrOf(j);
  if (err) throw new Error(err);
  const box = (Array.isArray(j.data) ? j.data[0] : j.data) || {};
  const msgs = Array.isArray(box.allmsgs) ? box.allmsgs : [];
  const users = box.userInfo && typeof box.userInfo === 'object' ? box.userInfo : {};
  // 参与者：data 里是 "uid\t名字\tuid\t名字"，合并所有条目
  const people = {};
  const eat = (t) => {
    if (typeof t !== 'string' || !t) return;
    const seg = t.split('\t');
    for (let i = 0; i + 1 < seg.length; i += 2) {
      const uid = Number(seg[i]);
      const name = String(seg[i + 1] || '').trim();
      if (uid && name) people[uid] = name;
    }
  };
  msgs.forEach(m => {
    if (m && m.data) {
      if (typeof m.data === 'string') eat(m.data);
      else if (typeof m.data === 'object') Object.keys(m.data).forEach(k => eat(m.data[k]));
    }
  });
  if (typeof box.allUsers === 'string') eat(box.allUsers);
  Object.keys(users).forEach(uid => {
    const u = users[uid] || {};
    if (u.username) people[uid] = u.username;
  });
  return {
    rows: msgs.map(m => ({
      id: Number(m.id) || 0,
      subject: String(m.subject || ''),
      content: String(m.content || ''),
      from: Number(m.from) || 0,
      time: Number(m.time) || 0
    })).sort((a, b) => a.time - b.time),
    people,
    users,
    next: !!box.nextPage
  };
}
async function sendPmNew(to, subject, content) {
  const r = await window.nga.fetch(`${API}/nuke.php?__lib=message&__act=message&act=new&__output=11`, {
    method: 'POST', form: { to: String(to), subject, content }
  });
  return sendResultOf(r);
}
async function sendPmReply(mid, subject, content) {
  const r = await window.nga.fetch(`${API}/nuke.php?__lib=message&__act=message&act=reply&__output=11`, {
    method: 'POST', form: { mid: String(mid), subject, content }
  });
  return sendResultOf(r);
}
function sendResultOf(r) {
  if (!r || !r.ok) return { ok: false, msg: '网络错误（HTTP ' + (r ? r.status : 0) + '）' };
  const j = parseJsonBody(r);
  if (j) {
    const e = apiErrOf(j);
    if (e) return { ok: false, msg: e };
    // 部分接口成功时会带回 data，失败时带 error，两者都没有也按成功处理
    return { ok: true };
  }
  const body = String(r.body || '');
  if (/alert\(['"]([^'"]{2,80})['"]\)/.test(body)) {
    return { ok: false, msg: (body.match(/alert\(['"]([^'"]{2,80})['"]\)/) || [])[1] || '发送失败' };
  }
  return { ok: true };
}
function isIndexedBlob(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return false;
  const ks = Object.keys(o);
  return ks.length > 0 && ks.every(k => /^\d+$/.test(k));
}
function blobGet(v, names, idxs) {
  if (v == null) return null;
  if (Array.isArray(v) || isIndexedBlob(v)) {
    for (const i of idxs) {
      const hit = v[i] != null ? v[i] : v[String(i)];
      if (hit != null && hit !== '') return hit;
    }
    return null;
  }
  if (typeof v === 'object') {
    for (const n of names) {
      const hit = v[n] != null ? v[n] : null;
      if (hit != null && hit !== '') return hit;
    }
  }
  return null;
}
function normNotiRow(row, kind) {
  if (!row) return null;
  const indexed = Array.isArray(row) || isIndexedBlob(row);
  const at = (i) => indexed ? (row[i] != null ? row[i] : row[String(i)]) : null;
  let uid = 0, name = '', subject = '', content = '', tid = 0, pid = 0, myPid = 0, ts = 0, page = 0;
  if (indexed) {
    subject = String(at(5) || '');
    tid = Number(at(6) || 0);
    pid = Number(at(7) || 0);
    myPid = Number(at(8) || 0);
    ts = Number(at(9) || 0);
    page = Number(at(10) || 0);
    if (kind === 'rate') {
      uid = Number(at(3) || 0);
      name = String(at(4) || '');
    } else {
      uid = Number(at(1) || 0);
      name = String(at(2) || '');
    }
  } else {
    tid = Number(blobGet(row, ['tid', 'topic_id', 'topicid', 'topic', 't'], [6]) || 0);
    pid = Number(blobGet(row, ['pid', 'post_id', 'postid', 'post', 'p'], [7]) || 0);
    uid = Number(blobGet(row, ['uid', 'authorid', 'author_id', 'from', 'fromuid', 'from_uid', 'user_id'], [1, 3]) || 0);
    name = String(blobGet(row, ['username', 'nickname', 'user_name', 'from_username', 'author', 'author_name'], [2, 4]) || '');
    subject = String(blobGet(row, ['subject', 'title', 'tsubject', 'thread_subject', 'topic_subject'], [5]) || '');
    content = String(blobGet(row, ['content', 'message', 'msg', 'text', 'excerpt', 'body'], []) || '');
    ts = Number(blobGet(row, ['time', 'postdate', 'timestamp', 'postdatetimestamp', 'dateline', 'ctime'], [9]) || 0);
    page = Number(blobGet(row, ['page', 'pages', 'lou_page'], [10]) || 0);
    myPid = Number(blobGet(row, ['replied_pid', 'mypid'], [8]) || 0);
  }
  if (!tid && !pid && !content) return null;
  return {
    kind, tid, pid, myPid, uid, name, subject, content, ts, page: page > 0 ? page : 0,
    key: kind + ':' + (tid || 0) + ':' + (pid || 0) + ':' + (ts || 0)
  };
}
function collectNotiRows(root, kind) {
  const rows = [];
  const walk = (v, depth) => {
    if (!v || depth > 3 || rows.length > 400) return;
    if (Array.isArray(v)) { v.forEach(x => { if (x && typeof x === 'object') walk(x, depth + 1); }); return; }
    if (typeof v !== 'object') return;
    if (isIndexedBlob(v) && (v['6'] != null || v['7'] != null)) { rows.push(v); return; }
    if (v.tid != null || v.pid != null) { rows.push(v); return; }
    Object.keys(v).forEach(k => {
      if (k === '__ROWS' || k === '__T' || k === '__F' || k === '__R__ROWS_PAGE') return;
      walk(v[k], depth + 1);
    });
  };
  walk(root, 0);
  return rows.map(x => normNotiRow(x, kind)).filter(x => x && (x.tid || x.pid));
}
async function fetchNoti() {
  const out = { reply: [], sys: [], counts: { reply: 0, msg: 0, sys: 0 }, ok: false, channel: '' };

  /* 主通道：nuke.php?__lib=noti&__act=get_all（Cookie 登录下唯一稳定能拿到「谁回复了我」的通道）
   *   data["0"]["0"] = 回复 / 引用提醒
   *   data["0"]["1"] = 短消息提醒
   *   data["0"]["2"] = 赞踩提醒 */
  try {
    const data = await ngaGet('nuke.php', { __lib: 'noti', __act: 'get_all', raw: 3 }, { noCache: true });
    /* data 可能是 {0:...}、[ "...js..." ]、或直接是字符串，逐层还原 */
    let payload = data;
    if (Array.isArray(payload) && payload.length && typeof payload[0] === 'string') payload = parseLooseJson(payload[0]);
    else if (typeof payload === 'string') payload = parseLooseJson(payload);
    if (payload && Array.isArray(payload.data) && payload.data.length && typeof payload.data[0] === 'string') {
      payload = parseLooseJson(payload.data[0]);
    }
    const box = payload && (payload['0'] || payload[0]);
    if (box && typeof box === 'object') {
      const replyRaw = box['0'] || box[0] || null;
      const rateRaw = box['2'] || box[2] || null;
      out.reply = collectNotiRows(replyRaw, 'reply').concat(collectNotiRows(rateRaw, 'rate'));
      out.counts.reply = out.reply.length;
      out.ok = true;
      out.channel = 'nuke';
      LOGX('info', 'msg', '提醒拉取成功（nuke）', { reply: out.reply.length });
      return out;
    }
    if (Array.isArray(payload) && payload.length && typeof payload[0] !== 'string') {
      out.reply = collectNotiRows(payload, 'reply');
      out.counts.reply = out.reply.length;
      out.ok = true;
      out.channel = 'nuke-flat';
      return out;
    }
  } catch (e) {
    LOGX('warn', 'msg', 'nuke noti 失败：' + e.message);
  }

  /* 兜底：App 接口。用 Cookie 时它会返回 code=12「未登录」+ 空数组，
   * 旧版把空 result 当成功直接 return，导致「帖子被回复却永远没提醒」。
   * 现在必须 code=0 才采信。 */
  try {
    const r = await window.nga.fetch(`${API}/app_api.php?__lib=notify&__act=list&__output=11`);
    const j = parseJsonBody(r);
    const code = j && j.code != null ? Number(j.code) : 0;
    if (j && j.result && code === 0) {
      out.reply = collectNotiRows(j.result.reply, 'reply');
      out.sys = collectNotiRows(j.result.sys, 'sys');
      const uc = j.result.unread_cnt || {};
      out.counts = { reply: out.reply.length, msg: Number(uc.msg) || 0, sys: out.sys.length };
      out.ok = true;
      out.channel = 'app_api';
      LOGX('info', 'msg', '提醒拉取成功（app_api）', { reply: out.reply.length, counts: out.counts });
      return out;
    }
    LOGX('warn', 'msg', 'app_api 未登录或不可用', { code, msg: j && j.msg });
  } catch (e2) {
    LOGX('warn', 'msg', 'app_api 提醒失败：' + e2.message);
  }
  return out;
}
function notiKindOf(row) {
  if (row && row.kind === 'rate') return 'rate';
  const c = String((row && row.content) || '');
  if (/\[quote[^\]]*\]/i.test(c) || /引用/.test(String((row && row.subject) || ''))) return 'quote';
  return 'topic';
}
function msgTotalUnread() {
  return (MSG.counts.pm || 0) + (MSG.counts.reply || 0) + (MSG.counts.sys || 0);
}
function refreshMsgBadge() {
  const dot = $('#msgDot');
  const n = msgTotalUnread();
  if (dot) dot.classList.toggle('hidden', n <= 0);
  const btn = $('#msgBtn');
  if (btn) {
    btn.title = n > 0
      ? `消息：${n} 条未读（私信 ${MSG.counts.pm || 0} · 回复 ${MSG.counts.reply || 0} · 系统 ${MSG.counts.sys || 0}）`
      : '消息：帖子通知 / 私信 / 系统通知';
  }
  const bset = [['#badgePm', MSG.counts.pm], ['#badgeReply', MSG.counts.reply]];
  bset.forEach(([sel, v]) => {
    const el = $(sel);
    if (!el) return;
    el.textContent = v > 99 ? '99+' : String(v || 0);
    el.classList.toggle('hidden', !(v > 0));
  });
}
function notiMuted() {
  return fishAnyOn() || fishOn('master') || fishOn('title') || fishOn('icon');
}
function pushNotiCard(kind, title, body) {
  const stack = $('#notiStack');
  if (!stack) return;
  const card = document.createElement('div');
  card.className = 'noti-card k-' + kind;
  const kindText = kind === 'pm' ? '新私信' : kind === 'sys' ? '系统通知' : '回复提醒';
  card.innerHTML = `<div class="nc-head"><span class="nc-kind">${esc(kindText)}</span>` +
    `<span class="nc-title">${esc(title || '')}</span>` +
    `<button class="nc-x" title="关闭">×</button></div>` +
    `<div class="nc-body">${esc(body || '')}</div>`;
  card.addEventListener('click', (e) => {
    if (e.target.classList.contains('nc-x')) { card.remove(); return; }
    card.remove();
    openMsgModal(kind === 'pm' ? 'pm' : 'reply');
  });
  stack.appendChild(card);
  // 最多同时显示 3 张
  while (stack.children.length > 3) stack.firstElementChild.remove();
  setTimeout(() => { try { card.remove(); } catch (e) {} }, 8000);
}
function notifyUser(kind, title, body) {
  if (!settings.noti.enabled) return;
  if (notiMuted()) { LOGX('debug', 'msg', '摸鱼模式开启，提醒已静音', { kind }); return; }
  const modes = Array.isArray(settings.noti.modes) ? settings.noti.modes : [];
  if (!modes.length) return;   // 只显示红点
  let delayed = false;
  if (modes.includes('toast')) { toast(`${title}${body ? ' · ' + body : ''}`, 3800); delayed = true; }
  if (modes.includes('popup')) {
    if (delayed) setTimeout(() => pushNotiCard(kind, title, body), 350);
    else pushNotiCard(kind, title, body);
  }
}
async function pollMsg(silent) {
  if (!settings.noti.enabled || MSG.polling) return;
  /* 昵称接口失败时 me 可能为 null，但只要 Cookie 里有 ngaPassportUid 就该继续拉提醒 */
  if (!me || !me.uid) {
    try {
      const uid = await window.nga.getUid();
      if (uid) me = { uid: String(uid), nick: (me && me.nick) || '' };
    } catch (e) {}
  }
  if (!me || !me.uid) return;
  MSG.polling = true;
  try {
    const res = await fetchNoti();
    if (!res.ok) return;
    const prevPm = MSG.counts.pm || 0;
    MSG.reply = res.reply;
    MSG.sys = res.sys;

    // seen = 用户确实在面板里看过的；没在 seen 里的都算未读（红点长期保留）
    const seen = ensureSeen();
    const unreadReply = res.reply.filter(r => !seen.has(r.key));
    const unreadSys = res.sys.filter(r => !seen.has(r.key));
    MSG.counts.reply = unreadReply.length;
    MSG.counts.sys = unreadSys.length;
    // 私信未读：列表拉过就以列表的未读标记为准（NGA 的 unread_cnt 与 bit 标记常常对不上，
    // 列表里带红点的那条用户是看得见的，按它算更符合直觉）
    MSG.counts.pm = MSG.pmLoaded
      ? MSG.pm.filter(x => x.unread).length
      : (res.counts.msg || 0);
    refreshMsgBadge();

    // 首次运行：把当前已有的提醒全部记为「已提示过」，只亮红点不弹窗，
    // 避免用户一启动就被历史提醒刷屏
    if (!MSG.prompted) {
      MSG.prompted = new Set(res.reply.concat(res.sys).map(r => r.key));
      LOGX('debug', 'msg', '首次加载提醒，已登记基线', { reply: res.reply.length, sys: res.sys.length, counts: res.counts });
      return;
    }
    if (silent) return;

    const toNotify = unreadReply.filter(r => !MSG.prompted.has(r.key)).sort((a, b) => (b.ts || 0) - (a.ts || 0));
    if (toNotify.length) {
      toNotify.forEach(r => MSG.prompted.add(r.key));
      // 只提示最新的一条，其余汇总
      const top = toNotify[0];
      const who = top.name || ('UID ' + top.uid);
      const nk = notiKindOf(top);
      const title = who + (nk === 'rate' ? ' 赞了你的帖子' : nk === 'quote' ? ' 引用了你' : ' 回复了你');
      const body = stripBBCode(top.content || top.subject || '').slice(0, 80);
      notifyUser('reply', title, body);
      if (toNotify.length > 1) {
        setTimeout(() => notifyUser('reply', `还有 ${toNotify.length - 1} 条新回复`, '点「消息」查看全部'), 320);
      }
      LOGX('info', 'msg', '收到新回复提醒', { count: toNotify.length, tid: top.tid, pid: top.pid });
      if (MSG.tab === 'reply' && !$('#msgModal').classList.contains('hidden')) renderReplyList();
    } else if (MSG.counts.pm > prevPm) {
      notifyUser('pm', `你有 ${MSG.counts.pm} 条未读私信`, '点这里查看会话');
      LOGX('info', 'msg', '收到新私信', { unread: MSG.counts.pm });
    }
  } catch (e) {
    LOGX('warn', 'msg', '轮询失败：' + e.message);
  } finally {
    MSG.polling = false;
  }
}
function startMsgPoll() {
  stopMsgPoll();
  if (!settings.noti.enabled) return;
  MSG.timer = setInterval(() => pollMsg(false), MSG_POLL_MS);
  setTimeout(() => pollMsg(true), 5000);   // 启动后静默拉一次，只更新红点
}
function stopMsgPoll() {
  if (MSG.timer) { clearInterval(MSG.timer); MSG.timer = null; }
}
