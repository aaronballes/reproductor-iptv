package es.reproductor.iptv;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/**
 * La app abierta en una tele (Fire TV, Android TV) se deja encontrar por la app del móvil, sin
 * navegador ni «Compartir en la wifi». La otra mitad es BuscarTeles.
 *
 * - El móvil pregunta a toda la red (UDP) y la tele contesta con su nombre.
 * - La primera vez que un móvil manda algo, la tele pregunta en pantalla; si se acepta, el móvil
 *   recibe una llave y ya no se vuelve a preguntar.
 * - Solo viajan el nombre y el número de lo elegido: la tele lo busca en su propia lista. Los
 *   datos del proveedor no salen de ningún aparato.
 *
 * Cada conversación (TCP) es una línea «TELETECA1 verbo móvil llave nombre», otra con la orden si
 * es MANDA, y una de respuesta. Solo usa Java normal, para probarlo con pruebas/PruebaWifi.java.
 */
final class TeleCercana {
    static final int PUERTO = 47831;
    static final String MARCA = "TELETECA1";
    static final int MAX_LINEA = 16384;
    /** Tiempo para contestar a la pregunta en la tele. */
    static final int PREGUNTA_MS = 60_000;
    /** Tras un «no», lo que tarda ese móvil en poder volver a preguntar. */
    private static final long TRAS_NO_MS = 20_000;
    static final Pattern ID = Pattern.compile("^[a-f0-9]{16,64}$");

    /** Donde se guardan los números y las llaves en el aparato (null o vacío si no hay). */
    interface Almacen {
        String leer(String clave);

        void guardar(String clave, String valor);
    }

    interface Respuesta {
        void dar(boolean si);
    }

    /** Lo que hace la app con lo que llega. */
    interface Receptor {
        /** ¿Se deja a este móvil mandar vídeos? Hay que contestar siempre, desde cualquier hilo. */
        void preguntar(String movil, Respuesta r);

        boolean mandar(String orden);

        /** Lo que se está poniendo (una línea de JSON), o vacío. */
        String estado();
    }

    private final Almacen almacen;
    private final Receptor receptor;
    private final int puerto;
    private volatile String nombre;
    private final String id;
    private DatagramSocket udp;
    private ServerSocket tcp;
    private final Semaphore cupo = new Semaphore(12);
    private final Semaphore pregunta = new Semaphore(1);
    private final Map<String, Long> negados = new HashMap<>();

    TeleCercana(String nombre, Almacen almacen, Receptor receptor, int puerto) {
        this.nombre = nombre;
        this.almacen = almacen;
        this.receptor = receptor;
        this.puerto = puerto;
        this.id = propio(almacen);
    }

    /** Número de este aparato: se inventa la primera vez. */
    static String propio(Almacen a) {
        String v = a.leer("yo");
        if (v != null && ID.matcher(v).matches()) return v;
        String nuevo = azar(8);
        a.guardar("yo", nuevo);
        return nuevo;
    }

    static String azar(int bytes) {
        byte[] b = new byte[bytes];
        new SecureRandom().nextBytes(b);
        StringBuilder s = new StringBuilder();
        for (byte x : b) s.append(String.format(Locale.ROOT, "%02x", x));
        return s.toString();
    }

    void nombre(String n) {
        nombre = n;
    }

    synchronized void abrir() throws IOException {
        if (tcp != null) return;
        ServerSocket t = new ServerSocket();
        DatagramSocket u = null;
        try {
            t.setReuseAddress(true);
            t.bind(new InetSocketAddress(puerto));
            u = new DatagramSocket(null);
            u.setReuseAddress(true);
            u.bind(new InetSocketAddress(puerto));
        } catch (IOException e) {
            t.close();
            if (u != null) u.close();
            throw e;
        }
        tcp = t;
        udp = u;
        DatagramSocket escucha = u;
        hilo(() -> contestar(escucha));
        hilo(() -> aceptar(t));
    }

    synchronized void cerrar() {
        if (tcp == null) return;
        udp.close();
        try {
            tcp.close();
        } catch (IOException ignored) {
            // Ya estaba cerrado.
        }
        tcp = null;
        udp = null;
    }

    static void hilo(Runnable r) {
        Thread t = new Thread(r, "tele-cercana");
        t.setDaemon(true);
        t.start();
    }

