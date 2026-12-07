/* 发帖/上传模块 —— v1.0.8 A第6轮自 renderer.js 搬入，逐字原样 */

function openComposer(kind, ctx = {}) {
  composerCtx = { kind, ...ctx };
  const st = $('#composerStatus');
  st.textContent = '发布成功后自动刷新帖子';
  st.classList.remove('composer-status-err', 'composer-status-ok');
  composerResetUploads();
  $('#composerContent').value = ctx.prefill || '';
  $('#composerAnony').checked = false;
  $('#composerLen').textContent = '0 字';
  /* 编辑自己的楼层：官方 modify 准备接口拉原 BBCode 回填（1.0.38） */
  if (kind === 'edit') {
    $('#composerTitle').textContent = `编辑发言 — ${ctx.lou === 0 ? '主楼' : '#' + ctx.lou}`;
    $('#composerSub').textContent = '编辑成功后自动刷新本帖';
    $('#composerSubjectRow').classList.add('hidden');
    $('#composerSubject').value = '';
    $('#composerContent').value = '';
    $('#composerModal').classList.remove('hidden');
    loadEditComposer(ctx);
    return;
  }
  if (kind === 'new') {
    if (activeStid) { toast('合集页只能浏览，不能发新帖'); return; }
    if (activeFid == null) { toast('请先选择一个板块再发帖'); return; }
    const b = boards.find(x => x.fid === activeFid);
    $('#composerTitle').textContent = `发新帖 — ${b ? b.name : 'fid ' + activeFid}`;
    $('#composerSub').textContent = '支持 NGA BBCode：[b][i][quote][s:表情] 等';
    $('#composerSubjectRow').classList.remove('hidden');
    $('#composerSubject').value = '';
  } else {
    $('#composerTitle').textContent = `回复 — ${ctx.subject || 'tid ' + ctx.tid}`;
    $('#composerSub').textContent = '支持 NGA BBCode：[b][i][quote][s:表情] 等 · 回复成功自动刷新';
    $('#composerSubjectRow').classList.add('hidden');
    $('#composerSubject').value = '';
  }
  $('#composerModal').classList.remove('hidden');
  setTimeout(() => $('#composerContent').focus(), 60);
}
function closeComposer() {
  $('#composerModal').classList.add('hidden');
  composerCtx = null;
  composerResetUploads();
}
/* GBK JSON 请求（post.php 不能用 __output=11，须走 __output=8 + GB18030 解码） */
async function fetchGbkJson(url, opts = {}) {
  const res = await window.nga.fetch(url, { raw: true, ...opts });
  if (!res.ok && res.status !== 200) throw new Error(`请求失败 (HTTP ${res.status})`);
  const bytes = Uint8Array.from(atob(res.b64 || ''), c => c.charCodeAt(0));
  const txt = new TextDecoder('gb18030').decode(bytes);
  try { return JSON.parse(txt); } catch (e) { return null; }
}
function deepFind(obj, key, depth = 0) {
  if (obj == null || typeof obj !== 'object' || depth > 6) return undefined;
  if (obj[key] !== undefined) return obj[key];
  for (const k in obj) {
    const v = deepFind(obj[k], key, depth + 1);
    if (v !== undefined) return v;
  }
  return undefined;
}
/* ---------- 编辑我的发言：官方 modify 准备接口拉原 BBCode（1.0.38） ----------
 * 流程（2026-12-07 用登录 Cookie 实测确认）：
 *   1) GET post.php?action=modify&tid=X&pid=Y&__output=8
 *      → JSON data{content(原 BBCode), subject, attachs, auth(提交令牌), fid/tid/pid}
 *      注意：旧写法 action=modify&pid=X（不带 tid）会返回「找不到帖子」错误页
 *   2) 提交 POST 同地址 form{step:2, post_content, auth}，__MESSAGE[3]===200 判成功 */
