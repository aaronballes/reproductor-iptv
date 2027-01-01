package android.content;

import android.content.pm.PackageManager;

public class Context {
    public static final int MODE_PRIVATE = 0;
    public static final SharedPreferences PREFS = new SharedPreferences();
    public static final PackageManager PAQUETES = new PackageManager();

    public Context getApplicationContext() {
        return this;
    }

    public SharedPreferences getSharedPreferences(String nombre, int modo) {
        if (!"premium".equals(nombre)) throw new IllegalArgumentException("Nombre cambiado: quien ya pagó lo perdería");
        return PREFS;
    }

    public PackageManager getPackageManager() {
        return PAQUETES;
    }

    public String getPackageName() {
        return "es.teleteca.app";
    }
}
