/* 帖子数据解析模块 —— v1.0.8 A第2轮自 renderer.js 搬入，逐字原样 */

function normPost(p, idx) {
  const q = Object.assign({}, p);
  const n = Number(q.lou);
  q.lou = (q.lou == null || q.lou === '' || isNaN(n)) ? idx : n;
  if (!q.postdatetimestamp && q.postdate) {
    const m = String(q.postdate).match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{1,2})/);
    if (m) q.postdatetimestamp = Math.floor(new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() / 1000);
  }
  if (typeof q.content !== 'string') q.content = q.content == null ? '' : String(q.content);
  if (q.authorid == null) q.authorid = 0;
  return q;
}

function threadModel(data, page) {
  const tid = (data.__T && data.__T.tid) || 0;
  const posts = arrOf(data.__R).map(normPost).map(p => { p._tid = tid; return p; });
  const meta = data.__T || {};
  const per = Number(data.__R__ROWS_PAGE) || (posts.length || 20);
  const rows = Number(data.__ROWS) || posts.length;
  const totalPages = Number(data.__totalPages) || Math.max(1, Math.ceil(rows / per));
  return {
    posts, meta, users: data.__U || {}, per, rows, totalPages,
    page: Number(data.__PAGE) || Number(page) || 1,
    html: !!data.__HTML
  };
}

const _entityBox = document.createElement('textarea');

function decodeEntities(s) { _entityBox.innerHTML = String(s == null ? '' : s); return _entityBox.value; }

function parseHtmlUsers(html) {
  const out = {};
  const tag = 'commonui.userInfo.setAll(';
  const at = html.indexOf(tag);
  if (at < 0) return out;
  const start = html.indexOf('{', at + tag.length);
  if (start < 0) return out;
  let depth = 0, inStr = false, esc2 = false, end = -1;
  for (let k = start; k < html.length; k++) {
    const ch = html[k];
    if (inStr) {
      if (esc2) esc2 = false;
      else if (ch === '\\') esc2 = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (!depth) { end = k; break; } }
  }
  if (end < 0) return out;
  try {
    const obj = JSON.parse(html.slice(start, end + 1));
    Object.keys(obj).forEach(k => {
      const u = obj[k] || {};
      if (!u.uid && !/^\d+$/.test(k)) return;
      const uid = Number(u.uid || k);
      out[uid] = {
        uid,
        username: String(u.username || u.nickname || ''),
        avatar: String(u.avatar || ''),
        signature: String(u.signature || '')
      };
    });
  } catch (e) {}
  return out;
}

function parseHtmlPageInfo(html, fallbackPage, fallbackPer) {
  let totalPages = 1, curPage = fallbackPage || 1, per = fallbackPer || 20;
  const m = /var\s+__PAGE\s*=\s*\{([\s\S]{0,400}?)\}\s*;/.exec(html);
  if (m) {
    const kv = {};
    m[1].split(/,(?=\s*\d+\s*:)/).forEach(seg => {
      const mm = /^\s*(\d+)\s*:\s*([\s\S]*?)\s*$/.exec(seg);
      if (mm) kv[mm[1]] = mm[2].replace(/^['"]|['"]$/g, '');
    });
    if (Number(kv[1]) > 0) totalPages = Number(kv[1]);
    if (Number(kv[2]) > 0) curPage = Number(kv[2]);
    if (Number(kv[3]) > 0) per = Number(kv[3]);
  }
  return { totalPages, curPage, per };
}

function splitJsArgs(raw) {
  const out = [];
  let depth = 0, inStr = false, qq = '', esc2 = false, cur = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inStr) {
      cur += ch;
      if (esc2) esc2 = false;
      else if (ch === '\\') esc2 = true;
      else if (ch === qq) inStr = false;
      continue;
    }
    if (ch === '"' || ch === "'") { inStr = true; qq = ch; cur += ch; continue; }
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.map(x => x.trim());
}

function jsLiteral(v) {
  const t = String(v == null ? '' : v).trim();
  const pi = /^parseInt\s*\(\s*['"]([^'"]*)['"]/.exec(t);
  if (pi) return pi[1];
  if ((t.startsWith("'") && t.endsWith("'")) || (t.startsWith('"') && t.endsWith('"'))) return t.slice(1, -1);
  return t;
}

function parsePostArgs(html) {
  const out = {};
  const marker = 'commonui.postArg.proc(';
  let pos = 0, guard = 0;
  while ((pos = html.indexOf(marker, pos)) !== -1 && guard++ < 4000) {
    const start = pos + marker.length;
    let depth = 1, i = start, inStr = false, qq = '', esc2 = false;
    for (; i < html.length; i++) {
      const ch = html[i];
      if (inStr) {
        if (esc2) esc2 = false;
        else if (ch === '\\') esc2 = true;
        else if (ch === qq) inStr = false;
        continue;
      }
      if (ch === '"' || ch === "'") { inStr = true; qq = ch; continue; }
      if (ch === '(') depth++;
      else if (ch === ')') { depth--; if (!depth) break; }
    }
    const raw = html.slice(start, i);
    pos = i + 1;
    const args = splitJsArgs(raw);
    if (args.length < 17) continue;
    const key = jsLiteral(args[0]);
    if (!/^\d+$/.test(key)) continue;   // 楼中楼/热评的 key 形如 __579222658
    out[Number(key)] = {
      lou: Number(key),
      pid: Number(jsLiteral(args[10])) || 0,
      uid: Number(jsLiteral(args[13])) || 0,
      ts: Number(jsLiteral(args[14])) || 0,
      type: Number(jsLiteral(args[11])) || 0
    };
  }
  return out;
}

function parseJsonBody(r) {
  let j = null;
  try { j = JSON.parse(r.body); } catch (e) { j = null; }
  return j;
}

function apiErrOf(j) {
  if (!j || !j.error) return '';
  return String(Array.isArray(j.error) ? (j.error[0] || '') : j.error);
}

function parseLooseJson(raw) {
  let s = String(raw == null ? '' : raw).trim();
  s = s.replace(/^\/\*\$js\$\*\/\s*/, '');
  if (!s) return null;
  try { return JSON.parse(s); } catch (e) {}
  try { return JSON.parse(s.replace(/([{,]\s*)(\d+)\s*:/g, '$1"$2":')); } catch (e) {}
  return null;
}
