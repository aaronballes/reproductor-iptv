package es.reproductor.iptv;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Al encender el aparato o actualizar la app: si «Compartir en la wifi» estaba encendido, sigue, y se
 * vuelven a programar los avisos de programas (Android los olvida al apagarse).
 */
public class Arranque extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        Compartir.recuperar(c);
        Avisos.programar(c);
    }
}
