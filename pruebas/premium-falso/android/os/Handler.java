package android.os;

import java.util.ArrayList;
import java.util.List;

/** De mentira: el tiempo solo pasa cuando la prueba llama a pasar(). */
public class Handler {
    private static final class Tarea {
        Handler de;
        Runnable que;
        long cuando;
    }

    private static final List<Tarea> TAREAS = new ArrayList<>();
    private static long hora;

    public Handler(Looper l) {
    }

    public boolean post(Runnable r) {
        return postDelayed(r, 0);
    }

    public boolean postDelayed(Runnable r, long ms) {
        Tarea t = new Tarea();
        t.de = this;
        t.que = r;
        t.cuando = hora + ms;
        TAREAS.add(t);
        return true;
    }

    public void removeCallbacks(Runnable r) {
        TAREAS.removeIf(t -> t.de == this && t.que == r);
    }

    public void removeCallbacksAndMessages(Object token) {
        TAREAS.removeIf(t -> t.de == this);
    }

    /** Hace lo que toque en los próximos ms, por orden. */
    public static void pasar(long ms) {
        long fin = hora + ms;
        while (true) {
            Tarea sig = null;
            for (Tarea t : TAREAS) if (t.cuando <= fin && (sig == null || t.cuando < sig.cuando)) sig = t;
            if (sig == null) break;
            TAREAS.remove(sig);
            hora = sig.cuando;
            sig.que.run();
        }
        hora = fin;
    }

    public static void vaciar() {
        TAREAS.clear();
    }
}
