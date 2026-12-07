package com.ngalive.mobile;

import android.app.Activity;
import android.app.Dialog;
import android.content.Context;
import android.graphics.Color;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.view.Gravity;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;

import org.json.JSONObject;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Angalia Mobile 登录通道 —— 走 Android 原生 JavascriptInterface，
 * 不依赖 Capacitor 的插件代理注册（那层在纯脚本页面里拿不到，是本项目连续 6 个版本
 * 登录全部失败的根因）。
 *
 * 流程与 LumaGA LoginSheet.kt / Angalia Desktop PC 版登录窗口一致：
 *   1. 全屏 Dialog 内嵌独立 WebView，加载 NGA 官方登录页（账号密码 + 验证码全走官方流程）
 *   2. 登录前清空 Cookie 罐子（removeAllCookies + removeSessionCookies + flush）
 *   3. 开 JS / DOM Storage / 第三方 Cookie
 *   4. 注入 INIT 脚本：禁缩放 + html 显式像素高度（修 NGA 登录 iframe 高度塌缩成白屏）
 *   5. 注入 QR_FIX 脚本（重试 60 次 × 500ms）：v1.0.85 照搬 v1.0.55 方案——
 *      注入「短信/扫码/密码/Cookie」顶栏切换条 + 复制二维码按钮 + alert 页内弹窗
 *   6. WebChromeClient 让官方页 alert() 正常弹
 *   7. 每 500ms 轮询 CookieManager，拿到 ngaPassportUid + ngaPassportCid（非 guest）
 *      即回调 JS：window.__ngaLoginResult({ok:true,cookie:"..."})
 */
public class NgaLoginBridge {

    private static final String LOGIN_URL =
            "https://bbs.nga.cn/nuke.php?__lib=login&__act=account&login";
    private static final Pattern GUEST_UID = Pattern.compile("ngaPassportUid=guest[^;]*");

