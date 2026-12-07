/* 板块子集/自定义分区模块 —— v1.0.8 A第1轮自 renderer.js 搬入，逐字原样 */

function classifyTopics(topics) {
  const normal = [], pinned = [], subf = [];
  topics.forEach(t => {
    const tmv = t.topic_misc_var;
    let v1 = null, v3 = null;
    if (tmv && typeof tmv === 'object') {
      v1 = tmv['1'] != null ? Number(tmv['1']) : null;
      v3 = tmv['3'] != null ? Number(tmv['3']) : null;
    }
    const isEntry = v1 === 32 || v1 === 33;
    const isPinned = t.topic_misc != null && t.topic_misc !== '' && t.topic_misc !== '0' && !isEntry;
    if (isEntry) { t._entryKind = v1; t._entryId = v3; subf.push(t); }
    else if (isPinned) pinned.push(t);
    else normal.push(t);
  });
  return { normal, pinned, subf };
}

function hideSubFid(fid) {
  const o = JSON.parse(localStorage.getItem('ngaHideSubF') || '{}');
  return !!o[String(fid)];
}

function setSubFidHidden(fid, hidden) {
  const o = JSON.parse(localStorage.getItem('ngaHideSubF') || '{}');
  if (hidden) o[String(fid)] = 1; else delete o[String(fid)];
  localStorage.setItem('ngaHideSubF', JSON.stringify(o));
}

function parseSubForums(F) {
  const out = [];
  const m = F && F.sub_forums;
  if (!m || typeof m !== 'object') return out;
  Object.keys(m).forEach(k => {
    const v = m[k];
    if (!Array.isArray(v)) return;
    const isStid = /^t\d+$/.test(k);
    const id = Number(v[0] != null ? v[0] : k.replace(/^t/, ''));
    if (!id) return;
    const attr = Number(v[4]) || 0;
    out.push({
      key: k,
      id: id,
      fid: isStid ? null : id,
      stid: isStid ? id : null,
      name: String(v[1] || '').trim() || (isStid ? '合辑 ' + id : 'fid ' + id),
      info: String(v[2] == null ? '' : v[2]).trim(),
      attributes: attr,
      filterable: attr > 40,
      selected: [7, 558, 542, 2606, 2590, 4654].indexOf(attr) >= 0
    });
  });
  out.sort((a, b) => (a.filterable - b.filterable) || (b.selected - a.selected) || a.name.localeCompare(b.name, 'zh'));
  return out;
}

function subSelMap() {
  try { return JSON.parse(localStorage.getItem('ngaSubSel') || '{}'); } catch (e) { return {}; }
}

function setSubSel(fid, sub, on) {
  if (fid == null || !sub) return;
  const m = subSelMap();
  const k = String(fid);
  const o = m[k] || {};
  if (on) o[String(sub)] = 1; else delete o[String(sub)];
  if (Object.keys(o).length) m[k] = o; else delete m[k];
  localStorage.setItem('ngaSubSel', JSON.stringify(m));
}

function subSelList(fid) {
  if (fid == null) return [];
  const o = subSelMap()[String(fid)] || {};
  return Object.keys(o).map(Number).filter(Boolean);
}

async function mergeSubThreads(parentFid, only) {
  const subs = (only && only.length) ? only : subSelList(parentFid);
  if (!subs.length || parentFid == null) return;
  const listEl = $('#threadList');
  if (!listEl) return;
  const seq = ++subMergeSeq;
  const have = new Set(Array.prototype.map.call(listEl.querySelectorAll('.thread-item'), el => String(el.dataset.tid)));
  let first = true;
  for (const sf of subs) {
    let data;
    try { data = await ngaGet('thread.php', { fid: sf, page: 1 }, {}); } catch (e) { continue; }
    if (seq !== subMergeSeq || String(activeFid) !== String(parentFid)) return;
    let topics = data.__T || [];
    if (!Array.isArray(topics)) topics = [topics];
    const { normal } = classifyTopics(topics);
    const subName = (data.__F && data.__F.name) || ('子版块 ' + sf);
    if (!normal.length) continue;
    if (first) {
      const dv = document.createElement('div');
      dv.className = 'list-divider sub-divider';
      dv.dataset.subhead = '1';
      dv.innerHTML = '<span class="ld-n">以下来自订阅的子版块</span><span class="ld-gap"></span>';
      listEl.appendChild(dv);
      first = false;
    }
    const frag = document.createDocumentFragment();
    normal.forEach(t => {
      if (have.has(String(t.tid))) return;
      have.add(String(t.tid));
      const node = threadItemNode(t, false);
      node.classList.add('from-sub');
      node.dataset.sub = String(sf);
      const meta = node.querySelector('.t-meta');
      if (meta) meta.insertAdjacentHTML('afterbegin', `<span class="t-subtag">${esc(subName)}</span>`);
      frag.appendChild(node);
    });
    listEl.appendChild(frag);
  }
  if (!first) setupListPreview(listEl);
}

function toggleSubMerge(parentFid, sf, on) {
  setSubSel(parentFid, sf, on);
  const listEl = $('#threadList');
  if (!listEl) return;
  if (on) { mergeSubThreads(parentFid, [Number(sf)]); return; }
  Array.prototype.forEach.call(listEl.querySelectorAll(`.thread-item[data-sub="${sf}"]`), el => el.remove());
  if (!listEl.querySelector('.thread-item[data-sub]')) {
    Array.prototype.forEach.call(listEl.querySelectorAll('.sub-divider'), el => el.remove());
  }
}

function saveCustomSubs() {
  const f = settings.fish;
  const sub = {};
  FISH_FLAGS.forEach(k => { sub[k] = !!f[k]; });
  f.customSubs = sub;
}

function restoreCustomSubs() {
  const f = settings.fish;
  FISH_FLAGS.forEach(k => { f[k] = !!((f.customSubs || {})[k]); });
}
