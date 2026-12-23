package es.reproductor.iptv;

import java.io.BufferedInputStream;
import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.util.Enumeration;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;

/**
 * El móvil encuentra las teles de su wifi que tienen la app abierta y les manda lo que se elige
 * (ver TeleCercana). Solo busca mientras la página pregunta. Solo usa Java normal.
 */
final class BuscarTeles {
    /** Varias rondas sin contestar: la tele ya no está. */
    private static final long VIVA_MS = 25_000;
    private static final int MAX_TELES = 20;
    private static final long BUSCAR_MS = 4000;

    private static final class Tele {
        String nombre;
        InetAddress ip;
        long vista;
        String estado = "";
        /** Permiso de la tele: "" (dado o sin pedir), "pedido" (la tele está preguntando) o "no". */
        String permiso = "";
        /** Lo elegido mientras la tele pregunta: se manda en cuanto acepten. */
        String pendiente;
    }

    private final String nombre;
    private final TeleCercana.Almacen almacen;
    private final int puerto;
    private final String yo;
    private final Map<String, Tele> teles = new LinkedHashMap<>();
    private boolean buscando;
    /** Última vez que se buscó en toda la red. */
    private long buscado;

    BuscarTeles(String nombre, TeleCercana.Almacen almacen, int puerto) {
        this.nombre = nombre;
        this.almacen = almacen;
        this.puerto = puerto;
        this.yo = TeleCercana.propio(almacen);
    }

    /** Añade a la lista de Mando.teles() las encontradas, y busca otra vez por detrás. */
    String unir(String lista) {
        StringBuilder b = new StringBuilder(lista.substring(0, lista.length() - 2));
        synchronized (this) {
            limpiar();
            for (Map.Entry<String, Tele> e : teles.entrySet()) {
                Tele t = e.getValue();
                if (b.charAt(b.length() - 1) != '[') b.append(',');
                b.append("{\"id\":\"").append(e.getKey()).append("\",\"nombre\":").append(Mando.texto(t.nombre))
                        .append(",\"permiso\":\"").append(t.permiso)
                        .append("\",\"estado\":").append(Mando.texto(t.estado)).append('}');
            }
            if (!buscando) {
                buscando = true;
                TeleCercana.hilo(() -> {
                    try {
                        ronda();
                    } finally {
                        synchronized (this) {
                            buscando = false;
                        }
                    }
                });
            }
        }
        return b.append("]}").toString();
    }

    private void limpiar() {
        long ahora = System.currentTimeMillis();
        for (Iterator<Tele> it = teles.values().iterator(); it.hasNext(); ) {
            Tele t = it.next();
            if (ahora - t.vista > VIVA_MS && !t.permiso.equals("pedido")) it.remove();
        }
    }

    synchronized boolean conoce(String id) {
        return teles.containsKey(id);
    }

    // ---------- Buscar ----------

    /**
     * Primero se pregunta a las teles conocidas, para que el móvil sepa enseguida cómo van; y cada
     * pocos segundos (o si no se conoce ninguna) se busca en toda la red, que tarda más.
     */
    private void ronda() {
        Set<String> antes = ids();
        for (String id : antes) mirarEstado(id);
        if (!ids().isEmpty() && System.currentTimeMillis() - buscado < BUSCAR_MS) return;
        buscado = System.currentTimeMillis();
        preguntarATodos();
        for (String id : ids()) if (!antes.contains(id)) mirarEstado(id);
    }

    private synchronized Set<String> ids() {
        return new LinkedHashSet<>(teles.keySet());
    }

    private void preguntarATodos() {
        try (DatagramSocket u = new DatagramSocket()) {
            u.setBroadcast(true);
            byte[] p = (TeleCercana.MARCA + " ?").getBytes("UTF-8");
            for (InetAddress a : destinos()) {
                try {
                    u.send(new DatagramPacket(p, p.length, a, puerto));
                } catch (IOException e) {
                    // Por esa red no se puede: se sigue con las demás.
                }
            }
            long fin = System.currentTimeMillis() + 900;
            byte[] b = new byte[600];
            for (long queda; (queda = fin - System.currentTimeMillis()) > 0; ) {
                u.setSoTimeout((int) queda);
                DatagramPacket r = new DatagramPacket(b, b.length);
                u.receive(r);
                apuntar(new String(b, 0, r.getLength(), "UTF-8"), r.getAddress());
            }
        } catch (SocketTimeoutException e) {
            // Nadie más contesta.
        } catch (IOException | RuntimeException e) {
            // Sin red.
        }
    }

    /** Toda la red (por cada conexión del aparato) y, por si el router no lo reparte, la última dirección conocida. */
    private Set<InetAddress> destinos() throws IOException {
        Set<InetAddress> d = new LinkedHashSet<>();
        Enumeration<NetworkInterface> redes = NetworkInterface.getNetworkInterfaces();
        while (redes != null && redes.hasMoreElements()) {
            NetworkInterface r = redes.nextElement();
            if (!r.isUp()) continue;
            for (InterfaceAddress a : r.getInterfaceAddresses()) {
                if (a.getBroadcast() != null && ServidorWifi.deCasa(a.getAddress())) d.add(a.getBroadcast());
            }
        }
        String ultimas = almacen.leer("ultimas");
        if (ultimas != null) {
            for (String ip : ultimas.split(",")) {
                if (ip.matches("\\d{1,3}(\\.\\d{1,3}){3}")) d.add(InetAddress.getByName(ip));
            }
        }
        return d;
    }

