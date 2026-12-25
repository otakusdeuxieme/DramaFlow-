package com.dramaflow.app;

import android.Manifest;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.widget.Toast;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * Dramaflow : application Android Capacitor. Les écrans sont embarqués dans l’application
 * (servis par Capacitor sous https://dramaflowbf.cc pour garder la session, les liens et les retours de paiement).
 * Ajouts natifs : galerie, partage, téléchargements, liens externes, pages de paiement gardées dans l’application.
 */
public class MainActivity extends BridgeActivity {
    private static final int STORAGE_REQUEST = 42;
    private static final int NOTIFY_REQUEST = 43;
    /** Liens qui s’ouvrent dans l’application concernée (WhatsApp, TikTok…) plutôt que dans Dramaflow. */
    private static final Set<String> EXTERNAL_HOSTS = new HashSet<>(Arrays.asList(
            "wa.me", "api.whatsapp.com", "chat.whatsapp.com", "web.whatsapp.com",
            "facebook.com", "www.facebook.com", "m.facebook.com", "fb.me", "messenger.com", "m.me",
            "t.me", "telegram.me", "twitter.com", "x.com", "instagram.com", "www.instagram.com",
            "tiktok.com", "www.tiktok.com", "youtube.com", "www.youtube.com", "youtu.be",
            "play.google.com", "maps.google.com", "accounts.google.com"));

    private DownloadManager.Request pendingDownload;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Bridge b = getBridge();
        WebView web = b.getWebView();
        web.getSettings().setMediaPlaybackRequiresUserGesture(false);      // le son des épisodes démarre tout seul
        web.addJavascriptInterface(new NativeBridge(), "DFAndroid");
        web.setDownloadListener((url, ua, disposition, mime, length) -> {
            if (url.startsWith("blob:") || url.startsWith("data:")) return;  // gérés par la page via DFAndroid.saveChunk
            download(url, disposition, mime);
        });
        b.setWebViewClient(new Client(b));
    }

    @Override
    public void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }

    // ------------------------------------------------------------------ navigation
    private class Client extends BridgeWebViewClient {
        Client(Bridge bridge) { super(bridge); }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Boolean r = route(request.getUrl());
            return r != null ? r : super.shouldOverrideUrlLoading(view, request);
        }
    }

    /** true = géré ici ; false = chargé dans l’application ; null = comportement Capacitor. */
    private Boolean route(Uri uri) {
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase();
        String h = uri.getHost() == null ? "" : uri.getHost().toLowerCase();
        String path = uri.getPath() == null ? "" : uri.getPath().toLowerCase();
        if (scheme.equals("http") || scheme.equals("https")) {
            if (path.endsWith(".mp4") || path.endsWith(".apk") || h.endsWith(".b-cdn.net")) { download(uri.toString(), null, null); return true; }
            if (h.equals(getString(R.string.app_host))) return null;          // écrans embarqués (Capacitor)
            if (EXTERNAL_HOSTS.contains(h)) { openOutside(uri); return true; }
            return false;                                                     // pages de paiement : restent dans l’application
        }
        if (scheme.equals("intent")) {
            try {
                Intent i = Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME);
                if (i.resolveActivity(getPackageManager()) != null) { startActivity(i); return true; }
                String fallback = i.getStringExtra("browser_fallback_url");
                if (fallback != null) getBridge().getWebView().loadUrl(fallback);
            } catch (Exception ignored) { }
            return true;
        }
        openOutside(uri);                                                     // tel:, mailto:, whatsapp:, moyens de paiement…
        return true;
    }

    private void openOutside(Uri uri) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); }
        catch (ActivityNotFoundException e) { Toast.makeText(this, "Aucune application pour ouvrir ce lien", Toast.LENGTH_SHORT).show(); }
    }

    // ------------------------------------------------------------------ téléchargements
    private void download(String url, String disposition, String mime) {
        try {
            String name = URLUtil.guessFileName(url, disposition, mime);
            boolean video = (mime != null && mime.startsWith("video/")) || name.toLowerCase().endsWith(".mp4");
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            r.setTitle(name);
            r.setDescription("Dramaflow");
            if (mime != null) r.setMimeType(mime);
            if (name.toLowerCase().endsWith(".apk")) r.setMimeType("application/vnd.android.package-archive");
            String cookies = CookieManager.getInstance().getCookie(url);
            if (cookies != null) r.addRequestHeader("Cookie", cookies);
            // Bunny refuse les téléchargements sans site d’origine
            String host = Uri.parse(url).getHost();
            if (host != null && host.endsWith(".b-cdn.net")) r.addRequestHeader("Referer", "https://" + getString(R.string.app_host) + "/");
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

    @SuppressWarnings("deprecation")
    private void enqueue(DownloadManager.Request r) {
        if (Build.VERSION.SDK_INT < 29) r.allowScanningByMediaScanner();
        DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
        dm.enqueue(r);
        Toast.makeText(this, "Téléchargement lancé : suivez-le dans les notifications", Toast.LENGTH_LONG).show();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == NOTIFY_REQUEST) { NotifyJob.asked(this); notifyAnswer(); return; }
        if (requestCode == STORAGE_REQUEST && pendingDownload != null) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) enqueue(pendingDownload);
            else Toast.makeText(this, "Autorisez le stockage pour enregistrer les vidéos", Toast.LENGTH_LONG).show();
            pendingDownload = null;
        }
    }

    /** Prévient les écrans que le membre a répondu à la demande d’autorisation. */
    private void notifyAnswer() {
        getBridge().getWebView().evaluateJavascript("window.dispatchEvent(new Event('df-notify'))", null);
    }

    // ------------------------------------------------------------------ pont avec les écrans
    private class NativeBridge {
        // Notifications du téléphone (voir NotifyJob)
        @JavascriptInterface
        public String notifyStatus() { return NotifyJob.status(MainActivity.this); }

        @JavascriptInterface
        public String notifyToken() { return NotifyJob.token(MainActivity.this); }

        /** Demande l’autorisation Android si nécessaire ; la réponse arrive par l’évènement « df-notify ». */
        @JavascriptInterface
        public void requestNotify() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFY_REQUEST);
                else notifyAnswer();
            });
        }

        @JavascriptInterface
        public void enableNotify() { NotifyJob.enable(MainActivity.this); }

        @JavascriptInterface
        public void disableNotify() { NotifyJob.disable(MainActivity.this); }

        @JavascriptInterface
        public void openNotifySettings() {
            Intent i = Build.VERSION.SDK_INT >= 26
                    ? new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())
                    : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null));
            runOnUiThread(() -> { try { startActivity(i); } catch (ActivityNotFoundException ignored) { } });
        }

        @JavascriptInterface
        public String version() { return BuildConfigVersion.name(MainActivity.this); }

        /** Ouvre une adresse hors de l’application (connexion Google, téléchargement de la mise à jour). */
        @JavascriptInterface
        public void openExternal(String url) {
            if (url == null || !url.startsWith("https://")) return;
            Uri u = Uri.parse(url);
            String p = u.getPath() == null ? "" : u.getPath().toLowerCase();
            runOnUiThread(() -> { if (p.endsWith(".apk")) download(url, null, null); else openOutside(u); });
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

    @SuppressWarnings("deprecation")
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
