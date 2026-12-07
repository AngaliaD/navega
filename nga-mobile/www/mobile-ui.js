/* ============================================================
 * Navega Mobile UI 控制器 v2 —— 参照主流 NGA 客户端交互
 *   登录页 → 主页（收藏板块） → 板区（帖子列表） → 帖子详情
 * 在 renderer.js 之后加载（复用其 boards/selectBoard/openThread 等）
 * ============================================================ */
(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var iconUrl = function (fid) { return 'https://img4.nga.cn/proxy/cache_attach/ficon/' + fid + 'u.png'; };

  /* 统一线条图标（24 网格 / 1.6px / 圆角端点）：不再用 emoji，避免各家设备字形不一致、
     大小不一对齐难看。菜单三项与底栏两项共用同一套视觉语言。 */
  var ICO = {
    msg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M20.3 11.4c0 3.9-3.7 7.1-8.2 7.1-1 0-2-.2-2.9-.5l-4.1 1.3 1.3-3.4c-1.2-1.3-1.9-2.8-1.9-4.5 0-3.9 3.7-7.1 8.3-7.1s7.5 3.2 7.5 7.1z"/>' +
      '<path d="M8.7 10.3h6.6M8.7 13.3h4.2"/></svg>',
    boards: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
      '<rect x="3.7" y="3.7" width="6.9" height="6.9" rx="1.9"/><rect x="13.4" y="3.7" width="6.9" height="6.9" rx="1.9"/>' +
      '<rect x="3.7" y="13.4" width="6.9" height="6.9" rx="1.9"/><path d="M16.85 13.9v6.1M13.8 16.95h6.1"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M4 7h3.1M11.1 7h8.9"/><circle cx="9.1" cy="7" r="2.1"/>' +
      '<path d="M4 12h8.9M18.1 12h1.9"/><circle cx="15.1" cy="12" r="2.1"/>' +
      '<path d="M4 17h1.4M9.6 17h10.4"/><circle cx="6.5" cy="17" r="2.1"/></svg>',
    posts: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M6.8 3.8h6.7l4.9 4.8v11.6H6.8z"/><path d="M13.3 4v4.6h4.7"/><path d="M9.5 13h5.7M9.5 16.2h3.9"/></svg>',
    history: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M4.3 12a7.7 7.7 0 1 0 2.3-5.4"/><path d="M4.2 4.7v4h4"/><path d="M12 8.5v3.9l2.7 1.6"/></svg>',
    sort: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M7 4.5v15M7 4.5 4.4 7.1M7 4.5l2.6 2.6"/><path d="M17 19.5v-15M17 19.5l-2.6-2.6M17 19.5l2.6-2.6"/></svg>',
    /* 右上角三个图标统一规格：同一 viewBox、同一 1.6 线宽、同一光学大小
       （铃铛/放大镜/三点以前各画各的，线宽 1.6/1.7/1.8 混着来，放在一排明显不齐） */
    bell: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5a5.5 5.5 0 0 0-5.5 5.5v3.3L5.2 15h13.6l-1.3-2.7V9A5.5 5.5 0 0 0 12 3.5z"/><path d="M9.8 17.6a2.3 2.3 0 0 0 4.4 0"/></svg>',
    search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.2"/><path d="m15.6 15.6 4.2 4.2"/></svg>',
    more: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5.2" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="18.8" r="1.5" fill="currentColor" stroke="none"/></svg>',
    user: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.4" r="3.6"/><path d="M4.8 20c.4-3.6 3.5-6.2 7.2-6.2s6.8 2.6 7.2 6.2"/></svg>',
    logout: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.6 4.6H6.2v14.8h8.4"/><path d="M12.4 12h7.4"/><path d="m17 9.2 2.8 2.8L17 14.8"/></svg>'
  };

  /* v1.0.16：移除板块图标的 3×3 卷积锐化滤镜。
     实测官方图标源图只有 40×40 且无更高分辨率版本；官方只按 40px 渲染，
     所以干净。原先为了压住「放大后的模糊」加 feConvolveMatrix(2.2/-0.3)，
     反而在边缘产生过冲白边与毛刺。正确做法是把渲染尺寸降到官方水平（42px），
     不用滤镜。 */

  /* ============================================================
   * 动态构建移动端页面 DOM
   * ============================================================ */
  var mBar = document.createElement('div');
  mBar.id = 'mBar';
  mBar.innerHTML =
    /* 返回键：用 SVG 而不是字符「‹」。字符是标点字形，墨迹在字框里偏心且停在数学轴高度，
       Flex 只能把字框居中，视觉上箭头永远歪一点；SVG 的路径坐标可以直接保证几何居中 */
    '<button id="mBarBack" aria-label="返回">' +
      '<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" focusable="false">' +
      '<path d="M15.9 4.5 8.1 12l7.8 7.5" fill="none" stroke="currentColor" ' +
      'stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
    '</button>' +
    '<div id="mBarTitle">Navega Mobile</div>' +
    '<span id="mBarRep" class="m-bar-rep"></span>' +
    '<button id="mBarRefresh" aria-label="刷新" title="刷新">' +
    '  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M20.2 12a8.2 8.2 0 1 1-2.4-5.8"/><path d="M20.4 4.6v5.3h-5.3"/></svg>' +
    '</button>' +
    '<div id="mBarRight">' +
    '  <button id="mBarPost" class="mbar-btn mbar-post" aria-label="发帖">' +
    '    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4.6 19.4h3.5l9.9-9.9-3.5-3.5-9.9 9.9z"/><path d="M13.2 7.2l3.5 3.5"/><path d="M16.4 4.9a1.9 1.9 0 0 1 2.7 0l.1.1a1.9 1.9 0 0 1 0 2.7l-1.2 1.2-3.5-3.5z"/></svg>' +
    '    <span>发帖</span>' +
    '  </button>' +
    '  <button id="mBarSub" class="mbar-btn" aria-label="子板块">' +
    '    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3.7 7.9 4.1L12 12 4.1 7.8z"/><path d="m4.5 12.2 7.5 3.9 7.5-3.9"/><path d="m4.5 16.3 7.5 3.9 7.5-3.9"/></svg>' +
    '  </button>' +
    '</div>';
  document.body.appendChild(mBar);


  /* 子板块面板：列出本板块的子版块，开关 = 订阅（把子版块帖子并进大板块列表） */
  var mSubSheet = document.createElement('div');
  mSubSheet.className = 'mSheet hidden';
  mSubSheet.id = 'mSubSheet';
  mSubSheet.innerHTML =
    '<div class="mSheet-mask" data-close="1"></div>' +
    '<div class="mSheet-panel mSheet-tall">' +
    '  <div class="mSheet-head">' +
    '    <div><div class="mSheet-t" id="mSubTitle">子版块</div><div class="mSheet-s">打开开关＝把该子版块的帖子并进本板块列表；轻触名称可直接进入；「集」为活动合集</div></div>' +
    '    <button class="mSheet-done" id="mSubDone">完成</button>' +
    '  </div>' +
    '  <div class="mSheet-body" id="mSubList"></div>' +
    '</div>';
  document.body.appendChild(mSubSheet);

  /* ---------- 登录页 ---------- */
  var mLogin = document.createElement('section');
  mLogin.id = 'mLogin';
  mLogin.className = 'm-page';
  mLogin.innerHTML =
    '<div class="ml-card">' +
    '  <div class="ml-hero">' +
    '    <img class="ml-logo-img" src="assets/icon-ngalive.png" onerror="this.style.display=\'none\'">' +
    '    <div class="ml-brand">Navega Mobile</div>' +
    '    <div class="ml-sub">NGA 论坛客户端 · 手机版</div>' +
    '  </div>' +
    '  <button class="ml-btn ml-main" id="mSmsLoginBtn">登录 NGA 账号（短信验证）</button>' +
    '  <button class="ml-btn ml-sub2 hidden" id="mRestoreBtn">恢复上次登录（免短信）</button>' +
    '  <div class="ml-tips">' +
    '    <div class="ml-tip-t">登录方式建议（按可行性排序）</div>' +
    '    <div class="ml-tip"><b>① 短信验证码</b>：首选。官方有发送间隔限制，短时间内重复获取会提示「操作过于频繁」，隔几分钟再试。</div>' +
    '    <div class="ml-tip"><b>② 扫码登录</b>：需要两台设备——一台显示二维码，另一台装 NGA 官方 App 扫。</div>' +
    '    <div class="ml-tip"><b>③ 密码登录</b>：多数账号已被服务端禁止，基本不可行。</div>' +
    '    <div class="ml-tip"><b>④ Cookie 登录</b>：必须先用上面任一方式登录成功后才拿得到 Cookie；Cookie 也会过期，长期不可靠。</div>' +
    '  </div>' +
    '  <div class="ml-err" id="mLoginErr"></div>' +
    '  <div class="ml-diag" id="mLoginDiag"></div>' +
    '  <details class="ml-adv">' +
    '    <summary>用 Cookie 登录（备用方式）</summary>' +
    '    <div class="ml-adv-body">' +
    '      <textarea id="mLCookie" class="ml-cookie" placeholder="在电脑浏览器登录 bbs.nga.cn 后，从开发者工具或桌面版「导出 Cookie」复制整串粘贴到这里"></textarea>' +
    '      <button class="ml-btn ml-sm" id="mCookieBtn">用这段 Cookie 登录</button>' +
    '      <button class="ml-btn ml-sm" id="mLocalCookieBtn" style="margin-top:8px">使用本地 Cookie 登录</button>' +
    '      <div class="ml-cookietip" id="mLocalCookieTip">从手机 Documents/nga_cookie.txt 读取</div>' +
    '    </div>' +
    '  </details>' +
    '  <a class="ml-guest" id="mGuestLink">先逛逛（游客模式） ›</a>' +
    '  <div class="ml-foot">登录状态只保存在本机，不会上传</div>' +
    '</div>';
  document.body.appendChild(mLogin);

  /* ---------- 主页（收藏板块） ---------- */
  var mHome = document.createElement('section');
  mHome.id = 'mHome';
  mHome.className = 'm-page';
  mHome.innerHTML =
    '<div class="mh-head">' +
    '  <div class="mh-title">Navega Mobile</div>' +
    '  <button class="mh-net" id="mhNet" title="网络延迟（点击立即重新测速）" aria-label="网络延迟">' +
    '    <span class="mh-net-dot"></span><span class="mh-net-ms" id="mhNetMs">…</span>' +
    '  </button>' +
    '  <button class="mh-ic mh-bell" id="mhMsg" title="消息" aria-label="消息">' + ICO.bell +
    '    <span class="mh-badge hidden" id="mhMsgBadge">0</span>' +
    '  </button>' +
    '  <button class="mh-ic mh-srch" id="mhSearch" title="搜索" aria-label="搜索">' + ICO.search + '</button>' +
    '  <button class="mh-ic mh-more" id="mhMore" title="更多" aria-label="更多">' + ICO.more + '</button>' +
    '</div>' +
    /* v1.0.5：去掉「收藏/所有版块」页签与左右滑动切换，主页只保留收藏宫格；
       全部板块走宫格末尾的「全部板块」入口 */
    '<div class="mh-favwrap">' +
    '  <div class="mh-sortrow"><button class="mh-sort" id="mhSort">' + ICO.sort + '<span>排序</span></button></div>' +
    '  <div class="mh-grid" id="mhGrid"></div>' +
    '  <div class="mh-tip" id="mhTip">点「＋」添加你常逛的板块</div>' +
    '</div>';
  document.body.appendChild(mHome);

  /* ---------- 主页顶栏网络延迟徽标 ----------
   * 对接入点域名（renderer.js 的 API，设置页可改）发 HEAD 计时，
   * 测的是完整 HTTPS 往返（DNS+TCP+TLS+响应头），贴近读帖/发帖体感。
   * 每 10s 一测（后台/锁屏时暂停省电），点击立即重测；
   * 档位阈值与桌面端一致：<120 流畅 / <300 一般 / ≥300 卡顿 / 失败离线。 */
  var MHNET_TIMEOUT = 6000, MHNET_GIVEUP = 7000, MHNET_TICK = 10000;
  function mhNetMeasure() {
    return new Promise(function (resolve) {
      var t0 = Date.now(), done = false;
      var finish = function (ms) { if (!done) { done = true; resolve(ms); } };
      try {
        var ctl = null;
        if (typeof AbortController !== 'undefined') {
          ctl = new AbortController();
          setTimeout(function () { try { ctl.abort(); } catch (e) {} }, MHNET_TIMEOUT);
        }
        setTimeout(function () { finish(-1); }, MHNET_GIVEUP);
        fetch(API, { method: 'HEAD', mode: 'no-cors', cache: 'no-store', signal: ctl ? ctl.signal : undefined })
          .then(function () { finish(Date.now() - t0); })
          .catch(function () { finish(-1); });
      } catch (e) { finish(-1); }
    });
  }
  function mhNetRender(ms) {
    var b = $('#mhNet'); if (!b) return;
    var msEl = b.querySelector('.mh-net-ms'); if (!msEl) return;
    b.dataset.level = ms < 0 ? 'off' : (ms < 120 ? 'good' : ms < 300 ? 'fair' : 'poor');
    msEl.textContent = ms >= 0 ? (ms + 'ms') : '离线';
  }
  function mhNetTick() {
    /* 后台/锁屏不测，省流量省电；回前台下一轮自动恢复 */
    if (document.hidden) return;
    mhNetMeasure().then(mhNetRender);
  }
  function mhNetStart() {
    mhNetTick();
    if (window.__mhNetTimer) clearInterval(window.__mhNetTimer);
    window.__mhNetTimer = setInterval(mhNetTick, MHNET_TICK);
  }
  var mhNetBtn = $('#mhNet');
  if (mhNetBtn) {
    mhNetBtn.addEventListener('click', function () {
      var msEl = mhNetBtn.querySelector('.mh-net-ms');
      if (msEl) msEl.textContent = '…';
      mhNetMeasure().then(mhNetRender);
    });
    mhNetStart();
  }

  /* 右上「⋮」小菜单（账号 / 设置）——
     v1.0.5：板块管理入口移除（主页宫格尾部的「全部板块」就是入口），
     收藏管理仍可从「＋ 添加板块」进 */
  var mhMenu = document.createElement('div');
  mhMenu.className = 'mh-menu hidden';
  mhMenu.id = 'mhMenu';
  mhMenu.innerHTML =
    '<button class="mh-menu-item" data-act="account"><span class="mh-mi">' + ICO.user + '</span><span class="mh-mt">账号</span></button>' +
    '<button class="mh-menu-item" data-act="settings"><span class="mh-mi">' + ICO.settings + '</span><span class="mh-mt">设置</span></button>';
  document.body.appendChild(mhMenu);

  /* ---------- 账号面板（左上角头像 / 三点菜单「账号」都能打开） ---------- */
  var mAccountSheet = document.createElement('div');
  mAccountSheet.className = 'mSheet hidden';
  mAccountSheet.id = 'mAccountSheet';
  mAccountSheet.innerHTML =
    '<div class="mSheet-mask" data-close="1"></div>' +
    '<div class="mSheet-panel">' +
    /* v1.0.4：顶部「账号/已登录/完成」整行去掉，点面板外即可关闭；
       登录状态挪到账号信息下面的小字状态行 */
    '  <div class="mSheet-body m-acc-body" id="mAccBody">' +
    '    <div class="m-acc-hero">' +
    '      <div class="m-acc-ava" id="mAccAva">👤</div>' +
    '      <div class="m-acc-id"><div class="m-acc-name" id="mAccName">游客</div><div class="m-acc-uid" id="mAccUid"></div><div class="m-acc-status" id="mAccSub">未登录</div></div>' +
    '    </div>' +
    '    <div class="m-acc-list">' +
    '      <button class="m-acc-item m-acc-login hidden" data-act="login"><span class="m-acc-ic">' + ICO.user + '</span><span>登录 NGA 账号</span><span class="m-acc-arrow">›</span></button>' +
    '      <button class="m-acc-item" data-act="myposts"><span class="m-acc-ic">' + ICO.posts + '</span><span>我的帖子</span><span class="m-acc-arrow">›</span></button>' +
    '      <button class="m-acc-item" data-act="myreply"><span class="m-acc-ic">' + ICO.msg + '</span><span>我的回复</span><span class="m-acc-arrow">›</span></button>' +
    '      <button class="m-acc-item" data-act="history"><span class="m-acc-ic">' + ICO.history + '</span><span>浏览历史</span><span class="m-acc-arrow">›</span></button>' +
    '      <button class="m-acc-item m-acc-cookie hidden" data-act="exportcookie"><span class="m-acc-ic">' + ICO.msg + '</span><span>复制登录 Cookie</span><span class="m-acc-arrow">›</span></button>' +
    '    </div>' +
    '    <button class="m-acc-out" id="mAccLogout"><span class="m-acc-ic">' + ICO.logout + '</span><span>退出登录</span></button>' +
    '  </div>' +
    '</div>';
  document.body.appendChild(mAccountSheet);

  function syncAccountSheet() {
    var acc = null;
    try { acc = JSON.parse(localStorage.getItem('ngaMe') || 'null'); } catch (e) {}
    var logged = !!(window.nga && window.nga.hasLoginCookie && window.nga.hasLoginCookie());
    var nick = (acc && (acc.nick || acc.username)) || (logged ? 'NGA 账号' : '游客');
    var uid = (acc && acc.uid) || '';
    var nameEl = $('#mAccName'), uidEl = $('#mAccUid'), avaEl = $('#mAccAva'), subEl = $('#mAccSub');
    if (nameEl) nameEl.textContent = nick;
    if (uidEl) uidEl.textContent = uid ? ('UID ' + uid) : (logged ? '' : '未登录 · 登录后可发帖回帖');
    if (avaEl) {
      avaEl.textContent = String(nick).slice(0, 1) || '👤';
      avaEl.classList.toggle('logged', logged);
    }
    if (subEl) subEl.textContent = logged ? '已登录' : '未登录，功能受限';
    var out = $('#mAccLogout');
    if (out) out.classList.toggle('hidden', !logged);
    var login = mAccountSheet.querySelector('.m-acc-login');
    if (login) login.classList.toggle('hidden', logged);
    var ck = mAccountSheet.querySelector('.m-acc-cookie');
    if (ck) ck.classList.toggle('hidden', !logged);
  }
  /* 板块图标高清化：页面渲染完后把 40×40 的 ficon 换成锐化放大版 */
  (function () {
    var timer = 0;
    function run() {
      clearTimeout(timer);
      timer = setTimeout(function () {
        try { if (window.upgradeBoardIcons) window.upgradeBoardIcons(document); } catch (e) {}
      }, 160);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
    else run();
    /* 监听整个 body：主页、全部板块、子版块面板、搜索、收藏排序里的图标全覆盖 */
    try {
      new MutationObserver(run).observe(document.body, { childList: true, subtree: true });
    } catch (e) {}
  })();

  function openAccountSheet() {
    syncAccountSheet();
    mAccountSheet.classList.remove('hidden');
    requestAnimationFrame(function () { mAccountSheet.classList.add('on'); });
  }
  function closeAccountSheet() {
    mAccountSheet.classList.remove('on');
    setTimeout(function () { mAccountSheet.classList.add('hidden'); }, 220);
  }
  mAccountSheet.addEventListener('click', function (e) {
    if (e.target.dataset.close || e.target.id === 'mAccDone') { closeAccountSheet(); return; }
    if (e.target.closest && e.target.closest('#mAccLogout')) {
      closeAccountSheet();
      var doOut = function () {
        try {
          window.nga.logout().then(function () { location.reload(); });
        } catch (err) {
          try { window.nga.clearCookie && window.nga.clearCookie(); } catch (e2) {}
          setTimeout(function () { location.reload(); }, 200);
        }
      };
      /* 退出前提醒保存打标签数据（标签只在本机，退出本身不会删，但换设备/清数据会丢） */
      var afterConfirm = function (ok) {
        if (!ok) return;
        var tags = {};
        try { tags = (typeof getUserTags === 'function' && getUserTags()) || {}; } catch (e) {}
        if (!Object.keys(tags).length) { doOut(); return; }
        var n = Object.keys(tags).length;
        var askSave = function () {
          if (!window.uiConfirm) { doOut(); return; }
          window.uiConfirm('检测到本机有 ' + n + ' 个用户的打标签数据。退出不会删除它们，但建议先备份一份。\n\n现在备份吗？').then(function (yes) {
            if (!yes) { doOut(); return; }
            try {
              doTagBackup({}).then(function (r) {
                try { refreshTagBackupState && refreshTagBackupState(); } catch (e) {}
                doOut();
              }).catch(function () { doOut(); });
            } catch (e) { doOut(); }
          });
        };
        askSave();
      };
      if (window.uiConfirm) window.uiConfirm('退出登录？账号信息会保留在本机，下次可重新登录。').then(afterConfirm);
      else doOut();
      return;
    }
    var item = e.target.closest && e.target.closest('.m-acc-item');
    if (!item) return;
    var act = item.dataset.act;
    closeAccountSheet();
    var acc = null;
    try { acc = JSON.parse(localStorage.getItem('ngaMe') || 'null'); } catch (e) {}
    setTimeout(function () {
      if (act === 'myposts') {
        /* v1.0.5 修复「点击没反应」：openLeftPosts 只切 leftMode 不切视图，
           在主页点它时界面纹丝不动 —— 先 setView('board') 再拉列表 */
        try {
          if (!me || !me.uid) { if (window.toast) toast('请先登录'); return; }
          setView('board');
          openLeftPosts(me.uid, me.nick, 'topic');
        } catch (e) { if (window.toast) toast('请先登录'); }
      }
      else if (act === 'login') { setView('login'); }
      else if (act === 'myreply') {
        try {
          if (!me || !me.uid) { if (window.toast) toast('请先登录'); return; }
          setView('board');
          openLeftPosts(me.uid, me.nick, 'reply');
        } catch (e) { if (window.toast) toast('请先登录'); }
      }
      else if (act === 'history') { try { openHistoryModal(); } catch (e) {} }
      else if (act === 'msg') { try { openMsgModal('reply'); } catch (e) { if (window.toast) toast('消息功能需要登录'); } }
      else if (act === 'boards') { try { if (typeof openBoardModal === 'function') openBoardModal(); } catch (e) {} }
      else if (act === 'settings') { var b = $('#stSettingsBtn'); if (b) b.click(); }
      else if (act === 'exportcookie') {
        try {
          var ck2 = window.nga && window.nga.getCookie ? window.nga.getCookie() : '';
          if (!ck2) { if (window.toast) toast('当前没有登录 Cookie'); return; }
          var done = window.nga && window.nga.copyText ? window.nga.copyText(ck2) : null;
          if (done && done.then) done.then(function (ok) {
            if (window.toast) toast(ok ? '已复制登录 Cookie，下次可在登录页粘贴登录' : '复制失败，请重试');
          });
          else if (window.toast) toast('已复制登录 Cookie');
        } catch (e) { if (window.toast) toast('复制失败：' + (e && e.message || e)); }
      }
    }, 180);
  });

  /* 收藏排序面板 v1.0.6：全屏「我的收藏」网格（仿 NGA 官方编辑页）
     顶部 返回 + 我的收藏 + 保存，提示「长按拖动改变顺序」，一行 4 个板块图标卡，
     每张卡右上角红色 × 删除按钮。 */
  var mhSortSheet = document.createElement('div');
  mhSortSheet.className = 'mSortFull hidden';
  mhSortSheet.id = 'mhSortSheet';
  mhSortSheet.innerHTML =
    '<div class="msf-bar">' +
    '  <button class="msf-back" id="mhSortBack" aria-label="返回">' +
      '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">' +
      '<path d="M15.9 4.5 8.1 12l7.8 7.5" fill="none" stroke="currentColor" ' +
      'stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
    '</button>' +
    '  <div class="msf-title">我的收藏</div>' +
    '  <button class="msf-save" id="mhSortDone">' + '<svg class="mb-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.6 4.8h9.2l3.6 3.6v10.8H5.6z"/><path d="M9 4.8v4.4h5.2"/><path d="M9 19.2v-4.4h6"/></svg>' + '保存</button>' +
    '</div>' +
    '<div class="msf-tip">长按拖动改变顺序</div>' +
    '<div class="msf-body" id="mhSortList"></div>';
  document.body.appendChild(mhSortSheet);

  /* ---------- 搜索页（移动端独立视图） ---------- */
  var mSearch = document.createElement('section');
  mSearch.id = 'mSearch';
  mSearch.className = 'm-page';
  mSearch.innerHTML =
    '<div class="ms-bar">' +
    '  <input id="msInput" type="search" placeholder="搜索帖子，或粘贴帖子链接" autocapitalize="off" autocomplete="off" enterkeyhint="search">' +
    '  <button id="msGo" class="ms-go">' + '<svg class="mb-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.2"/><path d="m15.4 15.4 4.4 4.4"/></svg>' + '搜索</button>' +
    '</div>' +
    '<div class="ms-scope hidden" id="msScope">' +
    '  <span class="ms-scope-t">仅搜索：<b id="msScopeName"></b></span>' +
    '  <button class="ms-scope-x" id="msScopeX" type="button" aria-label="搜索全部版区">全站</button>' +
    '</div>' +
    '<div class="ms-result" id="msResult"></div>';
  document.body.appendChild(mSearch);

  /* ---------- 板块管理页（移动版，替换桌面双栏弹窗） ---------- */
  var mBoards = document.createElement('section');
  mBoards.id = 'mBoards';
  mBoards.className = 'm-page';
  mBoards.innerHTML =
    '<div class="mb-search">' +
    '  <input id="mbInput" type="search" placeholder="搜索板块名称或 fid" autocomplete="off" autocapitalize="off">' +
    '</div>' +
    '<div class="mb-list" id="mbList"></div>';
  document.body.appendChild(mBoards);

  /* ---------- 帖子页右下角圆球：页码 + 展开成功能区 ----------
   * 收起时是一颗显示「当前页 / 总页数」的圆球（替代帖子头里那行页码文字）；
   * 点一下向上展开：返回顶部 / 页码楼层面板 / 回帖。 */
  var ICON_OP = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4.6" y="4" width="14.8" height="6.2" rx="1.6"/><path d="M5.4 14.2h13.2M5.4 19h9"/></svg>';
  var ICON_TOP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19.5V6.2"/><path d="M6.2 11.8 12 6l5.8 5.8"/></svg>';
  var ICON_JUMP = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="6.6" height="6.6" rx="1.6"/><rect x="13.4" y="4" width="6.6" height="6.6" rx="1.6"/><rect x="4" y="13.4" width="6.6" height="6.6" rx="1.6"/><rect x="13.4" y="13.4" width="6.6" height="6.6" rx="1.6"/></svg>';
  var ICON_REPLY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.4 4.6l4 4L8.6 19.4H4.6v-4z"/><path d="M13.6 6.4l4 4"/></svg>';
  /* 帖子头那排功能全部收进这里：只看楼主 / 链接 / 转发图 */
  var ICON_ONLYOP = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.2" r="3.4"/><path d="M5.2 19.6c0-3.3 3-5.8 6.8-5.8s6.8 2.5 6.8 5.8"/></svg>';
  var ICON_LINK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.2 13.8a3.6 3.6 0 0 0 5.1 0l2.5-2.5a3.6 3.6 0 0 0-5.1-5.1l-1 1"/><path d="M13.8 10.2a3.6 3.6 0 0 0-5.1 0l-2.5 2.5a3.6 3.6 0 0 0 5.1 5.1l1-1"/></svg>';
  var ICON_IMG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.6" y="5" width="16.8" height="14" rx="2.2"/><circle cx="8.6" cy="9.8" r="1.5"/><path d="M4.4 16.4 9.6 12l3.2 2.8 2.6-2.2 4.2 3.8"/></svg>';
  /* 摆放位置 / 版区悬浮球用的小图标（同一套线性风格） */
  var ICON_POS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4.4v15.2M4.4 12h15.2"/><path d="m9.6 6.8 2.4-2.4 2.4 2.4"/><path d="m9.6 17.2 2.4 2.4 2.4-2.4"/><path d="M6.8 9.6 4.4 12l2.4 2.4"/><path d="m17.2 9.6 2.4 2.4-2.4 2.4"/></svg>';
  var ICON_BPOST = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.6 19.4h3.5l9.9-9.9-3.5-3.5-9.9 9.9z"/><path d="M13.2 7.2l3.5 3.5"/><path d="M16.4 4.9a1.9 1.9 0 0 1 2.7 0l.1.1a1.9 1.9 0 0 1 0 2.7l-1.2 1.2-3.5-3.5z"/></svg>';
  var ICON_BREFRESH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.6 12a7.6 7.6 0 1 1-2.2-5.4"/><path d="M19.8 4.6v4.2h-4.2"/></svg>';
  var ICON_BPREV = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.8 5.4 8.2 12l6.6 6.6"/></svg>';
  var ICON_BNEXT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9.2 5.4 6.6 6.6-6.6 6.6"/></svg>';
  var ICON_BMENU = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h9"/></svg>';
  var ICON_BSEARCH = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.2"/><path d="m15.6 15.6 4.2 4.2"/></svg>';

  /* ---------- 版区右下角悬浮球：发帖 / 子板块 / 搜索 / 摆放位置 / 翻页 / 刷新 ----------
   * 与帖子页悬浮球同一套视觉（磨砂胶囊 + 展开功能区），收起态是一个列表小图标。
   * v1.0.15：去掉「收藏板块」（主页的「＋添加板块 / 全部板块」已能收藏，这里重复）；
   *          前后翻页合成一行「翻页」，两枚箭头并排，左右方向一眼看清。 */
  var mBoardFab = document.createElement('div');
  mBoardFab.id = 'mBoardFab';
  mBoardFab.innerHTML =
    '<div class="m-fab-menu" id="mBoardFabMenu">' +
    '  <div class="m-fab-row" data-act="post"><span class="fab-lab">发帖</span><button class="fab-btn" type="button" aria-label="发帖">' + ICON_BPOST + '</button></div>' +
    '  <div class="m-fab-row" data-act="sub"><span class="fab-lab">子板块</span><button class="fab-btn" type="button" aria-label="子板块">' + ICO.boards + '</button></div>' +
    '  <div class="m-fab-row" data-act="search"><span class="fab-lab">搜索本版</span><button class="fab-btn" type="button" aria-label="搜索本版">' + ICON_BSEARCH + '</button></div>' +
    '  <div class="m-fab-row" data-act="pos"><span class="fab-lab">摆放位置</span><button class="fab-btn" type="button" aria-label="摆放位置">' + ICON_POS + '</button></div>' +
    '  <div class="m-fab-row m-fab-pager"><span class="fab-lab" data-act="pager" title="输入页码直达">翻页</span>' +
    '    <span class="m-fab-pair">' +
    '      <button class="fab-btn fab-arrow" type="button" data-act="prev" aria-label="前一页">' + ICON_BPREV + '</button>' +
    '      <button class="fab-btn fab-arrow" type="button" data-act="next" aria-label="后一页">' + ICON_BNEXT + '</button>' +
    '    </span>' +
    '  </div>' +
    '  <div class="m-fab-row" data-act="refresh"><span class="fab-lab">刷新</span><button class="fab-btn" type="button" aria-label="刷新">' + ICON_BREFRESH + '</button></div>' +
    '</div>' +
    '<button class="m-fab-main" id="mBoardFabMain" type="button" aria-label="版区快捷操作" aria-expanded="false">' +
    '  ' + ICON_BMENU +
    '  <span class="fab-x" aria-hidden="true"></span>' +
    '</button>';
  document.body.appendChild(mBoardFab);

  /* ---------- 摆放位置选择面板（左 / 中 / 右，两个悬浮球共用） ---------- */
  var mFabPosSheet = document.createElement('div');
  mFabPosSheet.className = 'mSheet hidden';
  mFabPosSheet.id = 'mFabPosSheet';
  mFabPosSheet.innerHTML =
    '<div class="mSheet-mask" data-close="1"></div>' +
    '<div class="mSheet-panel">' +
    '  <div class="mSheet-head">' +
    '    <div><div class="mSheet-t">摆放位置</div><div class="mSheet-s">把悬浮球摆在屏幕的哪一侧（版区和帖子页一起生效）</div></div>' +
    '    <button class="mSheet-done" id="mFabPosDone">完成</button>' +
    '  </div>' +
    '  <div class="mSheet-body" id="mFabPosList">' +
    '    <button class="pos-opt" data-pos="left"><span class="pos-dot"></span><span class="pos-t">靠左</span><span class="pos-s">屏幕左侧</span></button>' +
    '    <button class="pos-opt" data-pos="center"><span class="pos-dot"></span><span class="pos-t">居中</span><span class="pos-s">屏幕底部中间</span></button>' +
    '    <button class="pos-opt" data-pos="right"><span class="pos-dot"></span><span class="pos-t">靠右</span><span class="pos-s">屏幕右侧（默认）</span></button>' +
    '  </div>' +
    '</div>';
  document.body.appendChild(mFabPosSheet);

  /* ---------- 版区翻页面板：上一页 / 下一页 / 输入页码直达 ---------- */
  var mBoardPageSheet = document.createElement('div');
  mBoardPageSheet.className = 'mSheet hidden';
  mBoardPageSheet.id = 'mBoardPageSheet';
  mBoardPageSheet.innerHTML =
    '<div class="mSheet-mask" data-close="1"></div>' +
    '<div class="mSheet-panel">' +
    '  <div class="mSheet-head">' +
    '    <div><div class="mSheet-t">翻页</div><div class="mSheet-s" id="mBpInfo">-</div></div>' +
    '    <button class="mSheet-done" id="mBpDone">完成</button>' +
    '  </div>' +
    '  <div class="mSheet-body mSheet-bp">' +
    '    <button class="m-bp-btn" id="mBpPrev">‹ 上一页</button>' +
    '    <button class="m-bp-btn" id="mBpNext">下一页 ›</button>' +
    '    <input id="mBpInput" type="number" inputmode="numeric" min="1" placeholder="输入页码直达">' +
    '    <button class="m-bp-btn m-bp-go" id="mBpGo">前往</button>' +
    '  </div>' +
    '</div>';
  document.body.appendChild(mBoardPageSheet);
  var mFab = document.createElement('div');
  mFab.id = 'mFab';
  mFab.innerHTML =
    '<div class="m-fab-menu" id="mFabMenu">' +
    '  <div class="m-fab-row" data-act="op"><span class="fab-lab">回到主楼</span><button class="fab-btn" type="button" aria-label="回到主楼">' + ICON_OP + '</button></div>' +
    '  <div class="m-fab-row" data-act="onlyop"><span class="fab-lab" id="mFabOpLab">只看楼主</span><button class="fab-btn" type="button" aria-label="只看楼主">' + ICON_ONLYOP + '</button></div>' +
    '  <div class="m-fab-row" data-act="top"><span class="fab-lab">返回顶部</span><button class="fab-btn" type="button" aria-label="返回顶部">' + ICON_TOP + '</button></div>' +
    '  <div class="m-fab-row" data-act="jump"><span class="fab-lab">跳转</span><button class="fab-btn" type="button" aria-label="跳转楼层">' + ICON_JUMP + '</button></div>' +
    '  <div class="m-fab-row" data-act="link"><span class="fab-lab">复制链接</span><button class="fab-btn" type="button" aria-label="复制链接">' + ICON_LINK + '</button></div>' +
    '  <div class="m-fab-row" data-act="img"><span class="fab-lab">生成转发图</span><button class="fab-btn" type="button" aria-label="生成转发图">' + ICON_IMG + '</button></div>' +
    '  <div class="m-fab-row" data-act="pos"><span class="fab-lab">摆放位置</span><button class="fab-btn" type="button" aria-label="摆放位置">' + ICON_POS + '</button></div>' +
    '  <div class="m-fab-row" data-act="reply"><span class="fab-lab">回帖</span><button class="fab-btn fab-primary" type="button" aria-label="回帖">' + ICON_REPLY + '</button></div>' +
    '  <div class="m-fab-row" data-act="refresh"><span class="fab-lab">刷新</span><button class="fab-btn" type="button" aria-label="刷新本帖">' + ICON_BREFRESH + '</button></div>' +
    '</div>' +
    '<button class="m-fab-main" id="mFabMain" type="button" aria-label="页码与快捷操作" aria-expanded="false">' +
    '  <span class="fab-num" id="mFabNum">1</span><span class="fab-sep" aria-hidden="true">/</span><span class="fab-tot" id="mFabTot">1</span>' +
    '  <span class="fab-x" aria-hidden="true"></span>' +
    '</button>';
  document.body.appendChild(mFab);

  /* 展开时给整屏蒙一层很浅的灰（点空白即收起），让功能区成为唯一焦点 */
  var mFabScrim = document.createElement('div');
  mFabScrim.id = 'mFabScrim';
  document.body.appendChild(mFabScrim);

  function fabSetOpen(on) {
    var f = $('#mFab');
    if (!f) return;
    var open = !!on;
    f.classList.toggle('open', open);
    var m = $('#mFabMain');
    if (m) m.setAttribute('aria-expanded', open ? 'true' : 'false');
    var sc = $('#mFabScrim');
    if (sc) sc.classList.toggle('on', open);
    if (open) syncOpLabel();
    /* 收起帖子悬浮球时顺手收起版区悬浮球，两颗球不同时展开 */
    if (!open) bFabSetOpen(false, true);
  }
  /* 「只看楼主 / 看全部」跟着当前状态变 */
  function syncOpLabel() {
    var lab = $('#mFabOpLab');
    if (!lab) return;
    var rs = (typeof readState !== 'undefined') ? readState : null;
    lab.textContent = (rs && rs.onlyOp) ? '看全部楼层' : '只看楼主';
  }
  function fabIsOpen() {
    var f = $('#mFab');
    return !!(f && f.classList.contains('open'));
  }
  /* renderer.js 每次更新页码时调这里（帖子头不再显示页码） */
  window.__ngaFabPage = function (cur, total) {
    var n = $('#mFabNum'), t = $('#mFabTot');
    if (n) n.textContent = String(cur || 1);
    if (t) t.textContent = String(total || 1);
  };
  function fabScrollTop() {
    var sc = document.querySelector('#contentPane .content-scroll');
    var cc = document.querySelector('.col-content');
    try { if (sc) sc.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { if (sc) sc.scrollTop = 0; }
    try { if (cc) cc.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) {}
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) {}
    try { if (typeof readState !== 'undefined' && readState) readState.userScrolled = false; } catch (e) {}
  }
  /* 回到主楼：不在第 1 页就先回第 1 页，再平滑滚到 0 楼并高亮一下 */
  function fabFirstPost() {
    var rs = (typeof readState !== 'undefined') ? readState : null;
    if (!rs) { if (window.toast) toast('帖子还没加载好'); return; }
    var tid = rs.tid || (typeof activeTid !== 'undefined' ? activeTid : null);
    var goTop = function () {
      var sc = document.querySelector('#contentPane .content-scroll');
      var op = document.querySelector('#contentPane .post[data-lou="0"]');
      if (!sc) return;
      if (op) {
        var top = op.offsetTop - 10;
        try { sc.scrollTo({ top: Math.max(0, top), behavior: 'smooth' }); } catch (e) { sc.scrollTop = Math.max(0, top); }
      } else {
        fabScrollTop();
      }
      if (op && typeof flashPost === 'function') setTimeout(function () { try { flashPost(op); } catch (e) {} }, 260);
    };
    if (rs.page > 1 || rs.minPage > 1 || !document.querySelector('#contentPane .post[data-lou="0"]')) {
      if (tid && typeof openThreadPage === 'function') {
        openThreadPage(tid, 1, 0, { noCache: false });
        setTimeout(goTop, 700);
      } else { goTop(); }
    } else { goTop(); }
  }
  function fabJump() {
    var rs = (typeof readState !== 'undefined') ? readState : null;
    if (!rs) { if (window.toast) toast('帖子还没加载好'); return; }
    var tid = rs.tid || (typeof activeTid !== 'undefined' ? activeTid : null);
    if (!tid) return;
    if (typeof closeJumpPanel === 'function') closeJumpPanel();
    try {
      openJumpPanel(tid, $('#mFabMain'), rs.totalPages || 1, rs.rows, rs.per,
        rs.viewPage || rs.page || 1);
    } catch (e) {}
  }
  function fabReply() {
    var rs = (typeof readState !== 'undefined') ? readState : null;
    var tid = (rs && rs.tid) || (typeof activeTid !== 'undefined' ? activeTid : null);
    if (!tid) { if (window.toast) toast('帖子还没加载好'); return; }
    var meta = (rs && rs.meta) || {};
    var subj = ($('#mBarTitle') && $('#mBarTitle').textContent || '').trim();
    try {
      openComposer('reply', {
        tid: tid,
        fid: (meta.fid != null ? Number(meta.fid) : null) || (typeof activeFid !== 'undefined' ? activeFid : null),
        subject: subj,
        pid0: rs ? rs.pid0 : 0
      });
    } catch (e) { if (window.toast) toast('打不开回复框'); }
  }
  /* 刷新本帖：悬浮球「回帖」下面那颗（用户 2026-12-06） */
  function fabRefreshThread() {
    if (typeof refreshCurrent !== 'function') { if (window.toast) toast('刷新暂不可用'); return; }
    try {
      refreshCurrent(true);
      if (window.toast) toast('已刷新');
    } catch (e) { if (window.toast) toast('刷新失败'); }
  }
  /* 只看楼主：和原帖子头那个开关同一套逻辑，翻页/上拉都保持过滤 */
  function fabToggleOp() {
    var rs = (typeof readState !== 'undefined') ? readState : null;
    if (!rs || !rs.tid) { if (window.toast) toast('帖子还没加载好'); return; }
    var next = !rs.onlyOp;
    var uid = rs.opUid || (rs.meta && rs.meta.authorid) || 0;
    if (next && !uid) {
      var opRow = (rs.posts || []).filter(function (x) { return x && x.lou === 0; })[0];
      uid = (opRow && opRow.authorid) || 0;
    }
    if (next && !uid) { if (window.toast) toast('找不到楼主，试试刷新'); return; }
    try {
      openThreadPage(rs.tid, 1, null, { noCache: true, onlyOp: next, opUid: uid });
      if (window.toast) toast(next ? '只看楼主' : '看全部楼层');
    } catch (e) { if (window.toast) toast('切换失败'); }
  }
  function fabCopyLink() {
    var rs = (typeof readState !== 'undefined') ? readState : null;
    var tid = (rs && rs.tid) || (typeof activeTid !== 'undefined' ? activeTid : null);
    if (!tid) { if (window.toast) toast('帖子还没加载好'); return; }
    try { copyThreadLink(tid); } catch (e) { if (window.toast) toast('复制失败'); }
  }
  function fabForwardImage() {
    var rs = (typeof readState !== 'undefined') ? readState : null;
    var tid = (rs && rs.tid) || (typeof activeTid !== 'undefined' ? activeTid : null);
    if (!tid) { if (window.toast) toast('帖子还没加载好'); return; }
    try { forwardQuick(tid); } catch (e) { if (window.toast) toast('生成失败'); }
  }
  $('#mFabScrim').addEventListener('click', function () { fabSetOpen(false); bFabSetOpen(false); });
  /* 点胶囊时先冒一圈涟漪，再展开/收起（录屏里的那个「按下即响应」的手感） */
  function fabRipple() {
    var m = $('#mFabMain');
    if (!m) return;
    var old = m.querySelector('.fab-ripple');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var r = document.createElement('span');
    r.className = 'fab-ripple';
    m.appendChild(r);
    setTimeout(function () { if (r.parentNode) r.parentNode.removeChild(r); }, 520);
  }
  function bFabRipple() {
    var m = $('#mBoardFabMain');
    if (!m) return;
    var old = m.querySelector('.fab-ripple');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var r = document.createElement('span');
    r.className = 'fab-ripple';
    m.appendChild(r);
    setTimeout(function () { if (r.parentNode) r.parentNode.removeChild(r); }, 520);
  }
  $('#mFabMain').addEventListener('click', function (e) {
    e.stopPropagation();
    fabRipple();
    fabSetOpen(!fabIsOpen());
  });
  Array.prototype.forEach.call(document.querySelectorAll('#mFab .m-fab-row'), function (row) {
    row.addEventListener('click', function (e) {
      e.stopPropagation();
      var act = row.dataset.act;
      fabSetOpen(false);
      if (act === 'op') fabFirstPost();
      else if (act === 'onlyop') fabToggleOp();
      else if (act === 'top') fabScrollTop();
      else if (act === 'jump') fabJump();
      else if (act === 'link') fabCopyLink();
      else if (act === 'img') fabForwardImage();
      else if (act === 'pos') openFabPosSheet();
      else if (act === 'reply') fabReply();
      else if (act === 'refresh') fabRefreshThread();
    });
  });
  document.addEventListener('click', function (e) {
    if (fabIsOpen() && !(e.target.closest && e.target.closest('#mFab'))) fabSetOpen(false);
    if (bFabIsOpen() && !(e.target.closest && e.target.closest('#mBoardFab'))) bFabSetOpen(false);
  });
  /* 滚动正文时自动收起功能区，避免它挡着内容 */
  document.addEventListener('scroll', function (e) {
    var t = e.target;
    if (fabIsOpen() && t && t.classList && t.classList.contains('content-scroll')) fabSetOpen(false);
    if (bFabIsOpen() && t && t.id === 'threadList') bFabSetOpen(false);
  }, true);

  /* ============================================================
   * 版区悬浮球：发帖 / 子板块 / 搜索本版 / 摆放位置 / 翻页 / 刷新
   * ============================================================ */
  function bFabSetOpen(on, quiet) {
    var f = document.getElementById('mBoardFab');
    if (!f) return;
    var open = !!on;
    f.classList.toggle('open', open);
    var m = $('#mBoardFabMain');
    if (m) m.setAttribute('aria-expanded', open ? 'true' : 'false');
    var sc = $('#mFabScrim');
    if (sc) sc.classList.toggle('on', open || fabIsOpen());
    /* 展开时按当前页码把翻页箭头置灰（第一页没有「前一页」，末页没有「后一页」） */
    if (open) bFabSyncPager();
    /* 打开版区球时直接收起帖子球（不走 fabSetOpen，避免互相递归） */
    if (open) {
      var tf = document.getElementById('mFab');
      if (tf) tf.classList.remove('open');
      var tm = $('#mFabMain');
      if (tm) tm.setAttribute('aria-expanded', 'false');
    }
  }
  function bFabIsOpen() {
    var f = document.getElementById('mBoardFab');
    return !!(f && f.classList.contains('open'));
  }
  $('#mBoardFabMain').addEventListener('click', function (e) {
    e.stopPropagation();
    bFabRipple();
    bFabSetOpen(!bFabIsOpen());
  });
  Array.prototype.forEach.call(document.querySelectorAll('#mBoardFab .m-fab-row'), function (row) {
    row.addEventListener('click', function (e) {
      /* 行本身带 data-act（单按钮行）；「翻页」那一行是两个按钮各自带 data-act，
         所以要从点击点往上找最近的 data-act，而不是读 row.dataset */
      var hit = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
      if (!hit || !row.contains(hit)) return;
      e.stopPropagation();
      var act = hit.dataset.act;
      /* 翻页不收起面板：连着点几下才顺手；其余动作都是「一跳就走」，照旧收起 */
      if (act !== 'prev' && act !== 'next') bFabSetOpen(false);
      if (act === 'post') bFabPost();
      else if (act === 'refresh') bFabRefresh();
      else if (act === 'prev') bFabPage(-1);
      else if (act === 'next') bFabPage(1);
      else if (act === 'sub') openSubSheet();
      else if (act === 'search') bFabSearch();
      else if (act === 'pos') openFabPosSheet();
      /* 「翻页」标签本身是跳页面板的入口：两个箭头只能一次一页，
         4 万页的大版没法一页页点过去。这个面板早就写好了，一直没接线。 */
      else if (act === 'pager') openBoardPageSheet();
    });
  });
  /* 前一页 / 后一页：直接按当前页码 ±1 跳转（列表已是自动滚动加载，这里做精确翻页） */
  function bFabSyncPager() {
    var st = boardPageState();
    var prev = document.querySelector('#mBoardFab .fab-arrow[data-act="prev"]');
    var next = document.querySelector('#mBoardFab .fab-arrow[data-act="next"]');
    if (prev) prev.classList.toggle('off', !!st && st.startPage <= 1);
    if (next) next.classList.toggle('off', !!st && st.page >= st.total);
  }
  /* 列表向上/向下补页之后箭头状态要跟着变，renderer 那边回调这个 */
  window.__ngaSyncFabPager = bFabSyncPager;
  function bFabPage(dir) {
    var st = boardPageState();
    if (!st) {
      /* 列表正在请求、listState 被清空的这一秒里，不弹「还没进入版区」 */
      if (window.__ngaBoardLoading && window.__ngaBoardLoading()) return;
      if (window.toast) toast('还没进入版区');
      return;
    }
    /* 往回翻以「列表最上面那一页」为基准，往前翻以「已加载到的最后一页」为基准：
       向上滚过之后列表同时挂着好几页，用 page±1 单算会跳过或重复 */
    var p = dir < 0 ? st.startPage - 1 : st.page + 1;
    if (p < 1) { if (window.toast) toast('已经是第一页了'); return; }
    if (p > st.total) { if (window.toast) toast('已经是最后一页了'); return; }
    goToBoardPage(p);
  }
  /* 发帖：直接触发列表里那个「发新帖」按钮（合集页不支持发新帖）。
     注意不能用 nb.offsetParent===null 判断可用性：手机端 .col-head 被 CSS
     display:none，#newTopicBtn 的 offsetParent 永远是 null，但它的 click 事件
     还在、点下去能正常发帖（顶栏 mBarPost 就是直接 nb.click()）。
     之前这个判断把普通板块也误判成「不支持发帖」，只有合集(stid)才真不支持。 */
  function bFabPost() {
    var nb = document.getElementById('newTopicBtn');
    if (!nb || document.body.classList.contains('no-compose')) {
      if (window.toast) toast('当前版区不支持发新帖');
      return;
    }
    nb.click();
  }
  /* 搜索：从版区进来默认只搜本版（顶栏有「全站」可一键放开） */
  function bFabSearch() {
    var fid = (typeof lastBoardFid === 'number' && lastBoardFid != null) ? lastBoardFid : null;
    var nm = (($('#mBarTitle') && $('#mBarTitle').textContent) || ($('#boardTitle') && $('#boardTitle').textContent) || '').trim();
    if (typeof window.__ngaOpenSearch === 'function') window.__ngaOpenSearch(fid, nm);
    else setView('search');
  }
  /* 刷新：沿用列表的刷新按钮（转一圈动画走原来的逻辑） */
  function bFabRefresh() {
    var rb = document.getElementById('mBarRefresh');
    if (rb) { rb.classList.remove('spin'); void rb.offsetWidth; rb.classList.add('spin'); }
    var src = document.getElementById('refreshBtn');
    if (src) src.click();
    else if (window.toast) toast('还没进入版区');
  }

  /* ---------- 摆放位置：左 / 中 / 右（两个悬浮球一起生效） ---------- */
  var FAB_POS_KEY = 'ngaFabPos';
  function fabPosOf() {
    try { return localStorage.getItem(FAB_POS_KEY) || 'right'; } catch (e) { return 'right'; }
  }
  function applyFabPos(pos) {
    if (pos !== 'left' && pos !== 'center' && pos !== 'right') pos = 'right';
    try { localStorage.setItem(FAB_POS_KEY, pos); } catch (e) {}
    ['#mFab', '#mBoardFab'].forEach(function (sel) {
      var f = document.querySelector(sel);
      if (!f) return;
      f.classList.remove('pos-left', 'pos-center', 'pos-right');
      f.classList.add('pos-' + pos);
    });
    document.body.classList.remove('fab-pos-left', 'fab-pos-center', 'fab-pos-right');
    document.body.classList.add('fab-pos-' + pos);
    Array.prototype.forEach.call(document.querySelectorAll('#mFabPosSheet .pos-opt'), function (b) {
      b.classList.toggle('on', b.dataset.pos === pos);
    });
  }
  function openFabPosSheet() {
    applyFabPos(fabPosOf());   /* 先同步一次高亮 */
    mFabPosSheet.classList.remove('hidden');
    requestAnimationFrame(function () { mFabPosSheet.classList.add('on'); });
  }
  function closeFabPosSheet() {
    mFabPosSheet.classList.remove('on');
    setTimeout(function () { mFabPosSheet.classList.add('hidden'); }, 220);
  }
  mFabPosSheet.addEventListener('click', function (e) {
    if (e.target.dataset.close || e.target.id === 'mFabPosDone') { closeFabPosSheet(); return; }
    var opt = e.target.closest && e.target.closest('.pos-opt');
    if (!opt) return;
    var pos = opt.dataset.pos;
    applyFabPos(pos);
    closeFabPosSheet();
    if (window.toast) toast(pos === 'left' ? '悬浮球已靠左摆放' : pos === 'center' ? '悬浮球已居中摆放' : '悬浮球已靠右摆放');
  });

  /* ---------- 版区翻页面板 ---------- */
  function boardPageState() {
    var st = (typeof listState !== 'undefined') ? listState : null;
    if (!st || st.fid == null) return null;
    /* startPage = 列表里最上面那一页（向上滚过之后会比 page 小），
       page = 已经加载到的最下面那一页。两个都要用，不能只看 page。 */
    return { fid: st.fid, stid: st._stid || null, page: st.page || 1, startPage: st.startPage || st.page || 1, total: st.totalPages || 1 };
  }
  function goToBoardPage(p) {
    var st = boardPageState();
    if (!st) { if (window.toast) toast('还没进入版区'); return; }
    p = Math.max(1, Math.min(st.total, p | 0));
    if (p === st.page) { closeBoardPageSheet(); return; }
    closeBoardPageSheet();
    if (window.toast) toast('正在跳到第 ' + p + ' 页…');
    try {
      if (st.stid) selectBoard(null, p, { stid: st.stid });
      else selectBoard(st.fid, p);
    } catch (e) { if (window.toast) toast('翻页失败'); }
  }
  function openBoardPageSheet() {
    var st = boardPageState();
    var info = $('#mBpInfo'), input = $('#mBpInput');
    if (!st) {
      if (info) info.textContent = '还没进入版区';
      if (input) input.value = '';
    } else {
      /* 向上加载之后「当前页」是一个区间（比如已加载 1-3 页），
         只写 st.page 会显示成「当前第 3 页」，和翻页箭头看到的区间对不上 */
      var sp = st.startPage || st.page;
      if (info) {
        info.textContent = sp !== st.page
          ? ('已加载第 ' + sp + '-' + st.page + ' 页 / 共 ' + st.total + ' 页')
          : ('当前第 ' + st.page + ' / ' + st.total + ' 页');
      }
      if (input) input.value = st.page > 1 ? String(st.page) : '';
    }
    mBoardPageSheet.classList.remove('hidden');
    requestAnimationFrame(function () { mBoardPageSheet.classList.add('on'); });
  }
  function closeBoardPageSheet() {
    mBoardPageSheet.classList.remove('on');
    setTimeout(function () { mBoardPageSheet.classList.add('hidden'); }, 220);
  }
  mBoardPageSheet.addEventListener('click', function (e) {
    if (e.target.dataset.close || e.target.id === 'mBpDone') { closeBoardPageSheet(); return; }
  });
  (function () {
    var prev = $('#mBpPrev'), next = $('#mBpNext'), go = $('#mBpGo'), input = $('#mBpInput');
    if (prev) prev.addEventListener('click', function () {
      var st = boardPageState(); if (!st) return;
      /* 基准是「已加载区间的最上面一页」，和悬浮球的左箭头一致；
         用 st.page - 1 会在已加载 1-3 页时退到第 2 页，明明第 1 页就在上面 */
      var sp = st.startPage || st.page;
      if (sp <= 1) { if (window.toast) toast('已经是第一页了'); return; }
      goToBoardPage(sp - 1);
    });
    if (next) next.addEventListener('click', function () {
      var st = boardPageState(); if (st) goToBoardPage(st.page + 1);
    });
    if (go) go.addEventListener('click', function () {
      var n = parseInt(String(input && input.value || '').replace(/[^\d]/g, ''), 10);
      if (!(n >= 1)) { if (window.toast) toast('先输入页码'); return; }
      goToBoardPage(n);
    });
    if (input) input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); if (go) go.click(); }
    });
  })();

  /* ============================================================
   * 视图切换：m-login / m-home / m-board / m-thread
   * ============================================================ */
  /* 进入「我的发言」时的来源：主页 / 板区。返回时回来源，不要串到别的板块 */
  var postsEntry = 'home';
  var postsPendingFromHome = false;

  /* 「我的发言」页导航栏标题（自己的 → 我的发言；别人的 → xxx 的发言） */
  function postsBarTitle() {
    var st = (typeof leftPostsState !== 'undefined') ? leftPostsState : null;
    if (!st || st.uid == null) return '我的发言';
    var self = !!(typeof me !== 'undefined' && me && String(st.uid) === String(me.uid));
    return self ? '我的发言' : ((st.name || '用户') + ' 的发言');
  }
  /* 进入/切换「我的发言」时同步导航栏，并把列表滚回最上面（红框那块信息在最顶） */
  /* 不是从主页按钮进来的（资料页「发帖记录」等），来源按当前有没有板区判断 */
  if (typeof openLeftPosts === 'function') {
    var _openLeftPosts = openLeftPosts;
    openLeftPosts = function (uid, name, kind) {
      if (!postsPendingFromHome) {
        postsEntry = (typeof lastBoardFid === 'number' && lastBoardFid != null) ? 'board' : 'home';
      }
      postsPendingFromHome = false;
      return _openLeftPosts(uid, name, kind);
    };
  }

  if (typeof setLeftMode === 'function') {
    var _setLeftMode = setLeftMode;
    setLeftMode = function (mode, title) {
      var r = _setLeftMode.apply(this, arguments);
      document.body.classList.toggle('m-postsmode', mode !== 'board');
      if (mode === 'posts' && document.body.classList.contains('m-board')) {
        $('#mBarTitle').textContent = postsBarTitle();
        var mr = $('#mBarRight'); if (mr) mr.style.display = 'none';
        var rb = $('#mBarRefresh'); if (rb) rb.style.display = 'none';
        try { var lp = document.getElementById('leftPostsView'); if (lp) lp.scrollTop = 0; } catch (e) {}
      }
      return r;
    };
  }

  /* 当前视图名（用来记住「从哪儿进的帖子」，返回时才能原路回去） */
  function viewName() {
    var cl = document.body.classList;
    if (cl.contains('m-thread')) return 'thread';
    if (cl.contains('m-board')) return 'board';
    if (cl.contains('m-search')) return 'search';
    if (cl.contains('m-boards')) return 'boards';
    if (cl.contains('m-home')) return 'home';
    return 'home';
  }
  var navFrom = 'home';
  /* ---------- v1.0.4：返回导航栈 ----------
   * 以前只记一步「进帖子前在哪个视图」，帖子→帖子（点引用/通知/浏览历史）再返回
   * 会直接跳回版区，中间那层帖子丢了。现在每次向前导航都把当前视图压栈，
   * 返回时逐层弹出，逐层还原。 */
  var navStack = [];
  var navGoingBack = false;
  /* 返回过程中的「宽限窗口」。View Transition 的 DOM 更新回调是下一帧才执行的，
     而 goBack 的同步块早已结束。只靠 navGoingBack 这个布尔值，回调里看到的必然是
     false，于是「刚离开的帖子」被当成一次前进导航压进栈 —— 结果每返回一次栈里就多
     一个帖子，连按返回会在几个帖子之间来回跳。用时间窗口兜住这段异步。 */
  var navBackUntil = 0;
  /* v1.0.6：从消息中心点通知直达楼层时，给「进帖子前的那一层」快照打标记，
     返回时除了还原视图，还要把消息面板重新打开（以前直接回主页/版区） */
  var pendingMsgReturn = null;
  window.__ngaSetMsgReturn = function (tab) { pendingMsgReturn = tab || 'reply'; };
  function snapshotView() {
    var v = viewName();
    var snap = { view: v };
    try {
      if (v === 'board') {
        snap.fid = (typeof lastBoardFid === 'number') ? lastBoardFid : null;
        snap.stid = (typeof listState !== 'undefined' && listState && listState._stid) || null;
        snap.page = (typeof listState !== 'undefined' && listState) ? (listState.page || 1) : 1;
        snap.leftMode = (typeof leftMode !== 'undefined') ? leftMode : 'board';
      } else if (v === 'thread') {
        snap.tid = (typeof readState !== 'undefined' && readState) ? readState.tid : null;
        snap.page = (typeof readState !== 'undefined' && readState) ? (readState.viewPage || readState.page || 1) : 1;
      } else if (v === 'home') {
        /* v1.0.5：主页不再有页签，快照无需记录 tab */
      }
    } catch (e) {}
    return snap;
  }
  function pushNavSnapshot() {
    var snap = snapshotView();
    var top = navStack[navStack.length - 1];
    if (top && sameNavSnap(top, snap)) {
      if (pendingMsgReturn) { top.msgTab = pendingMsgReturn; pendingMsgReturn = null; }
      return;
    }
    if (pendingMsgReturn) { snap.msgTab = pendingMsgReturn; pendingMsgReturn = null; }
    navStack.push(snap);
    if (navStack.length > 24) navStack.shift();
  }
  function sameNavSnap(a, b) {
    if (!a || !b || a.view !== b.view) return false;
    if (a.view === 'thread') return String(a.tid) === String(b.tid);
    if (a.view === 'board') return String(a.fid) === String(b.fid) && (a.leftMode || 'board') === (b.leftMode || 'board');
    return true;
  }
  /* 调试/自动化：查看当前导航栈（不参与 UI 逻辑） */
  window.__ngaNavDebug = function () {
    return { stack: navStack.map(function (s) { return s.view + (s.fid != null ? ':' + s.fid : '') + (s.tid ? ':' + s.tid : ''); }), goingBack: !!navGoingBack };
  };
  function navSnapEqualCur(snap) { return sameNavSnap(snap, snapshotView()); }
  /* 状态栏颜色跟随页面顶部（标题栏）的实际背景色。
     原生侧 NgaNative.setStatusBarColor 会同时决定图标深浅 —— 皮肤换色也不用重打包。
     v1.0.16 修：顶栏改成毛玻璃后背景是半透明的 rgba(255,255,255,.84)，
     旧逻辑 `a < 0.9` 直接退回硬编码 #F7F8FA（冷灰蓝），
     三套皮肤的状态栏全被刷成同一个灰，和标题栏永远差一块。
     现在改成把半透明色**叠在页底上合成**出不透明色 —— 也就是用户真正看到的那一层。 */
  var lastStatusBarColor = '';

  function parseCssColor(s) {
    var m = /rgba?\(([^)]+)\)/.exec(s || '');
    if (!m) return null;
    var p = m[1].split(',').map(function (x) { return parseFloat(x); });
    return { r: p[0] || 0, g: p[1] || 0, b: p[2] || 0, a: p.length > 3 ? p[3] : 1 };
  }
  /* 页底实际基色：body 的 --m-bg（皮肤底色）就是顶栏毛玻璃下面那一层 */
  function pageBaseColor() {
    var c = parseCssColor(getComputedStyle(document.body).backgroundColor);
    if (c && c.a >= 0.99) return c;
    var h = parseCssColor(getComputedStyle(document.documentElement).backgroundColor);
    if (h && h.a >= 0.99) return h;
    return { r: 255, g: 255, b: 255, a: 1 };
  }
  function visibleEl(sel) {
    var el = document.querySelector(sel);
    if (!el || el.classList.contains('hidden')) return null;
    /* 必须看真实盒子：祖先 display:none 时元素自身的 computed display 仍是 flex，
       光判 display 会把藏在 #mBoards 里的 .mb-search 当成可见，主页就会取错色。 */
    if (!el.getClientRects().length) return null;
    var r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return null;
    var st = getComputedStyle(el);
    if (st.visibility === 'hidden' || parseFloat(st.opacity) === 0) return null;
    return el;
  }
  function topBarEl() {
    /* 设置页是全屏弹窗，状态栏要跟它的背景色，而不是底下被盖住的标题栏 */
    var sm = document.getElementById('settingsModal');
    if (sm && !sm.classList.contains('hidden')) {
      /* 取标题栏（不是整块弹窗），这样状态栏和顶栏同色 */
      var mm = sm.querySelector('.modal-head') || sm.querySelector('.modal');
      if (mm) return mm;
    }
    return visibleEl('#mBar') || visibleEl('.mb-search') || visibleEl('.mh-head');
  }

  function syncStatusBar() {
    try {
      var el = topBarEl();
      if (!el) return;
      var c = parseCssColor(getComputedStyle(el).backgroundColor);
      if (!c) return;
      if (c.a < 0.999) {
        var base = pageBaseColor();
        var a = Math.max(0, Math.min(1, c.a));
        c = {
          r: c.r * a + base.r * (1 - a),
          g: c.g * a + base.g * (1 - a),
          b: c.b * a + base.b * (1 - a)
        };
      }
      var hex = '#' + [c.r, c.g, c.b].map(function (n) {
        return ('0' + Math.max(0, Math.min(255, Math.round(n))).toString(16)).slice(-2);
      }).join('');
      if (hex === lastStatusBarColor) return;
      lastStatusBarColor = hex;
      if (window.NgaNative && window.NgaNative.setStatusBarColor) {
        window.NgaNative.setStatusBarColor(hex);
      }
    } catch (e) {}
  }
  window.__ngaSyncStatusBar = syncStatusBar;

  var boardIconFid = null;
  function setView(name) {
    var prevView = viewName();
    /* 进帖子时记住来源：搜索/主页/版区（保留给旧逻辑兜底） */
    if (name === 'thread' && prevView !== 'thread') navFrom = prevView;
    /* 返回导航栈：向前导航时把当前视图压栈（返回时压栈动作被抑制） */
    var backNav = navGoingBack || Date.now() < navBackUntil;
    if (!backNav && name !== prevView) pushNavSnapshot();
    navGoingBack = false;
    /* m-boot：index.html 上带的冷启动遮罩（JS 接管前隐藏整页），
       第一条真正的视图类落上去的同一帧摘掉即可，中间不会渲染出空白帧 */
    document.body.classList.remove('m-boot', 'm-login', 'm-home', 'm-board', 'm-thread', 'm-search', 'm-boards', 'm-detail');
    document.body.classList.add('m-' + name);
    /* 切离搜索/板块搜索视图时，主动失焦输入框，避免返回后输入法被自动拉起 */
    if (name !== 'search') {
      try {
        var _si = document.getElementById('msInput');
        if (_si && document.activeElement === _si) _si.blur();
        var _bi = document.getElementById('mbInput');
        if (_bi && document.activeElement === _bi) _bi.blur();
      } catch (e) {}
    }
    /* 转场方向：进入更深一层 → 新页面从右滑入；返回 → 从左侧滑回 */
    try {
      var _ord = { home: 0, boards: 1, board: 1, search: 1, thread: 2, detail: 3, login: 0 };
      var _a = _ord[prevView], _b = _ord[name];
      var _fwd = (_a != null && _b != null && prevView !== name && _b > _a);
      var _back = (_a != null && _b != null && prevView !== name && _b < _a);
      document.body.classList.toggle('nav-fwd', _fwd);
      document.body.classList.toggle('nav-back', _back);
    } catch (e) {}
    document.body.classList.remove('head-slim');
    if (name !== 'thread') fabSetOpen(false);
    /* 帖子里「返回原楼层」的悬浮按钮不属于别的视图：一切走就收掉，
       否则回到板块/主页后它还漂在悬浮球旁边 */
    if (name !== 'thread' && window.__ngaClearRefBack) {
      try { window.__ngaClearRefBack(); } catch (e) {}
    }
    var barTitle = '', showBar = true, showBack = true;
    if (name === 'login') {
      showBar = false;
      $('#mLoginErr').textContent = '';
      var lb = $('#mSmsLoginBtn');
      if (lb) { lb.disabled = false; lb.textContent = '登录 NGA 账号'; }
      setTimeout(function () { refreshLoginDiag(); }, 0);
    } else if (name === 'home') {
      showBar = false;
      renderHomeGrid();
    } else if (name === 'search') {
      barTitle = '搜索';
    } else if (name === 'boards') {
      barTitle = '全部板块';
    } else if (name === 'board') {
      /* 「我的发言」不是板块：导航栏写「我的发言」，别再顶着上一个板块名 */
      if (typeof leftMode !== 'undefined' && leftMode === 'posts') {
        barTitle = postsBarTitle();
      } else {
        var fid = (typeof lastBoardFid === 'number' && lastBoardFid != null) ? lastBoardFid : null;
        var b = fid != null && typeof boards !== 'undefined' ? boards.find(function (x) { return x.fid === fid; }) : null;
        /* v1.0.4：没收藏的板块也能显示名字（全站目录兜底），不再退化成 fid 数字 */
        barTitle = b ? b.name : ((window.__ngaBoardName && window.__ngaBoardName(fid)) || '板区');
        /* 板块页顶栏显示该板块图标（高清化后设置），和官方 App 板块页一致 */
        boardIconFid = (fid != null ? fid : null);
      }
    } else if (name === 'thread') {
      /* 导航栏显示帖子标题（单行省略，方便滑动后仍知道在看哪帖）；
         正文顶部的 .th-title 会完整折行显示，长标题不会再被切掉。 */
      var tEl = document.querySelector('#contentPane .th-title, #contentPane .c-title');
      var tv = tEl ? (tEl.textContent || '').trim() : '';
      if (!tv) {
        var bfid = (typeof lastBoardFid === 'number' && lastBoardFid != null) ? lastBoardFid : null;
        var bb = bfid != null && typeof boards !== 'undefined' ? boards.find(function (x) { return x.fid === bfid; }) : null;
        tv = bb ? bb.name : '帖子';
      }
      barTitle = tv;
    }
    mBar.classList.toggle('hidden', !showBar);
    mBar.style.display = showBar ? 'flex' : 'none';
    $('#mBarTitle').textContent = barTitle;
    $('#mBarBack').style.visibility = showBack ? 'visible' : 'hidden';
    /* 版区顶部右侧的功能按钮（刷新/发帖/子板块）全部取消，
       功能搬进右下角悬浮球；导航栏只留「返回 + 板块名」。 */
    var postsMode = (typeof leftMode !== 'undefined' && leftMode !== 'board');
    document.body.classList.toggle('m-postsmode', name === 'board' && postsMode);
    var rb2 = $('#mBarRefresh');
    if (rb2) rb2.style.display = 'none';
    var mr = $('#mBarRight');
    if (mr) mr.style.display = 'none';
    window.scrollTo(0, 0);
    /* 标题栏：进帖/换版后先按「完整标题」排版，滑动时再收起（见 bindHeadCollapse） */
    document.body.classList.remove('head-slim');
    syncBarTitleMode(name);
    syncStatusBar();
    setTimeout(syncStatusBar, 60);
    /* 切换视图时给当前页一个很轻的淡入+上移，避免硬切 */
    var vc = name === 'home' ? $('#mHome')
      : name === 'board' ? document.querySelector('.col-threads')
      : name === 'thread' ? document.querySelector('.col-content')
      : name === 'search' ? $('#mSearch')
      : name === 'boards' ? $('#mBoards') : null;
    /* m-view-in 兜底淡入只在「View Transition 没生效」时才加：
       VT 生效期间它被 html[data-nav] 禁用，而 class 要 320ms 后才摘 ——
       转场 280ms 放完、data-nav 一摘，被禁的动画（opacity 从 0 起）会从头
       重播一遍，用户看到的就是「转场放完页面又闪一下空白再淡入」。
       data-nav 在包装层 vt() 之前就已挂上，core 里查它即可区分两种路径。 */
    if (vc && !document.documentElement.hasAttribute('data-nav')) {
      vc.classList.remove('m-view-in');
      void vc.offsetWidth;
      vc.classList.add('m-view-in');
      setTimeout(function () { vc.classList.remove('m-view-in'); }, 320);
    }
  }

  /* ---------- 标题栏：顶部完整多行 ⇄ 下滑后单行省略（带动画） ---------- */
  function headExpandHeight(bar) {
    var oldH = bar.style.height;
    var oldT = bar.style.transition;
    bar.style.transition = 'none';
    bar.style.height = 'auto';
    var h = bar.offsetHeight;
    bar.style.height = oldH;
    bar.style.transition = oldT;
    void bar.offsetHeight;
    return h;
  }
  function applyHeadMode(slim) {
    var bar = $('#mBar');
    if (!bar) return;
    if (!document.body.classList.contains('m-thread')) {
      document.body.classList.remove('head-expanded', 'head-slim');
      document.body.style.removeProperty('--m-bar-actual');
      return;
    }
    var isExpanded = document.body.classList.contains('head-expanded');
    if (slim) {
      if (!isExpanded) return;
      document.body.classList.remove('head-expanded');
      document.body.classList.add('head-slim');
      /* v1.0.4：收起后高度保持展开时的值（标题高度全程不变），只把文字压成 2 行 */
      return;
    }
    if (isExpanded) return;
    document.body.classList.add('head-expanded');
    document.body.classList.remove('head-slim');
    var h = headExpandHeight(bar);
    /* 标题还没填进来时量出来会比正常导航栏矮：至少保持基础高度，避免正文先上移再弹回去 */
    var baseH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--m-bar-h')) || 56;
    if (h < baseH) h = baseH;
    /* v1.0.7：不再减 5px——减了会让 overflow:hidden 的导航栏把标题最后一行底部切掉
       （用户说的「剃头/剃身」）。实测多少就给多少，行高用整数，标题完整显示。 */
    h = Math.max(40, h);
    document.body.style.setProperty('--m-bar-actual', h + 'px');
  }
  /* 量当前标题实际折了几行（去掉上下 padding，按行高取整） */
  function titleLineCount() {
    var t = $('#mBarTitle');
    if (!t) return 1;
    var cs = getComputedStyle(t);
    var lh = parseFloat(cs.lineHeight) || 24;
    var pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    var h = t.getBoundingClientRect().height - pad;
    return Math.max(1, Math.round(h / lh));
  }
  function onThreadScroll(el) {
    if (!document.body.classList.contains('m-thread')) return;
    var y = el ? el.scrollTop : 0;
    if (y <= 10) applyHeadMode(false);
    else if (y > 44) {
      /* 标题只有 1~2 行：滚动时保持原样不折叠；3 行及以上才收成 2 行+省略号 */
      if (titleLineCount() >= 3) applyHeadMode(true);
    }
  }
  document.addEventListener('scroll', function (e) {
    var t = e.target;
    if (t && t.classList && t.classList.contains('content-scroll')) onThreadScroll(t);
  }, true);
  /* 帖子标题是异步填进导航栏的：填完重新量一次多行高度 */
  (function () {
    var bar = $('#mBar');
    var title = $('#mBarTitle');
    if (!bar || !title || !window.MutationObserver) return;
    new MutationObserver(function () {
      if (!document.body.classList.contains('m-thread')) return;
      if (document.body.classList.contains('head-slim')) return;
      var sc = document.querySelector('.content-scroll');
      if (sc && sc.scrollTop > 10) return;
      document.body.classList.remove('head-expanded');
      document.body.style.removeProperty('--m-bar-actual');
      requestAnimationFrame(function () { applyHeadMode(false); });
    }).observe(title, { childList: true, characterData: true, subtree: true });
  })();
  window.__ngaHeadRefresh = function () {
    if (document.body.classList.contains('m-thread')) applyHeadMode(false);
  };

  function syncBarTitleMode(name) {
    if (name === 'thread') {
      /* 刚进帖子还没标题：先按完整模式排，标题到了 MutationObserver 会补量 */
      requestAnimationFrame(function () { applyHeadMode(false); });
      setTimeout(function () { applyHeadMode(false); syncStatusBar(); }, 120);
    } else {
      /* 离开帖子：清掉多行标题留下的高度，版区/主页的导航栏回到正常高度 */
      document.body.classList.remove('head-expanded', 'head-slim');
      document.body.style.removeProperty('--m-bar-actual');
    }
  }

  /* 供 renderer 调用：通知直达、外部深链等入口需要先把视图切到帖子页，
     否则帖子头会按 PC 布局渲染（标题/工具条全出来，手机上很难看）。 */
  window.__ngaSetView = setView;
  window.__ngaGoBack = goBack;
  /* v1.0.5：回复数以文字方式追加到顶栏标题末尾（renderer 渲染帖子头时回调）。
     文字节点直接跟在标题最后，不再是单独的胶囊；重复调用会先把旧的尾巴去掉。 */
  window.__ngaApplyRep = function () {
    var t = document.getElementById('mBarTitle');
    if (!t || !document.body.classList.contains('m-thread')) return;
    var rep = Number(window.__ngaReplies || 0);
    if (!rep) return;
    t.textContent = String(t.textContent || '').replace(/\s*回复\s*\d+\s*$/, '');
    t.appendChild(document.createTextNode(' 回复 ' + rep));
  };
  /* 原生通知点开后回传 tid/pid/page → 直接落到那一楼 */
  window.__ngaOpenNoti = function (json) {
    var o = null;
    try { o = typeof json === 'string' ? JSON.parse(json) : json; } catch (e) { o = null; }
    if (!o || !o.tid) return;
    if (typeof openNotiTarget === 'function') {
      openNotiTarget({
        tid: Number(o.tid) || 0,
        pid: Number(o.pid) || 0,
        page: Number(o.page) || 1,
        key: 'native:' + o.tid + ':' + (o.pid || 0)
      });
    }
  };

  /* 把板区的「共 N 主题」同步到导航栏 */
  function syncBarCount() {
    var el = $('#mBarCount');
    if (!el) return;
    var src = document.getElementById('threadCount');
    var t = src ? (src.textContent || '').trim() : '';
    el.textContent = t;
  }

  /* 弹窗打开顺序。mobile.css 把所有 .modal-mask 的 z-index 都钉成 1000 !important，
     只按 z-index 排会退化成 DOM 顺序 —— 结果「设置 → 关于软件」时先收掉的是被压在
     下面的设置页，关于页还挂在屏幕上，看起来就是「按一次返回没反应」，再按一次
     设置页和关于页都没了、直接掉回主页。这里按打开先后记一层序号，后开的优先收。 */
  var maskSeq = 0;
  var maskOrder = new WeakMap();
  /* v1.0.97：打开序不再只记 .modal-mask——统一注册表里的散装浮层
     （底部 Sheet / 更多菜单 / 私信会话 / 大图 / 资料页）同 z 时也要
     按「后开的先收」排序，所以一并纳入追踪。 */
  var ORD_TRACK_IDS = ['mFabPosSheet', 'mBoardPageSheet', 'mhSortSheet', 'mAccountSheet',
    'mSubSheet', 'mhMenu', 'msgConv', 'lightbox', 'profileMask'];
  new MutationObserver(function (list) {
    for (var i = 0; i < list.length; i++) {
      var el = list[i].target;
      if (!el.classList) continue;
      var tracked = el.classList.contains('modal-mask') ||
        (el.id && ORD_TRACK_IDS.indexOf(el.id) >= 0);
      if (!tracked) continue;
      if (el.classList.contains('hidden')) maskOrder.delete(el);
      else if (!maskOrder.has(el)) maskOrder.set(el, ++maskSeq);
    }
  }).observe(document.body, { attributes: true, attributeFilter: ['class'], subtree: true });

  /* 打开中的 .modal-mask 按「顶层优先」排序：z-index 高的在前，
     同 z 的按打开顺序后开的在前，再同的按 DOM 序靠后的在前。
     closeTopLayer 收层与 __ngaSettingsBack 顶层判定共用这一套口径。 */
  function sortedOpenMasks() {
    var masks = Array.prototype.slice.call(document.querySelectorAll('.modal-mask:not(.hidden)'));
    var domIdx = new Map();
    masks.forEach(function (el, i) { domIdx.set(el, i); });
    masks.sort(function (a, b) {
      var dz = (parseInt(getComputedStyle(b).zIndex, 10) || 0) - (parseInt(getComputedStyle(a).zIndex, 10) || 0);
      if (dz) return dz;
      var oa = maskOrder.get(a), ob = maskOrder.get(b);
      if (oa != null && ob != null && oa !== ob) return ob - oa;
      return domIdx.get(b) - domIdx.get(a);
    });
    return masks;
  }
  window.__ngaTopModalMask = function () {
    var m = sortedOpenMasks();
    return m.length ? m[0] : null;
  };

  /* 手机的主交互是「返回」：任何浮层（弹窗/大图/菜单）都优先被返回键收掉 */
  /* 收浮层统一入口：任何一层被收掉都可能改变顶层背景（尤其设置页是
     全屏弹窗、状态栏跟着它的底色），收完必须重新同步一次状态栏颜色，
     否则「进设置→系统返回键退出」后状态栏停在设置页的底色上不跟随。 */
  function closeTopLayer() {
    var r = _closeTopLayer();
    if (r) setTimeout(function () { syncStatusBar(); }, 80);
    return r;
  }
  /* v1.0.97 统一浮层注册表：返回键收层（_closeTopLayer）与手势避让
     （anyLayerOpen）共用同一份清单——以前是两份手写清单，加新浮层要同步
     改多处，漏一处就会出现「返回不关层 / 浮层开着还能下拉刷新底下列表」。
     排序口径与 sortedOpenMasks 一致：z-index 高的先收；同 z 按打开序、
     后开的先收；再同按 DOM 序靠后的先收（DOM 靠后的视觉在上）。
     修的隐患：①Sheet(z1250) 与确认框(z1400) 叠开时旧固定顺序会先收底下
     的 Sheet（第一次返回没反应）；②大图与转发预览同为 z1200，固定顺序
     不看谁后开。 */
  function collectLayers() {
    var cands = [];
    function zOf(el) { try { return parseInt(getComputedStyle(el).zIndex, 10) || 0; } catch (e) { return 0; } }
    function ordOf(el) { var o = maskOrder.get(el); return o != null ? o : -1; }
    function addEl(el, close, zOverride) {
      if (!el || el.classList.contains('hidden')) return;
      cands.push({ el: el, z: zOverride != null ? zOverride : zOf(el), ord: ordOf(el), close: close });
    }
    if (fabIsOpen()) { var f = document.getElementById('mFab'); if (f) addEl(f, function () { fabSetOpen(false); }, zOf(f)); }
    if (bFabIsOpen()) { var bf = document.getElementById('mBoardFab'); if (bf) addEl(bf, function () { bFabSetOpen(false); }, zOf(bf)); }
    addEl(document.getElementById('mFabPosSheet'), function () { closeFabPosSheet(); });
    addEl(document.getElementById('mBoardPageSheet'), function () { closeBoardPageSheet(); });
    addEl(document.getElementById('mhSortSheet'), function () { closeSortSheet(); });
    addEl(document.getElementById('mAccountSheet'), function () { closeAccountSheet(); });
    addEl(document.getElementById('mSubSheet'), function () { closeSubSheet(); });
    addEl(document.getElementById('mhMenu'), function () { document.getElementById('mhMenu').classList.add('hidden'); });
    var jp = document.getElementById('jumpPanel');
    if (jp) cands.push({
      el: jp, z: zOf(jp) || 470, ord: -1,
      close: function () {
        if (typeof closeJumpPanel === 'function') closeJumpPanel();
        else { jp.remove(); var jm = document.getElementById('jumpMask'); if (jm) jm.remove(); }
      }
    });
    addEl(document.getElementById('msgConv'), function () {
      if (typeof closeConv === 'function') closeConv();
      else document.getElementById('msgConv').classList.add('hidden');
    });
    var fwd = document.getElementById('fwdPreviewModal');
    if (fwd && !fwd.classList.contains('hidden')) cands.push({
      el: fwd, z: zOf(fwd), ord: ordOf(fwd),
      close: function () {
        if (typeof window.closeFwdPreview === 'function') window.closeFwdPreview();
        else fwd.classList.add('hidden');
      }
    });
    addEl(document.getElementById('lightbox'), function () {
      if (typeof closeLightbox === 'function') closeLightbox();
      else document.getElementById('lightbox').classList.add('hidden');
    });
    var masks = sortedOpenMasks();
    for (var i = 0; i < masks.length; i++) (function (m) {
      cands.push({ el: m, z: zOf(m), ord: ordOf(m), close: function () { m.classList.add('hidden'); } });
    })(masks[i]);
    var ctx = document.querySelector('.ctx-menu:not(.hidden)');
    if (ctx) cands.push({ el: ctx, z: zOf(ctx), ord: -1, close: function () { ctx.classList.add('hidden'); } });
    addEl(document.getElementById('profileMask'), function () {
      /* 走 closeProfile() 而不是裸 add('hidden')：它会清掉 leftBackOnProfileClose
         并在确实处于 posts 模式时退回来源板块，避免返回后卡在「xxx 的发言」页。 */
      if (typeof closeProfile === 'function') closeProfile();
      else document.getElementById('profileMask').classList.add('hidden');
    });
    cands.sort(function (a, b) {
      if (a.z !== b.z) return b.z - a.z;
      if (a.ord !== b.ord) return b.ord - a.ord;
      /* 同 z 且都无打开序：DOM 靠后的视觉在上，先收 */
      return (a.el.compareDocumentPosition(b.el) & 4) ? 1 : -1;
    });
    return cands;
  }
  function _closeTopLayer() {
    var cands = collectLayers();
    if (!cands.length) return false;
    cands[0].close();
    return true;
  }

  /* 浮层是否打开（只读，不关闭）。document 级手势监听（下拉刷新 / 上拉加载上一页）
     统一靠它避让：浮层里的下拉会冒泡到 document，否则会把底下的板块列表刷新/翻页。
     v1.0.97：不再维护第二份手写清单，直接复用统一注册表——和返回键收层永远同源。 */
  function anyLayerOpen() {
    return collectLayers().length > 0;
  }
  window.__ngaAnyLayerOpen = anyLayerOpen;

  /* 返回按钮：先收浮层，再按导航栈逐层返回；栈空时走兜底（帖子→来源→主页） */
  function goBack() {
    if (closeTopLayer()) return true;
    /* 把与当前视图相同的栈顶弹掉（同一视图重复压栈的防御） */
    while (navStack.length && navSnapEqualCur(navStack[navStack.length - 1])) navStack.pop();
    var snap = navStack.pop();
    if (snap) {
      navGoingBack = true;
      navBackUntil = Date.now() + 900;
      /* v1.0.7：从消息直达的帖子返回时，同步重开消息面板。
         原来用 setTimeout(90)：先 setView('home') 把主页渲染出来、90ms 后才弹面板，
         中间那一帧就是用户看到的「闪一下主页」。消息面板是全屏遮罩（z-index 1200），
         在同一个同步执行块里先打开它再切底层视图，浏览器只会绘制最后一帧，不再露主页。 */
      var restoreMsgTab = snap.msgTab || null;
      if (restoreMsgTab) {
        try { if (typeof openMsgModal === 'function') openMsgModal(restoreMsgTab); } catch (e) {}
      }
      try {
        if (snap.view === 'home') {
          setView('home');
          return true;
        }
        if (snap.view === 'search') { setView('search'); return true; }
        if (snap.view === 'boards') { setView('boards'); return true; }
        if (snap.view === 'thread' && snap.tid) {
          /* v1.1.23：返回恢复属「会话内复用」（LumaGA 同语义：返回不重拉），显式走缓存 */
          if (typeof openThreadPage === 'function') { openThreadPage(snap.tid, snap.page || 1, null, { noCache: false }); return true; }
        }
        if (snap.view === 'board') {
          if ((snap.leftMode || 'board') !== 'board') {
            /* 「我的发言 / 搜索结果」这类列表：重新拉一遍（内容在 #threadList 里重建） */
            if (snap.leftMode === 'posts' && typeof openMyPosts === 'function') {
              setView('board');
              try { postsEntry = null; openMyPosts(); } catch (e) {}
              return true;
            }
            setView('home');
            return true;
          }
          /* 列表还在内存里就不要重新请求：selectBoard 会先把 #threadList 清成
             「正在加载帖子列表…」再拉一遍，返回瞬间那一下空白就是闪屏，
             滚动位置也会被重置。iOS 的返回是「回到原样」，不该重载。 */
          var listAlive = false;
          try {
            listAlive = !!(typeof listState !== 'undefined' && listState &&
              listState.fid === snap.fid &&
              document.querySelector('#threadList .thread-item'));
          } catch (e) {}
          if (snap.fid != null && !listAlive &&
              (viewName() !== 'board' || lastBoardFid !== snap.fid)) {
            selectBoard(snap.fid, snap.page || 1, snap.stid ? { stid: snap.stid } : undefined);
            return true;
          }
          setView('board');
          return true;
        }
      } finally {
        /* 这里绝不能写 setTimeout(..., 0)：转场回调下一帧才执行，0ms 超时会抢在它
           前面把标记清掉，退回同步 fallback（catch 分支）时就会误压栈。
           延后到 1200ms 只是防止标记永久卡在 true（否则之后再也不压栈）。 */
        setTimeout(function () { navGoingBack = false; }, 1200);
      }
    }
    /* 兜底：栈为空或还原失败时按老逻辑走 */
    if (document.body.classList.contains('m-thread')) {
      if (navFrom === 'search') { setView('search'); return true; }
      if (navFrom === 'home') { setView('home'); return true; }
      if (navFrom === 'boards') { setView('boards'); return true; }
      return setView('board');
    }
    if (document.body.classList.contains('m-board')) {
      if (typeof leftMode !== 'undefined' && leftMode !== 'board') {
        setLeftMode('board');
        if (postsEntry === 'home') return setView('home');
        if (typeof lastBoardFid === 'number' && lastBoardFid != null) return setView('board');
        return setView('home');
      }
      return setView('home');
    }
    if (document.body.classList.contains('m-search')) return setView('home');
    if (document.body.classList.contains('m-boards')) return setView('home');
    return false;
  }
  $('#mBarBack').addEventListener('click', function () { goBack(); });
  /* 用户一碰屏幕就作废返回窗口，避免手快连点时把真正的前进导航误判成返回而不压栈。
     注意顺序：点返回键时 pointerdown 先发生（清窗口），随后 click 里的 goBack 再置窗口。 */
  document.addEventListener('pointerdown', function () { navBackUntil = 0; }, true);

  /* ============================================================
   * iOS 页面转场：给 setView 套一层 View Transitions
   * 不动任何调用点 —— 向前导航（点进帖子/板块）走 push，
   * 返回（goBack 里 navGoingBack=true）走 pop，进出方向自动对上。
   * 浏览器不支持 startViewTransition 时直接瞬切，行为与旧版一致。
   * ============================================================ */
  (function () {
    var core = setView;
    var busy = false;
    /* 启动的第一帧不走转场：此时页面上还盖着 m-boot 白屏，
       做 push 动画等于让白屏滑走，反而是额外的一次闪。 */
    var booted = false;
    /* 待加载启动器：selectBoard/openThread 切换视图时，把「真正的数据加载」
       交给这个钩子。VT 回调里先同步跑 core(name) 切好视图 class 并拍旧快照，
       再调用 startLoad() 拿加载 promise 返回；浏览器等它 resolve 才拍新快照，
       于是新快照里已是渲染好的真实内容，而不是「正在加载…」空壳。
       这样转场放完就是完整内容，不会突然蹦出来闪一下。
       注意：加载必须在 core 之后启动 —— 否则 openThreadPage 会提前把 body
       切成 m-thread，VT 拍到的旧快照就成了空壳的新页。 */
    var loadStarter = null;
    window.__ngaSetLoadStarter = function (fn) { loadStarter = fn; };
    setView = function (name) {
      var vt = document.startViewTransition;
      /* 早退没走 VT 时清掉可能挂着的加载启动器，避免污染下一次转场 */
      if (!booted || typeof vt !== 'function' || busy) { loadStarter = null; }
      if (!booted) { booted = true; return core(name); }
      if (typeof vt !== 'function' || busy) return core(name);
      var root = document.documentElement;
      var dir = navGoingBack ? 'back' : 'forward';
      busy = true;
      root.setAttribute('data-nav', dir);
      /* 目标页没有 #mBar（主页/登录）时把它摘出 dsbar 独立快照组：
         否则旧顶栏快照被 ::view-transition-old(dsbar){display:none} 隐藏、
         新顶栏又因 display:none 拍不到快照，转场全程顶栏区域一片空白。
         摘出后顶栏作为整页快照的一部分一起滑出，和 iOS 返回观感一致。 */
      var bar = document.getElementById('mBar');
      var barDetached = false;
      if (bar && (name === 'home' || name === 'login')) {
        barDetached = true;
        bar.classList.add('vt-bar-follow');
      }
      var start = loadStarter;
      loadStarter = null;
      var t;
      try {
        t = vt.call(document, function () {
          core(name);
          return start ? start() : undefined;
        });
      } catch (e) {
        busy = false;
        root.removeAttribute('data-nav');
        if (barDetached && bar) bar.classList.remove('vt-bar-follow');
        return core(name);
      }
      /* finished 会 reject（比如被下一次转场打断），必须接住，
         否则 data-nav 属性留在 html 上、所有转场规则失效 */
      t.finished.catch(function () {}).then(function () {
        busy = false;
        root.removeAttribute('data-nav');
        if (barDetached && bar) bar.classList.remove('vt-bar-follow');
      });
      return true;
    };
  })();

  /* ============================================================
   * 下拉刷新
   * 挂到真正在滚的那个容器上：
   *   板块视图 → #threadList（.m-page 是 fixed 壳，不是滚动体）
   *   其它视图 → 当前可见且有溢出的 .m-page
   * 帖子详情页不接管 —— 那里顶部下拉是「加载上一页」，不能抢。
   * ============================================================ */
  (function pullRefresh() {
    var TH = 64, DAMP = .5;
    var ind = document.createElement('div');
    ind.className = 'ds-ptr';
    document.body.appendChild(ind);

    var sy = 0, dist = 0, on = false, busy = false;

    function scroller() {
      if (document.body.classList.contains('m-thread')) return null;
      if (document.body.classList.contains('m-board')) {
        return document.getElementById('threadList');
      }
      var ps = document.querySelectorAll('.m-page');
      for (var i = 0; i < ps.length; i++) {
        var e = ps[i];
        if (e.getClientRects().length && e.scrollHeight > e.clientHeight + 8) return e;
      }
      return null;
    }

    function start(e) {
      if (busy || e.touches.length !== 1) return;
      /* 浮层（子板块抽屉/弹窗/菜单等）里下拉会冒泡到 document：
         这里直接不接管，交给浮层自己的滚动，避免把底下板块列表刷新掉。 */
      if (anyLayerOpen()) return;
      var el = scroller();
      if (!el || el.scrollTop > 0) return;
      sy = e.touches[0].clientY;
      dist = 0;
      on = true;
    }
    function move(e) {
      if (!on) return;
      /* 手势途中浮层才打开也要让位 */
      if (anyLayerOpen()) {
        on = false;
        var le = scroller();
        if (le) { le.style.transition = ''; le.style.transform = ''; }
        ind.style.opacity = ''; ind.style.marginTop = ''; ind.style.borderTopColor = '';
        return;
      }
      var el = scroller();
      if (!el) { on = false; return; }
      if (el.scrollTop > 0) {
        on = false;
        el.style.transition = '';
        el.style.transform = '';
        ind.style.opacity = '';
        return;
      }
      var dy = e.touches[0].clientY - sy;
      if (dy <= 0) {
        el.style.transition = '';
        el.style.transform = '';
        ind.style.opacity = '';
        return;
      }
      dist = Math.min(dy * DAMP, 110);
      el.style.transition = 'none';
      el.style.transform = 'translateY(' + dist + 'px)';
      ind.style.opacity = dist > 10 ? '1' : '';
      /* 指示器跟着一起往下走，别钉死在顶栏下沿 */
      ind.style.marginTop = (dist * 0.5) + 'px';
      /* 超过阈值给个「能松手了」的视觉提示 */
      ind.style.borderTopColor = dist >= TH ? 'var(--ds-btn-tint, #2e6da4)' : 'rgba(120,120,128,.45)';
      if (dy > 8) e.preventDefault();
    }
    function end() {
      if (!on) return;
      on = false;
      var el = scroller();
      if (!el) { ind.style.opacity = ''; return; }
      el.style.transition = 'transform .32s cubic-bezier(.32,.72,0,1)';
      var hit = dist >= TH;
      dist = 0;
      ind.style.opacity = '';
      ind.style.borderTopColor = '';
      ind.style.marginTop = '';
      if (hit) {
        busy = true;
        ind.classList.add('on');
        el.style.transform = 'translateY(' + TH + 'px)';
        var btn = document.getElementById('refreshBtn');
        if (btn) {
          btn.click();
        } else if (window.__ngaRefresh) {
          try { window.__ngaRefresh(); } catch (e) {}
        }
        setTimeout(function () {
          el.style.transform = '';
          ind.classList.remove('on');
          busy = false;
        }, 900);
      } else {
        el.style.transform = '';
      }
    }

    document.addEventListener('touchstart', start, { passive: true });
    document.addEventListener('touchmove', move, { passive: false });
    document.addEventListener('touchend', end);
    document.addEventListener('touchcancel', end);
  })();


  /* 导航栏刷新：直接触发板区原有的刷新逻辑（那个按钮只是被隐藏，事件还在） */
  (function () {
    var rb = $('#mBarRefresh');
    if (rb) rb.addEventListener('click', function () {
      rb.classList.remove('spin');
      void rb.offsetWidth;
      rb.classList.add('spin');
      var src = document.getElementById('refreshBtn');
      if (src) src.click();
    });
    /* 主题数变化时同步到导航栏 */
    var cnt = document.getElementById('threadCount');
    if (cnt && window.MutationObserver) {
      new MutationObserver(syncBarCount).observe(cnt, { childList: true, characterData: true, subtree: true });
    }
  })();

  /* ---------- 板区：发帖 / 子板块 ---------- */
  /* 有些板块（影音讨论区等）的子版块不在列表 JSON 的「入口主题」里，
     只出现在板块网页顶部的 sub_forums_c 里 —— 列表里没抓到时补一次网页版解析。
     原生 HTTP 按 content-type 解码，GBK 名称不会乱码。 */
  function fetchSubForumsFromPage(fid, cb) {
    var url = 'https://bbs.nga.cn/thread.php?fid=' + fid;
    try {
      window.nga.fetch(url).then(function (r) {
        var body = String((r && r.body) || '');
        var out = [], seen = {};
        var i = body.indexOf('sub_forums_c');
        if (i >= 0) {
          var seg = body.slice(i, i + 6000);
          var re = /href=['"]\/thread\.php\?fid=(-?\d+)['"][^>]*>([^<]{1,40})</g, m;
          while ((m = re.exec(seg))) {
            var sf = Number(m[1]);
            if (!sf || seen[sf]) continue;
            var nm = m[2].replace(/\s+/g, ' ').trim();
            /* 网页里的条目形如「手机研究所 (手机讨论)」：括号里是副标题，去掉更接近官方 app 的写法 */
            nm = nm.replace(/\s*[（(][^（()）]*[)）]\s*$/, '').trim();
            /* 「[版面镜像]」这类是 meta 链接，不是子版块 */
            if (!nm || nm.charAt(0) === '[') continue;
            seen[sf] = 1;
            out.push({ sf: sf, name: nm });
          }
        }
        cb(out);
      }).catch(function () { cb([]); });
    } catch (e) { cb([]); }
  }

  function renderSubRows(fid, list, rows) {
    if (!rows.length) {
      list.innerHTML = '<div class="mSheet-empty">本板块没有子版块<br><span style="font-size:12.5px">（部分板块需要登录后才显示）</span></div>';
      return;
    }
    list.innerHTML = rows.map(function (r) {
      var sid = r.id;
      var isStid = !!r.stid;
      var on = (!isStid && typeof subSelHas === 'function') ? subSelHas(fid, sid) : false;
      var meta = isStid
        ? ('合集 · 轻触进入' + (r.info ? ' · ' + r.info : ''))
        : (on ? '已订阅 · 帖子已并入本板块' + (r.info ? ' · ' + r.info : '')
              : '未订阅 · 轻触进入' + (r.info ? ' · ' + r.info : ''));
      var ico = isStid
        ? '<span class="m-sub-ico m-sub-ico-t">集</span>'
        : '<img class="m-sub-ico" src="' + iconUrl(sid) + '" referrerpolicy="no-referrer" loading="lazy" onerror="this.style.visibility=\'hidden\'">';
      var sw = isStid ? '' :
        '<label class="m-switch"><input type="checkbox" data-sf="' + sid + '"' + (on ? ' checked' : '') + '><span></span></label>';
      return '<div class="m-sub-row" data-fid="' + sid + '"' + (isStid ? ' data-stid="' + r.stid + '"' : '') + '>' +
        ico +
        '<div class="m-sub-main">' +
        '  <div class="m-sub-name">' + esc(r.name || ('fid ' + sid)) + '</div>' +
        '  <div class="m-sub-meta">' + esc(meta) + '</div>' +
        '</div>' + sw +
        '</div>';
    }).join('');
    Array.prototype.forEach.call(list.querySelectorAll('.m-switch input'), function (cb) {
      cb.addEventListener('click', function (e) { e.stopPropagation(); });
      cb.addEventListener('change', function () {
        var sf = Number(cb.dataset.sf);
        var on = cb.checked;
        try { if (typeof setSubSel === 'function') setSubSel(fid, sf, on); } catch (err) {}
        try { window.__ngaSubToggle && window.__ngaSubToggle(fid, sf, on); } catch (err) {}
        var meta = cb.closest('.m-sub-row').querySelector('.m-sub-meta');
        if (meta) meta.textContent = on ? '已订阅 · 帖子已并入本板块' : '未订阅 · 轻触进入';
        if (window.toast) toast(on ? '已订阅，子版块帖子已并入列表' : '已取消订阅');
      });
    });
    Array.prototype.forEach.call(list.querySelectorAll('.m-sub-row'), function (row) {
      row.addEventListener('click', function (e) {
        if (e.target.closest && e.target.closest('.m-switch')) return;
        var sf = Number(row.dataset.fid);
        var stid = row.dataset.stid ? Number(row.dataset.stid) : null;
        var nm = (row.querySelector('.m-sub-name') || {}).textContent || '';
        closeSubSheet();
        if (stid) selectBoard(null, 1, { stid: stid, name: nm });
        else selectBoard(sf);
      });
    });
  }

  function openSubSheet() {
    var list = $('#mSubList'), title = $('#mSubTitle');
    if (!list) return;
    var st = (typeof listState !== 'undefined') ? listState : null;
    var fid = st && st.fid != null ? st.fid : ((typeof activeFid !== 'undefined') ? activeFid : null);
    var b = (fid != null && typeof boards !== 'undefined') ? boards.find(function (x) { return x.fid === fid; }) : null;
    if (title) title.textContent = '「' + (b ? b.name : '本板块') + '」的子版块';
    /* 主通道：thread.php 的 __F.sub_forums（官方 app 同源，影视区这类板块也有）
       兜底：列表里的入口主题 */
    var rows = (st && st._subs && st._subs.length) ? st._subs.slice() : [];
    if (!rows.length) {
      var subf = (st && st._subf) || [];
      rows = subf.filter(function (t) { return t._entryKind === 32 && t._entryId; })
                 .map(function (t) { return { id: t._entryId, fid: t._entryId, name: t.subject }; });
    }
    mSubSheet.classList.remove('hidden');
    requestAnimationFrame(function () { mSubSheet.classList.add('on'); });
    if (rows.length || fid == null) { renderSubRows(fid, list, rows); return; }
    /* 两处都没拿到 → 最后再试一次板块网页（老接口兜底） */
    list.innerHTML = '<div class="mSheet-empty">正在读取子版块…</div>';
    fetchSubForumsFromPage(fid, function (got) {
      renderSubRows(fid, list, got.map(function (x) { return { id: x.sf, fid: x.sf, name: x.name }; }));
    });
  }
  function closeSubSheet() {
    mSubSheet.classList.remove('on');
    setTimeout(function () { mSubSheet.classList.add('hidden'); }, 220);
  }
  window.__ngaSubSheet = openSubSheet;
  mSubSheet.addEventListener('click', function (e) {
    if (e.target.dataset.close || e.target.id === 'mSubDone') closeSubSheet();
  });
  var mBarPost = $('#mBarPost');
  if (mBarPost) mBarPost.addEventListener('click', function () {
    var nb = document.getElementById('newTopicBtn');
    if (nb) nb.click();
  });
  var mBarSub = $('#mBarSub');
  if (mBarSub) mBarSub.addEventListener('click', openSubSheet);

  /* 手机习惯：从屏幕左缘向右滑返回 */
  (function () {
    var sx = 0, sy = 0, st = 0;
    document.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) { sx = 0; return; }
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      st = Date.now();
    }, { passive: true });
    document.addEventListener('touchend', function (e) {
      if (!sx) return;
      var t = e.changedTouches[0];
      var dx = t.clientX - sx, dy = Math.abs(t.clientY - sy);
      var fromEdge = sx < 40;
      var quick = Date.now() - st < 700;
      sx = 0;
      /* 先关掉最上层（弹窗/抽屉/面板），没有可关的才真正返回上一页。
         之前这里直接 goBack()，所以在设置等弹窗里侧滑会直接退回主页。 */
      if (fromEdge && quick && dx > 90 && dy < 70) {
        if (window.__ngaSettingsBack && window.__ngaSettingsBack()) return;
        if (typeof closeTopLayer === 'function' && closeTopLayer()) return;
        goBack();
      }
    }, { passive: true });
  })();

  /* Android 物理返回键：与左上角返回按钮完全同一条逻辑（导航栈逐层还原）。
     v1.0.5 修复：以前这里是一套「帖子→版区→主页」的直切老逻辑，还会在返回时
     把刚离开的帖子反向压回栈里，造成「连按返回，一下进帖一下出帖」；
     而且通知直达楼层后按系统返回会落到对应版区。现在统一走 goBack()。 */
  window.__ngaBack = function () {
    if (window.__ngaSettingsBack && window.__ngaSettingsBack()) return 'handled';
    if (closeTopLayer()) return 'handled';
    var r = goBack();
    return r === false ? 'exit' : 'handled';
  };

  /* Android 物理返回键（Capacitor App 插件）：同样统一走 goBack */
  try {
    var App = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
    if (App && App.addListener) {
      App.addListener('backButton', function () {
        /* 与左上角返回、__ngaBack 完全一致：先回设置目录 → 再关最上层 → 再导航 */
        if (window.__ngaSettingsBack && window.__ngaSettingsBack()) return;
        if (typeof closeTopLayer === 'function' && closeTopLayer()) return;
        var r = goBack();
        if (r === false && App.exitApp) App.exitApp();
      });
    }
  } catch (e) {}

  /* ============================================================
   * 主页：收藏板块宫格（boards 来自 renderer.js）
   * ============================================================ */
  function homeCard(b) {
    var card = document.createElement('div');
    card.className = 'mh-card';
    card.dataset.fid = b.fid;   /* 便于调试/自动化定位（不影响布局） */
    var nm = b.name || ('fid ' + b.fid);
    /* v1.0.16：官方 ficon 对大量小板块是 404。旧做法是 onerror 后留一个 22% 透明的
       空圆（.noicon），在主页看着像个坏掉的占位。改成退回「板块名首字」彩色圆，
       色相由 fid 稳定散列，与「全部板块」页用的是同一套视觉语言。 */
    var initial = String(nm).replace(/\s+/g, '').slice(0, 1) || '·';
    var hue = (Math.abs(Number(b.fid) || 0) * 47) % 360;
    card.innerHTML =
      '<div class="mh-ico" style="--tile-h:' + hue + '" data-l="' + esc(initial) + '">' +
      '<img src="' + iconUrl(b.fid) + '" referrerpolicy="no-referrer" loading="lazy">' +
      '</div>' +
      '<span>' + esc(nm) + '</span>';
    var im = card.querySelector('.mh-ico img');
    if (im) {
      im.addEventListener('error', function () {
        if (im.parentNode) im.parentNode.classList.add('fail');
      }, { once: true });
    }
    card.addEventListener('click', function () { selectBoard(b.fid); });
    return card;
  }

  /* v1.0.8：「全部板块」磁贴位置（可排序、不可删除）。索引 = 它在宫格里的位置，
     0..list.length；-1/越界 = 排最后。跟 boards 分开存，不进收藏数组。 */
  function getAllbPos() {
    var n = parseInt(localStorage.getItem('ngaAllbPos'), 10);
    return isNaN(n) ? -1 : n;
  }
  function setAllbPos(n) { try { localStorage.setItem('ngaAllbPos', String(n)); } catch (e) {} }

  function renderHomeGrid() {
    var grid = $('#mhGrid');
    if (!grid) return;
    var list = (typeof boards !== 'undefined') ? boards : [];
    grid.innerHTML = '';
    /* v1.0.6：删除「添加板块」入口，只保留「全部板块」（要加板块去全站目录里收藏） */
    var allb = document.createElement('div');
    allb.className = 'mh-card mh-add';
    allb.dataset.allb = '1';
    allb.innerHTML = '<div class="mh-plus mh-plus-svg">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<circle cx="12" cy="12" r="8.6"/><path d="M3.4 12h17.2"/>' +
      '<path d="M12 3.4c2.5 2.3 3.9 5.2 3.9 8.6s-1.4 6.3-3.9 8.6c-2.5-2.3-3.9-5.2-3.9-8.6s1.4-6.3 3.9-8.6z"/>' +
      '</svg></div><span>全部板块</span>';
    allb.addEventListener('click', function () {
      try { if (typeof openBoardModal === 'function') openBoardModal(); } catch (e) {}
    });
    var pos = getAllbPos();
    if (pos < 0 || pos > list.length) pos = list.length;
    var inserted = false;
    list.forEach(function (b, i) {
      if (i === pos) { grid.appendChild(allb); inserted = true; }
      grid.appendChild(homeCard(b));
    });
    if (!inserted) grid.appendChild(allb);
    var tip = $('#mhTip');
    if (tip) tip.style.display = list.length ? 'none' : 'block';
    /* 图标渲染完立刻高清化（不依赖观察器，确保一定执行） */
    try { if (window.upgradeBoardIcons) window.upgradeBoardIcons(grid); } catch (e) {}
  }

  /* ---------- 主页宫格：长按拖动排序（松手即保存） ----------
   * 长按 320ms 抓起卡片，跟手移动；拖到哪张卡片上就和它换位；
   * 松手按宫格当前顺序重排 boards 并保存。「＋添加板块」永远排最后。 */
  (function () {
    var grid = $('#mhGrid');
    if (!grid) return;
    var LONG_MS = 320;
    var pending = null;   // {el, timer, x0, y0}
    var drag = null;      // {el, offX, offY, moved}
    var suppressClick = false;

    function cards() {
      /* v1.0.8：「全部板块」(.mh-add) 也参与排序，只是不可删除 */
      return Array.prototype.filter.call(
        grid.querySelectorAll('.mh-card:not(.dragging)'),
        function (c) { return true; });
    }
    function startDrag(el, x, y) {
      var r = el.getBoundingClientRect();
      drag = { el: el, offX: x - r.left, offY: y - r.top };
      el.classList.add('dragging');
      el.style.width = r.width + 'px';
      el.style.height = r.height + 'px';
      moveDrag(x, y);
      if (window.toast) toast('拖动调整板块顺序，松手保存', 1400);
    }
    function moveDrag(x, y) {
      if (!drag) return;
      var el = drag.el;
      el.style.left = Math.round(x - drag.offX) + 'px';
      el.style.top = Math.round(y - drag.offY) + 'px';
      /* 命中检测：拖到哪张卡片上就和它换位 */
      var target = null;
      var list = cards();
      for (var i = 0; i < list.length; i++) {
        var r = list[i].getBoundingClientRect();
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) { target = list[i]; break; }
      }
      if (target && target !== el) {
        /* v1.0.8：「全部板块」也可以拖到任意位置，不再强制排最后 */
        if (target.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) grid.insertBefore(el, target);
        else grid.insertBefore(el, target.nextSibling);
      }
    }
    function finishDrag(commit) {
      if (!drag) return;
      var el = drag.el;
      el.classList.remove('dragging');
      el.style.left = el.style.top = el.style.width = el.style.height = '';
      if (commit) {
        suppressClick = true;
        setTimeout(function () { suppressClick = false; }, 350);
        /* 按宫格当前顺序重排收藏板块；「全部板块」只记位置、不进 boards */
        var allCards = Array.prototype.slice.call(grid.querySelectorAll('.mh-card'));
        var order = [];
        var allbIndex = -1;
        allCards.forEach(function (c, i) {
          if (c.classList.contains('mh-add')) allbIndex = i;
          else order.push(Number(c.dataset.fid));
        });
        setAllbPos(allbIndex);
        var byId = {};
        (typeof boards !== 'undefined' ? boards : []).forEach(function (b) { byId[b.fid] = b; });
        var arr = order.filter(function (fid) { return byId[fid]; }).map(function (fid) { return byId[fid]; });
        if (arr.length === order.length) {
          boards.length = 0;
          arr.forEach(function (b) { boards.push(b); });
          try { saveBoards(); } catch (e) {}
          try { renderTabs(); } catch (e) {}
          if (window.toast) toast('排序已保存', 1200);
        }
      }
      drag = null;
    }
    grid.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) return;
      /* v1.0.8：「全部板块」也可长按拖动排序（不可删除） */
      var card = e.target.closest && e.target.closest('.mh-card');
      if (!card) return;
      var t = e.touches[0];
      pending = { el: card, x0: t.clientX, y0: t.clientY };
      pending.timer = setTimeout(function () {
        if (!pending) return;
        var el = pending.el; var x = pending.x0; var y = pending.y0;
        pending = null;
        startDrag(el, x, y);
      }, LONG_MS);
    }, { passive: true });
    grid.addEventListener('touchmove', function (e) {
      if (drag) {
        if (e.cancelable) e.preventDefault();
        moveDrag(e.touches[0].clientX, e.touches[0].clientY);
        return;
      }
      if (!pending) return;
      var t = e.touches[0];
      if (Math.abs(t.clientX - pending.x0) > 10 || Math.abs(t.clientY - pending.y0) > 10) {
        clearTimeout(pending.timer);
        pending = null;
      }
    }, { passive: false });
    function onTouchEnd() {
      if (pending) { clearTimeout(pending.timer); pending = null; }
      finishDrag(!!drag);
    }
    grid.addEventListener('touchend', onTouchEnd, { passive: true });
    grid.addEventListener('touchcancel', onTouchEnd, { passive: true });
    /* 长按不让系统弹出菜单 / 选中文字 */
    grid.addEventListener('contextmenu', function (e) {
      if (e.target.closest && e.target.closest('.mh-card')) e.preventDefault();
    });
    /* 拖动结束的那一下不触发进板块 */
    grid.addEventListener('click', function (e) {
      if (suppressClick) { e.stopPropagation(); e.preventDefault(); }
    }, true);
  })();

  /* ---------- 排序面板：全屏「我的收藏」，长按拖动换位 + 右上红 × 删除
     v1.0.11：加入「全部板块」合成卡（可排序、不可删除）；拖动与落盘重写 ---------- */
  var ALLB_ICO_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="8.6"/><path d="M3.4 12h17.2"/>' +
    '<path d="M12 3.4c2.5 2.3 3.9 5.2 3.9 8.6s-1.4 6.3-3.9 8.6c-2.5-2.3-3.9-5.2-3.9-8.6s1.4-6.3 3.9-8.6z"/></svg>';

  function renderSortSheet() {
    var box = $('#mhSortList');
    if (!box) return;
    var list = (typeof boards !== 'undefined') ? boards : [];
    var pos = getAllbPos();
    if (pos < 0 || pos > list.length) pos = list.length;
    var html = [];
    for (var i = 0; i <= list.length; i++) {
      if (i === pos) {
        html.push('<div class="msf-cell msf-allb" data-allb="1">' +
          '<div class="msf-ico msf-ico-allb">' + ALLB_ICO_SVG + '</div>' +
          '<div class="msf-name">全部板块</div></div>');
      }
      if (i === list.length) break;
      var b = list[i];
      html.push('<div class="msf-cell" data-fid="' + Number(b.fid) + '">' +
        '<button class="msf-del" data-del="' + Number(b.fid) + '" aria-label="删除 ' + esc(b.name || ('fid ' + b.fid)) + '">×</button>' +
        '<div class="msf-ico"><img src="' + iconUrl(b.fid) + '" referrerpolicy="no-referrer" loading="eager" ' +
        'data-initial="' + esc(String(b.name || '').slice(0, 1)) + '"></div>' +
        '<div class="msf-name">' + esc(b.name || ('fid ' + b.fid)) + '</div>' +
        '</div>');
    }
    box.innerHTML = html.join('') +
      (list.length ? '' : '<div class="msf-empty">还没有收藏板块，去「全部板块」里加几个</div>');
    /* 图标 404（不少板块没有 ficon）时不再留一张空白卡：退回板块名首字占位 */
    Array.prototype.forEach.call(box.querySelectorAll('.msf-ico img'), function (im) {
      im.addEventListener('error', function () {
        var wrap = im.parentNode;
        if (!wrap) return;
        im.style.display = 'none';
        wrap.classList.add('noimg');
        wrap.setAttribute('data-l', im.dataset.initial || '·');
      });
    });
    /* 删除按钮：点红 × 从收藏里移除（长按拖动不受影响） */
    Array.prototype.forEach.call(box.querySelectorAll('.msf-del'), function (btn) {
      btn.addEventListener('click', async function (e) {
        e.stopPropagation();
        var fid = Number(btn.dataset.del);
        var nm = '';
        (boards || []).forEach(function (x) { if (Number(x.fid) === fid) nm = x.name || ('fid ' + fid); });
        var ok = false;
        try {
          if (typeof uiConfirm === 'function') ok = await uiConfirm('从收藏中删除「' + nm + '」？');
          else ok = window.confirm('从收藏中删除「' + nm + '」？');
        } catch (err) { ok = false; }
        if (!ok) return;
        var idx = -1;
        (boards || []).forEach(function (x, i) { if (Number(x.fid) === fid) idx = i; });
        if (idx < 0) return;
        boards.splice(idx, 1);
        try { saveBoards(); } catch (err) {}
        renderSortSheet();
        try { renderHomeGrid(); } catch (err) {}
        if (window.toast) toast('已删除「' + nm + '」');
      });
    });
    /* 监听只绑一次（重复渲染不能再叠一层，否则长按会一次性起多个拖动） */
    if (!box._sortBound) { initSortDrag(box); box._sortBound = true; }
  }
  var sortDrag = null, sortPending = null;
  function initSortDrag(box) {
    /* 幽灵浮层方案：原卡 visibility:hidden 占位（零重排），克隆卡挂 body 跟手指，
       落点命中哪张卡就和它交换 DOM 位置。
       v1.0.11 三处修正：
         1) 浮层 z-index 提到 1500（原来 1300 被 1400 的面板整个盖住 → 只剩空白洞在动）
         2) 交换用注释节点做锚点（原来插 <div> 会在 grid 里临时多占一格，卡片会弹一下）
         3) 全程改用 touch 事件（安卓长按后 pointer 事件偶发 cancel，拿不到 up 就不落盘） */
    function beginDrag(cell, x, y) {
      var r = cell.getBoundingClientRect();
      var ghost = cell.cloneNode(true);
      var del = ghost.querySelector('.msf-del');
      if (del && del.parentNode) del.parentNode.removeChild(del);
      ghost.className = 'msf-cell msf-ghost';
      /* 克隆出来的 img 是新元素：lazy 加载会让浮层里一片空白，这里强制立刻加载 */
      Array.prototype.forEach.call(ghost.querySelectorAll('img'), function (im) {
        im.loading = 'eager';
        if (im.parentNode && im.parentNode.classList.contains('noimg')) return;
        im.style.display = '';
        var src = im.getAttribute('src');
        if (src) im.setAttribute('src', src);
      });
      ghost.style.cssText =
        'position:fixed;left:' + r.left + 'px;top:' + r.top + 'px;' +
        'width:' + Math.round(r.width) + 'px;height:' + Math.round(r.height) + 'px;' +
        'margin:0;z-index:1500;pointer-events:none;opacity:.98;' +
        'box-shadow:0 12px 32px rgba(17,28,40,.22),0 2px 8px rgba(17,28,40,.14);' +
        'background:var(--m-panel,#fff);border-radius:16px;transform:scale(1.05);transition:none;';
      document.body.appendChild(ghost);
      cell.classList.add('msf-src');
      sortDrag = { cell: cell, ghost: ghost, offX: x - r.left, offY: y - r.top };
      moveDrag(x, y);
    }
    function clearPending() {
      if (sortPending) { clearTimeout(sortPending.timer); sortPending = null; }
    }
    function moveDrag(x, y) {
      if (!sortDrag) return;
      sortDrag.ghost.style.left = Math.round(x - sortDrag.offX) + 'px';
      sortDrag.ghost.style.top = Math.round(y - sortDrag.offY) + 'px';
      /* 命中测试：手指落到哪张可见卡上，就和原卡（隐藏占位）交换位置 */
      var cells = box.querySelectorAll('.msf-cell:not(.msf-src)');
      var target = null;
      for (var i = 0; i < cells.length; i++) {
        var rr = cells[i].getBoundingClientRect();
        if (x >= rr.left && x <= rr.right && y >= rr.top && y <= rr.bottom) { target = cells[i]; break; }
      }
      if (target && target !== sortDrag.cell) {
        var a = sortDrag.cell, b = target;
        var anchor = document.createComment('swap');
        box.insertBefore(anchor, a);
        box.insertBefore(a, b);
        box.insertBefore(b, anchor);
        box.removeChild(anchor);
      }
    }
    function finish() {
      clearPending();
      if (!sortDrag) return;
      if (sortDrag.ghost && sortDrag.ghost.parentNode) sortDrag.ghost.parentNode.removeChild(sortDrag.ghost);
      sortDrag.cell.classList.remove('msf-src');
      sortDrag.cell.style.cssText = '';
      sortDrag = null;
      commitSortOrder(box);
    }
    window.__ngaSortFinish = finish;
    box.addEventListener('touchstart', function (e) {
      if (sortDrag) return;
      if (e.touches.length !== 1) { clearPending(); return; }
      if (e.target.closest && e.target.closest('.msf-del')) return;   /* 删除按钮不触发拖动 */
      var cell = e.target.closest && e.target.closest('.msf-cell');
      if (!cell || !box.contains(cell)) return;
      clearPending();
      var t = e.touches[0];
      sortPending = {
        cell: cell, sx: t.clientX, sy: t.clientY,
        timer: setTimeout(function () {
          if (!sortPending) return;
          var p = sortPending;
          sortPending = null;
          beginDrag(p.cell, p.sx, p.sy);
        }, 260)
      };
    }, { passive: true });
    box.addEventListener('touchmove', function (e) {
      if (sortPending && e.touches.length === 1) {
        var t = e.touches[0];
        if (Math.abs(t.clientX - sortPending.sx) > 9 || Math.abs(t.clientY - sortPending.sy) > 9) clearPending();
        return;
      }
      if (!sortDrag || !e.touches.length) return;
      if (e.cancelable) e.preventDefault();
      moveDrag(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: false });
    box.addEventListener('touchend', finish, { passive: true });
    box.addEventListener('touchcancel', finish, { passive: true });
    /* 长按不要弹系统菜单 / 选中文字 */
    box.addEventListener('contextmenu', function (e) {
      if (e.target.closest && e.target.closest('.msf-cell')) e.preventDefault();
    });
  }
  function commitSortOrder(box) {
    var list = (typeof boards !== 'undefined') ? boards : null;
    if (!list) return;
    var cells = Array.prototype.slice.call(box.querySelectorAll('.msf-cell'));
    var order = [], allbIdx = -1;
    cells.forEach(function (c, i) {
      if (c.dataset.allb) { allbIdx = i; return; }
      var fid = Number(c.dataset.fid);
      if (Number.isFinite(fid) && fid !== 0) order.push(fid);
    });
    /* fid 统一转数字再比对：老数据里 fid 可能是字符串，严格相等会全部匹配失败
       —— 这正是「松手又弹回原样」的根因（匹配不到就直接 return，没落盘） */
    var byId = {};
    list.forEach(function (b) { byId[Number(b.fid)] = b; });
    var arr = [];
    for (var i = 0; i < order.length; i++) {
      var b = byId[order[i]];
      if (!b) return;                      /* 出现未知卡片：放弃保存，避免把收藏搞乱 */
      arr.push(b);
    }
    if (arr.length !== list.length) return;
    if (allbIdx < 0) allbIdx = list.length;
    var prevAllb = getAllbPos();
    var changed = allbIdx !== prevAllb || arr.some(function (b, i) { return list[i] !== b; });
    setAllbPos(allbIdx);
    list.length = 0;
    arr.forEach(function (b) { list.push(b); });
    try { saveBoards(); } catch (e) {}
    try { renderTabs(); } catch (e) {}
    renderHomeGrid();
    if (changed && window.toast) toast('排序已保存', 1200);
  }
  function openSortSheet() {
    try { if (window.__ngaSortFinish) window.__ngaSortFinish(); } catch (e) {}
    renderSortSheet();
    var s = $('#mhSortSheet');
    if (!s) return;
    s.classList.remove('hidden');
    requestAnimationFrame(function () { s.classList.add('on'); });
  }
  function closeSortSheet() {
    /* 拖到一半就点返回：先把浮层收掉并落盘，避免幽灵卡留在页面上 */
    try { if (window.__ngaSortFinish) window.__ngaSortFinish(); } catch (e) {}
    var s = $('#mhSortSheet');
    if (!s) return;
    s.classList.remove('on');
    setTimeout(function () { s.classList.add('hidden'); }, 200);
  }
  (function () {
    var s = $('#mhSortSheet');
    if (!s) return;
    s.addEventListener('click', function (e) {
      if (e.target.id === 'mhSortDone' || e.target.id === 'mhSortBack') closeSortSheet();
    });
  })();

  /* 主页左上角头像已去掉（账号入口在右上角 ⋮ 菜单里） */
  $('#mhSearch').addEventListener('click', function () {
    setSearchScope(null, null);   /* 主页搜索 = 全站 */
    setView('search');
    setTimeout(function () { var i = $('#msInput'); if (i) i.focus(); }, 120);
  });

  /* ⋮ 小菜单：消息 / 板块管理 / 设置 */
  function closeMhMenu() { var m = $('#mhMenu'); if (m) m.classList.add('hidden'); }
  /* 消息：主页右上角铃铛（带未读数），点击直接打开消息中心（默认落在帖子通知） */
  var mhMsg = $('#mhMsg');
  if (mhMsg) mhMsg.addEventListener('click', function () {
    try { openMsgModal('reply'); } catch (e) { if (window.toast) toast('消息功能需要登录'); }
  });
  /* renderer 刷新未读时同步这里的角标 */
  window.__ngaMsgBadge = function (n) {
    var b = $('#mhMsgBadge');
    if (!b) return;
    var v = Number(n) || 0;
    b.textContent = v > 99 ? '99+' : String(v);
    b.classList.toggle('hidden', v <= 0);
    var btn = $('#mhMsg');
    if (btn) btn.classList.toggle('has-unread', v > 0);
  };

  $('#mhMore').addEventListener('click', function (e) {
    e.stopPropagation();
    var m = $('#mhMenu');
    m.classList.toggle('hidden');
  });
  document.addEventListener('click', function (e) {
    var m = $('#mhMenu');
    if (m && !m.classList.contains('hidden') && !m.contains(e.target)) closeMhMenu();
  });
  Array.prototype.forEach.call(document.querySelectorAll('#mhMenu .mh-menu-item'), function (btn) {
    btn.addEventListener('click', function () {
      closeMhMenu();
      var act = btn.dataset.act;
      if (act === 'account') {
        openAccountSheet();
      } else if (act === 'boards') {
        try { if (typeof openBoardModal === 'function') openBoardModal(); } catch (err) {}
      } else if (act === 'settings') {
        var b2 = $('#stSettingsBtn'); if (b2) b2.click();
      }
    });
  });

  /* 排序 → 收藏板块排序面板（不再直接跳去板块管理，那一步对「排序」来说是错的目的地） */
  $('#mhSort').addEventListener('click', function () { openSortSheet(); });

  /* （v1.0.4）主页底部「我的帖子 / 浏览历史」快捷条已去掉：
     这两个入口保留在 ⋮ → 账号面板里 */

  /* ---------- 搜索逻辑 ---------- */
  /* 搜索范围：null = 全站；{fid,name} = 从某个版区进来时默认只搜本版 */
  var msScope = null;
  function setSearchScope(fid, name) {
    msScope = (fid != null && Number(fid)) ? { fid: Number(fid), name: name || ('fid ' + fid) } : null;
    var chip = $('#msScope'), nm = $('#msScopeName'), inp = $('#msInput');
    if (chip) chip.classList.toggle('hidden', !msScope);
    if (nm) nm.textContent = msScope ? msScope.name : '';
    if (inp) inp.placeholder = msScope ? ('在「' + msScope.name + '」里搜索，或粘贴帖子链接') : '搜索帖子，或粘贴帖子链接';
  }
  window.__ngaSearchScope = setSearchScope;
  window.__ngaOpenSearch = function (fid, name) {
    setSearchScope(fid, name);
    setView('search');
    var box = $('#msResult');
    if (box && !box.children.length) box.innerHTML = '<div class="ms-empty">输入关键词后点「搜索」</div>';
  };
  async function mDoSearch() {
    var kw = ($('#msInput').value || '').trim();
    var box = $('#msResult');
    if (!kw) { box.innerHTML = '<div class="ms-empty">输入关键词后点「搜索」</div>'; return; }

    /* 粘贴的是帖子链接 → 直接打开 */
    try {
      if (typeof parseNgaTarget === 'function') {
        var hit = parseNgaTarget(kw);
        if (hit) { openThreadPage(hit.tid, hit.page, null, hit.pid ? { targetPid: hit.pid } : {}); return; }
      }
    } catch (e) {}

    box.innerHTML = '<div class="ms-empty">搜索中…</div>';
    try {
      var q = { key: kw };
      if (msScope && msScope.fid) q.fid = msScope.fid;
      var data = await ngaGet('thread.php', q, { noCache: true });
      var topics = data.__T || [];
      if (!Array.isArray(topics)) topics = [topics];
      /* 版内搜索：服务端不一定遵守 fid，客户端再筛一遍（有 fid 字段时） */
      if (msScope && msScope.fid) {
        var scoped = topics.filter(function (t) { return t && (t.fid == null || Number(t.fid) === msScope.fid); });
        if (scoped.length) topics = scoped;
      }
      if (!topics.length) { box.innerHTML = '<div class="ms-empty">' + (msScope ? '本版区没有找到相关帖子' : '没有找到相关帖子') + '</div>'; return; }
      var html = '';
      topics.forEach(function (t) {
        var sub = (t.topic_misc_var && Number(t.topic_misc_var['1']) === 32) ? String(t.topic_misc_var['3'] || '') : '';
        var subject = (typeof fmtSubject === 'function') ? fmtSubject(t.subject || '') : (t.subject || '');
        html += '<div class="ms-item" data-tid="' + (t.tid || '') + '" data-sub="' + (sub || '') + '">' +
          '<div class="ms-title">' + subject + '</div>' +
          '<div class="ms-meta">' + (sub ? '📂 子板块 · ' : '') + (t.author || '') +
            ' · ' + (window.REP_ICO || '') + '<span class="ms-rep-n">' + (t.replies || 0) + '</span></div>' +
          '</div>';
      });
      box.innerHTML = html;
      Array.prototype.forEach.call(box.querySelectorAll('.ms-item'), function (el) {
        el.addEventListener('click', function () {
          if (el.dataset.sub) selectBoard(Number(el.dataset.sub));
          else if (el.dataset.tid) openThread(Number(el.dataset.tid));
        });
      });
    } catch (err) {
      var em = String((err && err.message) || err);
      var tip = /PERM|LOGIN|威望/.test(em) ? '搜索需要已登录且威望大于 0 的账号（NGA 限制）' : ('搜索失败：' + em);
      box.innerHTML = '<div class="ms-empty">' + tip + '</div>';
    }
  }
  $('#msGo').addEventListener('click', mDoSearch);
  (function () {
    var x = $('#msScopeX');
    if (x) x.addEventListener('click', function () {
      setSearchScope(null, null);
      if (window.toast) toast('已改为搜索全站');
    });
  })();
  $('#msInput').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); mDoSearch(); }
  });

  /* ============================================================
   * 登录页逻辑
   * ============================================================ */
  function afterLogin() {
    try { if (window.nga && window.nga.writeCookieFile) window.nga.writeCookieFile(); } catch (e) {}
    localStorage.setItem('ngaGuest', '1');
    setTimeout(function () { location.reload(); }, 300);
  }

  /* 登录通道自检：把真实原因显示出来，绝不静默失败 */
  function refreshLoginDiag() {
    var d = $('#mLoginDiag');
    var ch = { channel: 'none', detail: '无 bridge' };
    try { if (window.nga && window.nga.loginChannel) ch = window.nga.loginChannel(); } catch (e) {}
    if (d) {
      if (ch.channel === 'native' || ch.channel === 'plugin') {
        d.style.display = 'none'; d.textContent = '';
      } else {
        d.style.display = 'block';
        d.textContent = '原生登录通道未就绪 · ' + ch.detail;
      }
    }
    return ch;
  }

  $('#mSmsLoginBtn').addEventListener('click', async function () {
    var btn = $('#mSmsLoginBtn'), err = $('#mLoginErr');
    err.textContent = '';
    var ch = refreshLoginDiag();
    if (ch.channel === 'none') {
      err.textContent = '登录通道未就绪，请重新安装最新版 APK；也可展开下方「用 Cookie 登录」先用起来';
      return;
    }
    btn.disabled = true; btn.textContent = '正在打开官方登录页…';
    try {
      var o = await window.nga.officialLogin();
      if (o && o.ok) { try { window.nga.clearCookieBackup && window.nga.clearCookieBackup(); } catch (e) {} btn.textContent = '登录成功'; afterLogin(); return; }
      if (!(o && o.error === '已取消')) err.textContent = (o && o.error) || '登录未完成';
    } catch (e) {
      err.textContent = '打开失败：' + (e && e.message || e);
    }
    btn.disabled = false; btn.textContent = '登录 NGA 账号';
  });
  /* 本地 Cookie 登录（读 Documents/nga_cookie.txt） */
  (function () {
    var lb = $('#mLocalCookieBtn');
    if (lb) lb.addEventListener('click', async function () {
      var tip = $('#mLocalCookieTip');
      lb.disabled = true;
      try {
        var r = await window.nga.loadCookieFile();
        if (r && r.ok && r.cookie) {
          if (tip) tip.textContent = '已读取：' + (r.path || '本地文件');
          window.nga.setCookie(r.cookie);
          if (window.nga.importCookies) window.nga.importCookies(r.cookie);
          toast('已用本地 Cookie 登录');
          afterLogin();
        } else {
          if (tip) tip.textContent = '没找到本地 Cookie 文件（Documents/nga_cookie.txt）';
          toast('本地没有可用的 Cookie 文件');
        }
      } catch (e) { if (tip) tip.textContent = '读取失败：' + (e && e.message || e); }
      lb.disabled = false;
    });
  })();
  /* 有退出时的 Cookie 备份就显示「恢复上次登录」，一点即回，不用再走短信 */
  (function () {
    var rb = $('#mRestoreBtn');
    if (!rb) return;
    try {
      if (window.nga && window.nga.hasCookieBackup && window.nga.hasCookieBackup()) rb.classList.remove('hidden');
    } catch (e) {}
    rb.addEventListener('click', function () {
      try {
        if (window.nga && window.nga.restoreCookie && window.nga.restoreCookie()) {
          if (window.nga.clearCookieBackup) window.nga.clearCookieBackup();
          toast('已用上次的登录状态恢复');
          afterLogin();
        } else {
          rb.classList.add('hidden');
          toast('备份已失效，请重新登录');
        }
      } catch (e) { toast('恢复失败：' + (e && e.message || e)); }
    });
  })();
  $('#mCookieBtn').addEventListener('click', function () {
    var v = $('#mLCookie').value.trim();
    if (!v) { $('#mLoginErr').textContent = '请先粘贴 Cookie'; return; }
    if (!/ngaPassportUid/.test(v) || !/ngaPassportCid/.test(v)) {
      $('#mLoginErr').textContent = '这段内容里没有 ngaPassportUid / ngaPassportCid，不是有效的登录 Cookie';
      return;
    }
    window.nga.setCookie(v);
    if (window.nga.importCookies) window.nga.importCookies(v);
    afterLogin();
  });
  $('#mGuestLink').addEventListener('click', function () {
    localStorage.setItem('ngaGuest', '1');
    setView('home');
  });

  /* ---------- 板块管理（移动版） ---------- */
  var boardIndexAll = null, boardIndexLoading = null;

  function mIsFav(fid) {
    return (typeof boards !== 'undefined') && boards.some(function (x) { return x.fid === fid; });
  }

  /* 无图标板块的占位色：按 fid 稳定散列到 0-360 色相，同一板块每次颜色都一样 */
  function mTileHue(fid) {
    var n = Math.abs(Number(fid) || 0);
    return (n * 47) % 360;
  }

  function mSetFav(fid, name) {
    if (mIsFav(fid)) {
      try { if (typeof removeBoard === 'function') removeBoard(fid); } catch (e) {}
      try {
        boards = boards.filter(function (x) { return x.fid !== fid; });
        if (typeof saveBoards === 'function') saveBoards();
      } catch (e) {}
      try { if (window.toast) toast('已取消收藏「' + name + '」'); } catch (e) {}
    } else {
      try { if (typeof addBoard === 'function') addBoard(fid, name); } catch (e) {}
      try { if (typeof renderTabs === 'function') renderTabs(); } catch (e) {}
      try { if (window.toast) toast('已收藏「' + name + '」'); } catch (e) {}
    }
    try { if (typeof renderFavList === 'function') renderFavList(); } catch (e) {}
  }

  function mRenderBoards(items) {
    var box = $('#mbList');
    if (!box) return;
    if (!items || !items.length) {
      box.innerHTML = '<div class="mb-empty">没有匹配的板块</div>';
      return;
    }
    items = items.slice().sort(function (a, b) {
      var fa = mIsFav(a.fid) ? 0 : 1, fb = mIsFav(b.fid) ? 0 : 1;
      if (fa !== fb) return fa - fb;
      return String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN');
    });
    /* v1.0.6：手机桌面式图标网格（一行 3 个），点图标进板块，右上角小星标收藏
       v1.0.12：大量小板块官方没有 ficon（404），不再留白方块，退回「板块名首字」彩色占位 */
    var html = '';
    items.forEach(function (b) {
      var fav = mIsFav(b.fid);
      var initial = String(b.name || '').replace(/\s+/g, '').slice(0, 1) || '·';
      var hue = mTileHue(b.fid);
      html += '<div class="mb-tile" data-fid="' + b.fid + '">' +
        '<button class="mb-fav' + (fav ? ' on' : '') + '" data-act="' + b.fid + '" aria-label="' + (fav ? '取消收藏' : '收藏') + '">★</button>' +
        '<div class="mb-tile-ico" style="--tile-h:' + hue + '" data-l="' + esc(initial) + '"><img src="' + iconUrl(b.fid) + '" referrerpolicy="no-referrer" loading="lazy"></div>' +
        '<div class="mb-tile-name">' + esc(b.name || ('fid ' + b.fid)) + '</div>' +
        '</div>';
    });
    box.innerHTML = html;
    /* 图标 404 → 首字占位（同一板块多次失败也只处理一次） */
    Array.prototype.forEach.call(box.querySelectorAll('.mb-tile-ico img'), function (im) {
      im.addEventListener('error', function () {
        var wrap = im.parentNode;
        if (!wrap) return;
        im.style.display = 'none';
        wrap.classList.add('noimg');
      }, { once: true });
    });
    /* 全部板块页同样高清化 */
    try { if (window.upgradeBoardIcons) window.upgradeBoardIcons(box); } catch (e) {}
    Array.prototype.forEach.call(box.querySelectorAll('.mb-tile'), function (el) {
      el.addEventListener('click', function () {
        var fid = Number(el.dataset.fid);
        setView('board');
        selectBoard(fid);
      });
    });
    Array.prototype.forEach.call(box.querySelectorAll('.mb-fav'), function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var fid = Number(btn.dataset.act);
        var name = 'fid ' + fid;
        items.forEach(function (x) { if (x.fid === fid && x.name) name = x.name; });
        mSetFav(fid, name);
        btn.classList.toggle('on', mIsFav(fid));
      });
    });
  }

  function mFilterBoards() {
    if (!boardIndexAll) return;
    var kw = ($('#mbInput').value || '').trim().toLowerCase();
    if (!kw) { mRenderBoards(boardIndexAll); return; }
    var hit = boardIndexAll.filter(function (b) {
      return String(b.name || '').toLowerCase().indexOf(kw) >= 0 || String(b.fid) === kw ||
        (b.parent && String(b.parent).toLowerCase().indexOf(kw) >= 0);
    });
    mRenderBoards(hit);
  }

  async function mOpenBoards() {
    setView('boards');
    var box = $('#mbList');
    if (boardIndexAll) { mFilterBoards(); return; }
    if (!boardIndexLoading) {
      box.innerHTML = '<div class="mb-empty">正在加载板块目录…</div>';
      boardIndexLoading = fetchBoardIndex().then(function (r) { boardIndexAll = r; })
        .catch(function () { boardIndexAll = null; });
    }
    await boardIndexLoading;
    boardIndexLoading = null;
    if (!boardIndexAll) {
      var fav = (typeof boards !== 'undefined' ? boards : []).map(function (b) {
        return { fid: b.fid, name: b.name, parent: '' };
      });
      if (fav.length) {
        mRenderBoards(fav);
        box.insertAdjacentHTML('afterbegin', '<div class="mb-tip">板块目录加载失败，以下是已收藏板块</div>');
      } else {
        box.innerHTML = '<div class="mb-empty">板块目录加载失败，请检查网络后返回重试</div>';
      }
      return;
    }
    mFilterBoards();
  }

  $('#mbInput').addEventListener('input', mFilterBoards);
  $('#mbInput').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); mFilterBoards(); }
  });

  /* 桌面「全部板块」双栏弹窗在手机上没法用：所有调用改走移动版 */
  if (typeof openBoardModal === 'function') {
    openBoardModal = function () { mOpenBoards(); };
  }

  /* ============================================================
   * 拦截桌面版导航函数：selectBoard → 板区页；openThread → 帖子页
   * （经典脚本里函数声明是全局可变绑定，内部调用同样被拦截）
   * ============================================================ */
  if (typeof selectBoard === 'function') {
    var _selectBoard = selectBoard;
    selectBoard = async function (fid, page, opts) {
      /* 转场要等列表数据渲染好再放：把真正的加载放进 startLoad，
         它会在 setView 里 core('board') 切好视图、拍完旧快照之后才执行。
         VT 等 loadP resolve 才拍新快照 —— 快照里已是真实帖子列表。
         若 setView 因忙/不支持 VT 没启动转场，则 startLoad 不被调用，
         这里补一次直接加载，保证功能不丢。 */
      var self = this, args = arguments, loadP = null;
      if (window.__ngaSetLoadStarter) {
        window.__ngaSetLoadStarter(function () {
          return (loadP = _selectBoard.apply(self, args));
        });
      }
      setView('board');
      if (!loadP) loadP = _selectBoard.apply(self, args);
      try {
        return await loadP;
      } finally {
        /* 加载完成后用真实板块名刷新标题（合集页没有 fid，用传进来的名字） */
        try {
          var cst = (typeof listState !== 'undefined') && listState;
          if (cst && cst._stid) {
            $('#mBarTitle').textContent = (opts && opts.name) || ('合辑 ' + cst._stid);
          } else {
            var b = (typeof boards !== 'undefined') ? boards.find(function (x) { return x.fid === fid; }) : null;
            $('#mBarTitle').textContent = b ? b.name : ((window.__ngaBoardName && window.__ngaBoardName(fid)) || ('fid ' + fid));
          }
        } catch (e) {}
      }
    };
  }
  if (typeof openThread === 'function') {
    var _openThread = openThread;
    openThread = async function (tid, opts) {
      /* 同一套「先切视图、等数据、再拍快照」：加载放进 startLoad，
         core('thread') 先切好 m-thread 并拍旧快照，随后才真正加载帖子，
         openThreadPage 内部 2685 行见 body 已是 m-thread 就不会抢先裸切。 */
      var self = this, args = arguments, loadP = null;
      var needView = !document.body.classList.contains('m-thread');
      var goingThreadToThread = !needView && !navGoingBack && Date.now() >= navBackUntil &&
        (typeof readState === 'undefined' || !readState || String(readState.tid) !== String(tid));
      if (needView && window.__ngaSetLoadStarter) {
        window.__ngaSetLoadStarter(function () {
          return (loadP = _openThread.apply(self, args));
        });
      }
      if (needView) {
        setView('thread');
      } else if (goingThreadToThread) {
        /* 帖子→帖子（引用跳转/通知/浏览历史）把当前帖子压栈，返回时逐层还原。
           v1.0.5：返回还原过程中不压栈 —— 以前没这个判断，返回时把刚离开的帖子
           又压回栈，连按返回就变成「一下进帖一下出帖」。 */
        pushNavSnapshot();
      }
      if (!loadP) loadP = _openThread.apply(self, args);
      var r = await loadP;
      return r;
    };
  }

  /* 刷新按钮：以前在板区点刷新会连带重开上一次看过的帖子（以为点进了帖子）。
     手机版按「当前在哪一层」决定刷什么：帖子页刷帖子，板区刷列表，其他不动。 */
  if (typeof refreshCurrent === 'function') {
    refreshCurrent = function (bypassCache) {
      if (document.body.classList.contains('m-thread')) {
        if (typeof activeTid !== 'undefined' && activeTid != null) {
          openThreadPage(activeTid, (typeof readState !== 'undefined' && readState && readState.viewPage) || 1, null, { noCache: !!bypassCache });
        }
        return;
      }
      if (document.body.classList.contains('m-board')) {
        if (typeof activeFid !== 'undefined' && activeFid != null) {
          selectBoard(activeFid, (typeof threadPage === 'number' && threadPage) || 1, { noCache: !!bypassCache });
        }
        return;
      }
      /* 主页/搜索等视图：只静默刷新收藏板块列表，不跳转任何页面 */
      if (document.body.classList.contains('m-home')) renderHomeGrid();
    };
  }

  /* 兜底：内容区出现楼层/标题/错误框即视为进入帖子（含加载失败的情况，保证有返回键） */  var cPane = $('#contentPane');
  if (cPane) {
    var obs = new MutationObserver(function () {
      if (cPane.querySelector('.post, .c-title, .fallback-wrap, .error-box') &&
          !document.body.classList.contains('m-thread')) {
        setView('thread');
      }
    });
    obs.observe(cPane, { childList: true, subtree: true });
  }

  /* 弹窗关闭时如果还在帖子视图保持不变；帖子加载失败留在板区 */
  document.addEventListener('click', function (e) {
    /* 板区页里点击了「返回板块」等桌面链接时，确保停在板区视图 */
    if (e.target.closest && e.target.closest('#backToBoardBtn')) setView('board');
  }, true);

  /* ============================================================
   * 手机习惯：所有弹窗左上角用「‹ 返回」，不再用 PC 的 ×
   * （点击逻辑不变，只换外观与位置）
   * v1.0.27：设置页也统一走左上角返回（用户要求），右上角「完成」
   * 特例已从 ds-a 18.10 删除、并入 22.1 通用头部白名单。
   * ============================================================ */
  (function () {
    ['#settingsCloseBtn', '#composerCloseBtn', '#helpCloseBtn', '#aboutCloseBtn',
      '#historyCloseBtn', '#myPostsCloseBtn', '#postCloseBtn', '#subCloseBtn',
      '#boardCloseBtn', '#pmComposeCloseBtn', '#msgCloseBtn', '#modalCloseBtn',
      '#subModalCloseBtn']
      .forEach(function (sel) {
        var b = document.querySelector(sel);
        if (!b) return;
        b.textContent = '‹';
        b.classList.add('m-close-back');
        if (!b.getAttribute('aria-label')) b.setAttribute('aria-label', '返回');
      });
  })();

  /* 用户资料：搜索框只在「发帖记录 / 回复记录」出现，资料页不占位置 */
  (function () {
    var tabs = document.getElementById('profTabs');
    var panel = document.querySelector('.prof-panel');
    if (!tabs || !panel) return;
    tabs.addEventListener('click', function (e) {
      var t = e.target.closest && e.target.closest('.prof-tab');
      if (!t) return;
      var k = t.dataset.tab;
      panel.classList.toggle('show-search', k === 'topics' || k === 'replies');
    });
  })();
  if (typeof openProfile === 'function') {
    var _openProf = openProfile;
    openProfile = function () {
      /* 打开资料页时先收掉可能残留的私信弹窗，避免它盖在资料页上吃掉点击 */
      var pm = document.getElementById('pmComposeModal');
      if (pm) pm.classList.add('hidden');
      var r = _openProf.apply(this, arguments);
      var pn = document.querySelector('.prof-panel');
      if (pn) pn.classList.remove('show-search');
      return r;
    };
  }

  /* 设置页文案：手机版已经没有「浏览选项」了 */
  (function () {
    var sub = document.querySelector('#settingsModal .modal-sub');
    if (sub) sub.textContent = '皮肤、字号、翻页与消息提醒';
    var noti = document.getElementById('notiEnabled');
    if (noti) {
      var lab = noti.closest('label');
      if (lab) {
        Array.prototype.forEach.call(lab.childNodes, function (n) {
          if (n.nodeType === 3) n.nodeValue = '';
        });
        lab.insertAdjacentText('afterbegin', '开启消息提醒');
      }
    }
  })();

  /* ============================================================
   * PC 专属功能裁剪：手机上没卵用的功能直接去掉
   * （本脚本在 renderer.js 之后加载，此时其事件绑定已完成，移除节点安全）
   * ============================================================ */
  function stripPCOnly() {
    /* WPS 皮肤：手机上无意义且会把界面搞成空白 → 直接砍掉 */
    Array.prototype.forEach.call(
      document.querySelectorAll('#settingsModal input[name=theme]'),
      function (r) {
        if (r.value === 'wps') {
          var lab = r.closest && r.closest('label');
          if (lab && lab.parentElement) lab.parentElement.removeChild(lab);
        }
      });
    /* 之前存过 wps / wechatdesk 皮肤的设备：拉回默认皮肤 NGA 黄并刷新一次
       （v1.0.12：默认皮肤已改为 yellow；微信桌面版皮肤已下线） */
    try {
      var st = JSON.parse(localStorage.getItem('ngaSettings') || 'null');
      if (st && (st.theme === 'wps' || st.theme === 'wechatdesk')) {
        st.theme = 'yellow';
        localStorage.setItem('ngaSettings', JSON.stringify(st));
        location.reload();
        return;
      }
    } catch (e) {}
    var sections = document.querySelectorAll('#settingsModal .set-section');
    Array.prototype.forEach.call(sections, function (sec) {
      var pcOnly =
        sec.classList.contains('set-fish') ||          /* 摸鱼模式 */
        sec.querySelector('#createShortcutBtn') ||     /* 桌面快捷方式 */
        sec.querySelector('#minTrayToggle') ||         /* 窗口与托盘 */
        sec.querySelector('#sidebarScaleRange') ||     /* 侧栏宽度倍率（双栏专属） */
        sec.classList.contains('set-log');             /* 运行日志（PC 诊断目录） */
      if (pcOnly && sec.parentElement) sec.parentElement.removeChild(sec);
    });
    ['bossBtn'].forEach(function (id) {                /* 老板键 */
      var n = document.getElementById(id);
      if (n && n.parentElement) n.parentElement.removeChild(n);
    });
    /* 弹窗里仍然残留的 PC 专属元素兜底隐藏 */
    document.body.insertAdjacentHTML('beforeend',
      '<style>.set-fish,.set-log,#bossBtn,.fish-status{display:none!important}</style>');

    /* 把组标题从卡片里提到卡片上方 —— iOS 设置的分组卡片就是这个形制：
       标题是悬在两组之间的灰小字，卡片里只剩控件。
       纯节点移动，HTML 一行都不用改；PC 项已经在上面删掉了，这里只剩手机端那几组。
       只提每组的第一个 label（组名），组内的第二、三个 label 保留原位当小节名。 */
    var heads = document.querySelectorAll('#settingsModal .set-section > .set-label');
    Array.prototype.forEach.call(heads, function (lab) {
      var sec = lab.parentElement;
      if (!sec || sec.firstElementChild !== lab) return;
      sec.parentNode.insertBefore(lab, sec);
      lab.classList.add('set-group-head');
    });

    /* 说明文字挪到卡片下方 —— iOS 把这些补充说明放在组的下面（footer），
       放在卡片里会把整个「设置行 + 说明」混成一坨，说明也显得像正文。 */
    var tips = document.querySelectorAll('#settingsModal .set-section > .log-tip');
    Array.prototype.forEach.call(tips, function (tp) {
      var sec = tp.parentElement;
      if (!sec) return;
      sec.parentNode.insertBefore(tp, sec.nextSibling);
      tp.classList.add('set-foot');
    });

    /* 长文案里的括号说明降成第二行小字。
       一行放不下时原来是「页）」孤零零折到第二行，开关又被顶得忽高忽低；
       拆成「标题 / 副标题」两层后行高稳定，也是 iOS 设置行的写法。 */
    var rows = document.querySelectorAll('#settingsModal .settings-body > .set-section > .check-opt');
    Array.prototype.forEach.call(rows, function (lab) {
      if (lab.querySelector('.opt-main')) return;
      var textNode = null;
      Array.prototype.forEach.call(lab.childNodes, function (n) {
        if (!textNode && n.nodeType === 3 && n.nodeValue.trim()) textNode = n;
      });
      if (!textNode) return;
      var m = textNode.nodeValue.match(/^\s*([^（]*?)\s*（(.+)）\s*$/);
      if (!m) return;
      var main = document.createElement('span');
      main.className = 'opt-main';
      main.appendChild(document.createTextNode(m[1]));
      var sub = document.createElement('span');
      sub.className = 'opt-sub';
      sub.textContent = m[2];
      main.appendChild(sub);
      lab.replaceChild(main, textNode);
    });
  }
  stripPCOnly();

  /* ============================================================
   * 启动：有登录 Cookie 或曾经选择游客 → 主页；否则登录页
   * ============================================================ */
  try {
    var pv = new URLSearchParams(location.search).get('view');
    var pboard = parseInt(new URLSearchParams(location.search).get('board') || '0', 10);
    if (pv === 'home') localStorage.setItem('ngaGuest', '1');
    if (pboard && typeof selectBoard === 'function') setTimeout(function () { selectBoard(pboard); }, 400);
    /* 视口调试（预览用）：?debug=1 时把视口尺寸写进标题 */
    if (new URLSearchParams(location.search).get('debug')) {
      setInterval(function () {
        document.title = 'vw=' + window.innerWidth + ' cw=' + document.documentElement.clientWidth +
          ' dpr=' + (window.devicePixelRatio || 1) + ' bodyW=' + document.body.offsetWidth;
      }, 500);
    }
  } catch (e) {}
  var ck = (window.nga.getCookie && window.nga.getCookie()) || '';
  var logged = window.nga.hasLoginCookie ? window.nga.hasLoginCookie() : !!ck;
  var guest = localStorage.getItem('ngaGuest') === '1';
  setView(logged || guest ? 'home' : 'login');
  /* 悬浮球摆放位置（左/中/右）按上次保存的值恢复 */
  applyFabPos(fabPosOf());
  /* 状态栏跟随标题栏：启动、切视图、换皮肤、转屏都同步一次 */
  syncStatusBar();
  setTimeout(syncStatusBar, 200);
  setTimeout(syncStatusBar, 800);
  window.addEventListener('resize', function () { syncStatusBar(); });
  window.addEventListener('orientationchange', function () { setTimeout(syncStatusBar, 260); });
})();