    private void apuntar(String texto, InetAddress ip) throws IOException {
        String[] p = texto.split(" ");
        if (p.length != 3 || !p[0].equals(TeleCercana.MARCA) || !TeleCercana.ID.matcher(p[1]).matches() || p[1].equals(yo)) return;
        if (!ServidorWifi.deCasa(ip)) return;
        synchronized (this) {
            Tele t = teles.get(p[1]);
            if (t == null) {
                if (teles.size() >= MAX_TELES) return;
                t = new Tele();
                teles.put(p[1], t);
            }
            t.nombre = Mando.nombreValido(URLDecoder.decode(p[2], "UTF-8"));
            t.ip = ip;
            t.vista = System.currentTimeMillis();
        }
    }

    private void mirarEstado(String id) {
        if (llave(id).isEmpty()) return;
        String r;
        try {
            r = hablar(id, "ESTADO", null, 2500);
        } catch (IOException e) {
            // Ha cerrado la app (o se ha apagado).
            synchronized (this) {
                teles.remove(id);
            }
            return;
        }
        synchronized (this) {
            Tele t = teles.get(id);
            if (t == null) return;
            t.vista = System.currentTimeMillis();
            t.estado = r.startsWith("SI ") ? r.substring(3) : "";
        }
    }

    // ---------- Mandar ----------

    /** Manda algo a una tele. Si aún no ha dado permiso, lo pide y se manda al aceptar. false si no está. */
    boolean mandar(String id, String orden) {
        if (!llave(id).isEmpty()) {
            try {
                String r = hablar(id, "MANDA", orden, 2500);
                if (r.equals("SI")) return true;
                if (!r.equals("NO")) return false;
                // La tele ha olvidado este móvil (se ha reinstalado la app): se pide permiso otra vez.
                almacen.guardar("tele:" + id, "");
            } catch (IOException e) {
                synchronized (this) {
                    teles.remove(id);
                }
                return false;
            }
        }
        synchronized (this) {
            Tele t = teles.get(id);
            if (t == null) return false;
            // Pausar o parar no tiene sentido si la tele aún no ha aceptado, salvo para dejar de esperar.
            if (Mando.esAccion(orden)) {
                if (orden.contains("\"parar\"")) t.pendiente = null;
                return true;
            }
            t.pendiente = orden;
            if (t.permiso.equals("pedido")) return true;
            t.permiso = "pedido";
        }
        TeleCercana.hilo(() -> pedirPermiso(id));
        return true;
    }

    private void pedirPermiso(String id) {
        String r;
        try {
            r = hablar(id, "PIDE", null, TeleCercana.PREGUNTA_MS + 5000);
        } catch (IOException e) {
            r = "NO";
        }
        boolean si = r.startsWith("SI ") && TeleCercana.ID.matcher(r.substring(3)).matches();
        if (si) almacen.guardar("tele:" + id, r.substring(3));
        String orden;
        synchronized (this) {
            Tele t = teles.get(id);
            if (t == null) return;
            t.vista = System.currentTimeMillis();
            t.permiso = si ? "" : "no";
            orden = si ? t.pendiente : null;
            t.pendiente = null;
            if (si) recordar(t.ip);
        }
        if (orden != null) mandar(id, orden);
    }

    private void recordar(InetAddress ip) {
        String antes = almacen.leer("ultimas");
        StringBuilder b = new StringBuilder(ip.getHostAddress());
        int n = 1;
        for (String x : (antes == null ? "" : antes).split(",")) {
            if (x.isEmpty() || x.equals(ip.getHostAddress()) || ++n > 5) continue;
            b.append(',').append(x);
        }
        almacen.guardar("ultimas", b.toString());
    }

    private String llave(String id) {
        String k = almacen.leer("tele:" + id);
        return k == null ? "" : k;
    }

    private String hablar(String id, String verbo, String orden, int ms) throws IOException {
        InetAddress ip;
        synchronized (this) {
            Tele t = teles.get(id);
            if (t == null) throw new IOException("No está");
            ip = t.ip;
        }
        String k = llave(id);
        try (Socket s = new Socket()) {
            s.connect(new InetSocketAddress(ip, puerto), 1500);
            s.setSoTimeout(ms);
            String linea = TeleCercana.MARCA + " " + verbo + " " + yo + " " + (k.isEmpty() ? "-" : k) + " "
                    + URLEncoder.encode(nombre, "UTF-8") + "\n" + (orden == null ? "" : orden.replace('\n', ' ') + "\n");
            s.getOutputStream().write(linea.getBytes("UTF-8"));
            s.getOutputStream().flush();
            String r = TeleCercana.linea(new BufferedInputStream(s.getInputStream()));
            if (r == null) throw new IOException("Sin respuesta");
            return r;
        }
    }
}
