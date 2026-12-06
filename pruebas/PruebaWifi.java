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

/**
 * Prueba de «Compartir en la wifi» sin Android: arranca el mismo ServidorWifi de la app con
 * la interfaz compilada (apps/web/dist) y un Motor que pasa las rutas de la API a una página de
 * navegador de la prueba (pruebas/e2e.cjs), que hace de página sin pantalla de la app.
 *
 * Uso: java es.reproductor.iptv.PruebaWifi PUERTO CARPETA_DIST URL_MOTOR PIN
 */
public final class PruebaWifi {
    public static void main(String[] args) throws Exception {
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
