package com.ngalive.mobile;

import android.app.Dialog;
import android.content.Context;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.JsResult;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * v1.0.25：自绘紧凑型 JS 弹窗 WebChromeClient。
 * 裸 WebChromeClient 的系统默认 alert()/confirm() 弹窗在国产 ROM（HyperOS 等）
 * 上会被拉成近全屏巨型白框（登录页「登录成功 是否返回首页」那样）。
 * v1.0.10 用 AlertDialog + setLayout(300dp) 修过一版，但部分 ROM 的主题
 * 仍会无视 setLayout 把窗口撑满。这里彻底不依赖系统主题：自绘一个
 * 固定 280dp 宽、包裹高度的白色圆角面板，窗口背景透明、尺寸写死，
 * 任何 ROM 上都是紧凑居中的小框。登录 WebView 与插件通道共用。
 */
public class JsDialogWebChromeClient extends WebChromeClient {

    /**
     * v1.0.30：登录页 alert 釜底抽薪（对齐 LumaGA LoginSheet.kt 的做法）。
     * 部分机型的系统默认 JS alert 弹窗会带 favicon 且被 ROM 拉成近全屏大框，
     * 自绘 WebChromeClient 在个别路径上拦不到。这里直接覆写页面（含 iframe）
     * 的 window.alert：原生弹窗根本没有机会触发，alert 一律渲染成页面内
     * HTML 浮层（紧凑白卡 + 遮罩），任何 WebView / 任何 ROM 都拉不大。
     * confirm/prompt 需要同步返回值，不能异步覆写，仍走本类的自绘弹窗。
     * 注入点：NgaLoginBridge / NgaLoginPlugin 的 onPageFinished + 重试循环。
     */
    public static final String DIALOG_OVERRIDE_JS =
        "(function(){" +
        "function install(win){" +
        "if(!win||win.__ngaDlgOK)return;" +
        "win.__ngaDlgOK=1;" +
        "function dlg(msg,cfg){" +
        "cfg=cfg||{};" +
        "var topDoc=null;" +
        "try{topDoc=win.top.document;}catch(e){}" +
        "var t=(topDoc&&topDoc.body)?topDoc:win.document;" +
        "if(!t||!t.body)return;" +
        "var d=t.createElement('div');" +
        "d.style.cssText='position:fixed;left:0;top:0;right:0;bottom:0;background:rgba(0,0,0,.45);z-index:2147483647;display:flex;align-items:center;justify-content:center;font-family:system-ui,-apple-system,sans-serif';" +
        "var p=t.createElement('div');" +
        "p.style.cssText='background:#fff;border-radius:14px;max-width:340px;width:82%;box-sizing:border-box;padding:20px 18px 8px;box-shadow:0 12px 40px rgba(0,0,0,.25)';" +
        "var h=t.createElement('div');" +
        "h.textContent='来自 NGA';" +
        "h.style.cssText='font-size:16px;font-weight:600;color:#19191a;margin-bottom:10px';" +
        "var m=t.createElement('div');" +
        "m.textContent=msg==null?'':String(msg);" +
        "m.style.cssText='font-size:14px;color:#333;line-height:1.55;white-space:pre-wrap;word-break:break-all;max-height:46vh;overflow:auto;margin-bottom:14px';" +
        "var r=t.createElement('div');" +
        "r.style.cssText='display:flex;justify-content:flex-end;gap:4px';" +
        "var bts=cfg.buttons||[{label:'好',value:null}];" +
        "for(var i=0;i<bts.length;i++){(function(bt){" +
        "var b=t.createElement('div');" +
        "b.textContent=bt.label;" +
        "b.style.cssText='padding:10px 14px;border-radius:10px;font-size:14px;font-weight:600;color:#2e6da4;cursor:pointer;user-select:none';" +
        "b.onmouseenter=function(){b.style.background='#f2f2f2';};" +
        "b.onmouseleave=function(){b.style.background='transparent';};" +
        "b.onclick=function(){if(d.parentNode)d.parentNode.removeChild(d);cfg.done&&cfg.done(bt.value);};" +
        "r.appendChild(b);})(bts[i]);}" +
        "p.appendChild(h);p.appendChild(m);p.appendChild(r);d.appendChild(p);" +
        "t.body.appendChild(d);" +
        "}" +
        "win.alert=function(msg){dlg(msg,null);};" +
        "}" +
        "try{install(window);}catch(e){}" +
        "var fs=window.frames;" +
        "for(var i=0;fs&&i<fs.length;i++){try{install(fs[i]);}catch(e){}}" +
        "return 'dlg-ok';" +
        "})()";

    /** dp → px */
    private static int dp(Context c, int v) {
        return (int) (v * c.getResources().getDisplayMetrics().density + 0.5f);
    }

    private static TextView textButton(Context c, String label, final Runnable onClick) {
        TextView b = new TextView(c);
        b.setText(label);
        b.setTextSize(16);
        b.setTypeface(null, android.graphics.Typeface.BOLD);
        b.setTextColor(Color.rgb(46, 109, 164));
        b.setGravity(Gravity.CENTER);
        b.setPadding(dp(c, 14), dp(c, 8), dp(c, 14), dp(c, 8));
        b.setOnClickListener(v -> onClick.run());
        return b;
    }

    private void jsDialog(Context c, String msg, boolean confirmable, final JsResult result) {
        try {
            final Dialog d = new Dialog(c);
            d.requestWindowFeature(Window.FEATURE_NO_TITLE);

            LinearLayout box = new LinearLayout(c);
            box.setOrientation(LinearLayout.VERTICAL);
            GradientDrawable bg = new GradientDrawable();
            bg.setColor(Color.WHITE);
            bg.setCornerRadius(dp(c, 16));
            box.setBackground(bg);
            int pad = dp(c, 20);
            box.setPadding(pad, pad, pad, dp(c, 6));

            TextView tv = new TextView(c);
            tv.setText(msg == null ? "" : msg);
            tv.setTextSize(15);
            tv.setTextColor(Color.rgb(26, 26, 26));
            tv.setLineSpacing(dp(c, 2), 1f);
            box.addView(tv, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

            LinearLayout btns = new LinearLayout(c);
            btns.setOrientation(LinearLayout.HORIZONTAL);
            btns.setGravity(Gravity.END);
            LinearLayout.LayoutParams blp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            blp.topMargin = dp(c, 16);
            if (confirmable) {
                btns.addView(textButton(c, "取消", () -> {
                    d.dismiss();
                    result.cancel();
                }));
            }
            btns.addView(textButton(c, "确定", () -> {
                d.dismiss();
                result.confirm();
            }));
            box.addView(btns, blp);

            d.setContentView(box);
            d.setCancelable(false);
            Window w = d.getWindow();
            if (w != null) {
                w.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
                w.setLayout(dp(c, 280), ViewGroup.LayoutParams.WRAP_CONTENT);
                w.setGravity(Gravity.CENTER);
            }
            d.show();
        } catch (Exception e) {
            result.cancel();
        }
    }

    @Override
    public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
        jsDialog(view.getContext(), message, false, result);
        return true;
    }

    @Override
    public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
        jsDialog(view.getContext(), message, true, result);
        return true;
    }

    @Override
    public boolean onJsBeforeUnload(WebView view, String url, String message, JsResult result) {
        jsDialog(view.getContext(), message, true, result);
        return true;
    }
}
