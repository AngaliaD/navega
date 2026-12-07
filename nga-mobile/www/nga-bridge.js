/* ============================================================
 * Navega Mobile 兼容层 —— 在 renderer.js 之前加载
 * 把桌面版依赖的 window.nga.* (Electron IPC) 用 Web/Capacitor 能力实现：
 *  - fetch：优先 Capacitor Http 原生请求（绕过 CORS、带登录 Cookie），
 *           浏览器预览时回退到同源代理 /proxy?url=...
 *  - cookie：用 Capacitor Preferences 持久化，手动拼到请求头
 *  - captureLongHtml：html2canvas 把转发 HTML 渲染成图片（长图转发）
 *  - 其余桌面专属方法（窗口/托盘/老板键）做无害兜底
 * ============================================================ */
(function () {
  'use strict';

  /* 接入点域名：与设置页（ngaSettings.api）保持一致；renderer 启动/改设置时
   * 通过 window.__ngaSetApi 同步进来。 */
  var API = 'https://bbs.nga.cn';
  try {
    var _st = JSON.parse(localStorage.getItem('ngaSettings') || 'null');
    if (_st && _st.api && typeof _st.api === 'string') {
      var _a = String(_st.api).trim();
      if (_a) { if (!/^https?:\/\//i.test(_a)) _a = 'https://' + _a; API = _a.replace(/\/+$/, ''); }
    }
  } catch (e) {}
  window.__ngaSetApi = function (url) {
    var s = String(url || '').trim();
    if (!s) return;
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    API = s.replace(/\/+$/, '');
  };
  var UA = 'NGA_WP_JW/(;WINDOWS)';
  var isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  var Http = null, Preferences = null, Filesystem = null, Share = null, Browser = null;
  try { if (window.CapacityHttp) Http = window.CapacityHttp.Http; } catch (e) {}
  try { if (window.Capacitor && window.Capacitor.Plugins) {
    Http = Http || window.Capacitor.Plugins.Http;
    Preferences = window.Capacitor.Plugins.Preferences;
    Filesystem = window.Capacitor.Plugins.Filesystem;
    Share = window.Capacitor.Plugins.Share;
    Browser = window.Capacitor.Plugins.Browser;
  } } catch (e) {}

  /* ---------- Cookie 存储 ---------- */
  var cookieStr = localStorage.getItem('nga_cookie') || '';
  function saveCookie(c) {
    cookieStr = c || '';
    localStorage.setItem('nga_cookie', cookieStr);
    if (Preferences) Preferences.set({ key: 'nga_cookie', value: cookieStr }).catch(function () {});
  }
  function getCookie() { return cookieStr; }

  /* 把 NGA 返回的 Set-Cookie 合并进本地 cookie 串（形如 k=v; k2=v2） */
  function mergeSetCookie(header) {
    if (!header) return;
    var arr = Array.isArray(header) ? header : [header];
    var jar = {};
    cookieStr.split(';').forEach(function (kv) {
      var i = kv.indexOf('=');
      if (i > 0) jar[kv.slice(0, i).trim()] = kv.slice(i + 1).trim();
    });
    arr.forEach(function (h) {
      String(h).split(/,(?=[^;=]+=)/).forEach(function (one) {
        var parts = String(one).split(';');
        var kv = parts[0] || '';
        var i = kv.indexOf('=');
        if (i > 0) jar[kv.slice(0, i).trim()] = kv.slice(i + 1).trim();
      });
    });
    saveCookie(Object.keys(jar).map(function (k) { return k + '=' + jar[k]; }).join('; '));
  }

  /* ---------- 原生 HTTP 通道（NgaNative.http） ----------
   * 纯脚本页面里拿不到 Capacitor 的 Http 插件代理，浏览器 fetch 又被 CORS 拦
   * （表现就是 status 0 / “请求失败 (HTTP 0)”），所以请求优先走原生。
   * 原生回传 base64 原始字节，这里按 charset 解码——NGA 的页面是 GBK。 */
  var httpSeq = 0, httpWaiters = {};

  window.__ngaHttpResult = function (id, r) {
    var w = httpWaiters[id];
    if (w) { delete httpWaiters[id]; w(r || {}); }
  };

  function hasNativeHttp() {
    return !!(window.NgaNative && typeof window.NgaNative.http === 'function');
  }

  function b64ToBytes(b64) {
    try {
      var bin = atob(b64 || '');
      var n = bin.length, u = new Uint8Array(n);
      for (var i = 0; i < n; i++) u[i] = bin.charCodeAt(i);
      return u;
    } catch (e) {
      return new Uint8Array(0);
    }
  }

  function decodeBody(bytes, ct) {
    var cs = '';
    var m = /charset=["']?([\w-]+)/i.exec(ct || '');
    if (m) cs = m[1].toLowerCase();
    if (!cs && bytes && bytes.length) {
      var head = '';
      var lim = Math.min(bytes.length, 2048);
      for (var i = 0; i < lim; i++) head += String.fromCharCode(bytes[i]);
      var m2 = /charset=["']?([\w-]+)/i.exec(head);
      cs = m2 ? m2[1].toLowerCase() : 'utf-8';
    }
    if (cs === 'gb2312' || cs === 'gbk' || cs === 'gb18030') cs = 'gbk';
    try { return new TextDecoder(cs).decode(bytes); }
    catch (e) { try { return new TextDecoder('utf-8').decode(bytes); } catch (e2) { return ''; } }
  }

  function nativeHttp(url, method, headers, body) {
    return new Promise(function (resolve) {
      var id = 'r' + (++httpSeq);
      var done = false;
      httpWaiters[id] = function (r) { done = true; resolve(r); };
      setTimeout(function () {
        if (!done && httpWaiters[id]) {
          delete httpWaiters[id];
          resolve({ status: 0, b64: '', ct: '', error: '请求超时' });
        }
      }, 45000);
      try {
        window.NgaNative.http(id, method, url, JSON.stringify(headers || {}), body || '', false);
      } catch (e) {
        delete httpWaiters[id];
        resolve({ status: 0, b64: '', ct: '', error: String(e && e.message || e) });
      }
    });
  }

  /* ---------- fetch ---------- */
  /* 返回 { ok, status, body?, b64? } —— 与桌面主进程 nga-fetch 完全一致的形状 */
  async function ngaFetch(url, opts) {
    opts = opts || {};
    var headers = {
      'User-Agent': UA,
      'X-User-Agent': UA,
      'Referer': url,
      'Accept': '*/*',
      'Accept-Language': 'zh-CN,zh;q=0.9'
    };
    var ck = getCookie();
    if (ck) headers['Cookie'] = ck;
    if (opts.referer) headers['Referer'] = opts.referer;   /* 图片防盗链：部分图床只认论坛域名 */
    var method = (opts.method || 'GET').toUpperCase();
    var body = null;
    if (method === 'POST' && opts.form) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      body = Object.keys(opts.form).map(function (k) {
        return encodeURIComponent(k) + '=' + encodeURIComponent(opts.form[k]);
      }).join('&');
    }

    try {
      /* ① 原生 HTTP（最可靠：无 CORS、可自定义 UA/Cookie、GBK 正确解码） */
      if (hasNativeHttp()) {
        var nr = await nativeHttp(url, method, headers, body);
        var nst = Number(nr.status) || 0;
        if (nr.setCookie) mergeSetCookie(nr.setCookie);
        if (!nst) {
          return { ok: false, status: 0, body: '', b64: '', error: nr.error || '网络不可用' };
        }
        if (opts.raw) return { ok: nst >= 200 && nst < 300, status: nst, b64: nr.b64 || '' };
        return { ok: nst >= 200 && nst < 300, status: nst, body: decodeBody(b64ToBytes(nr.b64), nr.ct) };
      }

      /* ② Capacitor Http 插件（如果运行时恰好有代理） */
      if (isNative && Http) {
        var h = Object.assign({}, headers);
        if (body) h['Content-Type'] = 'application/x-www-form-urlencoded';
        var res = await Http.request({ url: url, method: method, headers: h, data: body || undefined, timeout: 30000, responseType: 'text' });
        var st = Number(res.statusCode) || 0;
        mergeSetCookie(res.headers && (res.headers['set-cookie'] || res.headers['Set-Cookie']));
        if (opts.raw) {
          // 图片：把文本二进制转成 base64（Capacitor Http 对图片用 arrayBuffer 更好，这里做兼容）
          var data = res.data;
          if (typeof data === 'string') {
            return { ok: st >= 200 && st < 300, status: st, b64: btoa(unescape(encodeURIComponent(data))) };
          }
          return { ok: st >= 200 && st < 300, status: st, b64: data };
        }
        return { ok: st >= 200 && st < 300, status: st, body: typeof res.data === 'string' ? res.data : JSON.stringify(res.data || '') };
      }

      // 浏览器预览：走本地代理（代理负责加 UA + Cookie + 绕 CORS）
      var target = '/proxy?url=' + encodeURIComponent(url) + (opts.raw ? '&raw=1' : '');
      var init = { method: method, headers: {}, credentials: 'omit' };
      if (ck) init.headers['X-NGA-Cookie'] = ck;
      if (method === 'POST') { init.headers['Content-Type'] = 'application/x-www-form-urlencoded'; init.body = body; }
      var r = await fetch(target, init);
      var j = await r.json();
      if (j.cookie) mergeSetCookie(j.cookie);
      return j;
    } catch (e) {
      return { ok: false, status: 0, body: '', b64: '', error: String(e && e.message || e) };
    }
  }

  /* ---------- Cookie / 登录 ---------- */
  async function importCookies(cookies) { saveCookie(typeof cookies === 'string' ? cookies : JSON.stringify(cookies || '')); return true; }
  async function exportCookies() { return getCookie(); }
  async function getUid() {
    // 从 cookie 里的 uid 字段解析；NGA 登录 cookie 常含 ngacn0_... 或 uid
    var m = getCookie().match(/(?:^|;\s*)(?:uid|ngaUid|ngacn0_uid|ngaPassportUid)=(\d+)/i);
    return m ? m[1] : '';
  }
  async function checkLogin() {
    var r = await ngaFetch(API + '/nuke.php?__lib=ucp&__act=get&__output=11');
    return !!(r && r.body && !/未登录|请登录|guest/i.test(r.body.slice(0, 400)));
  }
/* ---------- Cookie 文件：登录成功/退出前写 Download，登录时可读回 ---------- */
  var COOKIE_FILE = 'Download/nga_cookie.txt';
  var COOKIE_FILE_DOC = 'nga_cookie.txt';
  async function writeCookieFile() {
    if (!Filesystem) return '';
    var ck = cookieStr;
    if (!ck || !/ngaPassportUid/.test(ck)) return '';
    var tries = [
      { dir: (Filesystem.Directory && Filesystem.Directory.Documents) || 'DOCUMENTS', path: COOKIE_FILE_DOC }
    ];
    for (var i = 0; i < tries.length; i++) {
      try {
        var r = await Filesystem.writeFile({
          path: tries[i].path, data: ck, directory: tries[i].dir,
          encoding: 'utf8', recursive: true
        });
        return (r && (r.uri || r.path)) || tries[i].path;
      } catch (e) { /* 试下一个目录 */ }
    }
    return '';
  }
  async function loadCookieFile() {
    if (!Filesystem) return { ok: false, error: '文件接口不可用' };
    var tries = [
      { dir: (Filesystem.Directory && Filesystem.Directory.Documents) || 'DOCUMENTS', path: COOKIE_FILE_DOC }
    ];
    for (var i = 0; i < tries.length; i++) {
      try {
        var r = await Filesystem.readFile({ path: tries[i].path, directory: tries[i].dir, encoding: 'utf8' });
        var d = r && r.data;
        if (typeof d !== 'string') continue;
        if (d.indexOf('ngaPassportUid') < 0) {
          /* 某些版本返回 base64 */
          try { var dec = atob(d); if (dec.indexOf('ngaPassportUid') >= 0) d = dec; } catch (e) {}
        }
        if (d.indexOf('ngaPassportUid') >= 0 && d.indexOf('ngaPassportCid') >= 0) {
          return { ok: true, cookie: d.trim(), path: tries[i].path };
        }
      } catch (e) { }
    }
    return { ok: false };
  }

  /* 退出登录：本地清空，但把当前 Cookie 备份一份，
     误退/临时退出后可一键恢复，不用再走短信验证码（短信有发送频率限制）。 */
  async function logout() {
    try {
      if (cookieStr && /ngaPassportUid/.test(cookieStr)) {
        localStorage.setItem('nga_cookie_bak', JSON.stringify({ c: cookieStr, t: Date.now() }));
        try { await writeCookieFile(); } catch (e) {}
      }
    } catch (e) {}
    saveCookie('');
    localStorage.removeItem('ngaGuest');
    return true;
  }

  /* 用退出时备份的 Cookie 恢复登录（30 天内有效） */
  function restoreCookie() {
    try {
      var raw = localStorage.getItem('nga_cookie_bak');
      if (!raw) return false;
      var o = JSON.parse(raw);
      if (!o || !o.c) return false;
      if (o.t && Date.now() - o.t > 30 * 24 * 3600 * 1000) { localStorage.removeItem('nga_cookie_bak'); return false; }
      saveCookie(o.c);
      return true;
    } catch (e) { return false; }
  }
  function hasCookieBackup() {
    try {
      var raw = localStorage.getItem('nga_cookie_bak');
      if (!raw) return false;
      var o = JSON.parse(raw);
      return !!(o && o.c && /ngaPassportUid/.test(o.c));
    } catch (e) { return false; }
  }
  function clearCookieBackup() { try { localStorage.removeItem('nga_cookie_bak'); } catch (e) {} }

  /* ---------- 账号密码登录（NGA login 接口） ---------- */
  async function accountLogin(username, password) {
    if (!username || !password) return { ok: false, error: '请输入账号和密码' };
    var r = await ngaFetch(API + '/nuke.php?__lib=login&__act=account&login', {
      method: 'POST',
      form: { username: username, password: password }
    });
    var body = String((r && r.body) || '');
    var uid = await getUid();
    if (uid) return { ok: true, uid: uid };
    var m = body.match(/alert\("([^"]+)"\)/) || body.match(/"error":\s*"([^"]+)"/) ||
            body.match(/(?:错误|失败|原因)[:：]\s*([^<",;，。]{2,60})/);
    return { ok: false, error: (m ? m[1] : '') || ('登录未成功(' + (r && r.status || 0) + ')，可能需要验证码，请改用下方 Cookie 导入') };
  }

  /* ---------- 官方登录页登录（原生 WebView，验证码/短信/扫码全支持） ----------
   * 主通道：Android 原生 JS 接口 window.NgaNative（addJavascriptInterface 注入，
   *         不经过 Capacitor 插件代理，纯脚本页面里也一定拿得到）
   * 备通道：Capacitor 插件 NgaLogin（万一原生接口没注入）
   * 原生侧登录成功后回调 window.__ngaLoginResult({ok:true,cookie})，取消回调 __ngaLoginCancel。 */
  var loginWaiter = null, loginTimer = null;

  function settleLogin(ret) {
    var w = loginWaiter;
    loginWaiter = null;
    if (loginTimer) { clearTimeout(loginTimer); loginTimer = null; }
    if (w) w(ret);
  }

  window.__ngaLoginResult = function (r) {
    if (r && r.ok && r.cookie) {
      saveCookie(String(r.cookie));
      settleLogin({ ok: true });
    } else {
      settleLogin({ ok: false, error: (r && r.error) || '登录未完成' });
    }
  };
  window.__ngaLoginCancel = function () {
    settleLogin({ ok: false, error: '已取消' });
  };

  /* 登录通道自检：用于界面提示，绝不静默失败 */
  function loginChannel() {
    if (window.NgaNative && typeof window.NgaNative.openLogin === 'function') {
      var v = '';
      try { v = String(window.NgaNative.ping()); } catch (e) { v = 'ping-fail'; }
      return { channel: 'native', detail: v };
    }
    var P = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.NgaLogin;
    if (P && P.openLogin) return { channel: 'plugin', detail: 'capacitor-plugin' };
    return {
      channel: 'none',
      detail: window.Capacitor ? 'Capacitor已注入/NgaNative缺失' : 'Capacitor未注入/NgaNative缺失'
    };
  }

  function officialLogin() {
    return new Promise(function (resolve) {
      if (loginWaiter) { resolve({ ok: false, error: '登录页已打开，请先完成或关闭它' }); return; }

      var N = (window.NgaNative && typeof window.NgaNative.openLogin === 'function') ? window.NgaNative : null;
      if (N) {
        loginWaiter = resolve;
        loginTimer = setTimeout(function () {
          settleLogin({ ok: false, error: '登录超时（5 分钟未完成）' });
        }, 300000);
        try {
          N.openLogin();
        } catch (e) {
          settleLogin({ ok: false, error: '调用原生登录失败：' + (e && e.message || e) });
        }
        return;
      }

      /* 备通道：Capacitor 插件 */
      var P = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.NgaLogin;
      if (P && P.openLogin) {
        P.openLogin().then(function (r) {
          if (r && r.cookie) { saveCookie(String(r.cookie)); resolve({ ok: true }); }
          else resolve({ ok: false, error: (r && r.error) || '已取消' });
        }).catch(function (e) {
          resolve({ ok: false, error: String(e && e.message || e) });
        });
        return;
      }

      resolve({ ok: false, error: '原生登录通道未就绪（' + loginChannel().detail + '）', fatal: true });
    });
  }
  /* 是否已有登录 cookie（ngaPassportUid + ngaPassportCid） */
  function hasLoginCookie() {
    var c = getCookie();
    return /ngaPassportUid/.test(c) && /ngaPassportCid/.test(c);
  }

  /* ---------- 长图转发截图（html2canvas） ---------- */
  /* 把 <img> 的远程地址换成 base64 data URL。
     原因：html2canvas 画的是 canvas，NGA 图床不带 Access-Control-Allow-Origin，
     直接引用远程图会被浏览器判为「污染画布」而整张跳过——生成的长图里就只剩灰块。
     走原生 HTTP 取回字节再转 data URL，等于同源图片，任何情况都能画出来。 */
  function sniffImgMime(b64) {
    var s = String(b64 || '').slice(0, 12);
    if (s.indexOf('/9j/') === 0) return 'image/jpeg';
    if (s.indexOf('iVBOR') === 0) return 'image/png';
    if (s.indexOf('R0lGOD') === 0) return 'image/gif';
    if (s.indexOf('UklGR') === 0) return 'image/webp';
    if (s.indexOf('Qk') === 0) return 'image/bmp';
    return 'image/jpeg';
  }
  async function imgToDataUrl(url) {
    try {
      var r = await ngaFetch(url, { raw: true, referer: 'https://bbs.nga.cn/' });
      if (!r || !r.b64) return '';
      if (r.status && (r.status < 200 || r.status >= 300)) return '';
      return 'data:' + sniffImgMime(r.b64) + ';base64,' + r.b64;
    } catch (e) { return ''; }
  }
  async function inlineCaptureImages(doc, budgetMs) {
    var imgs = Array.prototype.slice.call(doc.querySelectorAll('img'));
    var targets = [];
    imgs.forEach(function (im) {
      var src = im.getAttribute('src') || '';
      if (/^https?:/i.test(src)) targets.push({ el: im, src: src });
    });
    if (!targets.length) return;
    var deadline = Date.now() + (budgetMs || 12000);
    var perImg = Math.max(2500, Math.floor(12000 / Math.min(targets.length, 6)));
    var idx = 0;
    var worker = async function () {
      while (idx < targets.length && Date.now() < deadline) {
        var t = targets[idx++];
        var data = await Promise.race([
          imgToDataUrl(t.src),
          new Promise(function (res) { setTimeout(function () { res(''); }, perImg); })
        ]);
        if (data) {
          t.el.removeAttribute('crossorigin');
          t.el.removeAttribute('loading');
          t.el.setAttribute('src', data);
        }
      }
    };
    var pool = [];
    for (var i = 0; i < Math.min(6, targets.length); i++) pool.push(worker());
    await Promise.all(pool);
    /* 等浏览器把换好的图解码出来，再交给 html2canvas */
    await Promise.all(imgs.map(function (im) {
      if (!/^data:/i.test(im.getAttribute('src') || '')) return Promise.resolve();
      if (im.complete && im.naturalWidth) return Promise.resolve();
      return new Promise(function (res) { im.onload = im.onerror = res; setTimeout(res, 3000); });
    }));
  }
  async function captureLongHtml(payload) {
    var html = payload.html || '';
    var width = Number(payload.width) || 760;
    // 用隐藏 iframe 渲染转发 HTML，再 html2canvas 截取
    var iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:fixed;left:-10000px;top:0;width:' + width + 'px;height:100px;border:0;';
    document.body.appendChild(iframe);
    try {
      var doc = iframe.contentDocument || iframe.contentWindow.document;
      doc.open(); doc.write(html); doc.close();
      await new Promise(function (res) { iframe.onload = res; setTimeout(res, 1500); });
      // 远程图先抓成内嵌 data URL，避免 canvas 被跨域污染导致图片整块空白
      try { await inlineCaptureImages(doc, 15000); } catch (eImg) {}
      // 兜底：任何仍未内嵌成 data: 的图片直接移除，避免污染画布
      Array.prototype.slice.call(doc.querySelectorAll('img')).forEach(function (im) {
        var src = im.getAttribute('src') || '';
        if (src.indexOf('data:') !== 0) {
          im.removeAttribute('src');
          im.style.background = '#f0f0f0';
        }
      });
      // 等图片加载完
      var imgs = Array.prototype.slice.call(doc.querySelectorAll('img'));
      await Promise.all(imgs.map(function (im) {
        if (im.complete) return Promise.resolve();
        return new Promise(function (res) { im.onload = im.onerror = res; setTimeout(res, 4000); });
      }));
      var h = Math.max(doc.body.scrollHeight, 200);
      iframe.style.height = h + 'px';
      if (!window.html2canvas) throw new Error('html2canvas 未加载');
      /* 关键：allowTaint 必须为 false。允许污染虽然能把跨域图画上，
         但 canvas 一旦被污染，toDataURL 就会抛
         "Tainted canvases may not be exported"，整张图直接失败。
         这里改成禁止污染 + 开 CORS，个别抓不到的图会被跳过（缺图但能出图）。 */
      var canvas = await window.html2canvas(doc.body, {
        backgroundColor: '#ffffff', width: width, height: h,
        windowWidth: width, scale: 2, useCORS: true, allowTaint: false, logging: false
      });
      var full = canvas.toDataURL('image/png');
      // 切片（renderer.js 的 stitchSlices 期望 slices: [dataUrl, dataUrl...]）
      var sliceH = 4000, bmp = await loadImg(full), slices = [];
      for (var y = 0; y < bmp.height; y += sliceH) {
        var sh = Math.min(sliceH, bmp.height - y);
        var c = document.createElement('canvas');
        c.width = bmp.width; c.height = sh;
        c.getContext('2d').drawImage(bmp, 0, y, bmp.width, sh, 0, 0, bmp.width, sh);
        slices.push(c.toDataURL('image/png'));
      }
      return { ok: true, slices: slices, sizes: { w: bmp.width, h: bmp.height } };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    } finally {
      try { document.body.removeChild(iframe); } catch (e2) {}
    }
  }
  function loadImg(src) {
    return new Promise(function (res, rej) {
      var im = new Image();
      im.onload = function () { res(im); };
      im.onerror = rej;
      im.src = src;
    });
  }

  /* ---------- 保存 / 分享 / 剪贴板 ---------- */
  async function saveImageData(payload) {
    var dataUrl = payload.dataUrl || '';
    var name = payload.name || 'Navega.png';
    var b64 = dataUrl.split(',')[1] || '';
    /* 主通道：原生 MediaStore 写相册（Filesystem 插件在纯脚本页面里同样拿不到代理） */
    if (window.NgaNative && typeof window.NgaNative.saveImage === 'function') {
      try {
        var rs = String(window.NgaNative.saveImage(b64, name) || '');
        if (rs.indexOf('ok:') === 0) return { ok: true, filePath: rs.slice(3) };
        return { ok: false, error: rs.replace(/^err:/, '') || '保存失败' };
      } catch (e) {
        return { ok: false, error: String(e && e.message || e) };
      }
    }
    if (isNative && Filesystem) {
      try {
        var dir = Filesystem.Directory ? Filesystem.Directory.Documents : 'DOCUMENTS';
        var r = await Filesystem.writeFile({ path: name, data: b64, directory: dir, recursive: true });
        return { ok: true, filePath: r.uri };
      } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
    }
    // 浏览器预览：触发下载
    var a = document.createElement('a'); a.href = dataUrl; a.download = name;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    return { ok: true, filePath: name };
  }
  /* 一键转发微信：dataUrl → 原生写临时文件 → ACTION_SEND 直连微信（未装则系统分享面板） */
  function shareImage(payload) {
    var dataUrl = (payload && payload.dataUrl) || '';
    var name = (payload && payload.name) || ('Navega-' + Date.now() + '.png');
    var target = (payload && payload.target !== undefined) ? payload.target : 'com.tencent.mm';
    var b64 = dataUrl.split(',')[1] || '';
    if (!b64) return Promise.resolve({ ok: false, error: '图片数据为空' });
    if (window.NgaNative && typeof window.NgaNative.shareImage === 'function') {
      return new Promise(function (resolve) {
        var done = false;
        window.__ngaShareResult = function (r) {
          if (done) return;
          done = true;
          resolve(r || { ok: false, error: '未知错误' });
        };
        setTimeout(function () {
          if (!done) { done = true; resolve({ ok: false, error: '分享超时' }); }
        }, 20000);
        try {
          window.NgaNative.shareImage(b64, name, target);
        } catch (e) {
          done = true;
          resolve({ ok: false, error: String(e && e.message || e) });
        }
      });
    }
    if (isNative && Share) {
      return Share.share({ title: 'Navega Mobile', url: dataUrl })
        .then(function () { return { ok: true }; })
        .catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
    }
    return Promise.resolve({ ok: false, error: '此功能需在手机 App 中使用' });
  }
  async function copyImageData(dataUrl) {
    var b64 = (dataUrl || '').split(',')[1] || '';
    if (b64 && window.NgaNative && typeof window.NgaNative.copyImage === 'function') {
      try {
        if (String(window.NgaNative.copyImage(b64)) === 'ok') return true;
      } catch (e) {}
    }
    try {
      if (navigator.clipboard && window.ClipboardItem && dataUrl) {
        var blob = await (await fetch(dataUrl)).blob();
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        return true;
      }
    } catch (e) {}
    return false;
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch (e) {
      var ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta);
      ta.select(); try { document.execCommand('copy'); } catch (e2) {}
      document.body.removeChild(ta); return true;
    }
  }
  /* v1.1.1 修复：老实现 copyImage(url) = copyText(url)，把图片 URL 当文本写进剪贴板
     —— 长按帖子图片「复制图片」到微信粘贴出来的是一条链接。
     现在先把图抓成位图走 copyImageData（原生剪贴板通道）；抓不到/写不进时返回 false，
     让上层 images.js 的 copyViaCanvas（原生 fetch 通道）兜底，全部失败才提示用户。 */
  async function copyImage(url) {
    try {
      var dataUrl = await dataUrlFromSrc(url);
      if (dataUrl && await copyImageData(dataUrl)) return true;
    } catch (e) {}
    return false;
  }
  /* v1.1.1 修复：调用方（images.js savePostImage）传的是 { b64, name, ext }，老实现
     却忽略 b64、改用 payload.url 重新抓图 —— url 根本没传，dataUrlFromSrc 抓出空数据，
     原生层报「保存失败：保存数据为空」。现在优先直通调用方的 b64。 */
  async function saveImageFile(payload) {
    payload = payload || {};
    if (payload.b64) {
      var ext = payload.ext || 'png';
      return saveImageData({
        dataUrl: 'data:image/' + ext + ';base64,' + payload.b64,
        name: payload.name || ('image.' + ext)
      });
    }
    return saveImageData({ dataUrl: (await dataUrlFromSrc(payload.url || payload.src)), name: payload.name || 'Navega.jpg' });
  }
  function dataUrlFromSrc(src) {
    return new Promise(function (res) {
      var im = new Image(); im.crossOrigin = 'anonymous';
      im.onload = function () {
        var c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
        c.getContext('2d').drawImage(im, 0, 0); res(c.toDataURL('image/png'));
      };
      im.onerror = function () { res(''); }; im.src = src;
    });
  }

  /* ---------- 上传（编辑器图片/附件） ---------- */
  async function ngaUpload() { return { ok: false, error: '移动端暂不支持发帖上传' }; }

  /* ---------- 外链 / 分享 ---------- */
  async function openExternal(url) {
    if (isNative && Browser) { try { await Browser.open({ url: url }); return true; } catch (e) {} }
    window.open(url, '_blank'); return true;
  }
  async function shareUrl(url) {
    if (isNative && Share) { try { await Share.share({ url: url, title: 'Navega Mobile' }); } catch (e) {} }
  }

  /* ---------- 配置导入导出 ---------- */
  async function exportConfig(cfg) {
    var text = JSON.stringify(cfg);
    if (isNative && Filesystem) {
      try {
        var dir = Filesystem.Directory ? Filesystem.Directory.Documents : 'DOCUMENTS';
        var r = await Filesystem.writeFile({ path: 'nga-config.json', data: text, directory: dir });
        return { ok: true, filePath: r.uri };
      } catch (e) {}
    }
    var blob = new Blob([text], { type: 'application/json' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'nga-config.json';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    return { ok: true };
  }
  async function importConfig() {
    return new Promise(function (res) {
      var inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
      inp.onchange = function () {
        var f = inp.files && inp.files[0]; if (!f) return res({ ok: false });
        var fr = new FileReader();
        fr.onload = function () { try { res(JSON.parse(fr.result)); } catch (e) { res({ ok: false }); } };
        fr.readAsText(f);
      };
      inp.click();
    });
  }

  /* ---------- 打标签备份：写 Download / 读回 ----------
   * 数据本身在 localStorage 的 ngaUserTags（纯本地，不上传）。
   * 文件写公共「下载 / Download」：Android 走原生 MediaStore（NgaNative.saveTextToDownload），
   * 失败回退 Capacitor Documents；浏览器预览环境回退 <a download>。
   * 返回 {ok, path, error}，path 是给用户看的完整位置。 */
  async function backupTags(payload) {
    var name = (payload && payload.name) || 'navega-tags.json';
    var text = (payload && payload.text) || '';

    /* 主通道：原生 MediaStore 写公共「下载」目录。
       Capacitor 6 的 Filesystem 原生 getDirectory() 不认 DOWNLOADS（只有
       DOCUMENTS/DATA/CACHE/EXTERNAL…），写 Downloads 必失败，所以走 NgaNative。 */
    var nativeErr = '';
    if (window.NgaNative && typeof window.NgaNative.saveTextToDownload === 'function') {
      try {
        var rs = String(window.NgaNative.saveTextToDownload(name, text) || '');
        if (rs.indexOf('ok:') === 0) return { ok: true, path: rs.slice(3), dir: 'Download' };
        if (rs.indexOf('err:') === 0) nativeErr = rs.slice(4);
      } catch (e) { nativeErr = String((e && e.message) || e); }
    }

    /* 兜底 1：Capacitor 的 Documents 目录（公共文档，用户能在文件管理器看到） */
    if (isNative && Filesystem) {
      var dirs = [];
      var D = Filesystem.Directory || {};
      if (D.Documents) dirs.push({ dir: D.Documents, label: 'Documents' });
      if (D.Downloads) dirs.push({ dir: D.Downloads, label: 'Download' });
      if (!dirs.length) dirs.push({ dir: 'DOCUMENTS', label: 'Documents' });
      for (var i = 0; i < dirs.length; i++) {
        try {
          var r = await Filesystem.writeFile({
            path: name, data: text, directory: dirs[i].dir,
            encoding: 'utf8', recursive: true
          });
          var p = (r && (r.uri || r.path)) || (dirs[i].label + '/' + name);
          return { ok: true, path: p, dir: dirs[i].label };
        } catch (e) { /* 试下一个目录 */ }
      }
      return { ok: false, error: nativeErr || '无法写入 Download/Documents 目录' };
    }

    /* 兜底 2：浏览器预览环境 <a download> */
    try {
      var blob = new Blob([text], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      return { ok: true, path: '浏览器下载目录/' + name, dir: 'Download' };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  }
  function readTagsBackup() {
    return new Promise(function (res) {
      var inp = document.createElement('input');
      inp.type = 'file'; inp.accept = '.json,application/json';
      inp.onchange = function () {
        var f = inp.files && inp.files[0];
        if (!f) return res({ ok: false, canceled: true });
        var fr = new FileReader();
        fr.onload = function () {
          try { res({ ok: true, text: String(fr.result), name: f.name }); }
          catch (e) { res({ ok: false, error: '读取失败' }); }
        };
        fr.onerror = function () { res({ ok: false, error: '读取失败' }); };
        fr.readAsText(f);
      };
      inp.click();
    });
  }

  /* ---------- 网络延迟（桌面专属，移动端给个假值） ---------- */
  var latencyCbs = [];
  async function netLatencyRefresh() { return 0; }
  function onNetLatency(cb) { latencyCbs.push(cb); }

  /* ---------- 其它无害兜底 ---------- */
  /* 注意：renderer.js 里对这些方法直接 .catch()/.then()，必须返回 Promise */
  var noop = async function () {};
  var noopTrue = async function () { return true; };
  var noopObj = async function () { return { ok: true }; };
  var bridge = {
    fetch: ngaFetch,
    checkLogin: checkLogin,
    getUid: getUid,
    copyImage: copyImage,
    copyImageData: copyImageData,
    copyText: copyText,
    captureLongHtml: captureLongHtml,
    saveImageData: saveImageData,
    saveImageFile: saveImageFile,
    shareImage: shareImage,
    logout: logout,
    openExternal: openExternal,
    exportCookies: exportCookies,
    importCookies: importCookies,
    accountLogin: accountLogin,
    officialLogin: officialLogin,
    loginChannel: loginChannel,
    hasLoginCookie: hasLoginCookie,
    restoreCookie: restoreCookie,
    writeCookieFile: writeCookieFile,
    loadCookieFile: loadCookieFile,
    hasCookieBackup: hasCookieBackup,
    clearCookieBackup: clearCookieBackup,
    bossHide: noop,
    setFishState: noop,                 // 摸鱼已砍
    exportConfig: exportConfig,
    importConfig: importConfig,
    backupTags: backupTags,
    readTagsBackup: readTagsBackup,
    onTrayFishToggle: noop,
    onMinTrayChanged: noop,
    onLoginSuccess: noop,
    logEvent: noop,
    getLogSettings: async function () { return { enabled: false }; },
    setLogSettings: noopObj,
    openLogDir: noopObj,
    exportDiagnostics: noopObj,
    winMinimize: noop, winToggleMax: noop, winClose: noop,
    winIsMax: async function () { return true; },
    netLatencyRefresh: netLatencyRefresh,
    onNetLatency: onNetLatency,
    onWinMaxChanged: noop,
    ngaUpload: ngaUpload,
    createDesktopShortcut: async function () { return { ok: false, error: '移动端无桌面快捷方式' }; },
    shareUrl: shareUrl
  };
  window.nga = bridge;
  window.__NGA_MOBILE__ = true;

  /* 暴露 cookie 设置入口给设置页（移动端特有） */
  window.nga.setCookie = function (c) { saveCookie(c); };
  window.nga.getCookie = function () { return getCookie(); };

  /* 原生 JS 接口注入时机保障：
     addJavascriptInterface 在 Activity onCreate 里执行，页面脚本有可能先跑完，
     此时 window.NgaNative 还看不见。原生环境下检测到缺失就自动重载一次
     （sessionStorage 标记，最多一次，不会循环）。 */
  try {
    var nativeEnv = isNative || !!window.androidBridge;
    if (nativeEnv && (!window.NgaNative || typeof window.NgaNative.ping !== 'function')) {
      if (!sessionStorage.getItem('ngaNativeRetry')) {
        sessionStorage.setItem('ngaNativeRetry', '1');
        location.reload();
      }
    }
  } catch (e) {}
})();
