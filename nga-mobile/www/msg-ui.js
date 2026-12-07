/* msg-ui.js —— 消息 / 提醒 UI 层（v1.0.83 A第11轮自 renderer.js 搬入，逐字原样） */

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

/* 接口：私信 parseJsonBody / apiErrOf / fetchPmList / fetchPmConv / sendPmNew / sendPmReply / sendResultOf —— 已搬入 msg-data.js（v1.0.83 A第10轮） */

/* 接口：提醒 isIndexedBlob / blobGet / normNotiRow / collectNotiRows / parseLooseJson / fetchNoti —— 已搬入 msg-data.js（v1.0.83 A第10轮） */

/* ---------- 提醒分类：带引用块的是「引用了我」，否则是「回复了我」 ---------- */
function notiKindOf(row) {
  if (row && row.kind === 'rate') return 'rate';
  const c = String((row && row.content) || '');
  if (/\[quote[^\]]*\]/i.test(c) || /引用/.test(String((row && row.subject) || ''))) return 'quote';
  return 'topic';
}
function notiTagHtml(row) {
  const k = notiKindOf(row);
  if (k === 'rate') return '<span class="noti-kind k-rate">赞了你的帖子</span>';
  return k === 'quote'
    ? '<span class="noti-kind k-quote">引用了你</span>'
    : '<span class="noti-kind k-topic">回复了你</span>';
}
/* 点提醒 → 直达对应楼层：按提醒里带的页码直接打开那一页，再按 pid 高亮。
 * 以前的实现只 openThread(tid)（永远第 1 页）后 jumpToPid，老楼的楼层根本不在第 1 页，
 * 所以「点了没反应 / 提示楼层不在当前页」。 */
async function openNotiTarget(n) {
  if (!n || !n.tid) { toast('这条提醒没有可跳转的帖子'); return; }
  /* v1.0.6：从消息面板直达 → 记下来源页签，返回时回消息面板而不是主页 */
  const fromMsg = $('#msgModal') && !$('#msgModal').classList.contains('hidden');
  const backTab = fromMsg ? (MSG.tab || 'reply') : null;
  closeMsgModal();
  const page = Math.max(1, Number(n.page) || 1);
  /* 必须在 setView('thread') 之前打标记：那一步会把当前视图压栈 */
  try { if (backTab && window.__ngaSetMsgReturn) window.__ngaSetMsgReturn(backTab); } catch (e) {}
  try { if (window.__ngaSetView) window.__ngaSetView('thread'); } catch (e) {}
  await openThreadPage(n.tid, page, null, n.pid ? { targetPid: n.pid } : {});
  /* 点过就算读过 */
  try {
    const seen = ensureSeen();
    seen.add(n.key); saveSeen();
    const before = MSG.reply.length;
    MSG.reply = MSG.reply.filter(x => x.key !== n.key);
    if (MSG.reply.length !== before) {
      MSG.counts.reply = Math.max(0, (MSG.counts.reply || 0) - 1);
      refreshMsgBadge();
      renderReplyList();
    }
  } catch (e) {}
}

