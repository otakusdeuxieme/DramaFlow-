package com.dramaflow.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;

/**
 * Notifications du site dans l’application, même fermée : le téléphone relève les nouveaux messages
 * toutes les 15 minutes environ (Android peut espacer davantage pour économiser la batterie)
 * et les affiche comme de vraies notifications. Aucun service extérieur ni compte Firebase nécessaire.
 */
public class NotifyJob extends JobService {
    static final int JOB_ID = 7301;
    private static final String CHANNEL = "nouveautes";
    private static final String ON = "on", CHOSEN = "chosen", ASKED = "asked";

    private volatile Thread worker;

    // ------------------------------------------------------------------ réglages de l’appareil
    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("df_notify", MODE_PRIVATE); }

    /** Identifiant secret de l’appareil, fabriqué une seule fois et jamais sauvegardé dans le nuage. */
    static synchronized String token(Context c) {
        File f = new File(c.getNoBackupFilesDir(), "df-device");
        try (InputStream in = new FileInputStream(f)) {
            String t = new String(read(in), StandardCharsets.UTF_8).trim();
            if (t.matches("[0-9a-f]{64}")) return t;
        } catch (Exception ignored) { }
        byte[] raw = new byte[32];
        new SecureRandom().nextBytes(raw);
        StringBuilder b = new StringBuilder();
        for (byte x : raw) b.append(String.format("%02x", x & 0xff));
        try (OutputStream out = new FileOutputStream(f)) { out.write(b.toString().getBytes(StandardCharsets.UTF_8)); } catch (Exception ignored) { }
        return b.toString();
    }

    static boolean permitted(Context c) {
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        return c.getSystemService(NotificationManager.class).areNotificationsEnabled();
    }

    static void asked(Context c) { prefs(c).edit().putBoolean(ASKED, true).apply(); }

    /** « on » activées · « off » coupées par le membre · « new » jamais demandées · « denied » bloquées dans les réglages. */
    static String status(MainActivity a) {
        SharedPreferences p = prefs(a);
        if (!permitted(a)) {
            boolean canAsk = Build.VERSION.SDK_INT >= 33
                    && a.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                    && (!p.getBoolean(ASKED, false) || a.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS));
            if (!canAsk) return "denied";
            return p.getBoolean(ASKED, false) ? "off" : "new";
        }
        if (p.getBoolean(ON, false)) return "on";
        return p.getBoolean(CHOSEN, false) ? "off" : "new";
    }

    /** Active la relève automatique ; à la première activation, un message de confirmation arrive tout de suite. */
    static void enable(Context c) {
        boolean first = !prefs(c).getBoolean(ON, false);
        prefs(c).edit().putBoolean(ON, true).putBoolean(CHOSEN, true).apply();
        JobScheduler js = c.getSystemService(JobScheduler.class);
        if (js.getPendingJob(JOB_ID) == null) {
            js.schedule(new JobInfo.Builder(JOB_ID, new ComponentName(c, NotifyJob.class))
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPeriodic(15 * 60 * 1000L)
                    .setPersisted(true)                                      // reprend après un redémarrage du téléphone
                    .build());
        }
        Context app = c.getApplicationContext();
        if (first) new Thread(() -> pull(app)).start();
    }

    static void disable(Context c) {
        prefs(c).edit().putBoolean(ON, false).putBoolean(CHOSEN, true).apply();
        c.getSystemService(JobScheduler.class).cancel(JOB_ID);
    }

    // ------------------------------------------------------------------ relève en arrière-plan
    @Override
    public boolean onStartJob(JobParameters params) {
        worker = new Thread(() -> { pull(getApplicationContext()); jobFinished(params, false); });
        worker.start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        Thread w = worker;
        if (w != null) w.interrupt();
        return false;                                                         // la prochaine relève périodique suffit
    }

    /** Demande les nouveaux messages au serveur et les affiche. Sans réseau : réessai à la relève suivante. */
    private static void pull(Context c) {
        if (!prefs(c).getBoolean(ON, false) || !permitted(c)) return;
        HttpURLConnection h = null;
        try {
            h = (HttpURLConnection) new URL(c.getString(R.string.supabase_url) + "/rest/v1/rpc/pull_app_notifications").openConnection();
            h.setConnectTimeout(15000);
            h.setReadTimeout(20000);
            h.setRequestMethod("POST");
            h.setDoOutput(true);
            h.setRequestProperty("apikey", c.getString(R.string.supabase_public_key));
            h.setRequestProperty("Content-Type", "application/json");
            try (OutputStream out = h.getOutputStream()) {
                out.write(new JSONObject().put("p_token", token(c)).toString().getBytes(StandardCharsets.UTF_8));
            }
            if (h.getResponseCode() != 200) return;
            JSONArray items;
            try (InputStream in = h.getInputStream()) {
                items = new JSONObject(new String(read(in), StandardCharsets.UTF_8)).optJSONArray("items");
            }
            for (int i = 0; items != null && i < items.length(); i++) show(c, items.getJSONObject(i));
        } catch (Exception ignored) {
        } finally {
            if (h != null) h.disconnect();
        }
    }

    @SuppressWarnings("deprecation")
    private static void show(Context c, JSONObject n) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Nouveautés et messages", NotificationManager.IMPORTANCE_DEFAULT));
            b = new Notification.Builder(c, CHANNEL);
        } else b = new Notification.Builder(c);
        String body = n.optString("body"), link = n.optString("link", "/");
        int id = (int) (n.optLong("id") % Integer.MAX_VALUE);
        // Lien du site : ouvert dans l’application ; autre adresse : dans le navigateur du téléphone
        boolean outside = link.startsWith("https://") && !link.startsWith("https://" + c.getString(R.string.app_host) + "/");
        String url = link.startsWith("https://") ? link : "https://" + c.getString(R.string.app_host) + (link.startsWith("/") ? link : "/notifications");
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (!outside) i.setClass(c, MainActivity.class);
        b.setSmallIcon(R.drawable.ic_notification)
                .setColor(0xFFE50914)
                .setContentTitle(n.optString("title"))
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setAutoCancel(true)
                .setContentIntent(PendingIntent.getActivity(c, id, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        nm.notify(id, b.build());
    }

    private static byte[] read(InputStream in) throws java.io.IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        return out.toByteArray();
    }
}
