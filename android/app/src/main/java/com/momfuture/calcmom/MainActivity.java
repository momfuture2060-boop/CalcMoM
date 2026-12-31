package com.momfuture.calcmom;

import android.app.Activity;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.print.PrintManager;
import android.util.Base64;
import android.webkit.*;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import androidx.webkit.WebViewAssetLoader;
import java.io.File;
import java.io.FileOutputStream;

/** غلاف يعرض تطبيق CalcMoM ويضيف ما لا يوفره WebView: المشاركة والطباعة وحفظ الملفات. */
public class MainActivity extends Activity {
    private static final int PICK = 1;
    private WebView web;
    private ValueCallback<Uri[]> picker;

    private static final String BRIDGE =
        "(function(){if(window.__bridge)return;window.__bridge=1;"
      + "function send(b,n,t){return new Promise(function(ok,no){var r=new FileReader();"
      + "r.onload=function(){Android.shareFile(String(r.result).split(',')[1]||'',n,b.type||'application/octet-stream',t||n);ok();};"
      + "r.onerror=no;r.readAsDataURL(b);});}"
      + "navigator.canShare=function(){return true;};"
      + "navigator.share=function(d){if(d.files&&d.files.length)return send(d.files[0],d.files[0].name,d.title);"
      + "Android.shareText(d.text||'',d.title||'');return Promise.resolve();};"
      + "var click=HTMLAnchorElement.prototype.click;"
      + "HTMLAnchorElement.prototype.click=function(){var n=this.download;"
      + "if(n&&this.href.indexOf('blob:')===0){fetch(this.href).then(function(r){return r.blob();}).then(function(b){send(b,n);});return;}"
      + "click.call(this);};"
      + "window.print=function(){Android.print(document.title);"
      + "setTimeout(function(){window.dispatchEvent(new Event('afterprint'));},1000);};"
      + "})();";

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        web.addJavascriptInterface(new Bridge(), "Android");

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
            .build();
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return loader.shouldInterceptRequest(r.getUrl());
            }
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if ("appassets.androidplatform.net".equals(r.getUrl().getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (Exception ignored) { }
                return true;
            }
            @Override
            public void onPageFinished(WebView v, String url) {
                v.evaluateJavascript(BRIDGE, null);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (picker != null) picker.onReceiveValue(null);
                picker = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT)
                    .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try { startActivityForResult(i, PICK); }
                catch (Exception e) { picker = null; return false; }
                return true;
            }
        });
        web.loadUrl("https://appassets.androidplatform.net/assets/www/index.html");
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req != PICK || picker == null) return;
        picker.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data));
        picker = null;
    }

    private class Bridge {
        @JavascriptInterface
        public void shareText(String text, String title) {
            Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain")
                .putExtra(Intent.EXTRA_TEXT, text).putExtra(Intent.EXTRA_SUBJECT, title);
            startActivity(Intent.createChooser(i, title));
        }

        @JavascriptInterface
        public void shareFile(String base64, String name, String mime, String title) {
            try {
                File dir = new File(getCacheDir(), "shared");
                dir.mkdirs();
                File f = new File(dir, new File(name).getName());
                try (FileOutputStream out = new FileOutputStream(f)) {
                    out.write(Base64.decode(base64, Base64.DEFAULT));
                }
                Uri uri = FileProvider.getUriForFile(MainActivity.this, "com.momfuture.calcmom.files", f);
                Intent i = new Intent(Intent.ACTION_SEND).setType(mime)
                    .putExtra(Intent.EXTRA_STREAM, uri).putExtra(Intent.EXTRA_SUBJECT, title)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                i.setClipData(ClipData.newRawUri(title, uri));
                startActivity(Intent.createChooser(i, title));
            } catch (Exception e) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "تعذّرت مشاركة الملف", Toast.LENGTH_LONG).show());
            }
        }

        @JavascriptInterface
        public void print(String title) {
            runOnUiThread(() -> {
                PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                pm.print(title, web.createPrintDocumentAdapter(title), null);
            });
        }
    }
}
