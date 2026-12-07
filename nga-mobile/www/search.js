/* search.js —— 搜索域（v1.0.83 A第7轮自 renderer.js 搬入，逐字原样） */

function getSearchKw() {
  return ($('#searchTop') && $('#searchTop').value || '').trim();
}
function loadSearchHistory() {
  try { return JSON.parse(localStorage.getItem('ngaSearchHistory') || '[]'); } catch (e) { return []; }
}
function saveSearchHistory(arr) {
  localStorage.setItem('ngaSearchHistory', JSON.stringify((arr || []).slice(0, 20)));
}
function pushSearchHistory(kw) {
  const arr = loadSearchHistory().filter(x => x !== kw);
  arr.unshift(kw);
  saveSearchHistory(arr);
}
function renderSearchHistory() {
  const box = $('#searchHistory');
  if (!box) return;
  const arr = loadSearchHistory();
  const clear = $('#searchHistClear');
  if (clear) clear.classList.toggle('hidden', !arr.length);
  if (!arr.length) { box.innerHTML = '<span class="search-hist-empty">暂无搜索记录</span>'; return; }
  box.innerHTML = '';
  arr.forEach(kw => {
    const chip = document.createElement('span');
    chip.className = 'search-hist-chip';
    const txt = document.createElement('span');
    txt.className = 'shc-txt';
    txt.textContent = kw;
    txt.addEventListener('click', () => {
      if ($('#searchTop')) $('#searchTop').value = kw;
      doSearch();
    });
    const x = document.createElement('span');
    x.className = 'shc-x';
    x.textContent = '×';
    x.title = '删除这条搜索记录';
    x.addEventListener('click', (e) => {
      e.stopPropagation();
      saveSearchHistory(loadSearchHistory().filter(v => v !== kw));
      renderSearchHistory();
    });
    chip.appendChild(txt);
    chip.appendChild(x);
    box.appendChild(chip);
  });
}
function fillBoardSelect() {
  const sel = $('#searchBoardSel');
  if (!sel) return;
  sel.innerHTML = '';
  boards.forEach(b => {
    const o = document.createElement('option');
    o.value = String(b.fid);
    o.textContent = b.name;
    sel.appendChild(o);
  });
  if (activeFid != null) sel.value = String(activeFid);
}
/* 搜索设置不再弹窗：直接从上搜索框下面展开（v2.4） */
function openSearchPanel() {
  fillBoardSelect();
  renderSearchHistory();
  $('#searchPanel').classList.remove('hidden');
}
function closeSearchPanel() {
  const p = $('#searchPanel');
  if (p) p.classList.add('hidden');
}
function toggleSearchPanel() {
  const p = $('#searchPanel');
  if (!p) return;
  if (p.classList.contains('hidden')) openSearchPanel(); else closeSearchPanel();
}
/* 搜索框里粘 NGA 帖子链接（或 tid=123 / pid=456）时直接开帖，不用先搜索 */
function parseNgaTarget(kw) {
  const s = String(kw || '').trim();
  if (!s) return null;
  let qs = null;
  const mUrl = s.match(/(?:https?:\/\/)?(?:bbs\.nga\.cn|nga\.178\.com|ngabbs\.com|bbs\.ngacn\.cc)\/read\.php\?([^\s#]+)/i);
  if (mUrl) qs = mUrl[1];
  if (!qs) {
    const mQ = s.match(/^[?&]?((?:tid|pid)=\d+[^\s#]*)$/i);
    if (mQ) qs = mQ[1];
  }
  if (!qs) return null;
  let q;
  try { q = new URLSearchParams(qs.replace(/&amp;/g, '&')); } catch (e) { return null; }
  const tid = parseInt(q.get('tid') || '0', 10);
  const pid = parseInt(q.get('pid') || q.get('pid0') || '0', 10);
  const page = parseInt(q.get('page') || '0', 10);
  if (!tid) return null;
  return { tid, pid: pid || 0, page: page > 0 ? page : 1 };
}
async function doSearch() {
  const kw = getSearchKw();
  if (!kw) { toast('请输入关键词'); return; }
  /* 粘贴的是帖子链接：直接跳过去 */
  const hit = parseNgaTarget(kw);
  if (hit) {
    closeSearchPanel();
    toast(`已打开帖子 ${hit.tid}`);
    openThreadPage(hit.tid, hit.page, null, hit.pid ? { targetPid: hit.pid } : {});
    return;
  }
  const scopeEl = document.querySelector('input[name="searchScope"]:checked');
  const scope = scopeEl ? scopeEl.value : 'global';
  const params = { key: kw };
  if (scope === 'current') {
    if (activeFid == null) { toast('请先选择一个板块'); return; }
    params.fid = activeFid;
  } else if (scope === 'board') {
    const sel = $('#searchBoardSel');
    const fid = sel && sel.value ? parseInt(sel.value, 10) : 0;
    if (!fid) { toast('请选择一个板块'); return; }
    params.fid = fid;
  }
  pushSearchHistory(kw);
  closeSearchPanel();
  const left = $('#leftSearchView');
  left.innerHTML = '<div class="left-view-head">🔍 搜索「' + esc(kw) + '」中…</div>';
  setLeftMode('search', '搜索：' + kw);
  try {
    const data = await ngaGet('thread.php', params, { noCache: true });
    let topics = data.__T || [];
    if (!Array.isArray(topics)) topics = [topics];
    if (!topics.length) {
      left.innerHTML = '<div class="left-view-head">🔍 搜索「' + esc(kw) + '」</div><div class="placeholder">没有找到相关帖子</div>';
      return;
    }
    renderSearchLeft(topics, kw);
  } catch (err) {
    const msg = err.code === 'PERM' || err.code === 'LOGIN'
      ? '搜索需要登录且威望大于 0 的账号（NGA 限制）'
      : '搜索失败：' + err.message;
    left.innerHTML = '<div class="left-view-head">🔍 搜索「' + esc(kw) + '」</div><div class="error-box">' + esc(msg) + '</div>';
  }
}
function renderSearchLeft(topics, kw) {
  const box = $('#leftSearchView');
  let html = '<div class="left-view-head">🔍 搜索「' + esc(kw) + '」共 ' + topics.length + ' 条</div>';
  topics.forEach(t => {
    const v1 = t.topic_misc_var ? Number(t.topic_misc_var['1']) : null;
    const isSub = v1 === 32 || v1 === 33;
    html += '<div class="result-item left-result" data-tid="' + (t.tid || '') + '" data-sub="' + (isSub && t.topic_misc_var['3'] ? t.topic_misc_var['3'] : '') + '">' +
      '<span class="r-title">' + fmtSubject(t.subject) + '</span>' +
      '<span class="r-meta">' + (isSub ? '📂 子板块 · ' : '') + esc(aliasName(t.authorid, prettyName(t.author || ''))) + ' · ' + REP_ICO + (t.replies || 0) + ' · ' + esc(fmtTime(t.lastpost || t.postdate)) + '</span></div>';
  });
  box.innerHTML = html;
  box.scrollTop = 0;
  box.querySelectorAll('.left-result').forEach(el => {
    el.addEventListener('click', () => {
      const sub = el.dataset.sub;
      if (sub) selectBoard(Number(sub));
      else if (el.dataset.tid) openThread(Number(el.dataset.tid));
    });
  });
  setLeftMode('search', '搜索：' + kw);
}
if ($('#searchTop')) {
  $('#searchTop').addEventListener('click', (e) => { e.stopPropagation(); toggleSearchPanel(); });
  $('#searchTop').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') doSearch();
    if (e.key === 'Escape') closeSearchPanel();
  });
}
$('#searchGoBtn').addEventListener('click', doSearch);
$('#searchHistClear').addEventListener('click', () => {
  saveSearchHistory([]);
  renderSearchHistory();
  toast('已清空搜索历史');
});
document.addEventListener('click', (e) => {
  const panel = $('#searchPanel');
  if (!panel || panel.classList.contains('hidden')) return;
  if (panel.contains(e.target) || (e.target.closest && e.target.closest('.tb-search-wrap'))) return;
  closeSearchPanel();
});
document.querySelectorAll('input[name="searchScope"]').forEach(r => {
  r.addEventListener('change', () => {
    const sel = $('#searchBoardSel');
    if (sel) { sel.classList.toggle('hidden', r.value !== 'board'); if (r.value === 'board') fillBoardSelect(); }
  });
});
