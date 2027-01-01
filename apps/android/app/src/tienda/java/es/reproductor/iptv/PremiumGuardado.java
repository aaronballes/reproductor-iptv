package es.reproductor.iptv;

import android.content.Context;
import android.content.SharedPreferences;

/**
 * Lo que el aparato recuerda de Premium, igual para Google Play y Amazon: si está comprado y por dónde
 * van los 7 días de prueba. Así funciona también sin conexión.
 */
final class PremiumGuardado {
    static final long PRUEBA_MS = 7L * 24 * 60 * 60 * 1000;
    /** Tiempo que la tienda tiene que llevar diciendo que no hay compra antes de quitar Premium. */
    static final long GRACIA_MS = 3L * 24 * 60 * 60 * 1000;
    private static final String PREFS = "premium";
    /** Ya lo usan las versiones publicadas: no se puede cambiar de nombre. */
    private static final String COMPRADO = "comprado";
    /** Desde cuándo la tienda no encuentra la compra (no existe si la encuentra). */
    private static final String VACIO = "vacio";
    private static final String INICIO = "inicio";
    /** Última hora vista durante la prueba. */
    private static final String ULTIMO = "ultimo";
    private static final long MINUTO = 60_000;

    private PremiumGuardado() {
    }

    private static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean comprado(Context c) {
        return prefs(c).getBoolean(COMPRADO, false);
    }

    static void comprar(Context c) {
        prefs(c).edit().putBoolean(COMPRADO, true).remove(VACIO).apply();
    }

    /** Se ha devuelto el dinero: Premium se quita ya. */
    static void quitar(Context c) {
        prefs(c).edit().putBoolean(COMPRADO, false).remove(VACIO).apply();
    }

    /**
     * La tienda ha contestado que esta cuenta no tiene la compra. Puede ser una devolución, pero también
     * que se acaba de pagar y aún no lo sabe, o que ha perdido sus datos: a quien ha pagado no se le
     * quita por una respuesta suelta, solo si lo sigue diciendo pasados unos días.
     */
    static void noEncontrada(Context c) {
        if (!comprado(c)) return;
        long ahora = System.currentTimeMillis();
        long desde = prefs(c).getLong(VACIO, 0);
        if (desde == 0 || ahora < desde) prefs(c).edit().putLong(VACIO, ahora).apply();
        else if (ahora - desde >= GRACIA_MS) quitar(c);
    }

    /**
     * Hasta cuándo dura la prueba: 7 días desde que se instaló la app. Si el reloj del aparato se
     * atrasa, los días ya gastados no vuelven; si se adelanta por error, al corregirlo vuelven los que
     * quedaban.
     */
    static synchronized long finPrueba(Context c) {
        SharedPreferences p = prefs(c);
        long ahora = System.currentTimeMillis();
        long inicio = p.getLong(INICIO, 0);
        long ultimo = p.getLong(ULTIMO, 0);
        if (inicio == 0) {
            try {
                inicio = c.getPackageManager().getPackageInfo(c.getPackageName(), 0).firstInstallTime;
            } catch (Exception e) {
                return 0;
            }
            // Se instaló con el reloj adelantado: cuenta desde ahora.
            if (inicio > ahora) inicio = ahora;
            ultimo = 0;
        }
        boolean atrasado = ahora < ultimo;
        if (atrasado) inicio -= ultimo - ahora;
        long fin = inicio + PRUEBA_MS;
        if (ahora < fin && (atrasado || ahora - ultimo >= MINUTO)) {
            p.edit().putLong(INICIO, inicio).putLong(ULTIMO, ahora).apply();
        }
        return fin;
    }

    /** ¿Se puede usar ahora lo de Premium? (Comprado o en los días de prueba.) */
    static boolean activo(Context c) {
        return comprado(c) || System.currentTimeMillis() < finPrueba(c);
    }
}