/* ---------- UI：红点与提示 ---------- */
/* msgTotalUnread —— 已搬入 msg-data.js（v1.0.83 A第10轮） */
function refreshMsgBadge() {
  const dot = $('#msgDot');
  const n = msgTotalUnread();
  if (dot) dot.classList.toggle('hidden', n <= 0);
  const btn = $('#msgBtn');
  if (btn) {
    btn.title = n > 0
      ? `消息：${n} 条未读（私信 ${MSG.counts.pm || 0} · 回复 ${MSG.counts.reply || 0} · 系统 ${MSG.counts.sys || 0}）`
      : '消息：私信与回复提醒';
  }
  if (window.__ngaMsgBadge) {
    try { window.__ngaMsgBadge(n); } catch (e) {}
  }
  const bset = [['#badgePm', MSG.counts.pm], ['#badgeReply', MSG.counts.reply]];
  bset.forEach(([sel, v]) => {
    const el = $(sel);
    if (!el) return;
    el.textContent = v > 99 ? '99+' : String(v || 0);
    el.classList.toggle('hidden', !(v > 0));
  });
}
/* notiMuted（含摸鱼静音注释）—— 已搬入 msg-data.js（v1.0.83 A第10轮） */
function pushNotiCard(kind, title, body, target) {
  const stack = $('#notiStack');
  if (!stack) return;
  const card = document.createElement('div');
  card.className = 'noti-card k-' + kind;
  const kindText = kind === 'pm' ? '新私信' : kind === 'sys' ? '系统通知' : '回复提醒';
  card.innerHTML = `<div class="nc-head"><span class="nc-kind">${esc(kindText)}</span>` +
    `<span class="nc-title">${esc(title || '')}</span>` +
    `<button class="nc-x" title="关闭">×</button></div>` +
    `<div class="nc-body">${esc(body || '')}</div>` +
    (target ? '<div class="nc-go">点击直达楼层 ›</div>' : '');
  card.addEventListener('click', (e) => {
    if (e.target.classList.contains('nc-x')) { card.remove(); return; }
    card.remove();
    if (target) openNotiTarget(target);
    else openMsgModal(kind === 'pm' ? 'pm' : 'reply');
  });
  stack.appendChild(card);
  // 最多同时显示 3 张
  while (stack.children.length > 3) stack.firstElementChild.remove();
  setTimeout(() => { try { card.remove(); } catch (e) {} }, 9000);
}
function notifyUser(kind, title, body, target) {
  if (!settings.noti.enabled) return;
  if (notiMuted()) { LOGX('debug', 'msg', '摸鱼模式开启，提醒已静音', { kind }); return; }
  /* 原生通知：App 退到后台时 JS 定时器会被 WebView 挂起，
     这里在「页面不可见」时额外发一条系统通知（需要原生通道，浏览器预览会自动跳过）。
     真正点开时由原生把 tid/pid 回传给网页，直接落在对应楼层。 */
  if (document.hidden) {
    try {
      if (window.NgaNative && window.NgaNative.notifyMessage) {
        window.NgaNative.notifyMessage(title || 'Navega Mobile', body || '', target ? JSON.stringify({ tid: target.tid, pid: target.pid, page: target.page }) : '');
      }
    } catch (e) {}
  }
  /* 只保留红点与系统通知，不再弹应用内提示条/卡片 */
}

/* 轮询 pollMsg / startMsgPoll / stopMsgPoll —— 已搬入 msg-data.js（v1.0.83 A第10轮） */

/* ---------- UI：私信列表 ---------- */
function pmAvatarHtml(name, uid) {
  const ch = String(name || '?').trim().slice(0, 1) || '?';
  return `<div class="pm-av">${esc(ch)}</div>`;
}
function renderPmList() {
  const box = $('#pmList');
  const st = $('#pmStatus');
  if (!box) return;
  const pdel = pmDelSet();
  const rows = MSG.pm.filter(it => !pdel.has(String(it.mid)));
  if (!rows.length) {
    box.innerHTML = '<div class="placeholder">暂无私信</div>';
    if (st) st.textContent = MSG.pmLoaded ? '共 0 条会话' : '';
  } else {
    box.innerHTML = rows.map(it => {
      const name = it.sys ? '系统通知' : (it.fromName || ('UID ' + it.from));
      const lastBy = it.posts > 1 && it.lastFromName && it.lastFromName !== it.fromName
        ? `最后回复：${it.lastFromName}` : `${it.posts || 1} 条`;
      return `<div class="pm-item ${it.unread ? 'unread' : ''}" data-mid="${it.mid}" data-subject="${esc(it.subject)}">
        ${pmAvatarHtml(it.sys ? '系' : name, it.from)}
        <div class="pm-main">
          <div class="pm-top"><span class="pm-name">${esc(name)}</span><span class="pm-time">${esc(fmtTime(it.time))}</span></div>
          <div class="pm-subject">${fmtSubject(decodeLite(it.subject) || '(无标题)')}</div>
          <div class="pm-preview">${esc(lastBy)}</div>
        </div>
        ${it.unread ? '<span class="pm-unread-dot" title="未读"></span>' : ''}
        <button class="msg-del" type="button" data-pmdel="${it.mid}" aria-label="删除">×</button>
      </div>`;
    }).join('');
    if (st) st.textContent = `共 ${rows.length} 条会话${MSG.pmMore ? '（还有更多）' : ''}`;
    box.querySelectorAll('.pm-item[data-mid]').forEach(el => {
      el.addEventListener('click', (e) => {
        if (e.target.closest && e.target.closest('.msg-del')) return;
        openConv(Number(el.dataset.mid), el.dataset.subject || '');
      });
    });
    box.querySelectorAll('.msg-del[data-pmdel]').forEach(b => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        pmDelete(Number(b.dataset.pmdel));
        toast('已删除这条私信');
      });
    });
  }
  const moreWrap = $('#pmMoreWrap');
  if (moreWrap) moreWrap.classList.toggle('hidden', !MSG.pmMore);
}
async function loadPmList(page, append) {
  if (MSG.pmLoading) return;
  MSG.pmLoading = true;
  const st = $('#pmStatus');
  if (st && !append) st.textContent = '正在加载私信…';
  try {
    const res = await fetchPmList(page);
    MSG.pm = append ? MSG.pm.concat(res.rows) : res.rows;
    MSG.pmPage = res.page;
    MSG.pmMore = res.next;
    MSG.pmLoaded = true;
    // 列表里的未读标记比接口汇总更准确（打开会话后 bit 会变）
    MSG.counts.pm = MSG.pm.filter(x => x.unread).length;
    renderPmList();
    refreshMsgBadge();
  } catch (e) {
    if (st) st.textContent = '私信加载失败：' + e.message;
    if (!append) $('#pmList').innerHTML = `<div class="error-box">${esc(e.message)}</div>`;
  } finally {
    MSG.pmLoading = false;
  }
}

