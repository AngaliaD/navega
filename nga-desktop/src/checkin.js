/* 签到模块 —— v1.0.8 A第1轮自 renderer.js 搬入，逐字原样 */

function checkinDateStr(ts) {
  const d = ts ? new Date(ts * 1000) : new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function getCheckinRec() { try { return JSON.parse(localStorage.getItem(CHECKIN_KEY) || 'null'); } catch (e) { return null; } }

function setCheckinRec(rec) { try { localStorage.setItem(CHECKIN_KEY, JSON.stringify(rec)); } catch (e) {} }

function autoCheckinOn() { return localStorage.getItem(CHECKIN_AUTO_KEY) !== '0'; }

async function ngaCheckinCall(act) {
  const res = await window.nga.fetch(`${API}/nuke.php?__output=11&__inchst=UTF8`, {
    method: 'POST',
    form: { __lib: 'check_in', __act: act, __output: '11', __inchst: 'UTF8' }
  });
  if (!res.ok && res.status !== 200) throw new Error(`请求失败 (HTTP ${res.status})`);
  let body = (res.body || '').replace(/^\uFEFF/, '').trim();
  const m = body.match(/^window\.script_muti_get_var_store\s*=\s*([\s\S]*?);?$/);
  if (m) body = m[1];
  return JSON.parse(body);
}

async function fetchCheckinStat() {
  const j = await ngaCheckinCall('get_stat');
  if (j.error) {
    const em = typeof j.error[0] === 'string' ? j.error[0] : JSON.stringify(j.error);
    throw new Error(em);
  }
  const st = (Array.isArray(j.data) ? j.data[0] : j.data) || {};
  const signed = !!st.last_time && checkinDateStr(st.last_time) === checkinDateStr();
  return { signed, continued: st.continued || 0, sum: st.sum || 0 };
}

async function doCheckin(silent) {
  try {
    const j = await ngaCheckinCall('check_in');
    let msg = '签到成功';
    let stat = null;
    if (j.data) {
      if (Array.isArray(j.data) && typeof j.data[0] === 'string') msg = j.data[0];
      stat = Array.isArray(j.data) ? j.data[1] : null;
    } else if (j.error) {
      const em = typeof j.error[0] === 'string' ? j.error[0] : JSON.stringify(j.error);
      if (/已经签到|已经签到了/.test(em)) { msg = '今日已签到'; }
      else throw new Error(em);
    }
    if (!stat || !stat.sum) {
      try { stat = await fetchCheckinStat(); } catch (e) { /* 拿不到天数就只显示结果 */ }
    }
    const rec = {
      date: checkinDateStr(), ok: true, msg,
      continued: (stat && stat.continued) || 0, sum: (stat && stat.sum) || 0,
      ts: Date.now()
    };
    setCheckinRec(rec);
    LOGX('info', 'checkin', '签到完成', { msg: rec.msg, continued: rec.continued, sum: rec.sum });
    if (!silent) toast(`${rec.msg}${rec.continued ? ` · 连续 ${rec.continued} 天 / 累计 ${rec.sum} 天` : ''}`);
    updateCheckinUI();
    return rec;
  } catch (e) {
    LOGX('warn', 'checkin', '签到失败', { error: String(e && e.message || e) });
    if (!silent) toast('签到失败：' + (e && e.message || e));
    return null;
  }
}

async function autoCheckin() {
  if (!autoCheckinOn()) { updateCheckinUI(); return; }
  const rec = getCheckinRec();
  if (rec && rec.date === checkinDateStr() && rec.ok) { updateCheckinUI(); return; }
  await doCheckin(true);
}

function updateCheckinUI() {
  const el = $('#checkinStatus');
  if (!el) return;
  const rec = getCheckinRec();
  if (rec && rec.date === checkinDateStr() && rec.ok) {
    el.textContent = `✅ 今日已签到` +
      (rec.continued ? ` · 连续 ${rec.continued} 天 / 累计 ${rec.sum} 天` : (rec.msg ? `（${rec.msg}）` : ''));
    const btn = $('#checkinBtn');
    if (btn) btn.disabled = false;
  } else {
    el.textContent = '⬜ 今日未签到';
  }
  const tg = $('#autoCheckinToggle');
  if (tg) tg.checked = autoCheckinOn();
}