    /**
     * v1.0.86：照搬 v1.0.55 的登录注入脚本并修复其语法错误（原始脚本 CSS 里
     * a[href='javascript:void(0)'] 的单引号未转义，整段脚本是 JS 语法错误，
     * 在 v1.0.55 上从未真正生效——已修复并经真实页面端到端验证）。
     * 在官方登录 iframe 里注入顶栏「短信 / 扫码 / 密码 / Cookie」切换条：
     *   1) 短信/扫码/密码直接调官方页自带 _smsLoginUI/_qrLoginUI/_loginUI，默认进短信页；
     *      Cookie 按钮提示去 App 登录页展开「用 Cookie 登录」（原生页做不了 Cookie 导入）。
     *   2) 附带「复制二维码」悬浮按钮（复制图片/链接）、官方 alert 改页面内弹窗、
     *      官方蓝底头部换灰、登录按钮胶囊化。
     *   3) 幂等：window.__ngaUIReady 已存在直接返回 'mnga-ok'，重试循环（60 次 × 500ms）停止。
     */
    private static final String QR_FIX_JS =
        /* 开头分号：前一段 DIALOG_OVERRIDE_JS 以 IIFE 结尾，直接拼接会抛 TypeError（v1.0.32 教训）；
           脚本内 \' 为 JS 转义（Java 源里写作 \\'），修 v1.0.55 原稿的 CSS 选择器引号语法错误 */
        ";(function(){if(window.__ngaUIReady)return 'mnga-ok';var iff=document.getElementById('iff');if(!iff||!iff.contentDocument)return 'noiff';var w=iff.contentWindow,d=iff.contentDocument;if(!d.body)return 'noiff';try{if(!d.getElementById('__ngaStyle')&&d.head){var st=d.createElement('style');st.id='__ngaStyle';st.textContent='#__ngaBar{position:fixed;left:0;right:0;top:0;height:50px;display:flex;align-items:flex-end;gap:4px;padding:0 10px;background:#ededed;border-bottom:1px solid #e3e3e3;z-index:99998;font:14px -apple-system,PingFang SC,sans-serif}#__ngaBar a{flex:1;text-align:center;padding:10px 0 9px;color:#8a8a8e;text-decoration:none;cursor:pointer;border-bottom:2px solid transparent;border-radius:8px 8px 0 0}#__ngaBar a.on{color:#111;font-weight:600;border-bottom-color:#07c160;background:#fff}#__ngaCopy{position:fixed;right:12px;bottom:16px;z-index:99997;border:0;border-radius:12px;padding:12px 18px;background:#07c160;color:#fff;font:600 14px -apple-system,sans-serif;box-shadow:0 6px 18px rgba(7,193,96,.3);display:none}#__ngaToastMask{position:fixed;left:0;right:0;top:0;bottom:0;background:rgba(0,0,0,.3);z-index:999999;display:flex;align-items:center;justify-content:center;padding:26px}#__ngaToastBox{background:#fff;border-radius:14px;max-width:308px;width:100%;padding:22px 20px 10px;box-shadow:0 14px 44px rgba(0,0,0,.18);font:15px/1.65 -apple-system,PingFang SC,sans-serif;color:#191919}#__ngaToastTxt{text-align:center;margin-bottom:18px;white-space:pre-wrap;word-break:break-word}#__ngaToastOk{width:100%;border:0;background:#f2f2f2;color:#111;font-size:15px;font-weight:600;padding:12px 0;border-radius:10px;margin-bottom:10px;cursor:pointer}#__MC a[href=\\'javascript:void(0)\\']{background:#f4f4f5!important;color:#1a1a1a!important;border-radius:10px!important;padding:9px 16px!important;font-size:14px!important;display:inline-block!important;margin:5px 6px!important;text-decoration:none!important;box-shadow:none!important;border:1px solid #e6e6e8!important}';d.head.appendChild(st);}function toast(m){var o=d.getElementById('__ngaToastMask');if(o&&o.parentNode)o.parentNode.removeChild(o);var mk=d.createElement('div');mk.id='__ngaToastMask';var bx=d.createElement('div');bx.id='__ngaToastBox';var tx=d.createElement('div');tx.id='__ngaToastTxt';tx.textContent=String(m==null?'':m);var ok=d.createElement('button');ok.id='__ngaToastOk';ok.textContent='知道了';ok.onclick=function(){if(mk.parentNode)mk.parentNode.removeChild(mk)};bx.appendChild(tx);bx.appendChild(ok);mk.appendChild(bx);d.body.appendChild(mk);}if(!w.__ngaAlertFixed){w.__ngaAlertFixed=1;w.alert=function(m){try{toast(m)}catch(e){}};}function qrEl(){var is=d.querySelectorAll('img');for(var i=0;i<is.length;i++){var s=is[i].src||'';if(s.indexOf('data:image')===0&&is[i].width>90)return is[i];}return null;}function copyLink(){var k='';try{k=(w._qrLoginUI&&w._qrLoginUI.qrkey)||''}catch(e){}if(!k){toast('二维码还没生成');return;}var u='https://bbs.nga.cn/nuke.php?__lib=login&__act=qrlogin_ui&qrkey='+k;try{navigator.clipboard.writeText(u).then(function(){toast('已复制二维码链接')}).catch(function(){toast('复制失败')});}catch(e){toast('复制失败')}}function copyImg(){var im=qrEl();if(!im){toast('二维码还没生成');return;}try{fetch(im.src).then(function(r){return r.blob()}).then(function(b){if(navigator.clipboard&&window.ClipboardItem){return navigator.clipboard.write([new ClipboardItem({'image/png':b})])}throw new Error('no')}).then(function(){toast('二维码图片已复制，可直接粘贴发送')}).catch(function(){copyLink()});}catch(e){copyLink()}}var cbtn=d.createElement('button');cbtn.id='__ngaCopy';cbtn.textContent='复制二维码';cbtn.onclick=copyImg;d.body.appendChild(cbtn);function watchQr(){try{cbtn.style.display=qrEl()?'block':'none'}catch(e){}setTimeout(watchQr,500);}watchQr();var bar=d.createElement('div');bar.id='__ngaBar';function paint(m){var as=bar.querySelectorAll('a');for(var i=0;i<as.length;i++){as[i].className=(as[i].getAttribute('data-m')===m?'on':'');}}function go(m){paint(m);if(m==='cookie'){toast('Cookie 登录在 App 侧完成：关闭此页后展开「用 Cookie 登录」→ 使用本地 Cookie。');return;}try{if(m==='sms')w._smsLoginUI();else if(m==='qr')w._qrLoginUI();else w._loginUI()}catch(e){}}function mk(t,m){var a=d.createElement('a');a.textContent=t;a.setAttribute('data-m',m);a.onclick=function(){go(m)};return a;}bar.appendChild(mk('短信','sms'));bar.appendChild(mk('扫码','qr'));bar.appendChild(mk('密码','pwd'));bar.appendChild(mk('Cookie','cookie'));d.body.appendChild(bar);d.body.style.paddingTop='52px';function skinBar(){var els=d.querySelectorAll('div');for(var i=0;i<els.length;i++){var el=els[i];var bg=(el.style&&el.style.backgroundColor)||'';if(bg.indexOf('rgb(')===0){var p=bg.slice(4,-1).split(',');var r=parseInt(p[0],10)||0,g=parseInt(p[1],10)||0,b=parseInt(p[2],10)||0;if(b>g+20&&b>r+20&&b>80){el.style.backgroundColor='#ededed';el.style.color='#111';}}}}skinBar();window.__ngaUIReady=1;paint('sms');try{if(typeof w._smsLoginUI==='function')w._smsLoginUI();}catch(e){}return 'mnga-ok';}catch(e){return 'noiff';}})()";