/* ---------- UI：私信会话详情 ---------- */
function convAvatar(name) {
  const ch = String(name || '?').trim().slice(0, 1) || '?';
  return `<div class="cm-av">${esc(ch)}</div>`;
}
function renderConv() {
  const body = $('#convBody');
  if (!body) return;
  const myUid = me && me.uid ? String(me.uid) : '';
  if (!MSG.convRows.length) { body.innerHTML = '<div class="placeholder">这段会话没有内容</div>'; return; }
  body.innerHTML = MSG.convRows.map(m => {
    const self = myUid && String(m.from) === myUid;
    const name = self ? '我' : (MSG.convPeople && MSG.convPeople[m.from]) || ('UID ' + m.from);
    let html = '';
    try { html = convertNGA(String(m.content || '').replace(/<br\s*\/?>/gi, '\n')); }
    catch (e) { html = esc(m.content || ''); }
    if (m.subject && m.subject !== MSG.convSubject) {
      html = `<span class="title-tag">[${esc(decodeLite(m.subject))}]</span><br>` + html;
    }
    return `<div class="conv-msg ${self ? 'self' : ''}">
      ${convAvatar(name)}
      <div class="cm-wrap">
        <div class="cm-meta">${esc(name)} · ${esc(fmtTime(m.time))}</div>
        <div class="cm-bubble">${html}</div>
      </div>
    </div>`;
  }).join('');
  body.scrollTop = body.scrollHeight;
}
async function openConv(mid, subject) {
  MSG.convMid = mid;
  MSG.convSubject = subject || '';
  $('#convTitle').textContent = decodeLite(subject) || '会话';
  $('#convSub').textContent = '加载中…';
  $('#convBody').innerHTML = '<div class="loading">正在加载会话…</div>';
  $('#convInput').value = '';
  $('#convHint').textContent = '';
  $('#msgConv').classList.remove('hidden');
  if ($('#msgPanePm')) $('#msgPanePm').classList.add('hidden');
  try {
    const res = await fetchPmConv(mid);
    MSG.convRows = res.rows;
    MSG.convPeople = res.people;
    $('#convSub').textContent = (res.rows.length ? res.rows.length + ' 条消息' : '');
    const others = Object.keys(res.people || {}).filter(u => !(me && String(me.uid) === String(u)));
    if (others.length && !subject) {
      $('#convTitle').textContent = others.map(u => res.people[u]).join('、');
    }
    renderConv();
    // 打开即视为已读：本地把这条的未读标记去掉
    const it = MSG.pm.find(x => x.mid === mid);
    if (it && it.unread) { it.unread = false; renderPmList(); }
    if (MSG.counts.pm > 0) { MSG.counts.pm = Math.max(0, MSG.counts.pm - 1); refreshMsgBadge(); }
  } catch (e) {
    $('#convBody').innerHTML = `<div class="error-box">会话加载失败：${esc(e.message)}</div>`;
    $('#convSub').textContent = '';
  }
}
function closeConv() {
  MSG.convMid = null;
  $('#msgConv').classList.add('hidden');
  // 只有当前就停在「私信」分栏时才把列表放出来，否则会把旁边分栏的内容盖住
  if (MSG.tab === 'pm' && $('#msgPanePm')) $('#msgPanePm').classList.remove('hidden');
}

