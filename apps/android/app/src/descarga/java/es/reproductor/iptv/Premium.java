package es.reproductor.iptv;

import android.app.Activity;
import android.content.Context;

/** Versión de Downloader: lo lleva todo desbloqueado. El cobro está en src/play (Google Play) y src/amazon (Amazon). */
final class Premium {
    interface Aviso {
        void estado(String json);
    }

    Premium(Activity activity, Aviso aviso) {
    }

    static boolean activo(Context c) {
        return true;
    }

    /** Vacío: en esta versión no hay nada que comprar. */
    String estado() {
        return "";
    }

    void comprar() {
    }

    void restaurar() {
    }

    void repasar() {
    }

    void cerrar() {
    }
}
