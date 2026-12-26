package es.reproductor.iptv;

import java.io.ByteArrayOutputStream;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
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

    public static void main(String[] args) throws Exception {
        idiomas();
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