/* ---------- UI：回复提醒列表 ---------- */
function renderReplyList() {
  const box = $('#replyList');
  const st = $('#replyStatus');
  if (!box) return;
  const dset = notiDelSet();
  const sorted = MSG.reply.slice().sort((a, b) => (b.ts || 0) - (a.ts || 0))
    .filter(r => !dset.has(notiKeyOf(r)));
  if (!sorted.length) {
    box.innerHTML = '<div class="placeholder">暂无帖子通知<br><span style="font-size:11.5px;color:var(--text-3)">这里显示「你的帖子被回复」和「你在别处被引用 / 被回复」</span></div>';
    if (st) st.textContent = '';
    return;
  }
  box.innerHTML = sorted.map((r, i) => {
    const who = r.name || (r.kind === 'rate' ? '有人' : ('UID ' + r.uid));
    const pageTxt = r.page > 1 ? `第 ${r.page} 页` : '第 1 页';
    const excerpt = stripBBCode(r.content || '').slice(0, 120);
    return `<div class="noti-item" data-i="${i}">
      <div class="pm-av">${esc(String(who).slice(0, 1))}</div>
      <div class="noti-main">
        <div class="noti-top"><span class="noti-name">${esc(who)}</span>${notiTagHtml(r)}<span class="noti-time">${esc(fmtTime(r.ts))}</span></div>
        <div class="noti-topic">${fmtSubject(decodeLite(r.subject) || '(无标题)')}</div>
        <div class="noti-content">${excerpt ? esc(excerpt) : '<span class="noti-dim">点右侧按钮直达该楼层查看</span>'}</div>
        <div class="noti-foot">
          <span class="noti-page">${pageTxt}${r.pid ? '' : ' · 楼号缺失'}</span>
          <button class="noti-go" type="button">直达楼层 →</button>
        </div>
      </div>
      <button class="msg-del" type="button" data-notidel="1" aria-label="删除">×</button>
    </div>`;
  }).join('');
  if (st) st.textContent = `共 ${sorted.length} 条提醒 · 点「直达楼层」精确跳到被回复的那一楼`;
  box.querySelectorAll('.noti-item[data-i]').forEach(el => {
    const row = sorted[Number(el.dataset.i)];
    el.addEventListener('click', (e) => {
      if (e.target.closest && e.target.closest('.msg-del')) {
        e.stopPropagation();
        notiDelete(row);
        toast('已删除这条提醒');
        return;
      }
      const btn = e.target.closest && e.target.closest('.noti-go');
      openNotiTarget(row);
      if (btn) e.stopPropagation();
    });
  });
}
function renderSysList() {
  const box = $('#sysList');
  const st = $('#sysStatus');
  if (!box) return;
  const dset = notiDelSet();
  const rows = MSG.sys.slice().sort((a, b) => (b.ts || 0) - (a.ts || 0))
    .filter(r => !dset.has(notiKeyOf(r)));
  if (!rows.length) {
    box.innerHTML = '<div class="placeholder">暂无系统通知</div>';
    if (st) st.textContent = '';
    return;
  }
  box.innerHTML = rows.map(r =>
    `<div class="noti-item" data-tid="${r.tid}" data-pid="${r.pid}" data-key="${esc(notiKeyOf(r))}">
      <div class="noti-main">
        <div class="noti-topic">${fmtSubject(decodeLite(r.subject) || '(无标题)')}</div>
        <div class="noti-content">${esc(stripBBCode(r.content || '').slice(0, 140))}</div>
      </div>
      <span class="noti-time">${esc(fmtTime(r.ts))}</span>
      <button class="msg-del" type="button" data-sysdel="1" aria-label="删除">×</button>
    </div>`).join('');
  if (st) st.textContent = `共 ${rows.length} 条`;
  box.querySelectorAll('.noti-item[data-key]').forEach(el => {
    const row = rows.find(r => notiKeyOf(r) === el.dataset.key);
    el.addEventListener('click', (e) => {
      if (e.target.closest && e.target.closest('.msg-del')) {
        e.stopPropagation();
        notiDelete(row);
        toast('已删除这条系统通知');
        return;
      }
      if (row) {
        if (typeof openNotiTarget === 'function' && row.tid) openNotiTarget(row);
        else if (row.tid) openThreadPage(row.tid, row.page || 1, null, row.pid ? { targetPid: row.pid } : {});
      }
    });
  });
}

