package es.reproductor.iptv;

import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * «Ver en la tele» en la app de Android: buzón de las teles que tienen la app abierta.
 *
 * - Una tele abierta en el navegador por «Compartir en la wifi» (la VIDAA) pregunta cada pocos
 *   segundos (/api/mando/espera) y se lleva lo que le hayan mandado.
 * - Si este aparato es una tele (Fire TV), se apunta él mismo y lo recibe al momento (Oyente),
 *   también con el vídeo a pantalla completa.
 * - El móvil manda desde el navegador (/api/mando) o, si es el que comparte, desde su app.
 *
 * Lo mandado es el JSON que escribe la página ({media: …}); la tele que lo recibe lo comprueba.
 * Solo usa Java normal (nada de Android) para probarlo con pruebas/PruebaWifi.java.
 */
final class Mando {
    /** Este aparato, cuando es una tele con la app abierta. */
    interface Oyente {
        void recibir(String orden);
    }

    static final String ESTA = "esta-tele";
    private static final long VIVA_MS = 15000L;
    private static final int MAX_TELES = 20;
    private static final int MAX_ORDEN = 4000;
    private static final Pattern ID = Pattern.compile("^[A-Za-z0-9_-]{6,40}$");

    private static final class Registro {
        String nombre;
        long visto;
        String orden;
    }

    private static final Map<String, Registro> teles = new LinkedHashMap<>();
    private static Oyente oyente;
    private static String nombreLocal = "";

    private Mando() {
    }

    static boolean idValido(String id) {
        return id != null && ID.matcher(id).matches();
    }

    static String nombreValido(String n) {
        String s = n == null ? "" : n.replaceAll("[\\x00-\\x1f<>\"\\\\]", "").trim();
        if (s.length() > 40) s = s.substring(0, 40);
        return s.isEmpty() ? "Tele" : s;
    }

    /** Este aparato se apunta como tele (o se borra con oyente null). */
    static synchronized void soyTele(String nombre, Oyente o) {
        oyente = o;
        nombreLocal = o == null ? "" : nombreValido(nombre);
    }

    private static void limpiar(long ahora) {
        for (Iterator<Registro> it = teles.values().iterator(); it.hasNext(); ) {
            if (ahora - it.next().visto > VIVA_MS) it.remove();
        }
    }

    /** JSON {"teles":[{"id","nombre"}]} con las teles encendidas ahora. */
    static synchronized String teles() {
        long ahora = System.currentTimeMillis();
        limpiar(ahora);
        StringBuilder b = new StringBuilder("{\"teles\":[");
        boolean primera = true;
        if (oyente != null) {
            b.append("{\"id\":\"").append(ESTA).append("\",\"nombre\":\"").append(nombreLocal).append("\"}");
            primera = false;
        }
        for (Map.Entry<String, Registro> e : teles.entrySet()) {
            if (!primera) b.append(',');
            primera = false;
            b.append("{\"id\":\"").append(e.getKey()).append("\",\"nombre\":\"").append(e.getValue().nombre).append("\"}");
        }
        return b.append("]}").toString();
    }

    /** La tele pregunta: queda apuntada y se lleva lo que le hayan mandado. JSON {"orden": …}. */
    static synchronized String esperar(String id, String nombre) {
        long ahora = System.currentTimeMillis();
        limpiar(ahora);
        Registro r = teles.get(id);
        if (r == null) {
            if (teles.size() >= MAX_TELES) return "{\"orden\":null}";
            r = new Registro();
            teles.put(id, r);
        }
        r.visto = ahora;
        r.nombre = nombreValido(nombre);
        String orden = r.orden;
        r.orden = null;
        return "{\"orden\":" + (orden == null ? "null" : orden) + "}";
    }

    /** Deja algo para una tele. false si esa tele ya no está encendida o no vale lo mandado. */
    static boolean mandar(String id, String orden) {
        if (orden == null || orden.length() > MAX_ORDEN) return false;
        String o = orden.trim();
        if (!o.startsWith("{\"media\":{") || !o.endsWith("}")) return false;
        Oyente local;
        synchronized (Mando.class) {
            if (ESTA.equals(id)) {
                local = oyente;
            } else {
                limpiar(System.currentTimeMillis());
                Registro r = teles.get(id);
                if (r == null) return false;
                r.orden = o;
                return true;
            }
        }
        if (local == null) return false;
        local.recibir(o);
        return true;
    }
}
