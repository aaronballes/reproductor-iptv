package es.reproductor.iptv;

import android.webkit.WebResourceResponse;

import java.io.BufferedInputStream;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Map;
import java.util.zip.GZIPInputStream;

/**
 * Descargas al proveedor que pide la página (lista, guía, capítulos…).
 * Las hace la app, así que no hay problemas de CORS y salen con la IP de casa.
 */
final class Descarga {
    static final String UA = "VLC/3.0.20 LibVLC/3.0.20";

    private Descarga() {}

    static WebResourceResponse get(String url) {
        if (url == null || !(url.startsWith("http://") || url.startsWith("https://"))) return sinConexion();
        try {
            HttpURLConnection c = abrir(url);
            int code = c.getResponseCode();
            InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
            if (in == null) in = new ByteArrayInputStream(new byte[0]);
            // Muchas guías vienen comprimidas (.xml.gz) aunque el servidor no lo diga.
            BufferedInputStream buf = new BufferedInputStream(in, 65536);
            buf.mark(2);
            int b1 = buf.read();
            int b2 = buf.read();
            buf.reset();
            InputStream body = b1 == 0x1f && b2 == 0x8b ? new GZIPInputStream(buf, 65536) : buf;

            String type = c.getContentType();
            String mime = type == null ? "application/octet-stream" : type.split(";")[0].trim();
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-store");
            // Una redirección que no se ha podido seguir no es una respuesta válida para la página.
            if (code < 200 || (code >= 300 && code < 400)) code = 502;
            String reason = c.getResponseMessage();
            if (reason == null || reason.trim().isEmpty()) reason = code < 400 ? "OK" : "Error";
            return new WebResourceResponse(mime, null, code, reason, headers, body);
        } catch (IOException | RuntimeException e) {
            return sinConexion();
        }
    }

    /** Abre la conexión siguiendo redirecciones, también de http a https y al revés. */
    static HttpURLConnection abrir(String url) throws IOException {
        for (int i = 0; i < 6; i++) {
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15000);
            c.setReadTimeout(60000);
            c.setRequestProperty("User-Agent", UA);
            int code = c.getResponseCode();
            String next = c.getHeaderField("Location");
            if (code >= 300 && code < 400 && next != null) {
                url = new URL(new URL(url), next).toString();
                c.disconnect();
                continue;
            }
            return c;
        }
        throw new IOException("Demasiadas redirecciones");
    }

    private static WebResourceResponse sinConexion() {
        Map<String, String> headers = new HashMap<>();
        headers.put("x-nativo", "sin-conexion");
        headers.put("Cache-Control", "no-store");
        return new WebResourceResponse("text/plain", "utf-8", 502, "Bad Gateway", headers,
                new ByteArrayInputStream(new byte[0]));
    }
}