/* ---------- UI：面板切换 ---------- */
function switchMsgTab(tab) {
  MSG.tab = tab;
  $('#msgTabs').querySelectorAll('.msg-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  ['pm', 'reply', 'sys'].forEach(t => {
    const pane = $('#msgPane' + t.charAt(0).toUpperCase() + t.slice(1));
    if (pane) pane.classList.toggle('hidden', t !== tab);
  });
  if (tab !== 'pm') closeConv();
  if (tab === 'pm' && !MSG.pmLoaded) loadPmList(1, false);
  if (tab === 'reply') renderReplyList();
  if (tab === 'sys') renderSysList();
}
function openMsgModal(tab) {
  $('#msgModal').classList.remove('hidden');
  /* 与 PC 版一致：默认落在「帖子通知」页签 */
  switchMsgTab(tab || MSG.tab || 'reply');
  ['pmList', 'replyList', 'sysList'].forEach(id => { const el = $('#' + id); if (el) el.scrollTop = 0; });
  if (!me || !me.uid) {
    $('#pmStatus').textContent = '请先登录后再使用消息功能';
  }
  // 打开面板时把当前提醒全部登记为已读，避免每次进来重复提示
  const seen = ensureSeen();
  MSG.reply.concat(MSG.sys).forEach(r => seen.add(r.key));
  saveSeen();
  if (MSG.counts.reply > 0) { MSG.counts.reply = 0; refreshMsgBadge(); }
  if (MSG.counts.sys > 0) { MSG.counts.sys = 0; refreshMsgBadge(); }
  if (tab === 'pm' || !tab) loadPmList(1, false);
  pollMsg(true);
  renderReplyList();
  renderSysList();
}
function closeMsgModal() {
  $('#msgModal').classList.add('hidden');
  if (MSG.tab === 'pm') closeConv();
}

/* ---------- UI：发送私信（新建会话） ---------- */
/* v1.0.12：发送按钮统一为「纸飞机图标 + 文字」的胶囊，
   状态切换只改文字、保留图标，否则一发就退回纯文字按钮 */
const SEND_ICO = '<svg class="mb-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.5 3.2 2.9 10.4a.5.5 0 0 0 .04.94l7.3 2.3 2.3 7.3a.5.5 0 0 0 .94.04z"/><path d="M10.2 13.6 21.5 3.2"/></svg>';
const sendBtnHtml = (label) => SEND_ICO + '<span>' + label + '</span>';
function openPmCompose(uid, name) {
  if (!uid) return;
  if (!me) { toast('请先登录后再发私信'); return; }
  if (me && String(me.uid) === String(uid)) { toast('不能给自己发私信'); return; }
  $('#pmTo').value = `${name || 'UID ' + uid}（UID ${uid}）`;
  $('#pmTo').dataset.uid = String(uid);
  $('#pmSubject').value = '';
  $('#pmContent').value = '';
  $('#pmComposeSub').textContent = '发给 ' + (name || 'UID ' + uid) + ' · 支持 BBCode';
  $('#pmComposeStatus').textContent = 'NGA 对新会话有每日数量限制，发送失败会给出具体原因';
  $('#pmSendBtn').disabled = false;
  $('#pmSendBtn').innerHTML = sendBtnHtml('发送');
  $('#pmComposeModal').classList.remove('hidden');
  setTimeout(() => $('#pmSubject').focus(), 40);
}
async function doSendPm() {
  const uid = $('#pmTo').dataset.uid;
  const subject = $('#pmSubject').value.trim();
  const content = $('#pmContent').value.trim();
  const status = $('#pmComposeStatus');
  if (!uid) return;
  if (!subject) { status.textContent = '请填写标题'; $('#pmSubject').focus(); return; }
  if (!content) { status.textContent = '请填写正文'; $('#pmContent').focus(); return; }
  const btn = $('#pmSendBtn');
  btn.disabled = true;
  btn.innerHTML = sendBtnHtml('发送中…');
  status.textContent = '正在发送…';
  try {
    const res = await sendPmNew(uid, subject, content);
    if (res.ok) {
      status.textContent = '发送成功';
      toast('私信已发送');
      LOGX('info', 'msg', '私信发送成功', { to: uid, len: content.length });
      setTimeout(() => {
        $('#pmComposeModal').classList.add('hidden');
        if (!$('#msgModal').classList.contains('hidden')) loadPmList(1, false);
      }, 500);
    } else {
      status.textContent = '发送失败：' + res.msg;
      toast('发送失败：' + res.msg, 4000);
      LOGX('warn', 'msg', '私信发送失败', { to: uid, error: res.msg });
      btn.disabled = false;
      btn.innerHTML = sendBtnHtml('发送');
    }
  } catch (e) {
    status.textContent = '发送失败：' + e.message;
    btn.disabled = false;
    btn.innerHTML = sendBtnHtml('发送');
  }
}