    /** LumaGA INIT_SCRIPT：viewport 禁缩放 + 显式 html 高度 + 奶油底 */
    private static final String INIT_JS =
        "(function(){" +
        "var v=document.querySelector('meta[name=\"viewport\"]');" +
        "if(v){v.setAttribute('content','width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no')}" +
        "else{var m=document.createElement('meta');m.name='viewport';" +
        "m.content='width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no';document.head.appendChild(m)}" +
        "document.documentElement.style.height=window.innerHeight+'px';" +
        "document.body.style.backgroundColor='rgb(255,246,223)';" +
        "return 'init-ok';})()";

    private final Activity act;
    private final WebView host;
    private final Handler ui = new Handler(Looper.getMainLooper());

    private Dialog dialog;
    private WebView loginWebView;
    private boolean resolved = false;
    private Thread pollThread;
    private Runnable hideRetry;
    private int hideTries = 0;

    public NgaLoginBridge(Activity activity, WebView hostWebView) {
        this.act = activity;
        this.host = hostWebView;
    }

    /* ---------------- JS 可调用入口 ---------------- */

    /** 通道心跳：JS 用它判断原生通道是否真的可用 */
    @JavascriptInterface
    public String ping() {
        return "nga-login-bridge/3";
    }

    /* ---------------- 状态栏 ----------------
     * 网页把当前标题栏的实际背景色传进来（换皮肤也准），原生同步状态栏颜色，
     * 并按亮度自动切换深/浅图标 —— 不会出现「状态栏灰一块、标题栏米白」的色差。
     */
    @JavascriptInterface
    public void setStatusBarColor(final String hex) {
        ui.post(() -> {
            try {
                int c = android.graphics.Color.parseColor(hex);
                android.view.Window w = act.getWindow();
                w.setStatusBarColor(c);
                if (android.os.Build.VERSION.SDK_INT >= 23) {
                    double lum = (0.299 * android.graphics.Color.red(c)
                            + 0.587 * android.graphics.Color.green(c)
                            + 0.114 * android.graphics.Color.blue(c)) / 255.0;
                    android.view.View dv = w.getDecorView();
                    int vis = dv.getSystemUiVisibility();
                    if (lum > 0.62) vis |= android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                    else vis &= ~android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                    dv.setSystemUiVisibility(vis);
                }
            } catch (Throwable ignored) {}
        });
    }

