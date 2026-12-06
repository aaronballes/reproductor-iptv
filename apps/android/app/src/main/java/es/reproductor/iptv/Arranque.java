package es.reproductor.iptv;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Al encender el aparato o actualizar la app: si «Compartir en la wifi» estaba encendido, sigue. */
public class Arranque extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        Compartir.recuperar(c);
    }
}
