package com.dramaflow.app;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.WebResourceResponse;
import android.window.OnBackInvokedDispatcher;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;
import java.util.HashSet;
import java.util.Set;

/**
 * Drama Flow : application Android autonome.
 * Les écrans de Drama Flow sont embarqués DANS l’application (dossier assets/www) : rien n’est chargé
 * depuis un navigateur ni depuis le site. Seules les données (Supabase) et les vidéos passent par internet.
 * Les écrans sont servis sous l’adresse https://<site>/ pour garder la même session, les mêmes liens
 * et les mêmes retours de paiement que le site.
 */
public class MainActivity extends Activity {
    private static final int FILE_REQUEST = 41;
    private static final int STORAGE_REQUEST = 42;
    private static final int BG = 0xFF0B0A0F;
    /** Liens qui s’ouvrent dans l’application concernée plutôt que dans Drama Flow. */
    private static final Set<String> EXTERNAL_HOSTS = new HashSet<>(Arrays.asList(
            "wa.me", "api.whatsapp.com", "chat.whatsapp.com", "web.whatsapp.com",
            "facebook.com", "www.facebook.com", "m.facebook.com", "fb.me", "messenger.com", "m.me",
            "t.me", "telegram.me", "twitter.com", "x.com", "instagram.com", "www.instagram.com",
            "tiktok.com", "www.tiktok.com", "youtube.com", "www.youtube.com", "youtu.be",
            "play.google.com", "maps.google.com"));

    private WebView web;
    private FrameLayout root;
    private String host;
    private ValueCallback<Uri[]> fileCallback;
    private View fullView;
    private WebChromeClient.CustomViewCallback fullCallback;
    private boolean shown;
    private DownloadManager.Request pendingDownload;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        host = getString(R.string.app_host);
        getWindow().setStatusBarColor(BG);
        getWindow().setNavigationBarColor(BG);

        root = new FrameLayout(this);
        if (Build.VERSION.SDK_INT >= 35) {
            // Android 15+ : l’application occupe tout l’écran ; on laisse la place des barres système et du clavier
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        root.setBackgroundColor(Color.TRANSPARENT);
        web = new WebView(this);
        web.setBackgroundColor(BG);
        web.setVisibility(View.INVISIBLE);                 // le logo de démarrage reste visible jusqu’au chargement
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);        // le son des épisodes démarre tout seul
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setSupportZoom(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setUserAgentString(s.getUserAgentString() + " DramaFlowApp/" + BuildConfigVersion.name(this));
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);

