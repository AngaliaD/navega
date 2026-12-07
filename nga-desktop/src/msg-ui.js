/* 消息界面渲染模块 —— v1.0.8 A第8轮自 renderer.js 搬入，逐字原样 */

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
  box.innerHTML = sorted.map(r => {
    const k = notiKindOf(r);
    const who = r.name || ('UID ' + r.uid);
    const tag = k === 'rate'
      ? '<span class="noti-kind k-rate">赞了你的帖子</span>'
      : k === 'quote'
        ? '<span class="noti-kind k-quote">引用了你</span>'
        : '<span class="noti-kind k-topic">回复了你</span>';
    return `<div class="noti-item" data-tid="${r.tid}" data-pid="${r.pid}" data-page="${r.page || 0}">
      <div class="pm-av">${esc(String(who).slice(0, 1))}</div>
      <div class="noti-main">
        <div class="noti-top"><span class="noti-name">${esc(who)}</span>${tag}</div>
        <div class="noti-topic">${fmtSubject(decodeLite(r.subject) || '(无标题)')}</div>
        <div class="noti-content">${esc(stripBBCode(r.content || '').slice(0, 140) || '点开查看回复内容')}</div>
      </div>
      <span class="noti-time">${esc(fmtTime(r.ts))}</span>
      <button class="msg-del" type="button" data-notidel="1" aria-label="删除">×</button>
    </div>`;
  }).join('');
  if (st) st.textContent = `共 ${sorted.length} 条提醒（点击可跳到对应楼层）`;
  box.querySelectorAll('.noti-item[data-tid]').forEach((el, i) => {
    el.addEventListener('click', (e) => {
      if (e.target.closest && e.target.closest('.msg-del')) {
        e.stopPropagation();
        notiDelete(sorted[i]);
        toast('已删除这条提醒');
        return;
      }
      const tid = Number(el.dataset.tid) || 0;
      const pid = Number(el.dataset.pid) || 0;
      const page = Number(el.dataset.page) || 0;
      if (!tid) { toast('这条提醒没有可跳转的帖子'); return; }
      closeMsgModal();
      /* 有页码就直接开对应页并定位 pid（老楼的提醒以前永远停在第 1 页） */
      if (page > 0) openThreadPage(tid, page, null, { targetPid: pid || null });
      else openThread(tid).then(() => { if (pid) setTimeout(() => jumpToPid(pid), 400); }).catch(() => {});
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
      if (!row || !row.tid) return;
      closeMsgModal();
      if (row.page > 0) openThreadPage(row.tid, row.page, null, row.pid ? { targetPid: row.pid } : {});
      else openThread(row.tid).catch(() => {});
    });
  });
}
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
function openPmCompose(uid, name) {
  if (!uid) return;
  if (me && String(me.uid) === String(uid)) { toast('不能给自己发私信'); return; }
  $('#pmTo').value = `${name || 'UID ' + uid}（UID ${uid}）`;
  $('#pmTo').dataset.uid = String(uid);
  $('#pmSubject').value = '';
  $('#pmContent').value = '';
  $('#pmComposeSub').textContent = '发给 ' + (name || 'UID ' + uid) + ' · 支持 BBCode';
  $('#pmComposeStatus').textContent = 'NGA 对新会话有每日数量限制，发送失败会给出具体原因';
  $('#pmSendBtn').disabled = false;
  $('#pmSendBtn').textContent = '发 送';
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
  btn.textContent = '发送中…';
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
      btn.textContent = '发 送';
    }
  } catch (e) {
    status.textContent = '发送失败：' + e.message;
    btn.disabled = false;
    btn.textContent = '发 送';
  }
}
function applyNotiUI() {
  const en = $('#notiEnabled');
  if (en) en.checked = !!settings.noti.enabled;
  const modes = Array.isArray(settings.noti.modes) ? settings.noti.modes : [];
  const t = $('#notiToastChk'), p = $('#notiPopupChk');
  if (t) t.checked = modes.includes('toast');
  if (p) p.checked = modes.includes('popup');
}