    /** «¿Hay alguna tele?» → «sí, me llamo así». */
    private void contestar(DatagramSocket u) {
        byte[] b = new byte[64];
        while (!u.isClosed()) {
            try {
                DatagramPacket p = new DatagramPacket(b, b.length);
                u.receive(p);
                if (!new String(b, 0, p.getLength(), "UTF-8").equals(MARCA + " ?")) continue;
                if (!ServidorWifi.deCasa(p.getAddress())) continue;
                byte[] r = (MARCA + " " + id + " " + URLEncoder.encode(nombre, "UTF-8")).getBytes("UTF-8");
                u.send(new DatagramPacket(r, r.length, p.getAddress(), p.getPort()));
            } catch (IOException e) {
                esperar(u.isClosed());
            }
        }
    }

    private void aceptar(ServerSocket t) {
        while (!t.isClosed()) {
            try {
                Socket s = t.accept();
                // Al cerrar puede colarse la última llamada: si se atendiera, el móvil creería que la
                // tele ha recibido algo que ya no va a poner.
                if (t.isClosed() || !cupo.tryAcquire()) {
                    s.close();
                    continue;
                }
                hilo(() -> {
                    try (Socket c = s) {
                        if (ServidorWifi.deCasa(c.getInetAddress())) atender(c);
                    } catch (IOException | RuntimeException e) {
                        // El móvil se ha ido.
                    } finally {
                        cupo.release();
                    }
                });
            } catch (IOException e) {
                esperar(t.isClosed());
            }
        }
    }

    /** Un fallo suelto de la red no debe dejar el hilo dando vueltas sin parar. */
    private static void esperar(boolean cerrado) {
        if (cerrado) return;
        try {
            Thread.sleep(500);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private void atender(Socket s) throws IOException {
        s.setSoTimeout(5000);
        String linea = linea(s.getInputStream());
        String[] p = linea == null ? new String[0] : linea.split(" ");
        if (p.length != 5 || !p[0].equals(MARCA) || !ID.matcher(p[2]).matches()) return;
        String llave = almacen.leer("movil:" + p[2]);
        boolean dentro = llave != null && !llave.isEmpty() && MessageDigest.isEqual(llave.getBytes("UTF-8"), p[3].getBytes("UTF-8"));
        String r = "NO";
        if (p[1].equals("PIDE")) {
            if (permiso(p[2], Mando.nombreValido(URLDecoder.decode(p[4], "UTF-8")))) {
                String nueva = azar(24);
                almacen.guardar("movil:" + p[2], nueva);
                r = "SI " + nueva;
            }
        } else if (dentro && p[1].equals("ESTADO")) {
            r = "SI " + receptor.estado();
        } else if (dentro && p[1].equals("MANDA")) {
            String orden = linea(s.getInputStream());
            r = orden != null && receptor.mandar(orden) ? "SI" : "FALLO";
        }
        s.getOutputStream().write((r + "\n").getBytes("UTF-8"));
        s.getOutputStream().flush();
    }

    /** Pregunta en la tele y espera la respuesta. Solo una pregunta a la vez. */
    private boolean permiso(String movil, String nombreMovil) {
        synchronized (negados) {
            Long no = negados.get(movil);
            if (no != null && System.currentTimeMillis() - no < TRAS_NO_MS) return false;
        }
        if (!pregunta.tryAcquire()) return false;
        try {
            CountDownLatch listo = new CountDownLatch(1);
            boolean[] si = {false};
            receptor.preguntar(nombreMovil, v -> {
                synchronized (si) {
                    if (listo.getCount() == 0) return;
                    si[0] = v;
                    listo.countDown();
                }
            });
            listo.await(PREGUNTA_MS + 2000L, TimeUnit.MILLISECONDS);
            synchronized (si) {
                if (!si[0]) {
                    synchronized (negados) {
                        if (negados.size() > 50) negados.clear();
                        negados.put(movil, System.currentTimeMillis());
                    }
                }
                return si[0];
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        } finally {
            pregunta.release();
        }
    }

    /** Lee una línea (UTF-8), con un tope de tamaño. null si no llega entera. */
    static String linea(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        try {
            for (int c; (c = in.read()) >= 0; ) {
                if (c == '\n') return b.toString("UTF-8");
                if (b.size() >= MAX_LINEA) return null;
                b.write(c);
            }
        } catch (SocketTimeoutException e) {
            return null;
        }
        return null;
    }
}