/* ---------- UI：设置同步 ---------- */
function applyNotiUI() {
  const en = $('#notiEnabled');
  if (en) en.checked = !!settings.noti.enabled;
}

/* ---------- 事件绑定 ---------- */
$('#msgBtn').addEventListener('click', () => {
  if ($('#msgModal').classList.contains('hidden')) openMsgModal('reply');
  else $('#msgModal').classList.add('hidden');
});
$('#msgCloseBtn').addEventListener('click', closeMsgModal);
$('#msgModal').addEventListener('click', (e) => { if (e.target.id === 'msgModal') closeMsgModal(); });
$('#msgTabs').querySelectorAll('.msg-tab').forEach(b => {
  b.addEventListener('click', () => switchMsgTab(b.dataset.tab));
});
$('#msgRefreshBtn').addEventListener('click', async () => {
  MSG.pmLoaded = false;
  await loadPmList(1, false);
  await pollMsg(true);
  renderReplyList();
  renderSysList();
  toast('已刷新消息');
});
$('#msgReadAllBtn').addEventListener('click', () => markAllMsgRead());
$('#pmMoreBtn').addEventListener('click', () => loadPmList(MSG.pmPage + 1, true));
$('#convBackBtn').addEventListener('click', closeConv);
$('#convSendBtn').addEventListener('click', async () => {
  const mid = MSG.convMid;
  const txt = $('#convInput').value.trim();
  const hint = $('#convHint');
  if (!mid) return;
  if (!txt) { hint.textContent = '内容不能为空'; return; }
  const btn = $('#convSendBtn');
  btn.disabled = true;
  hint.textContent = '发送中…';
  try {
    const res = await sendPmReply(mid, MSG.convSubject || '', txt);
    if (res.ok) {
      $('#convInput').value = '';
      hint.textContent = '已发送';
      const now = Math.floor(Date.now() / 1000);
      MSG.convRows.push({ id: 0, subject: '', content: txt, from: Number(me && me.uid) || 0, time: now });
      renderConv();
      LOGX('info', 'msg', '私信回复成功', { mid });
    } else {
      hint.textContent = '发送失败：' + res.msg;
      toast('回复失败：' + res.msg, 4000);
    }
  } catch (e) {
    hint.textContent = '发送失败：' + e.message;
  } finally {
    btn.disabled = false;
  }
});
$('#convInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('#convSendBtn').click(); }
});
$('#profPmBtn').addEventListener('click', () => {
  const uid = profCurrentUid;
  if (!uid) return;
  const name = $('#profName').textContent;
  openPmCompose(uid, name);
});
$('#pmComposeCloseBtn').addEventListener('click', () => $('#pmComposeModal').classList.add('hidden'));
$('#pmComposeModal').addEventListener('click', (e) => {
  if (e.target.id === 'pmComposeModal') $('#pmComposeModal').classList.add('hidden');
});
$('#pmSendBtn').addEventListener('click', doSendPm);
$('#notiEnabled').addEventListener('change', (e) => {
  settings.noti.enabled = e.target.checked;
  saveSettings();
  if (settings.noti.enabled) startMsgPoll(); else { stopMsgPoll(); MSG.counts = { pm: 0, reply: 0, sys: 0 }; refreshMsgBadge(); }
  toast(settings.noti.enabled ? '已开启消息提醒' : '已关闭消息提醒（红点也会隐藏）');
});
/* 顶部提示条 / 右下角弹窗 已删除，对应控件与绑定一并移除 */

/* applyNotiUI() 初始化调用 —— 原在 renderer.js 底部（applyNotiUI 搬入后随之搬来，v1.0.83 A第11轮） */
applyNotiUI();
