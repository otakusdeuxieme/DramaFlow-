package com.dramaflow.app;

import android.content.Context;

/** Version de l’application (lue dans le paquet installé). */
final class BuildConfigVersion {
    private BuildConfigVersion() { }

    static String name(Context c) {
        try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName; }
        catch (Exception e) { return "2"; }
    }
}
