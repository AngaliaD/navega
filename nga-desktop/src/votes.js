/* 赞踩投票模块 —— v1.0.8 A第1轮自 renderer.js 搬入，逐字原样 */

function getVoteMap() {
  try { return JSON.parse(localStorage.getItem(VOTE_STORE) || '{}') || {}; } catch (e) { return {}; }
}

function voteStateOf(key) {
  const v = getVoteMap()[key];
  return v === 1 || v === -1 ? v : 0;
}

function setVoteState(key, val) {
  const o = getVoteMap();
  if (val === 1 || val === -1) o[key] = val; else delete o[key];
  try { localStorage.setItem(VOTE_STORE, JSON.stringify(o)); } catch (e) {}
}

function voteCounts(p) {
  return [Math.max(0, Number(p && p.score) || 0), Math.max(0, Number(p && p.score_2) || 0)];
}

function voteHtml(p) {
  const tid = p._tid || activeTid || '';
  const pid = Number(p.pid) || 0;
  const key = tid + ':' + pid;
  const st = voteStateOf(key);
  const [up, down] = voteCounts(p);
  return `<span class="p-vote" data-tid="${esc(tid)}" data-pid="${pid}">
    <button class="pv-btn up${st === 1 ? ' on' : ''}" type="button" data-vote="1" title="点赞（已赞时再点一次取消）">赞 <b>${up}</b></button>
    <button class="pv-btn down${st === -1 ? ' on' : ''}" type="button" data-vote="-1" title="点踩（已踩时再点一次取消）">踩 <b>${down}</b></button>
  </span>`;
}

function voteRespInfo(r) {
  if (!r || !r.ok) return null;
  const body = String(r.body || '').trim();
  if (!body) return null;
  try {
    const j = JSON.parse(body);
    if (j && j.error) {
      const msg = Array.isArray(j.error) ? (j.error[0] || '操作失败') : String(j.error);
      throw new Error(String(msg));
    }
  } catch (e) {
    if (e && /操作|失败|不能|无权|登录|频繁|限制/.test(e.message)) throw e;
  }
  return body.length <= 200 ? body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) : '';
}

async function refreshVoteCounts(tid, pid, wrap) {
  try {
    let post = null;
    if (pid) {
      const d = await ngaGet('read.php', { pid }, { noCache: true });
      post = arrOf(d.__R)[0] || (d.__P && typeof d.__P === 'object' ? d.__P : null);
    } else {
      const d = await ngaGet('read.php', { tid, page: 1 }, { noCache: true });
      post = arrOf(d.__R).find(p => Number(p.lou) === 0) || null;
    }
    if (!post) return;
    const upB = wrap.querySelector('.pv-btn.up b');
    const downB = wrap.querySelector('.pv-btn.down b');
    const [up, down] = voteCounts(post);
    if (upB) upB.textContent = String(up);
    if (downB) downB.textContent = String(down);
  } catch (e) {}
}

async function doVote(btn) {
  const wrap = btn.closest && btn.closest('.p-vote');
  if (!wrap) return;
  if (!me || !me.uid) { toast('请先登录后再点赞 / 点踩'); return; }
  const tid = Number(wrap.dataset.tid);
  const pid = Number(wrap.dataset.pid) || 0;
  if (!tid) return;
  const dir = Number(btn.dataset.vote) === -1 ? -1 : 1;
  const key = tid + ':' + pid;
  const prev = voteStateOf(key);
  const next = prev === dir ? 0 : dir;
  const upB = wrap.querySelector('.pv-btn.up b');
  const downB = wrap.querySelector('.pv-btn.down b');
  let up = Number(upB && upB.textContent) || 0;
  let down = Number(downB && downB.textContent) || 0;
  const before = { up, down };
  const dUp = (next === 1 ? 1 : 0) - (prev === 1 ? 1 : 0);
  const dDown = (next === -1 ? 1 : 0) - (prev === -1 ? 1 : 0);
  up = Math.max(0, up + dUp);
  down = Math.max(0, down + dDown);
  const paint = () => {
    if (upB) upB.textContent = String(up);
    if (downB) downB.textContent = String(down);
    wrap.querySelector('.pv-btn.up').classList.toggle('on', next === 1);
    wrap.querySelector('.pv-btn.down').classList.toggle('on', next === -1);
    btn.classList.remove('vote-pop');
    void btn.offsetWidth;
    btn.classList.add('vote-pop');
  };
  paint();
  const all = wrap.querySelectorAll('.pv-btn');
  all.forEach(b => { b.disabled = true; });
  try {
    const r = await window.nga.fetch(
      `${API}/nuke.php?__lib=topic_recommend&__act=add&raw=3&__output=11`,
      { method: 'POST', form: { tid: String(tid), pid: String(pid), value: String(dir) } }
    );
    if (!r || !r.ok) throw new Error('网络错误（HTTP ' + (r ? r.status : 0) + '）');
    const info = voteRespInfo(r);
    setVoteState(key, next);
    LOGX('info', 'vote', '赞踩完成', { tid, pid, from: prev, to: next, resp: info });
    toast(next === 1 ? '已点赞' : next === -1 ? '已点踩' : '已取消');
    refreshVoteCounts(tid, pid, wrap);
  } catch (err) {
    up = before.up;
    down = before.down;
    paint();
    toast('操作失败：' + (err && err.message ? err.message : err), 3200);
  } finally {
    all.forEach(b => { b.disabled = false; });
  }
}
