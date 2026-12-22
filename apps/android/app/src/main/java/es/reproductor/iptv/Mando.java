package es.reproductor.iptv;

import java.util.ArrayDeque;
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
    private static final int MAX_ORDENES = 10;
    /** Pausar, adelantar, parar… lo que está puesto (saltar e ir llevan los segundos). */
    private static final Pattern ACCION = Pattern.compile(
            "^\\{\"accion\":\"(pausa|seguir|parar|saltar|ir)\"(,\"valor\":-?\\d{1,6})?\\}$");
    private static final Pattern ID = Pattern.compile("^[A-Za-z0-9_-]{6,40}$");

    private static final class Registro {
        String nombre;
        long visto;
        /** Lo que está poniendo (JSON que escribe la tele), o vacío. */
        String estado = "";
        /** Última pregunta: si la tele recarga la página, la de antes ya no se lleva nada. */
        int turno;
        final ArrayDeque<String> ordenes = new ArrayDeque<>();
    }

    private static final Map<String, Registro> teles = new LinkedHashMap<>();
    private static Oyente oyente;
    private static String nombreLocal = "";
    private static String estadoLocal = "";
    /** Lo último que se ha pedido a esta tele y no está en su lista (vacío si nada). */
    private static String fallo = "";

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
            b.append("{\"id\":\"").append(ESTA).append("\",\"nombre\":\"").append(nombreLocal)
                    .append("\",\"estado\":").append(texto(estadoLocal())).append('}');
            primera = false;
        }
        for (Map.Entry<String, Registro> e : teles.entrySet()) {
            if (!primera) b.append(',');
            primera = false;
            b.append("{\"id\":\"").append(e.getKey()).append("\",\"nombre\":\"").append(e.getValue().nombre)
                    .append("\",\"estado\":").append(texto(e.getValue().estado)).append('}');
        }
        return b.append("]}").toString();
    }

    /** Un texto cualquiera como cadena JSON. */
    static String texto(String s) {
        StringBuilder b = new StringBuilder("\"");
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"' || c == '\\') b.append('\\').append(c);
            else if (c < 0x20) b.append(' ');
            else b.append(c);
        }
        return b.append('"').toString();
    }

    static boolean esAccion(String orden) {
        return ACCION.matcher(orden).matches();
    }

    /** Este aparato (una tele) cuenta qué está poniendo su reproductor; vacío si nada. */
    static synchronized void estadoLocal(String estado) {
        estadoLocal = estado;
    }

    static synchronized void fallo(String nombre) {
        fallo = nombre;
    }

    static synchronized String estadoLocal() {
        if (fallo.isEmpty()) return estadoLocal;
        return "{\"fallo\":" + texto(fallo) + (estadoLocal.isEmpty() ? "}" : "," + estadoLocal.substring(1));
    }

    /** Una tele abierta en el navegador cuenta qué está poniendo. */
    static synchronized void informar(String id, String estado) {
        Registro r = teles.get(id);
        if (r != null && estado.length() <= MAX_ORDEN) r.estado = estado;
    }

    /**
     * Como esperar(), pero si no hay nada deja la pregunta abierta hasta «ms» por si lo mandan
     * mientras: así la tele obedece al momento.
     */
    static synchronized String escuchar(String id, String nombre, long ms) throws InterruptedException {
        long fin = System.currentTimeMillis() + ms;
        String r = esperar(id, nombre);
        Registro yo = teles.get(id);
        int turno = yo == null ? 0 : ++yo.turno;
        while (r.equals(NADA)) {
            long queda = fin - System.currentTimeMillis();
            if (queda <= 0) break;
            Mando.class.wait(queda);
            Registro x = teles.get(id);
            if (x != null && x.turno == turno && !x.ordenes.isEmpty()) r = esperar(id, nombre);
        }
        return r;
    }

    private static final String NADA = "{\"orden\":null}";

    /** La tele pregunta: queda apuntada y se lleva lo que le hayan mandado. JSON {"orden": …}. */
    static synchronized String esperar(String id, String nombre) {
        long ahora = System.currentTimeMillis();
        limpiar(ahora);
        Registro r = teles.get(id);
        if (r == null) {
            if (teles.size() >= MAX_TELES) return NADA;
            r = new Registro();
            teles.put(id, r);
        }
        r.visto = ahora;
        r.nombre = nombreValido(nombre);
        String orden = r.ordenes.poll();
        return orden == null ? NADA : "{\"orden\":" + orden + "}";
    }

    /** Deja algo para una tele. false si esa tele ya no está encendida o no vale lo mandado. */
    static boolean mandar(String id, String orden) {
        if (orden == null || orden.length() > MAX_ORDEN) return false;
        String o = orden.trim();
        boolean accion = esAccion(o);
        if (!accion && (!o.startsWith("{\"media\":{") || !o.endsWith("}"))) return false;
        Oyente local;
        synchronized (Mando.class) {
            if (ESTA.equals(id)) {
                local = oyente;
                if (!accion) fallo = "";
            } else {
                limpiar(System.currentTimeMillis());
                Registro r = teles.get(id);
                if (r == null) return false;
                // Un vídeo nuevo deja sin sentido lo que hubiera pendiente para el anterior.
                if (!accion) r.ordenes.clear();
                if (r.ordenes.size() < MAX_ORDENES) r.ordenes.add(o);
                Mando.class.notifyAll();
                return true;
            }
        }
        if (local == null) return false;
        local.recibir(o);
        return true;
    }
}
