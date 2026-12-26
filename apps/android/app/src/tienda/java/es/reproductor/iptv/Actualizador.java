package es.reproductor.iptv;

import android.app.Activity;
import android.content.Intent;

/**
 * Versiones de tienda (Google Play y Amazon): las actualiza la tienda, así que aquí no se busca ni se instala nada.
 * El actualizador de verdad está en src/descarga (la versión de Downloader).
 */
final class Actualizador {
    static final String ACCION_INSTALADO = "es.reproductor.iptv.INSTALADO";
    static final boolean TIENDA = true;

    interface Aviso {
        void estado(String json);
    }

    Actualizador(Activity activity, Aviso aviso) {
    }

    String estado() {
        return "";
    }

    void comprobar() {
    }

    void buscar() {
    }

    void actualizar() {
    }

    void resultado(Intent intent) {
    }
}
