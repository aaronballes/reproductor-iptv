package es.reproductor.iptv;

import java.io.ByteArrayOutputStream;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Prueba de «Compartir en la wifi» sin Android: arranca el mismo ServidorWifi de la app con
 * la interfaz compilada (apps/web/dist) y un Motor que pasa las rutas de la API a una página de
 * navegador de la prueba (pruebas/e2e.cjs), que hace de página sin pantalla de la app.
 *
 * Uso: java es.reproductor.iptv.PruebaWifi PUERTO CARPETA_DIST URL_MOTOR PIN
 */
public final class PruebaWifi {
    private static void idioma(String codigo, String nombre, String id, int castellano, int latino) {
        if (Idiomas.de(codigo, nombre).equals(id) && Idiomas.puntos(codigo, nombre, "es") == castellano
                && Idiomas.puntos(codigo, nombre, "es-419") == latino) return;
        throw new IllegalStateException("Idioma mal reconocido: " + codigo + " / " + nombre + " → " + Idiomas.de(codigo, nombre));
    }

    /** Castellano y latino, según cómo los marcan los proveedores (los usa el reproductor de Android). */
    private static void idiomas() {
        idioma("es", null, "es", 2, 2);
        idioma("es", "Castellano", "es", 3, 1);
        idioma("es", "Español (España)", "es", 3, 1);
        idioma("es-ES", null, "es", 3, 1);
        idioma("es", "Latino AC3", "es-419", 1, 3);
        idioma("es-MX", null, "es-419", 1, 3);
        idioma("es", "Spanish (Latin America)", "es-419", 1, 3);
        idioma(null, "LAT 5.1", "es-419", 1, 3);
        idioma("en", "English", "en", 0, 0);
        idioma("sr", "Srpski (Latin)", "sr", 0, 0);
    }

    private static TeleCercana.Almacen memoria(Map<String, String> m) {
        return new TeleCercana.Almacen() {
            @Override
            public synchronized String leer(String clave) {
                return m.get(clave);
            }

            @Override
            public synchronized void guardar(String clave, String valor) {
                m.put(clave, valor);
            }
        };
    }

    /** Lo que ve la página del móvil, repitiendo hasta que cumpla (o se acabe el tiempo). */
    private static String hasta(BuscarTeles b, String que, boolean si) throws InterruptedException {
        String r = "";
        for (int i = 0; i < 60; i++) {
            r = b.unir("{\"teles\":[]}");
            if (r.contains(que) == si) return r;
            Thread.sleep(150);
        }
        throw new IllegalStateException("Del móvil a la app de la tele: se esperaba " + (si ? "" : "que no saliera ") + que + " y hay " + r);
    }

    private static void espero(boolean bien, String que) {
        if (!bien) throw new IllegalStateException("Del móvil a la app de la tele: " + que);
    }

    /** La app del móvil encuentra la de la tele, pide permiso una vez, manda y se entera de lo que pone. */
    private static void appAApp(int puerto) throws Exception {
        List<String> llegado = Collections.synchronizedList(new ArrayList<>());
        List<String> preguntas = Collections.synchronizedList(new ArrayList<>());
        boolean[] acepta = {false};
        TeleCercana tele = new TeleCercana("Fire TV del salón", memoria(new HashMap<>()), new TeleCercana.Receptor() {
            @Override
            public void preguntar(String movil, TeleCercana.Respuesta r) {
                preguntas.add(movil);
                r.dar(acepta[0]);
            }

            @Override
            public boolean mandar(String orden) {
                return llegado.add(orden);
            }

            @Override
            public String estado() {
                return "{\"media\":{\"id\":\"c1\"}}";
            }
        }, puerto);
        tele.abrir();
        // En la prueba no hay más red que este ordenador: se busca aquí, como si ya se conociera.
        Map<String, String> datos = new HashMap<>();
        datos.put("ultimas", "127.0.0.1");
        BuscarTeles movil = new BuscarTeles("Móvil de prueba", memoria(datos), puerto);
        String lista = hasta(movil, "Fire TV del salón", true);
        espero(lista.contains("\"estado\":\"\""), "sin permiso no se cuenta lo que se ve");
        String id = lista.replaceAll("^.*?\"id\":\"([a-f0-9]+)\".*$", "$1");
        String canal = "{\"media\":{\"id\":\"c1\",\"name\":\"Cañón\"}}";
        espero(movil.mandar(id, canal), "la tele está y se le puede mandar");
        hasta(movil, "\"permiso\":\"no\"", true);
        espero(llegado.isEmpty() && preguntas.size() == 1, "si en la tele dicen que no, no llega nada");
        // Otro móvil, al que sí se le deja.
        acepta[0] = true;
        Map<String, String> datos2 = new HashMap<>();
        datos2.put("ultimas", "127.0.0.1");
        BuscarTeles otro = new BuscarTeles("Otro móvil", memoria(datos2), puerto);
        hasta(otro, "Fire TV del salón", true);
        espero(otro.mandar(id, canal), "se puede mandar");
        hasta(otro, "\\\"c1\\\"", true);
        espero(llegado.size() == 1 && llegado.get(0).equals(canal), "al aceptar llega lo elegido: " + llegado);
        espero(otro.mandar(id, "{\"accion\":\"pausa\"}") && llegado.size() == 2, "la pausa llega al momento");
        espero(preguntas.size() == 2 && preguntas.get(1).equals("Otro móvil"), "solo se pregunta la primera vez");
        // La tele cierra la app.
        tele.cerrar();
        // Con el ordenador cargado, el hilo que esperaba conexiones tarda un instante en soltar el puerto.
        Thread.sleep(500);
        espero(!otro.mandar(id, canal), "con la app de la tele cerrada se avisa");
        hasta(otro, "salón", false);
    }

