package com.ngalive.mobile;

import android.content.SharedPreferences;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private boolean jsBridgeAttached = false;
    /* 必须用字段持有引用，否则注入对象可能被 GC（Android 对注入对象只持弱引用） */
    private NgaLoginBridge loginBridge;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        /* 顶栏修复：必须在 super.onCreate() 之前把主题切成无标题栏。
         * Manifest 里 activity 主题是 AppTheme.NoActionBarLaunch（启动页主题），
         * 它要靠 SplashScreen 的 postSplashScreenTheme 才切到 NoActionBar，
         * 但 Capacitor 是在 super.onCreate() 之后才 setTheme —— AppCompat 建窗口
         * 装饰发生在 super 期间，个别机型（Android 15+）会把启动主题的
         * 标题栏（App 名字那条白底栏）显示出来且不再消失。
         * setTheme 不影响系统启动画面（starting window 用 manifest 主题渲染），
         * 所以这里提前切不影响启动页动画，只保证窗口装饰永远无标题栏。 */
        setTheme(R.style.AppTheme_NoActionBar);
        /* 覆盖升级后清一次 WebView 资源缓存。
         * 根因：覆盖安装保留 APP 数据目录，WebView 会命中上一版缓存的 JS/CSS，
         * 导致 APK 是新的、跑的却是旧代码（升级后引用块补齐等修复不生效）。
         * 只在 versionCode 变化时清一次，日常启动不清（无额外开销）。
         * 用 clearCache 只清资源缓存：CookieManager 的登录 Cookie 和 localStorage
         * 里的 nga_cookie / ngaMe 都不受影响，不会掉登录。 */
        clearCacheOnUpgrade();
        super.onCreate(savedInstanceState);
        registerPlugin(NgaLoginPlugin.class);
        attachLoginBridge();
        requestNotiPermission();
        /* 从通知点进来：等网页就绪后直接跳到对应楼层 */
        handleNotiIntent(getIntent());
    }

    /**
     * 覆盖升级检测：versionCode 变化时在页面加载前清一次 WebView 资源缓存。
     * super.onCreate() 之前主 WebView 还没建好，用临时 WebView 调静态方法 clearCache，
     * 清的是全局的 HTTP 缓存目录（对所有 WebView 实例生效），下次加载即为新代码。
     */
    private void clearCacheOnUpgrade() {
        try {
            final String KEY = "nga_last_version_code";
            SharedPreferences sp = getSharedPreferences("nga_upgrade", MODE_PRIVATE);
            int cur = getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
            int last = sp.getInt(KEY, 0);
            if (last == cur) return;                    // 同一版本日常启动：不清，无开销
            /* clearCache 只清资源缓存，不动 CookieManager / localStorage，登录态保留。
             * clearCache 是实例方法且清的是全局缓存目录，用临时 WebView 即可。 */
            WebView tmp = new WebView(this);
            tmp.clearCache(true);
            tmp.destroy();
            sp.edit().putInt(KEY, cur).apply();
        } catch (Throwable ignored) {}
    }

    @Override
    protected void onNewIntent(android.content.Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleNotiIntent(intent);
    }

    /** Android 13+ 需要显式申请通知权限，否则通知会被系统直接丢掉（看起来就是「没有提醒」） */
    private void requestNotiPermission() {
        try {
            if (Build.VERSION.SDK_INT >= 33 &&
                    checkSelfPermission("android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 0x4E47);
            }
        } catch (Throwable ignored) {}
    }

    /** 通知里带的 tid/pid/page 交给网页：__ngaOpenNoti 会打开对应楼层 */
    private void handleNotiIntent(final android.content.Intent intent) {
        if (intent == null) return;
        final String payload = intent.getStringExtra("nga_noti");
        if (payload == null || payload.isEmpty()) return;
        intent.removeExtra("nga_noti");
        final Handler ui = new Handler(Looper.getMainLooper());
        final int[] tries = {0};
        ui.post(new Runnable() {
            @Override
            public void run() {
                try {
                    WebView wv = getBridge() == null ? null : getBridge().getWebView();
                    if (wv != null) {
                        String js = "(function(){try{window.__ngaOpenNoti&&window.__ngaOpenNoti(" +
                                org.json.JSONObject.quote(payload) + ");}catch(e){}})()";
                        wv.evaluateJavascript(js, null);
                        return;
                    }
                } catch (Throwable ignored) {}
                if (++tries[0] < 40) ui.postDelayed(this, 150);
            }
        });
    }

    /**
     * 物理返回键：交给网页决定（帖子→板区→主页→退出），
     * 因为 Capacitor 的 App 插件在纯脚本页面里同样拿不到代理。
     */
    @Override
    public void onBackPressed() {
        try {
            WebView wv = getBridge() == null ? null : getBridge().getWebView();
            if (wv != null) {
                wv.evaluateJavascript(
                    "(function(){try{return window.__ngaBack?String(window.__ngaBack()):'exit';}catch(e){return 'exit';}})()",
                    value -> {
                        if (value == null || value.contains("exit")) finish();
                    });
                return;
            }
        } catch (Exception ignored) {}
        super.onBackPressed();
    }

    /**
     * 主登录通道：Android 原生 JS 接口（addJavascriptInterface）。
     * 不依赖 Capacitor 插件代理注册，网页脚本里 window.NgaNative 一定拿得到。
     * Capacitor 的 WebView 可能晚于 onCreate 就绪，这里重试注入直到成功。
     */
    private void attachLoginBridge() {
        if (jsBridgeAttached) return;
        final Handler ui = new Handler(Looper.getMainLooper());
        final int[] tries = {0};
        Runnable task = new Runnable() {
            @Override
            public void run() {
                if (jsBridgeAttached) return;
                try {
                    WebView wv = getBridge() == null ? null : getBridge().getWebView();
                    if (wv != null) {
                        loginBridge = new NgaLoginBridge(MainActivity.this, wv);
                        wv.addJavascriptInterface(loginBridge, "NgaNative");
                        /* v1.26：关掉 WebView 的「越界拉伸 / 回弹」。
                           安卓 12+ 的 WebView 默认带弹性过度滚动，手指在楼层上轻轻拖一下，
                           整屏内容会跟着上下弹动几像素再弹回（看起来像「单个楼层能上下移动」），
                           日常滑动时也很干扰。OVER_SCROLL_NEVER 彻底关掉这层动效。 */
                        wv.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
                        wv.setHorizontalScrollBarEnabled(false);
                        wv.setVerticalScrollBarEnabled(false);
                        jsBridgeAttached = true;
                        return;
                    }
                } catch (Exception ignored) {}
                if (++tries[0] < 40) ui.postDelayed(this, 50);
            }
        };
        task.run();
    }

    /**
     * 长按选词的精简工具条。
     * WebView 默认给「复制 / 分享 / 全选 / 网页搜索 / ⋮」，点 ⋮ 会弹出一块几乎全白的
     * 浮层（高版本 WebView 的渲染问题），看起来就是「复制弹框上面多出一大块空白」。
     * 这里在 ActionMode 起来后只保留「复制 / 全选」两项：项目少，永远不会出现「更多」
     * 面板，而这两项的点按仍然由 WebView 自己处理，复制行为不受影响。
     */
    @Override
    public void onActionModeStarted(android.view.ActionMode mode) {
        super.onActionModeStarted(mode);
        try {
            android.view.Menu m = mode.getMenu();
            if (m == null || m.size() == 0) return;
            for (int i = m.size() - 1; i >= 0; i--) {
                android.view.MenuItem it = m.getItem(i);
                CharSequence cs = it == null ? null : it.getTitle();
                String title = cs == null ? "" : cs.toString();
                if (title.contains("复制") || title.contains("全选")) continue;
                m.removeItem(it.getItemId());
            }
        } catch (Throwable ignored) {}
    }
}
