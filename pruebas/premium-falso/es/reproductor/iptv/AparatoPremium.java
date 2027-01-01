package es.reproductor.iptv;

import android.app.Activity;
import android.content.Context;
import android.os.Handler;

import java.util.Map;

/** Lo común de PruebaPremiumPlay y PruebaPremiumAmazon: un aparato de mentira con la app abierta. */
class AparatoPremium {
    static final long DIA = 24L * 60 * 60 * 1000;
    private static int fallos;
    private static int total;

    static Activity app;
    static Premium premium;
    static String ultimo = "";

    /** App instalada hace tantos días (y lo que ya tuviera guardado). */
    static void instalar(double dias) {
        Context.PREFS.datos.clear();
        Context.PAQUETES.instalada = System.currentTimeMillis() - (long) (dias * DIA);
    }

    static void abrir() {
        Handler.vaciar();
        app = new Activity();
        ultimo = "";
        premium = new Premium(app, json -> ultimo = json);
        premium.repasar();
        // Como la página al cargar.
        premium.estado();
        Handler.pasar(100);
    }

    static Map<String, Object> guardado() {
        return Context.PREFS.datos;
    }

    /** Lo que sabe la página de «clave» ahora mismo. */
    static String ver(String clave) {
        for (String l : premium.estado().split("\n")) if (l.startsWith(clave + "=")) return l.substring(clave.length() + 1);
        return "";
    }

    /** Como «ver», pero con lo último que se le ha avisado. */
    static String avisado(String clave) {
        for (String l : ultimo.split("\n")) if (l.startsWith(clave + "=")) return l.substring(clave.length() + 1);
        return "";
    }

    static boolean comprado() {
        return "true".equals(ver("comprado"));
    }

    static void restaurar() {
        try {
            Premium.class.getDeclaredMethod("restaurar").invoke(premium);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }

    interface Caso {
        boolean ok() throws Exception;
    }

    static void check(String nombre, Caso c) {
        total++;
        boolean ok;
        String por = "";
        try {
            ok = c.ok();
        } catch (Exception | LinkageError e) {
            ok = false;
            por = " (" + e + ")";
        }
        if (!ok) fallos++;
        System.out.println((ok ? "✔ " : "✘ ") + nombre + por);
    }

    static boolean cerca(long a, long b) {
        return Math.abs(a - b) < 5_000;
    }

    /** La prueba de 7 días, el reloj y quien ya había pagado: igual en las dos tiendas. */
    static void prueba(String tienda) {
        check(tienda + ": los 7 días cuentan desde que se instala", () -> {
            instalar(2);
            abrir();
            return Premium.activo(app) && cerca(Long.parseLong(ver("hasta")), Context.PAQUETES.instalada + 7 * DIA);
        });
        check(tienda + ": al octavo día se acaba la prueba, también con la app abierta", () -> {
            instalar(6.99);
            abrir();
            boolean antes = Premium.activo(app);
            // Pasa un día sin cerrar la app.
            Context.PAQUETES.instalada -= DIA;
            if (guardado().containsKey("inicio")) {
                guardado().put("inicio", (Long) guardado().get("inicio") - DIA);
                guardado().put("ultimo", (Long) guardado().get("ultimo") - DIA);
            }
            return antes && !Premium.activo(app) && !comprado();
        });
        check(tienda + ": atrasar el reloj no devuelve los días gastados", () -> {
            instalar(6);
            abrir();
            // El reloj se atrasa 5 días: visto desde la hora nueva, todo lo guardado está 5 días más adelante.
            Context.PAQUETES.instalada += 5 * DIA;
            for (String k : new String[]{"inicio", "ultimo"}) {
                if (guardado().containsKey(k)) guardado().put(k, (Long) guardado().get(k) + 5 * DIA);
            }
            long quedan = Long.parseLong(ver("hasta")) - System.currentTimeMillis();
            // Y preguntarlo muchas veces no lo cambia.
            for (int i = 0; i < 5; i++) Premium.activo(app);
            return cerca(quedan, DIA) && cerca(Long.parseLong(ver("hasta")) - System.currentTimeMillis(), DIA);
        });
        check(tienda + ": instalada con el reloj adelantado años, la prueba es de 7 días", () -> {
            instalar(-3000);
            abrir();
            return cerca(Long.parseLong(ver("hasta")), System.currentTimeMillis() + 7 * DIA);
        });
        check(tienda + ": un reloj adelantado por error no gasta la prueba al corregirlo", () -> {
            instalar(1);
            abrir();
            // Con el reloj 1000 días adelantado, lo guardado queda 1000 días atrás.
            Context.PAQUETES.instalada -= 1000 * DIA;
            for (String k : new String[]{"inicio", "ultimo"}) {
                if (guardado().containsKey(k)) guardado().put(k, (Long) guardado().get(k) - 1000 * DIA);
            }
            boolean mal = Premium.activo(app);
            Context.PAQUETES.instalada += 1000 * DIA;
            for (String k : new String[]{"inicio", "ultimo"}) {
                if (guardado().containsKey(k)) guardado().put(k, (Long) guardado().get(k) + 1000 * DIA);
            }
            return !mal && cerca(Long.parseLong(ver("hasta")) - System.currentTimeMillis(), 6 * DIA);
        });
        check(tienda + ": quien ya había pagado con una versión anterior lo sigue teniendo al actualizar", () -> {
            instalar(100);
            guardado().put("comprado", true);
            abrir();
            return comprado() && Premium.activo(app);
        });
    }

    static void fin() {
        System.out.println(total - fallos + "/" + total);
        System.exit(fallos == 0 ? 0 : 1);
    }
}
