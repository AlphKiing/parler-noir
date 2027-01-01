package app.classeur;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.OutputStream;

/** Affiche l'appli web Classeur : elle se met donc à jour sans réinstaller l'APK. */
public class MainActivity extends Activity {
  static final String HOME = "https://alphkiing.github.io/parler-noir/classeur/";
  static final int CAMERA = 1, PICK = 2, SAVE = 3;
  // Une WebView ne sait pas télécharger un fichier créé par la page : on garde le Blob et on le passe à Android.
  static final String HOOK = "(function(){if(window.__cl)return;window.__cl=1;var m={},o=URL.createObjectURL,c=HTMLAnchorElement.prototype.click;"
      + "URL.createObjectURL=function(b){var u=o.call(URL,b);if(b instanceof Blob)m[u]=b;return u};"
      + "HTMLAnchorElement.prototype.click=function(){var b=m[this.href],n=this.download;if(!n||!b)return c.call(this);"
      + "delete m[this.href];var r=new FileReader();r.onload=function(){ClasseurAndroid.save(n,b.type,String(r.result).split(',')[1]||'')};r.readAsDataURL(b)}})()";
  // Retour : ferme la fiche ou le scan, sinon revient à la collection, sinon quitte.
  static final String BACK = "(function(){var d=document.querySelector('dialog[open]');if(d){d.close();return 1}"
      + "var h=document.querySelector('#nav [data-go=home]');if(h&&!h.hasAttribute('aria-current')){h.click();return 1}return 0})()";

  WebView web;
  PermissionRequest ask;
  ValueCallback<Uri[]> files;
  byte[] pending;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    web = new WebView(this);
    web.setBackgroundColor(getColor(R.color.bg));
    setContentView(web);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    web.addJavascriptInterface(new Bridge(), "ClasseurAndroid");
    web.setWebViewClient(new Client());
    web.setWebChromeClient(new Chrome());
    web.loadUrl(HOME);
  }

  class Client extends WebViewClient {
    @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
      if (r.getUrl().toString().startsWith(HOME)) return false;
      if (r.isForMainFrame() && "https".equals(r.getUrl().getScheme())) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (ActivityNotFoundException e) { toast("Aucun navigateur pour ouvrir ce lien."); }
      }
      return true;
    }
    @Override public void onPageFinished(WebView v, String url) { if (url.startsWith(HOME)) v.evaluateJavascript(HOOK, null); }
    @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
      if (!r.isForMainFrame()) return;
      v.loadDataWithBaseURL(null, "<meta name=viewport content='width=device-width'><body style='font:18px sans-serif;background:#f6f4ee;color:#17140c;padding:30vh 28px;text-align:center'><h2>Pas de connexion</h2><p>Classeur a besoin d’Internet pour sa première ouverture.</p><p><a style='display:inline-block;background:#ffd02b;color:#17140c;padding:14px 26px;border-radius:28px;text-decoration:none;font-weight:bold' href='" + HOME + "'>Réessayer</a></p>", "text/html", "utf-8", null);
    }
  }

  class Chrome extends WebChromeClient {
    @Override public void onPermissionRequest(PermissionRequest r) {
      boolean video = false;
      for (String x : r.getResources()) if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(x)) video = true;
      if (!video || !HOME.startsWith(r.getOrigin().toString())) { r.deny(); return; }
      if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) grant(r);
      else { ask = r; requestPermissions(new String[] { Manifest.permission.CAMERA }, CAMERA); }
    }
    @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
      if (files != null) files.onReceiveValue(null);
      files = cb;
      String[] t = p.getAcceptTypes();
      boolean image = t != null && t.length > 0 && t[0].startsWith("image");
      Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(image ? "image/*" : "*/*");
      try { startActivityForResult(i, PICK); return true; } catch (ActivityNotFoundException e) { files = null; return false; }
    }
  }

  static void grant(PermissionRequest r) { r.grant(new String[] { PermissionRequest.RESOURCE_VIDEO_CAPTURE }); }

  @Override public void onRequestPermissionsResult(int code, String[] p, int[] res) {
    if (code != CAMERA || ask == null) return;
    if (res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED) grant(ask); else ask.deny();
    ask = null;
  }

  class Bridge {
    @JavascriptInterface public void save(final String name, final String type, String b64) {
      final byte[] data = Base64.decode(b64, Base64.DEFAULT);
      runOnUiThread(new Runnable() { @Override public void run() {
        pending = data;
        String mime = type == null || type.isEmpty() ? "application/octet-stream" : type.split(";")[0];
        try { startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE, name), SAVE); }
        catch (ActivityNotFoundException e) { pending = null; toast("Impossible d’enregistrer un fichier sur cet appareil."); }
      } });
    }
  }

  @Override protected void onActivityResult(int code, int result, Intent d) {
    Uri u = result == RESULT_OK && d != null ? d.getData() : null;
    if (code == PICK && files != null) { files.onReceiveValue(u == null ? null : new Uri[] { u }); files = null; }
    if (code == SAVE) {
      if (u != null && pending != null) {
        try (OutputStream o = getContentResolver().openOutputStream(u)) { o.write(pending); toast("Fichier enregistré."); }
        catch (Exception e) { toast("L’enregistrement a échoué."); }
      }
      pending = null;
    }
  }

  @Override public void onBackPressed() {
    web.evaluateJavascript(BACK, new ValueCallback<String>() { @Override public void onReceiveValue(String v) { if (!"1".equals(v)) moveTaskToBack(true); } });
  }
  @Override protected void onPause() { super.onPause(); web.onPause(); }
  @Override protected void onResume() { super.onResume(); web.onResume(); }
  @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }
  void toast(String t) { Toast.makeText(this, t, Toast.LENGTH_LONG).show(); }
}