    private static void wifi(boolean bien, String que) {
        if (!bien) throw new IllegalStateException("Compartir en la wifi: " + que);
    }

    /** Lo que contesta el servidor a una petición, entero. */
    private static String pide(int puerto, String peticion) throws IOException {
        try (Socket s = new Socket("127.0.0.1", puerto)) {
            s.setSoTimeout(10000);
            s.getOutputStream().write(peticion.getBytes(StandardCharsets.UTF_8));
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            for (int n; (n = s.getInputStream().read(buf)) > 0; ) b.write(buf, 0, n);
            return b.toString("UTF-8");
        }
    }

    /** Vídeos de más de 2 GB, películas HLS de miles de trozos y directos de muchas horas. */
    private static void videosLargos(int puerto) throws Exception {
        ServerSocket proveedor = new ServerSocket(0);
        Thread t = new Thread(() -> {
            while (true) {
                try (Socket s = proveedor.accept()) {
                    s.getInputStream().read(new byte[4096]);
                    s.getOutputStream().write("HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\nContent-Length: 3000000000\r\n\r\nhola".getBytes(StandardCharsets.UTF_8));
                } catch (IOException e) {
                    return;
                }
            }
        });
        t.setDaemon(true);
        t.start();
        String peli = "http://127.0.0.1:" + proveedor.getLocalPort() + "/peli.mp4";
        ServidorWifi s = new ServidorWifi((m, r, c) -> new ServidorWifi.Respuesta(200, peli + "\n"),
                r -> null, "1234", "clave".getBytes(StandardCharsets.UTF_8), puerto);
        s.arrancar();
        try {
            String host = " HTTP/1.1\r\nHost: 127.0.0.1\r\n";
            String galleta = pide(puerto, "GET /entrar?pin=1234" + host + "\r\n").replaceAll("(?s)^.*Set-Cookie: ([^;]+);.*$", "$1");
            String r = pide(puerto, "HEAD /api/stream/p1" + host + "Cookie: " + galleta + "\r\n\r\n");
            wifi(r.startsWith("HTTP/1.1 200") && r.contains("Content-Length: 3000000000"), "un vídeo de más de 2 GB dice su tamaño: " + r);

            StringBuilder lista = new StringBuilder("#EXTM3U\n");
            for (int i = 0; i < 6000; i++) lista.append("trozo").append(i).append(".ts\n");
            String[] trozos = s.reescribir(lista.toString(), "http://p/peli/").split("\n");
            wifi("http://p/peli/trozo0.ts".equals(s.direccionDe(trozos[1].split("t=")[1])), "el principio de una película de 6000 trozos se puede ver");

            String directo = s.reescribir("directo.m3u8", "http://p/").trim().split("t=")[1];
            for (int i = 0; i < ServidorWifi.MAX_ENLACES + 10; i++) {
                s.reescribir("vivo" + i + ".ts", "http://p/");
                wifi(s.direccionDe(directo) != null, "un directo no se corta tras " + i + " trozos");
            }
        } finally {
            s.parar();
            proveedor.close();
        }
    }

    public static void main(String[] args) throws Exception {
        idiomas();
        videosLargos(args.length > 5 ? Integer.parseInt(args[5]) : 47933);
        System.out.println("Compartir en la wifi, vídeos largos: bien");
        appAApp(args.length > 4 ? Integer.parseInt(args[4]) : 47931);
        System.out.println("Del móvil a la app de la tele: bien");
        int puerto = Integer.parseInt(args[0]);
        Path dist = Paths.get(args[1]).toAbsolutePath().normalize();
        String motor = args[2];
        String pin = args[3];

        ServidorWifi.Motor m = (metodo, ruta, cuerpo) -> {
            HttpURLConnection c = (HttpURLConnection) new URL(motor).openConnection();
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setReadTimeout(120000);
            c.setRequestProperty("x-metodo", metodo);
            c.setRequestProperty("x-ruta", URLEncoder.encode(ruta, "UTF-8"));
            c.setRequestProperty("x-con-cuerpo", cuerpo == null ? "0" : "1");
            try (OutputStream o = c.getOutputStream()) {
                o.write((cuerpo == null ? "" : cuerpo).getBytes(StandardCharsets.UTF_8));
            }
            int estado = c.getResponseCode();
            InputStream in = estado >= 400 ? c.getErrorStream() : c.getInputStream();
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            if (in != null) {
                byte[] buf = new byte[8192];
                for (int n; (n = in.read(buf)) > 0; ) b.write(buf, 0, n);
            }
            return new ServidorWifi.Respuesta(estado, b.toString("UTF-8"));
        };
        ServidorWifi.Archivos a = ruta -> {
            Path p = dist.resolve(ruta).normalize();
            if (!p.startsWith(dist) || !Files.isRegularFile(p)) throw new IOException("No existe");
            return new FileInputStream(p.toFile());
        };
        new ServidorWifi(m, a, pin, "clave-de-prueba".getBytes(StandardCharsets.UTF_8), puerto).arrancar();
        System.out.println("Compartir en la wifi (prueba) en el puerto " + puerto);
        Thread.currentThread().join();
    }
}
