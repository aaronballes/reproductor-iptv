package android.app;

import android.content.Context;

/** De mentira: el hilo principal es el de la prueba. */
public class Activity extends Context {
    public boolean foco = true;
    public boolean acabando;

    public void runOnUiThread(Runnable r) {
        r.run();
    }

    public boolean hasWindowFocus() {
        return foco;
    }

    public boolean isFinishing() {
        return acabando;
    }
}