function prepErrorText(e) {
  if (e == null) return '';
  if (typeof e === 'string') return e;
  if (typeof e === 'object') {
    const v0 = e[0] != null ? String(e[0]) : '';
    return (v0.replace(/^:/, '') || Object.values(e).map(String).join(' ')).trim();
  }
  return String(e);
}
async function loadEditComposer(ctx) {
  const st = $('#composerStatus');
  try {
    if (st) { st.textContent = '正在获取原帖内容…'; st.classList.remove('composer-status-err', 'composer-status-ok'); }
    const prep = await fetchGbkJson(`${API}/post.php?action=modify&tid=${ctx.tid}&pid=${ctx.pid}&__output=8`);
    if (!prep) throw new Error('编辑接口返回格式异常');
    if (prep.error) throw new Error(prepErrorText(prep.error) || '未登录或无权编辑该楼层');
    const d = prep.data || {};
    if (typeof d.content !== 'string') throw new Error('没有拿到原帖内容（未登录或无权编辑该楼层）');
    composerCtx.editAuth = String(d.auth || '');
    composerCtx.editSubject = String(d.subject || '');
    composerCtx.editAtts = String(d.attachs || '');
    $('#composerContent').value = d.content;
    $('#composerLen').textContent = d.content.length + ' 字';
    /* 主楼可改标题：subject 非空或编辑主楼时显示标题行 */
    if ($('#composerSubjectRow')) {
      if (d.subject || ctx.lou === 0) {
        $('#composerSubjectRow').classList.remove('hidden');
        $('#composerSubject').value = d.subject;
      } else {
        $('#composerSubjectRow').classList.add('hidden');
        $('#composerSubject').value = '';
      }
    }
    if (st) st.textContent = '编辑成功后自动刷新本帖';
    setTimeout(() => $('#composerContent').focus(), 60);
  } catch (err) {
    closeComposer();
    toast('打开编辑器失败：' + (err.message || err), 4200);
  }
}
async function submitComposer() {
  if (!composerCtx) return;
  const content = $('#composerContent').value.trim();
  const subject = ($('#composerSubject').value || '').trim();
  const st = $('#composerStatus');
  const btn = $('#composerSubmitBtn');
  if (!content) { toast('正文不能为空'); return; }
  if (composerCtx.kind === 'new' && !subject) { toast('发新帖必须填写标题'); return; }
  if (!me) { toast('未获取到登录信息，请先登录'); return; }
  btn.disabled = true;
  const btnText = btn.textContent;
  btn.textContent = '提交中…';
  st.classList.remove('composer-status-err', 'composer-status-ok');
  st.textContent = '正在提交…';
  try {
    let postQ, form;
    if (composerCtx.kind === 'edit') {
      /* 编辑提交：POST form{step:2, post_content, auth}（2026-12-07 实测通过） */
      form = { step: '2', post_content: content };
      if (composerCtx.editAuth) form.auth = composerCtx.editAuth;
      if (composerCtx.editSubject || subject) form.post_subject = subject;
      if (composerCtx.editAtts) form.attachs = composerCtx.editAtts;
      postQ = `action=modify&tid=${composerCtx.tid}&pid=${composerCtx.pid}`;
    } else {
      // 1) 准备步骤：拿 vuid（CSRF 令牌）与 pid
      const q = composerCtx.kind === 'new'
        ? `fid=${composerCtx.fid}&action=new`
        : `fid=${composerCtx.fid}&tid=${composerCtx.tid}&action=reply`;
      const prep = await fetchGbkJson(`${API}/post.php?${q}&__output=8`);
      if (!prep) throw new Error('准备步骤返回格式异常');
      if (prep.error) throw new Error(Object.values(prep.error)[0] || '未登录或登录已过期');
      const vuid = deepFind(prep.data, 'vuid');
      const pid = deepFind(prep.data, 'pid') || composerCtx.pid0 || 0;
      // 2) 正式发布：Form-Data POST（__inchst=UTF8 允许 UTF-8 正文）
      form = { step: '2', post_content: content };
      if (composerCtx.kind === 'new') form.post_subject = subject;
      if ($('#composerAnony').checked) form.anony = '1';
      /* 已上传的附件（官方格式：多文件用 \t 分隔 attachments 与 attachments_check） */
      const okAtts = COMPOSER_UP.atts.filter(a => a.attach && a.check && !a._err);
      if (okAtts.length) {
        form.attachments = okAtts.map(a => a.attach).join('\t');
        form.attachments_check = okAtts.map(a => a.check).join('\t');
      }
      postQ = `${q}${vuid ? `&vuid=${encodeURIComponent(vuid)}` : ''}${composerCtx.kind === 'reply' ? `&pid=${pid}` : ''}`;
    }
    const result = await fetchGbkJson(`${API}/post.php?__inchst=UTF8&${postQ}&__output=8`, {
      method: 'POST', form
    });
    if (!result) throw new Error('返回数据解析失败（帖子可能已发布，可手动刷新查看）');
    /* NGA 发帖成功也走 error 通道：error=「:发贴完毕 ...」且 data.__MESSAGE[3]===200，
     * __MESSAGE[4] 带新楼层锚点（/read.php?tid=...&page=e#pid<新pid>Anchor）。
     * v1.0.12 以前一律当失败抛出——帖子实际已发出，客户端却报「提交失败」，
     * 提示/自动刷新/跳新楼全没执行（用户 2026-12-06 报的「发帖不成功」根因）。 */
    const msg = result.data && result.data.__MESSAGE;
    const code = msg ? Number(msg[3]) : undefined;
    let newPid = 0;
    if (msg && code === 200) {
      const m = /#pid(\d+)Anchor/.exec(String(msg[4] || msg[6] || ''));
      if (m) newPid = Number(m[1]);
    }
    const posted = (code === 200) || (!result.error && result.data);
    if (!posted) {
      const txt = (msg && msg[1]) ? String(msg[1])
        : (result.error != null ? String(result.error) : '发布失败');
      throw new Error(txt || '发布失败');
    }
    const kind = composerCtx.kind;
    const tid = composerCtx.tid;
    const editPid = kind === 'edit' ? composerCtx.pid : 0;
    st.classList.add('composer-status-ok');
    st.textContent = kind === 'edit' ? '✓ 编辑成功' : '✓ 发布成功';
    toast(kind === 'edit' ? '编辑成功' : (kind === 'reply' ? '回复成功，跳转到新楼层' : '发帖成功'));
    LOGX('info', 'post', kind === 'edit' ? '编辑发言成功' : (kind === 'reply' ? '回复成功' : '发帖成功'), { tid: tid || null, pid: newPid || editPid || null });
    closeComposer();
    if (kind === 'edit') {
      /* 编辑成功：先作废该帖本地缓存再强制刷新，把改过的楼层滚回屏幕中间并高亮 */
      if (typeof invalidateThreadCache === 'function') invalidateThreadCache(tid);
      refreshCurrent(true);
      setTimeout(() => focusNewPost(editPid), 900);
    } else if (kind === 'reply' && tid) {
      // 回帖成功：跳到最后一页（page=e 经 loadThreadData 合并出准确总页数），
      // 再把自己刚发的楼层滚到屏幕中间并高亮
      let lastPage = null;
      try {
        const m2 = await loadThreadData(tid, 'e', { noCache: true });
        if (m2 && m2.totalPages) lastPage = m2.totalPages;
      } catch (e2) {}
      if (!lastPage) {
        try {
          const fresh = await ngaGet('read.php', { tid }, { noCache: true });
          const per = fresh.__R__ROWS_PAGE || 20;
          lastPage = Math.max(1, Math.ceil((fresh.__ROWS || 1) / per));
        } catch (e3) {
          lastPage = (typeof readState !== 'undefined' && readState && readState.totalPages) || 1;
        }
      }
      await openThreadPage(tid, lastPage, null, { noCache: true });
      focusNewPost(newPid);
    } else {
      refreshCurrent(true);
    }
  } catch (err) {
    st.classList.add('composer-status-err');
    st.textContent = '提交失败：' + err.message + '（可点「官方编辑器打开」改用网页编辑器）';
    LOGX('warn', 'post', '发帖/回帖失败', { error: String(err && err.message || err) });
  } finally {
    btn.disabled = false;
    btn.textContent = btnText;
  }
}
/* 发帖/回帖成功后：把新楼层滚到屏幕中间并短暂高亮（找不到楼层就保持当前视图） */
function focusNewPost(pid) {
  try {
    if (!pid) return;
    const el = document.querySelector('.post[data-pid="' + pid + '"]');
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    el.classList.add('just-posted');
    setTimeout(() => el.classList.remove('just-posted'), 2600);
  } catch (e) {}
}
/* 降级：内嵌 NGA 官方编辑器 webview */
function openPostModal(kind, ctx = {}) {
  const wv = $('#postWebview');
  if (kind === 'new') {
    if (activeStid) { toast('合集页只能浏览，不能发新帖'); return; }
    if (activeFid == null) { toast('请先选择一个板块再发帖'); return; }
    const b = boards.find(x => x.fid === activeFid);
    $('#postModalTitle').textContent = `发新帖 — ${b ? b.name : 'fid ' + activeFid}`;
    wv.src = `${API}/post.php?fid=${activeFid}&action=new`;
  } else {
    $('#postModalTitle').textContent = `回复 — ${ctx.subject || 'tid ' + ctx.tid}`;
    wv.src = `${API}/post.php?fid=${ctx.fid || activeFid || ''}&tid=${ctx.tid}&action=reply`;
  }
  $('#postModal').classList.remove('hidden');
  wv.addEventListener('dom-ready', onPostWebReady);
  wv.addEventListener('did-navigate', postNavWatch);
}
function postNavWatch(e) {
  const url = e.url || '';
  const isResult = /read\.php\?tid=|messagepage/i.test(url);
  const isEditor = /post\.php\?/.test(url);
  if (isResult && !isEditor) {
    setTimeout(() => {
      if ($('#postModal').classList.contains('hidden')) return;
      closePostModal(true);
      toast('发布成功，帖子已自动刷新');
    }, 500);
  }
}
function onPostWebReady() {
  const wv = $('#postWebview');
  try {
    wv.executeJavaScript(`(function(){
      var s=document.createElement('style');
      s.textContent='#header,.header,#nav,.nav,.topbar,.ad,.ads,[class*=advert],[id*=advert],iframe[src*=adam]{display:none!important}';
      document.head.appendChild(s);
    })();`);
  } catch (e) {}
  wv.removeEventListener('dom-ready', onPostWebReady);
}
function closePostModal(refresh = true) {
  $('#postModal').classList.add('hidden');
  const wv = $('#postWebview');
  wv.removeEventListener('did-navigate', postNavWatch);
  wv.src = 'about:blank';
  if (refresh) refreshCurrent(true);
}
function fmtByteSize(n) {
  n = Number(n) || 0;
  if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + 'MB';
  if (n >= 1024) return Math.round(n / 1024) + 'KB';
  return n + 'B';
}
function composerAttsRender() {
  const box = $('#composerAtts');
  if (!box) return;
  box.innerHTML = COMPOSER_UP.atts.map((a, i) => `
    <span class="composer-att${a._loading ? ' up-loading' : ''}${a._err ? ' up-err' : ''}">
      📎 <span class="ca-name" title="${esc(a.name)}">${esc(a.name)}${a.size ? ' · ' + fmtByteSize(a.size) : ''}</span>
      ${a._err ? '<span class="ca-name">上传失败</span>' : ''}
      <span class="ca-x" data-att-i="${i}" title="移除">×</span>
    </span>`).join('');
  box.classList.toggle('hidden', !COMPOSER_UP.atts.length);
}
function composerResetUploads() {
  COMPOSER_UP.atts = [];
  composerAttsRender();
}
function fileToB64(file) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result).replace(/^data:[^;]+;base64,/, ''));
    fr.onerror = () => rej(new Error('读取文件失败'));
    fr.readAsDataURL(file);
  });
}
/* 准备步骤：拿 auth（上传令牌）与 attach_url（上传地址） */
async function ngaPrepUpload(ctx) {
  const q = ctx.kind === 'new'
    ? `fid=${ctx.fid}&action=new`
    : `fid=${ctx.fid || activeFid || ''}&tid=${ctx.tid}&action=reply`;
  const prep = await fetchGbkJson(`${API}/post.php?${q}&__output=8`);
  if (!prep) throw new Error('准备步骤返回格式异常');
  if (prep.error) throw new Error(Object.values(prep.error)[0] || '未登录或登录已过期');
  const findKey = (obj, key, dep = 0) => {
    if (obj == null || typeof obj !== 'object' || dep > 5) return undefined;
    if (obj[key] !== undefined) return obj[key];
    for (const k in obj) { const v = findKey(obj[k], key, dep + 1); if (v !== undefined) return v; }
    return undefined;
  };
  const auth = findKey(prep.data, 'auth') || '';
  const attachUrl = findKey(prep.data, 'attach_url') || '';
  if (!auth || !attachUrl) throw new Error('未获取到上传凭据（可能未登录）');
  return { auth, attachUrl };
}
/* 上传单个文件，返回官方响应 data */
async function ngaUploadOne(file, ctx) {
  const { auth, attachUrl } = await ngaPrepUpload(ctx);
  const b64 = await fileToB64(file);
  const fields = {
    attachment_file1_url_utf8_name: encodeURIComponent(file.name),
    func: 'upload',
    v2: '1',
    origin_domain: (function () { try { return new URL(API).hostname; } catch (e) { return 'bbs.nga.cn'; } })(),
    __output: '1',
    auth,
    fid: String(ctx.kind === 'new' ? ctx.fid : (ctx.fid || activeFid || 0))
  };
  if (/^image\//i.test(file.type) && file.size > 4 * 1024 * 1024) fields.attachment_file1_auto_size = '1';
  const r = await window.nga.ngaUpload({
    url: attachUrl, fields, fileField: 'attachment_file1',
    fileName: file.name, mime: file.type || 'application/octet-stream', b64
  });
  if (!r || !r.ok) throw new Error('上传请求失败' + (r && r.status ? ' (HTTP ' + r.status + ')' : ''));
  const m = /script_muti_get_var_store\s*=\s*(\{[\s\S]*\})/.exec(String(r.body || ''));
  if (!m) throw new Error('上传返回格式异常');
  /* 响应是 JS 对象字面量（键不带引号、值用单引号），不能 JSON.parse */
  let y = null;
  try { y = new Function('"use strict"; return (' + m[1] + ')')(); } catch (e) { throw new Error('上传返回解析失败'); }
  if (y && y.error_code && !y.error) throw new Error('上传被拒绝（代码 ' + y.error_code + '）');
  if (y && y.error) throw new Error(String(y.error).slice(0, 80));
  const d = y && y.data;
  if (!d || !d.attachments || !d.url) throw new Error('上传返回缺少附件信息');
  return d;
}
function composerInsertAtCursor(ta, text) {
  if (!ta) return;
  const s = ta.selectionStart == null ? ta.value.length : ta.selectionStart;
  const e2 = ta.selectionEnd == null ? s : ta.selectionEnd;
  ta.value = ta.value.slice(0, s) + text + ta.value.slice(e2);
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  ta.focus();
  try { ta.setSelectionRange(s + text.length, s + text.length); } catch (err) {}
}
async function composerUploadFiles(files) {
  if (!composerCtx) return;
  if (!me) { toast('未获取到登录信息，请先登录'); return; }
  const list = Array.from(files || []).slice(0, 20);
  if (!list.length) return;
  const st = $('#composerStatus');
  for (const f of list) {
    const isImg = /^image\//i.test(f.type) || /\.(png|jpe?g|gif|webp|bmp)$/i.test(f.name);
    if (st && !isImg) { st.textContent = '正在上传：' + f.name; st.classList.remove('composer-status-err', 'composer-status-ok'); }
    let slot = null;
    if (!isImg) {
      slot = { name: f.name, size: f.size, _loading: true };
      COMPOSER_UP.atts.push(slot);
      composerAttsRender();
    }
    try {
      const d = await ngaUploadOne(f, composerCtx);
      if (isImg) {
        const imgUrl = 'https://img.nga.cn/attachments/' + d.url;
        composerInsertAtCursor($('#composerContent'), `[img]${imgUrl}[/img]`);
        toast(`图片已上传并插入正文（${f.name}）`);
      } else {
        Object.assign(slot, { attach: d.attachments, check: d.attachments_check, url: d.url, _loading: false });
        composerAttsRender();
        toast(`附件已上传（${f.name}）`);
      }
      LOGX('info', 'post', '上传成功', { name: f.name, url: d.url, img: isImg });
    } catch (e) {
      if (slot) { slot._loading = false; slot._err = true; composerAttsRender(); }
      window.__lastUpErr = String(e && e.message || e);
      toast('上传失败：' + (e.message || e) + '（' + f.name + '）', 4200);
      LOGX('warn', 'post', '上传失败', { name: f.name, error: String(e.message || e) });
    }
  }
  if (st) st.textContent = '发布成功后自动刷新帖子';
}