        web.addJavascriptInterface(new Bridge(), "DFAndroid");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        web.setDownloadListener(new Downloads());
        if (Build.VERSION.SDK_INT >= 24) {
            // Anciennes versions (service worker du site) : leurs requêtes reçoivent aussi les écrans embarqués
            ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) { return local(request); }
            });
        }
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        }

        web.postDelayed(this::reveal, 6000);                 // réseau lent : jamais bloqué sur le logo
        if (state != null) web.restoreState(state);
        else web.loadUrl(startUrl(getIntent()));
    }

    private void reveal() {
        if (shown || web == null) return;
        shown = true;
        web.setVisibility(View.VISIBLE);
        getWindow().setBackgroundDrawable(new ColorDrawable(BG));
    }

    private String startUrl(Intent intent) {
        String u = linkUrl(intent);
        return u != null ? u : getString(R.string.launch_url);
    }

    /** Adresse à ouvrir pour un lien reçu : lien du site, ou retour de la connexion Google (dramaflow://auth). */
    private String linkUrl(Intent intent) {
        Uri data = intent != null ? intent.getData() : null;
        if (data == null) return null;
        if ("https".equals(data.getScheme()) && host.equalsIgnoreCase(data.getHost())) return data.toString();
        if ("dramaflow".equals(data.getScheme()) && "auth".equals(data.getHost())) {
            // La session (jetons) est dans la partie # ou ? : transmise telle quelle à la page de connexion du site
            String q = data.getEncodedQuery(), f = data.getEncodedFragment();
            return "https://" + host + "/connexion?oauth=1" + (q != null ? "&" + q : "") + (f != null ? "#" + f : "");
        }
        return null;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String u = linkUrl(intent);
        if (u != null) web.loadUrl(u);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.onPause();
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onDestroy() {
        if (web != null) { web.stopLoading(); web.destroy(); }
        super.onDestroy();
    }

    @Override
    public void onBackPressed() { goBack(); }                // Android 12 et moins (13+ : rappel ci-dessus)

    private void goBack() {
        if (fullView != null) { hideFull(); return; }
        if (web.canGoBack()) { web.goBack(); return; }
        finish();
    }

    // ------------------------------------------------------------------ écrans embarqués
    private static final Map<String, String> TYPES = new HashMap<>();
    static {
        String[][] t = {{"html", "text/html"}, {"js", "text/javascript"}, {"mjs", "text/javascript"}, {"css", "text/css"},
                {"json", "application/json"}, {"webmanifest", "application/manifest+json"}, {"svg", "image/svg+xml"},
                {"png", "image/png"}, {"jpg", "image/jpeg"}, {"jpeg", "image/jpeg"}, {"webp", "image/webp"},
                {"gif", "image/gif"}, {"ico", "image/x-icon"}, {"woff2", "font/woff2"}, {"woff", "font/woff"},
                {"ttf", "font/ttf"}, {"txt", "text/plain"}, {"mp3", "audio/mpeg"}, {"wasm", "application/wasm"}};
        for (String[] x : t) TYPES.put(x[0], x[1]);
    }

    /** Fichier d’écran embarqué pour une adresse https://<site>/… ; null = passe par internet (APK, infos de version…). */
    private WebResourceResponse local(WebResourceRequest req) {
        if (req == null || !"GET".equalsIgnoreCase(req.getMethod())) return null;
        Uri u = req.getUrl();
        if (u == null || !"https".equals(u.getScheme()) || !host.equalsIgnoreCase(u.getHost())) return null;
        String path = u.getPath() == null || u.getPath().isEmpty() ? "/" : u.getPath();
        if (path.contains("..")) return null;
        int slash = path.lastIndexOf('/'), dot = path.lastIndexOf('.');
        String file = dot > slash ? path.substring(1) : "index.html";     // sans extension : une page de l’application
        String ext = file.substring(file.lastIndexOf('.') + 1).toLowerCase();
        try {
            InputStream in = getAssets().open("www/" + file);
            String type = TYPES.containsKey(ext) ? TYPES.get(ext) : "application/octet-stream";
            boolean text = type.startsWith("text/") || type.contains("json") || type.contains("javascript") || type.contains("svg");
            Map<String, String> h = new HashMap<>();
            h.put("Cache-Control", "no-cache");
            h.put("Access-Control-Allow-Origin", "*");
            return new WebResourceResponse(type, text ? "utf-8" : null, 200, "OK", h, in);
        } catch (IOException e) {
            return null;
        }
    }

    // ------------------------------------------------------------------ navigation
    private boolean handle(Uri uri) {
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase();
        if (scheme.equals("http") || scheme.equals("https")) {
            String h = uri.getHost() == null ? "" : uri.getHost().toLowerCase();
            String path = uri.getPath() == null ? "" : uri.getPath().toLowerCase();
            if (path.endsWith(".mp4") || path.endsWith(".apk") || h.endsWith(".b-cdn.net")) { download(uri.toString(), null, null); return true; }
            if (EXTERNAL_HOSTS.contains(h)) { openOutside(uri); return true; }
            return false;                                   // le site, la connexion et les pages de paiement restent dans l’application
        }
        if (scheme.equals("intent")) {
            try {
                Intent i = Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME);
                if (i.resolveActivity(getPackageManager()) != null) { startActivity(i); return true; }
                String fallback = i.getStringExtra("browser_fallback_url");
                if (fallback != null) web.loadUrl(fallback);
            } catch (Exception ignored) { }
            return true;
        }
        openOutside(uri);                                   // tel:, mailto:, whatsapp:, sms:, moyens de paiement…
        return true;
    }

    private void openOutside(Uri uri) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); }
        catch (ActivityNotFoundException e) { Toast.makeText(this, "Aucune application pour ouvrir ce lien", Toast.LENGTH_SHORT).show(); }
    }

    private class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) { return local(request); }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) { return handle(request.getUrl()); }

        @SuppressWarnings("deprecation")
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) { return handle(Uri.parse(url)); }

        /** Première image de la page prête : on retire l’écran de démarrage sans attendre la fin du chargement. */
        @Override
        public void onPageCommitVisible(WebView view, String url) { reveal(); }

        @Override
        public void onPageFinished(WebView view, String url) {
            reveal();
            CookieManager.getInstance().flush();
        }
    }

    // ------------------------------------------------------------------ fichiers, plein écran
    private class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            try {
                Intent i = params.createIntent();
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                startActivityForResult(Intent.createChooser(i, "Choisir un fichier"), FILE_REQUEST);
            } catch (ActivityNotFoundException e) {
                fileCallback = null;
                return false;
            }
            return true;
        }

        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            if (fullView != null) { callback.onCustomViewHidden(); return; }
            fullView = view;
            fullCallback = callback;
            root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            web.setVisibility(View.GONE);
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
            if (Build.VERSION.SDK_INT >= 30 && getWindow().getInsetsController() != null) {
                getWindow().getInsetsController().hide(WindowInsets.Type.systemBars());
                getWindow().getInsetsController().setSystemBarsBehavior(android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR);
        }

        @Override
        public void onHideCustomView() { hideFull(); }
    }

    private void hideFull() {
        if (fullView == null) return;
        root.removeView(fullView);
        fullView = null;
        web.setVisibility(View.VISIBLE);
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        if (Build.VERSION.SDK_INT >= 30 && getWindow().getInsetsController() != null)
            getWindow().getInsetsController().show(WindowInsets.Type.systemBars());
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        if (fullCallback != null) { fullCallback.onCustomViewHidden(); fullCallback = null; }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != FILE_REQUEST || fileCallback == null) return;
        Uri[] result = null;
        if (resultCode == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int n = data.getClipData().getItemCount();
                result = new Uri[n];
                for (int i = 0; i < n; i++) result[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) {
                result = new Uri[]{data.getData()};
            }
        }
        fileCallback.onReceiveValue(result);
        fileCallback = null;
    }

    // ------------------------------------------------------------------ téléchargements
    private class Downloads implements DownloadListener {
        @Override
        public void onDownloadStart(String url, String userAgent, String disposition, String mime, long length) {
            if (url.startsWith("blob:") || url.startsWith("data:")) return;   // gérés par la page via DFAndroid.saveChunk
            download(url, disposition, mime);
        }
    }

    private void download(String url, String disposition, String mime) {
        try {
            String name = URLUtil.guessFileName(url, disposition, mime);
            boolean video = (mime != null && mime.startsWith("video/")) || name.toLowerCase().endsWith(".mp4");
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            r.setTitle(name);
            r.setDescription("Drama Flow");
            if (mime != null) r.setMimeType(mime);
            String cookies = CookieManager.getInstance().getCookie(url);
            if (cookies != null) r.addRequestHeader("Cookie", cookies);
            r.addRequestHeader("User-Agent", web.getSettings().getUserAgentString());
            r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            r.setDestinationInExternalPublicDir(video ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_DOWNLOADS,
                    (video ? "Drama Flow/" : "") + name);
            if (Build.VERSION.SDK_INT < 29 && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                pendingDownload = r;
                requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, STORAGE_REQUEST);
                return;
            }
            enqueue(r);
        } catch (Exception e) {
            Toast.makeText(this, "Téléchargement impossible", Toast.LENGTH_LONG).show();
        }
    }

    private void enqueue(DownloadManager.Request r) {
        if (Build.VERSION.SDK_INT < 29) r.allowScanningByMediaScanner();
        DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
        dm.enqueue(r);
        Toast.makeText(this, "Téléchargement lancé : suivez-le dans les notifications", Toast.LENGTH_LONG).show();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == STORAGE_REQUEST && pendingDownload != null) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) enqueue(pendingDownload);
            else Toast.makeText(this, "Autorisez le stockage pour enregistrer les vidéos", Toast.LENGTH_LONG).show();
            pendingDownload = null;
        }
    }

    // ------------------------------------------------------------------ pont avec la page
    private class Bridge {
        @JavascriptInterface
        public String version() { return BuildConfigVersion.name(MainActivity.this); }

        /** Ouvre une adresse dans le navigateur du téléphone (Google refuse les connexions dans une WebView). */
        @JavascriptInterface
        public void openExternal(String url) {
            if (url == null || !url.startsWith("https://")) return;
            runOnUiThread(() -> openOutside(Uri.parse(url)));
        }

        @JavascriptInterface
        public void share(String title, String text, String url) {
            String body = ((text == null ? "" : text) + " " + (url == null ? "" : url)).trim();
            Intent i = new Intent(Intent.ACTION_SEND);
            i.setType("text/plain");
            if (title != null && !title.isEmpty()) i.putExtra(Intent.EXTRA_SUBJECT, title);
            i.putExtra(Intent.EXTRA_TEXT, body);
            runOnUiThread(() -> startActivity(Intent.createChooser(i, "Partager")));
        }

        /** Fichier créé dans la page (épisode filigrané) : reçu par morceaux puis rangé dans la galerie. */
        @JavascriptInterface
        public void saveChunk(String id, String name, String mime, String base64, boolean last) {
            try {
                File tmp = new File(getCacheDir(), "dl-" + id.replaceAll("[^A-Za-z0-9-]", ""));
                try (FileOutputStream out = new FileOutputStream(tmp, true)) { out.write(Base64.decode(base64, Base64.DEFAULT)); }
                if (!last) return;
                String safe = name == null || name.trim().isEmpty() ? "Drama Flow.mp4" : name.replaceAll("[\\\\/:*?\"<>|]", "_");
                boolean ok = toGallery(tmp, safe, mime == null || mime.isEmpty() ? "video/mp4" : mime);
                tmp.delete();
                runOnUiThread(() -> Toast.makeText(MainActivity.this,
                        ok ? "✓ Enregistré dans la galerie (Films › Drama Flow)" : "Enregistrement impossible", Toast.LENGTH_LONG).show());
            } catch (Exception e) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "Enregistrement impossible", Toast.LENGTH_LONG).show());
            }
        }
    }

    private boolean toGallery(File src, String name, String mime) {
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                ContentResolver cr = getContentResolver();
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/Drama Flow");
                Uri uri = cr.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, v);
                if (uri == null) return false;
                try (OutputStream out = cr.openOutputStream(uri); InputStream in = new FileInputStream(src)) { copy(in, out); }
                return true;
            }
            if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, STORAGE_REQUEST));
                return false;
            }
            File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES), "Drama Flow");
            if (!dir.exists() && !dir.mkdirs()) return false;
            File dest = new File(dir, name);
            try (InputStream in = new FileInputStream(src); OutputStream out = new FileOutputStream(dest)) { copy(in, out); }
            sendBroadcast(new Intent(Intent.ACTION_MEDIA_SCANNER_SCAN_FILE, Uri.fromFile(dest)));
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private static void copy(InputStream in, OutputStream out) throws java.io.IOException {
        byte[] buf = new byte[256 * 1024];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
    }
}
