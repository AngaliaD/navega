package com.ngalive.mobile;

import android.app.Dialog;
import android.content.Context;
import android.graphics.Color;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.view.Gravity;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Angalia Mobile 官方登录插件 —— 逐条对齐 LumaGA LoginSheet.kt 的实现：
 *  1. 全屏弹窗内嵌独立 WebView，加载 NGA 官方登录页（账号密码 + 验证码等全部官方流程）
 *  2. 登录前清空 Cookie（clearLoginCookies：removeAllCookies + removeSessionCookies + flush）
 *  3. WebView 开 JS + domStorage + 第三方 Cookie
 *  4. 注入 INIT_SCRIPT：viewport 禁缩放 + <html> 显式像素高度（修复 NGA 登录 iframe
 *     百分比高度在 WebView 尺寸为 0 时塌缩成空白的官方已知问题）+ 奶油色背景
 *  5. 注入 QR_FIX 脚本（最多重试 60 次 × 500ms）：固定到「APP 扫码登录」页、
 *     隐藏密码登录入口与第三方图标、覆写 _btnon/_btnoff 治扫码按钮周期性闪烁
 *  6. WebChromeClient 让官方页 alert()/confirm() 正常弹出
 *  7. 每 500ms 轮询 CookieManager，拿到真实登录 Cookie
 *     （ngaPassportUid + ngaPassportCid，uid 非 guest 开头）即回传给 JS
 */
@CapacitorPlugin(name = "NgaLogin")
public class NgaLoginPlugin extends Plugin {

    private static final String LOGIN_URL =
            "https://bbs.nga.cn/nuke.php?__lib=login&__act=account&login";
    private static final Pattern GUEST_UID = Pattern.compile("ngaPassportUid=guest[^;]*");

    /**
     * v1.0.31：二维码登录固定页（替代原「自动切密码登录」的 HIDE_ELEMENT_JS）。
     * 1) 治本修「使用APP扫码登录」按钮每 3 秒闪一下：account_copy.html 的扫码轮询
     *    setInterval(qrcheck,3000) 每次先 _off()（grayscale+0.5 透明）收到响应再 _on()
     *    恢复，产生周期性视觉跳变。这里覆写 _btnon/_btnoff，只保留 _ready 语义，
     *    去掉 filter/opacity 跳变；并对已创建的扫码按钮逐个重新绑定。
     * 2) 强制进入二维码登录 UI：WebView UA 带 android 但不是官方 App（__client&32
     *    不成立），页面默认走 _loginUI() 密码表单；受限制账号只能扫码/短信登录，
     *    所以直接调 _qrLoginUI() 固定到扫码页。
     * 3) 隐藏「使用密码登录」入口与第三方图标（a[title]），页面固定为扫码登录。
     */
    private static final String QR_FIX_JS =
        /* v1.0.32：开头加分号——前一段 DIALOG_OVERRIDE_JS 以 IIFE 结尾，直接拼接会把本脚本
         * 当成对返回值字符串的调用而抛 TypeError，导致整个二维码修复从未执行（v1.0.31 教训）*/
        ";(function(){" +
        "var iff=document.getElementById('iff');" +
        "if(!iff||!iff.contentDocument)return 'noiff';" +
        "var d=iff.contentDocument,w=iff.contentWindow;" +
        "if(!d||!w)return 'noiff';" +
        "try{" +
        "w._btnon=function(x){if(x)w.alert(x);this._ready=1};" +
        "w._btnoff=function(){this._ready=0};" +
        "}catch(e){}" +
        "var qrOn=false,pwGone=false;" +
        "try{" +
        "var as=d.getElementsByTagName('a');" +
        "for(var i=0;i<as.length;i++){" +
        "var a=as[i],t=(a.textContent||'');" +
        "if(a.title){a.style.display='none';continue}" +
        "if(t.indexOf('密码登录')!==-1){a.style.display='none';pwGone=true}" +
        "else if(t.indexOf('扫码登录')!==-1&&(a._on||a._off)){qrOn=true;" +
        "a._on=function(x){if(x)w.alert(x);this._ready=1};" +
        "a._off=function(){this._ready=0};" +
        "}" +
        "}" +
        "}catch(e){}" +
        "if(!qrOn&&(!window.__ngaQrN||window.__ngaQrN<5)){window.__ngaQrN=(window.__ngaQrN||0)+1;try{w._qrLoginUI&&w._qrLoginUI()}catch(e){}}" +
        "if(pwGone)return 'mnga-ok';" +
        "return 'wait';})()";

    /** LumaGA INIT_SCRIPT：viewport 禁缩放 + 显式 html 高度防 iframe 塌缩 + 奶油背景 */
    private static final String INIT_JS =
        "(function(){" +
        "var v=document.querySelector('meta[name=\"viewport\"]');" +
        "if(v){v.setAttribute('content','width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no')}" +
        "else{var m=document.createElement('meta');m.name='viewport';" +
        "m.content='width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no';document.head.appendChild(m)}" +
        "document.documentElement.style.height=window.innerHeight+'px';" +
        "document.body.style.backgroundColor='rgb(255,246,223)';" +
        "return 'init-ok';})()";