    /* ---------------- 系统通知 ----------------
     * WebView 退到后台后定时器会被系统冻结，光靠网页轮询「有人回复我」经常来不及提醒。
     * JS 在页面不可见时把提醒交到这里，由原生发一条真正的状态栏通知；
     * 点通知回到 App 时，MainActivity 会把 tid/pid/page 回传给网页并直接跳到那一楼。
     */
    @JavascriptInterface
    public void notifyMessage(String title, String body, String payloadJson) {
        try {
            android.app.NotificationManager nm =
                    (android.app.NotificationManager) act.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            final String CH = "nga_msg";
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                android.app.NotificationChannel ch = new android.app.NotificationChannel(
                        CH, "回复与私信", android.app.NotificationManager.IMPORTANCE_DEFAULT);
                ch.setDescription("有人回复、引用或私信你时提醒");
                nm.createNotificationChannel(ch);
            }
            android.content.Intent it = new android.content.Intent(act, MainActivity.class);
            it.setAction("com.ngalive.mobile.OPEN_NOTI");
            it.putExtra("nga_noti", payloadJson == null ? "" : payloadJson);
            it.addFlags(android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP
                    | android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int flags = android.app.PendingIntent.FLAG_UPDATE_CURRENT;
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M) {
                flags |= android.app.PendingIntent.FLAG_IMMUTABLE;
            }
            android.app.PendingIntent pi = android.app.PendingIntent.getActivity(
                    act, (int) (System.currentTimeMillis() % 100000), it, flags);

            android.app.Notification.Builder b = (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O)
                    ? new android.app.Notification.Builder(act, CH)
                    : new android.app.Notification.Builder(act);
            b.setSmallIcon(android.R.drawable.stat_notify_chat)
                    .setContentTitle(title == null ? "Angalia Mobile" : title)
                    .setContentText(body == null ? "" : body)
                    .setStyle(new android.app.Notification.BigTextStyle().bigText(body == null ? "" : body))
                    .setAutoCancel(true)
                    .setContentIntent(pi);
            nm.notify((int) (System.currentTimeMillis() % 100000), b.build());
        } catch (Throwable ignored) {}
    }

    /** 打开官方登录页；结果通过 window.__ngaLoginResult / __ngaLoginCancel 回传 */
    @JavascriptInterface
    public void openLogin() {
        ui.post(this::showLoginDialog);
    }

    /** 关掉可能还开着的登录页 */
    @JavascriptInterface
    public void closeLogin() {
        ui.post(() -> {
            try {
                if (dialog != null && dialog.isShowing()) dialog.dismiss();
            } catch (Exception ignored) {}
        });
    }

    /** 当前 WebView Cookie 罐子（调试 / 兜底用） */
    @JavascriptInterface
    public String currentCookie() {
        try {
            String ck = CookieManager.getInstance().getCookie("https://bbs.nga.cn/");
            return ck == null ? "" : ck;
        } catch (Exception e) {
            return "";
        }
    }

    /* ---------------- 原生 HTTP（绕过 WebView 的 CORS 限制） ----------------
     * JS 侧拿不到 Capacitor 的 Http 插件代理（纯脚本页面没有 registerPlugin），
     * 浏览器 fetch 又会因跨域失败（表现就是 status 0 / HTTP 0），
     * 所以网络请求全部走这里：原生 HttpURLConnection，带自定义 UA / Referer / Cookie。
     * 响应以 base64 原始字节回传，由 JS 按 charset（NGA 是 GBK）解码，避免乱码。
     */
    private final java.util.concurrent.ExecutorService httpPool =
            java.util.concurrent.Executors.newFixedThreadPool(4);

    @JavascriptInterface
    public void http(final String reqId, final String method, final String url,
                     final String headersJson, final String body, final boolean bodyIsBase64) {
        httpPool.submit(() -> {
            JSONObject out = new JSONObject();
            java.net.HttpURLConnection conn = null;
            try {
                java.net.URL u = new java.net.URL(url);
                String proto = u.getProtocol();
                if (!"https".equalsIgnoreCase(proto) && !"http".equalsIgnoreCase(proto)) {
                    throw new Exception("不支持的协议：" + proto);
                }
                conn = (java.net.HttpURLConnection) u.openConnection();
                conn.setRequestMethod((method == null || method.isEmpty()) ? "GET" : method.toUpperCase());
                conn.setConnectTimeout(20000);
                conn.setReadTimeout(35000);
                conn.setInstanceFollowRedirects(true);
                /* 不主动要压缩，避免拿到 gzip 二进制还要解 */
                conn.setRequestProperty("Accept-Encoding", "identity");
                if (headersJson != null && headersJson.length() > 0) {
                    JSONObject hs = new JSONObject(headersJson);
                    java.util.Iterator<String> it = hs.keys();
                    while (it.hasNext()) {
                        String k = it.next();
                        try {
                            conn.setRequestProperty(k, hs.optString(k));
                        } catch (Exception ignored) {}
                    }
                }
                if (body != null && body.length() > 0 && !"GET".equalsIgnoreCase(method)) {
                    conn.setDoOutput(true);
                    byte[] data = bodyIsBase64
                            ? android.util.Base64.decode(body, android.util.Base64.DEFAULT)
                            : body.getBytes("UTF-8");
                    conn.getOutputStream().write(data);
                    conn.getOutputStream().flush();
                }
                int code = conn.getResponseCode();
                java.io.InputStream is = (code >= 400) ? conn.getErrorStream() : conn.getInputStream();
                byte[] buf = readAll(is);
                out.put("status", code);
                String ct = conn.getContentType();
                out.put("ct", ct == null ? "" : ct);
                out.put("b64", android.util.Base64.encodeToString(buf, android.util.Base64.NO_WRAP));

                StringBuilder sc = new StringBuilder();
                java.util.Map<String, java.util.List<String>> hf = conn.getHeaderFields();
                if (hf != null) {
                    for (java.util.Map.Entry<String, java.util.List<String>> e : hf.entrySet()) {
                        if (e.getKey() != null && "set-cookie".equalsIgnoreCase(e.getKey())) {
                            for (String v : e.getValue()) {
                                if (sc.length() > 0) sc.append("\n");
                                sc.append(v);
                            }
                        }
                    }
                }
                out.put("setCookie", sc.toString());
            } catch (Exception e) {
                try {
                    out.put("status", 0);
                    out.put("error", String.valueOf(e.getMessage()));
                    out.put("b64", "");
                    out.put("ct", "");
                    out.put("setCookie", "");
                } catch (Exception ignored) {}
            } finally {
                if (conn != null) {
                    try { conn.disconnect(); } catch (Exception ignored) {}
                }
            }
            callJs("window.__ngaHttpResult&&window.__ngaHttpResult("
                    + JSONObject.quote(reqId) + "," + out.toString() + ")");
        });
    }

    private static byte[] readAll(java.io.InputStream is) throws java.io.IOException {
        if (is == null) return new byte[0];
        java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
        byte[] b = new byte[8192];
        int n;
        while ((n = is.read(b)) > 0) bo.write(b, 0, n);
        try { is.close(); } catch (Exception ignored) {}
        return bo.toByteArray();
    }

    /* ---------------- 登录弹窗 ---------------- */

    private void showLoginDialog() {
        if (dialog != null && dialog.isShowing()) {
            toast("登录页已打开");
            return;
        }
        resolved = false;
        final Context ctx = act;

        try {
            LinearLayout root = new LinearLayout(ctx);
            root.setOrientation(LinearLayout.VERTICAL);
            root.setBackgroundColor(Color.rgb(242, 244, 246));

            LinearLayout bar = new LinearLayout(ctx);
            bar.setOrientation(LinearLayout.HORIZONTAL);
            bar.setBackgroundColor(Color.rgb(46, 109, 164));
            bar.setGravity(Gravity.CENTER_VERTICAL | Gravity.END);
            root.addView(bar, new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, px(ctx, 48)));

            WebView wv = new WebView(ctx);
            loginWebView = wv;
            root.addView(wv, new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.MATCH_PARENT, 1f));

            Button close = barBtn(ctx, "✕ 关闭");
            close.setOnClickListener(v -> {
                try { if (dialog != null) dialog.dismiss(); } catch (Exception ignored) {}
            });
            bar.addView(close);

            Button reload = barBtn(ctx, "⟳ 换验证码");
            reload.setOnClickListener(v -> wv.loadUrl(LOGIN_URL));
            bar.addView(reload);

            CookieManager cm = CookieManager.getInstance();
            cm.setAcceptCookie(true);
            cm.setAcceptThirdPartyCookies(wv, true);

            WebSettings s = wv.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);
            s.setJavaScriptCanOpenWindowsAutomatically(true);
            s.setSupportZoom(false);
            s.setBuiltInZoomControls(false);
            s.setDisplayZoomControls(false);
            s.setTextZoom(100);
            s.setCacheMode(WebSettings.LOAD_NO_CACHE);

            /* v1.1.18：短信登录的人机验证是腾讯云 TCaptcha 滑块（官方页动态加载
               turing.captcha.qcloud.com/TCaptcha.js）。TCaptcha 风控会把带 "; wv)"
               的 WebView UA 判成风险环境，滑块转圈后直接报「人机验证失败」。
               这里把 wv 标记抹掉，登录页按普通 Chrome 手机浏览器参与风控。 */
            try {
                String ua = s.getUserAgentString();
                if (ua != null && ua.contains("; wv)")) {
                    s.setUserAgentString(ua.replace("; wv)", ")"));
                }
            } catch (Exception ignored) {}

            /* v1.0.10：官方页自己会弹 alert()/confirm()（如「登录成功 是否返回首页」）。
               裸 WebChromeClient 的系统默认弹窗在国产 ROM 上被拉成近全屏巨型白框，
               改用公共的紧凑弹窗客户端 JsDialogWebChromeClient。 */
            wv.setWebChromeClient(new JsDialogWebChromeClient());

            dialog = new Dialog(ctx, android.R.style.Theme_Black_NoTitleBar_Fullscreen);
            dialog.setContentView(root);
            dialog.setOnDismissListener(d -> {
                stopPoll();
                stopHideRetry();
                if (!resolved) {
                    resolved = true;
                    callJs("window.__ngaLoginCancel&&window.__ngaLoginCancel()");
                }
                dialog = null;
                loginWebView = null;
            });

            wv.setWebViewClient(new WebViewClient() {
                @Override
                public void onPageFinished(WebView view, String url) {
                    if (url == null || !url.contains("nuke.php") || !url.contains("__lib=login")) return;
                    ui.postDelayed(() -> {
                        if (dialog == null || !dialog.isShowing()) return;
                        view.evaluateJavascript(INIT_JS, null);
                        /* v1.0.30：覆写页面 alert 为页内浮层，系统默认框没机会弹 */
                        view.evaluateJavascript(JsDialogWebChromeClient.DIALOG_OVERRIDE_JS, null);
                        startHideRetry(view);
                    }, 1000);
                }
            });

            dialog.show();

            /* 从干净 Cookie 罐子开始，避免残留 guest 身份干扰 */
            try {
                cm.removeAllCookies(null);
                cm.removeSessionCookies(null);
                cm.flush();
            } catch (Exception ignored) {}

            /* 等 WebView 首次布局测量完成再加载，防 iframe 按 0 高度排版 */
            wv.post(() -> {
                if (dialog != null && dialog.isShowing()) wv.loadUrl(LOGIN_URL);
            });

            startPoll();
        } catch (Exception e) {
            resolved = true;
            callJs("window.__ngaLoginResult&&window.__ngaLoginResult({ok:false,error:"
                    + JSONObject.quote("无法打开登录页：" + e.getMessage()) + "})");
        }
    }

    /* ---------- HIDE 脚本重试 ---------- */
    private void startHideRetry(WebView wv) {
        stopHideRetry();
        hideTries = 0;
        final WebView w = wv;
        hideRetry = new Runnable() {
            @Override
            public void run() {
                if (dialog == null || !dialog.isShowing()) return;
                w.evaluateJavascript(JsDialogWebChromeClient.DIALOG_OVERRIDE_JS + QR_FIX_JS, r -> {
                    if (r != null && r.contains("mnga-ok")) return;
                    if (++hideTries < 60) ui.postDelayed(hideRetry, 500);
                });
            }
        };
        ui.postDelayed(hideRetry, 500);
    }

    private void stopHideRetry() {
        if (hideRetry != null) {
            ui.removeCallbacks(hideRetry);
            hideRetry = null;
        }
    }

    /* ---------- 登录 Cookie 轮询 ---------- */
    private void startPoll() {
        stopPoll();
        pollThread = new Thread(() -> {
            while (!Thread.currentThread().isInterrupted()) {
                try {
                    Thread.sleep(500);
                } catch (InterruptedException e) {
                    return;
                }
                if (dialog == null || !dialog.isShowing()) return;
                String ck = CookieManager.getInstance().getCookie("https://bbs.nga.cn/");
                if (TextUtils.isEmpty(ck)) continue;
                if (!ck.contains("ngaPassportUid") || !ck.contains("ngaPassportCid")) continue;
                Matcher m = GUEST_UID.matcher(ck);
                if (m.find()) continue; /* guest 临时身份不算登录 */

                final String cookie = ck;
                ui.post(() -> {
                    if (resolved) return;
                    resolved = true;
                    callJs("window.__ngaLoginResult&&window.__ngaLoginResult({ok:true,cookie:"
                            + JSONObject.quote(cookie) + "})");
                    stopPoll();
                    stopHideRetry();
                    if (dialog != null) {
                        try { dialog.dismiss(); } catch (Exception ignored) {}
                    }
                });
                return;
            }
        });
        pollThread.start();
    }

    private void stopPoll() {
        if (pollThread != null) {
            pollThread.interrupt();
            pollThread = null;
        }
    }

    /* ---------------- 图片保存 / 分享（长图转发） ---------------- */

    /**
     * 保存 PNG 到相册（Android 10+ 走 MediaStore，可在相册/Pictures 里看到）。
     * 返回 "ok:描述" 或 "err:原因"。
     */
    @JavascriptInterface
    public String saveImage(String base64, String name) {
        try {
            byte[] data = android.util.Base64.decode(
                    base64 == null ? "" : base64.replaceAll("^data:[^;]+;base64,", ""),
                    android.util.Base64.DEFAULT);
            if (data.length == 0) return "err:图片数据为空";
            String fileName = (name == null || name.trim().isEmpty())
                    ? ("Angalia-" + System.currentTimeMillis() + ".png") : name;

            if (android.os.Build.VERSION.SDK_INT >= 29) {
                android.content.ContentValues cv = new android.content.ContentValues();
                cv.put(android.provider.MediaStore.Images.Media.DISPLAY_NAME, fileName);
                cv.put(android.provider.MediaStore.Images.Media.MIME_TYPE, "image/png");
                cv.put(android.provider.MediaStore.Images.Media.RELATIVE_PATH,
                        android.os.Environment.DIRECTORY_PICTURES + "/Angalia");
                cv.put(android.provider.MediaStore.Images.Media.IS_PENDING, 1);
                android.net.Uri uri = act.getContentResolver()
                        .insert(android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv);
                if (uri == null) return "err:无法写入相册";
                java.io.OutputStream os = act.getContentResolver().openOutputStream(uri);
                if (os == null) return "err:无法写入相册";
                os.write(data);
                os.close();
                cv.clear();
                cv.put(android.provider.MediaStore.Images.Media.IS_PENDING, 0);
                act.getContentResolver().update(uri, cv, null, null);
                return "ok:相册 / Pictures/Angalia/" + fileName;
            }

            /* Android 9 及以下：写应用外部目录（无需额外权限） */
            java.io.File dir = new java.io.File(act.getExternalFilesDir(null), "Pictures");
            if (!dir.exists() && !dir.mkdirs()) return "err:无法创建目录";
            java.io.File out = new java.io.File(dir, fileName);
            java.io.FileOutputStream fos = new java.io.FileOutputStream(out);
            fos.write(data);
            fos.close();
            return "ok:" + out.getAbsolutePath();
        } catch (Exception e) {
            return "err:" + (e.getMessage() == null ? e.toString() : e.getMessage());
        }
    }

    /**
     * 打标签备份：把 JSON 文本写进公共「下载 / Download」目录。
     * Capacitor 的 Filesystem 插件在 targetSdk 34 下不认 Downloads 目录
     * （原生 getDirectory 只有 DOCUMENTS/CACHE/EXTERNAL…），所以走 MediaStore 自己写。
     * 返回 "ok:内部存储/Download/文件名" 或 "err:原因"。
     */
    @JavascriptInterface
    public String saveTextToDownload(String name, String text) {
        try {
            String fileName = (name == null || name.trim().isEmpty())
                    ? ("navega-" + System.currentTimeMillis() + ".json") : name;
            byte[] data = (text == null ? "" : text).getBytes("UTF-8");
            if (data.length == 0) return "err:内容为空";

            if (android.os.Build.VERSION.SDK_INT >= 29) {
                android.content.ContentValues cv = new android.content.ContentValues();
                cv.put(android.provider.MediaStore.Downloads.DISPLAY_NAME, fileName);
                cv.put(android.provider.MediaStore.Downloads.MIME_TYPE, "application/json");
                cv.put(android.provider.MediaStore.Downloads.RELATIVE_PATH,
                        android.os.Environment.DIRECTORY_DOWNLOADS);
                cv.put(android.provider.MediaStore.Downloads.IS_PENDING, 1);
                android.net.Uri uri = act.getContentResolver()
                        .insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                if (uri == null) return "err:无法写入 Download";
                java.io.OutputStream os = act.getContentResolver().openOutputStream(uri);
                if (os == null) return "err:无法写入 Download";
                os.write(data);
                os.close();
                cv.clear();
                cv.put(android.provider.MediaStore.Downloads.IS_PENDING, 0);
                act.getContentResolver().update(uri, cv, null, null);
                return "ok:内部存储/Download/" + fileName;
            }

            /* Android 9 及以下：应用外部目录（无需额外权限） */
            java.io.File dir = new java.io.File(act.getExternalFilesDir(null), "Download");
            if (!dir.exists() && !dir.mkdirs()) return "err:无法创建目录";
            java.io.File out = new java.io.File(dir, fileName);
            java.io.FileOutputStream fos = new java.io.FileOutputStream(out);
            fos.write(data);
            fos.close();
            return "ok:" + out.getAbsolutePath();
        } catch (Exception e) {
            return "err:" + (e.getMessage() == null ? e.toString() : e.getMessage());
        }
    }

    /**
     * 分享 PNG：优先直连 targetPkg（微信 com.tencent.mm），失败则弹系统分享面板。
     * 结果通过 window.__ngaShareResult({ok, error}) 回传。
     */
    @JavascriptInterface
    public void shareImage(final String base64, final String name, final String targetPkg) {
        new Thread(() -> {
            String err = null;
            java.io.File file = null;
            try {
                byte[] data = android.util.Base64.decode(
                        base64 == null ? "" : base64.replaceAll("^data:[^;]+;base64,", ""),
                        android.util.Base64.DEFAULT);
                if (data.length == 0) throw new Exception("图片数据为空");
                String fileName = (name == null || name.trim().isEmpty())
                        ? ("Angalia-" + System.currentTimeMillis() + ".png") : name;
                java.io.File dir = new java.io.File(act.getCacheDir(), "share");
                if (!dir.exists() && !dir.mkdirs()) throw new Exception("无法创建缓存目录");
                file = new java.io.File(dir, fileName);
                java.io.FileOutputStream fos = new java.io.FileOutputStream(file);
                fos.write(data);
                fos.close();
            } catch (Exception e) {
                err = e.getMessage() == null ? e.toString() : e.getMessage();
            }
            final String fErr = err;
            final java.io.File fFile = file;
            ui.post(() -> {
                if (fErr != null) {
                    callJs("window.__ngaShareResult&&window.__ngaShareResult({ok:false,error:" + JSONObject.quote(fErr) + "})");
                    return;
                }
                try {
                    android.net.Uri uri = androidx.core.content.FileProvider.getUriForFile(
                            act, act.getPackageName() + ".fileprovider", fFile);
                    android.content.Intent send = new android.content.Intent(android.content.Intent.ACTION_SEND);
                    send.setType("image/png");
                    send.putExtra(android.content.Intent.EXTRA_STREAM, uri);
                    send.putExtra(android.content.Intent.EXTRA_TEXT, "来自 Angalia Mobile 的帖子分享");
                    send.addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION);

                    boolean done = false;
                    if (targetPkg != null && !targetPkg.isEmpty()) {
                        try {
                            android.content.Intent direct = new android.content.Intent(send);
                            direct.setPackage(targetPkg);
                            direct.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                            act.startActivity(direct);
                            done = true;
                        } catch (Exception ignore) { done = false; }
                    }
                    if (!done) {
                        android.content.Intent chooser =
                                android.content.Intent.createChooser(send, "分享到");
                        chooser.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                        act.startActivity(chooser);
                    }
                    callJs("window.__ngaShareResult&&window.__ngaShareResult({ok:true})");
                } catch (Exception e) {
                    String m = e.getMessage() == null ? e.toString() : e.getMessage();
                    callJs("window.__ngaShareResult&&window.__ngaShareResult({ok:false,error:" + JSONObject.quote(m) + "})");
                }
            });
        }).start();
    }

    /** 把 PNG 放进系统剪贴板（原生通道，WebView 的 ClipboardItem 在安卓上常不可用） */
    @JavascriptInterface
    public String copyImage(String base64) {
        try {
            byte[] data = android.util.Base64.decode(
                    base64 == null ? "" : base64.replaceAll("^data:[^;]+;base64,", ""),
                    android.util.Base64.DEFAULT);
            java.io.File dir = new java.io.File(act.getCacheDir(), "share");
            if (!dir.exists() && !dir.mkdirs()) return "err:无法创建缓存目录";
            java.io.File f = new java.io.File(dir, "clip-" + System.currentTimeMillis() + ".png");
            java.io.FileOutputStream fos = new java.io.FileOutputStream(f);
            fos.write(data);
            fos.close();
            android.net.Uri uri = androidx.core.content.FileProvider.getUriForFile(
                    act, act.getPackageName() + ".fileprovider", f);
            android.content.ClipboardManager cm = (android.content.ClipboardManager)
                    act.getSystemService(Context.CLIPBOARD_SERVICE);
            android.content.ClipData clip =
                    android.content.ClipData.newUri(act.getContentResolver(), "Angalia Mobile", uri);
            cm.setPrimaryClip(clip);
            return "ok";
        } catch (Exception e) {
            return "err:" + (e.getMessage() == null ? e.toString() : e.getMessage());
        }
    }

    /* ---------------- 工具 ---------------- */

    private void callJs(String js) {
        try {
            host.post(() -> {
                try {
                    host.evaluateJavascript(js, null);
                } catch (Exception ignored) {}
            });
        } catch (Exception ignored) {}
    }

    private void toast(String msg) {
        try {
            android.widget.Toast.makeText(act, msg, android.widget.Toast.LENGTH_SHORT).show();
        } catch (Exception ignored) {}
    }

    private Button barBtn(Context ctx, String text) {
        Button b = new Button(ctx);
        b.setText(text);
        b.setAllCaps(false);
        b.setTextColor(Color.WHITE);
        b.setBackgroundColor(Color.TRANSPARENT);
        b.setPadding(px(ctx, 10), 0, px(ctx, 10), 0);
        return b;
    }

    private static int px(Context c, int dp) {
        return Math.round(dp * c.getResources().getDisplayMetrics().density);
    }
}