    private Dialog dialog;
    private WebView loginWebView;
    private boolean resolved = false;
    private Thread pollThread;
    private final Handler ui = new Handler(Looper.getMainLooper());

    @PluginMethod
    public void openLogin(final PluginCall call) {
        if (dialog != null && dialog.isShowing()) {
            JSObject r = new JSObject();
            r.put("cancelled", true);
            r.put("error", "登录页已打开，请先完成或关闭它");
            call.resolve(r);
            return;
        }
        resolved = false;
        final Context ctx = getContext();

        ui.post(() -> {
            try {
                /* 根布局：上=工具条(关闭/刷新)，下=登录 WebView */
                LinearLayout root = new LinearLayout(ctx);
                root.setOrientation(LinearLayout.VERTICAL);
                root.setBackgroundColor(Color.rgb(242, 244, 246));

                LinearLayout bar = new LinearLayout(ctx);
                bar.setOrientation(LinearLayout.HORIZONTAL);
                bar.setBackgroundColor(Color.rgb(46, 109, 164));
                bar.setGravity(Gravity.CENTER_VERTICAL | Gravity.END);
                LinearLayout.LayoutParams barLp = new LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT, px(ctx, 48));
                root.addView(bar, barLp);

                WebView wv = new WebView(ctx);
                loginWebView = wv;
                LinearLayout.LayoutParams wvLp = new LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT,
                        LinearLayout.LayoutParams.MATCH_PARENT, 1f);
                root.addView(wv, wvLp);

                Button close = barBtn(ctx, "✕ 关闭");
                close.setOnClickListener(v -> {
                    if (dialog != null) dialog.dismiss();
                });
                bar.addView(close);

                Button reload = barBtn(ctx, "⟳ 刷新/换验证码");
                reload.setOnClickListener(v -> wv.loadUrl(LOGIN_URL));
                bar.addView(reload);

                /* Cookie 配置（LumaGA：开 cookie + 第三方 cookie） */
                CookieManager cm = CookieManager.getInstance();
                cm.setAcceptCookie(true);
                cm.setAcceptThirdPartyCookies(wv, true);

                WebSettings s = wv.getSettings();
                s.setJavaScriptEnabled(true);
                s.setDomStorageEnabled(true);
                s.setSupportZoom(false);
                s.setBuiltInZoomControls(false);
                s.setDisplayZoomControls(false);
                s.setTextZoom(100);

                /* v1.1.18：同 NgaLoginBridge —— 抹掉 "; wv)" 让 TCaptcha 滑块风控放行 */
                try {
                    String ua = s.getUserAgentString();
                    if (ua != null && ua.contains("; wv)")) {
                        s.setUserAgentString(ua.replace("; wv)", ")"));
                    }
                } catch (Exception ignored) {}

                wv.setWebChromeClient(new JsDialogWebChromeClient()); /* v1.0.10：紧凑弹窗，修系统默认框被拉成全屏的问题 */

                dialog = new Dialog(ctx, android.R.style.Theme_Black_NoTitleBar_Fullscreen);
                dialog.setContentView(root);
                dialog.setOnDismissListener(d -> {
                    stopPoll();
                    stopHideRetry();
                    if (!resolved) {
                        resolved = true;
                        JSObject r = new JSObject();
                        r.put("cancelled", true);
                        call.resolve(r);
                    }
                    dialog = null;
                    loginWebView = null;
                });

                wv.setWebViewClient(new WebViewClient() {
                    @Override
                    public void onPageFinished(WebView view, String url) {
                        if (url == null || !url.contains("nuke.php") || !url.contains("__lib=login")) return;
                        /* LumaGA 时序：等 1s → INIT_SCRIPT → 重试 HIDE（60 次 × 500ms） */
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
                /* LumaGA：从干净的 Cookie 罐子开始登录 */
                try {
                    cm.removeAllCookies(null);
                    cm.removeSessionCookies(null);
                    cm.flush();
                } catch (Exception ignored) {}
                /* 等 WebView 完成首次布局测量后再加载，避免页面按 0 高度排版导致 iframe 塌缩 */
                wv.post(() -> {
                    if (dialog != null && dialog.isShowing()) wv.loadUrl(LOGIN_URL);
                });

                startPoll(call);
            } catch (Exception e) {
                JSObject r = new JSObject();
                r.put("cancelled", true);
                r.put("error", "无法打开登录页：" + e.getMessage());
                call.resolve(r);
            }
        });
    }

    /* ---------- HIDE 脚本重试（60 次 × 500ms，成功即停） ---------- */
    private Runnable hideRetry;
    private int hideTries = 0;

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

    /* ---------- 登录 Cookie 轮询（LumaGA：500ms） ---------- */
    private void startPoll(final PluginCall call) {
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
                if (m.find()) continue; /* guest 临时身份，不算登录 */

                final String cookie = ck;
                ui.post(() -> {
                    if (resolved) return;
                    resolved = true;
                    JSObject r = new JSObject();
                    r.put("cookie", cookie);
                    call.resolve(r);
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
