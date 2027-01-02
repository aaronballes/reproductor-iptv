package es.reproductor.iptv;

import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.UnsupportedEncodingException;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.regex.Pattern;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * «Compartir en la wifi»: un servidor web pequeño dentro de la app para abrirla desde el navegador
 * de otro aparato de la misma red (una tele sin la app, un móvil, un ordenador).
 *
 * - Entrega la misma interfaz que lleva la app (Archivos).
 * - Las rutas /api/… las resuelve la propia app con su código de siempre (Motor), así que los
 *   datos del proveedor siguen guardados solo en este aparato.
 * - El vídeo pasa por aquí: el navegador nunca ve las direcciones del proveedor, que llevan
 *   usuario y contraseña, sino un número al azar que solo entiende este servidor.
 * - Solo atiende a aparatos de la red de casa y pide un PIN la primera vez.
 *
 * Solo usa Java normal (nada de Android) para poder probarlo fuera del aparato: pruebas/PruebaWifi.java.
 */
final class ServidorWifi {
    static final int PUERTO = 8080;

    /** Lo que responde la app a una ruta /api/…: código y cuerpo (JSON, o texto en /direccion). */
    static final class Respuesta {
        final int estado;
        final String cuerpo;

        Respuesta(int estado, String cuerpo) {
            this.estado = estado;
            this.cuerpo = cuerpo;
        }
    }

    /** Quien resuelve las rutas de la API (la página de la app, sin pantalla). */
    interface Motor {
        Respuesta llamar(String metodo, String ruta, String cuerpo) throws IOException;
    }

    /** Los archivos de la interfaz ya compilada (index.html, assets/…). */
    interface Archivos {
        InputStream abrir(String ruta) throws IOException;
    }

    private static final String GALLETA = "iptv_wifi";
    private static final String SOLO_EN_LA_APP =
            "Los datos del proveedor solo se cambian en la app, en el aparato que comparte.";
    /** Host válido: una IP (o localhost), nunca un nombre. Así una web de fuera no puede hacerse pasar por este servidor. */
    private static final Pattern HOST = Pattern.compile(
            "^(\\d{1,3}(\\.\\d{1,3}){3}|\\[[0-9a-fA-F:.]+\\]|localhost)(:\\d{1,5})?$");
    private static final Pattern VIDEO = Pattern.compile("^/api/(stream/[^/]+|archivo/[^/]+|series/[^/]+/[^/]+)$");
    private static final Pattern MANIFIESTO = Pattern.compile("\\.m3u8($|\\?)", Pattern.CASE_INSENSITIVE);
    private static final Pattern CAMBIOS = Pattern.compile("\\d{1,7}\\.\\d{1,3}(-\\d{1,7}\\.\\d{1,3})*");
    private static final Pattern DESDE = Pattern.compile("^bytes (\\d{1,15})-");
    private static final Pattern URI_ATTR = Pattern.compile("URI=\"([^\"]+)\"");

    private final Motor motor;
    private final Archivos archivos;
    private final byte[] clave;
    private final int puerto;
    private volatile String pin;
    private volatile String pase;

    private ServerSocket socket;
    private final ExecutorService hilos = Executors.newCachedThreadPool();
    /** Conexiones a la vez como mucho (cada vídeo en directo ocupa una mientras dura). */
    private final Semaphore cupo = new Semaphore(48);
    private final SecureRandom azar = new SecureRandom();

    /** Una película larga en HLS pasa de 5000 trozos, y todos salen de una vez en su lista. */
    static final int MAX_ENLACES = 12000;
    /** Direcciones del proveedor → número al azar que ve el navegador (y al revés). */
    private final LinkedHashMap<String, String> numeros = new LinkedHashMap<String, String>(256, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, String> e) {
            if (size() <= MAX_ENLACES) return false;
            enlaces.remove(e.getValue());
            return true;
        }
    };
    private final HashMap<String, String> enlaces = new HashMap<>();
    /** Sesiones HLS abiertas: dirección pedida → a la que redirigió el proveedor (para no abrir otra). */
    private final Map<String, String> sesiones = new HashMap<>();

    private int fallos;
    private long bloqueadoHasta;

    ServidorWifi(Motor motor, Archivos archivos, String pin, byte[] clave, int puerto) {
        this.motor = motor;
        this.archivos = archivos;
        this.clave = clave;
        this.puerto = puerto;
        cambiarPin(pin);
    }

    /** Con un PIN nuevo, los aparatos que ya habían entrado tienen que escribirlo otra vez. */
    synchronized void cambiarPin(String pin) {
        this.pin = pin;
        this.pase = firma("pin:" + pin);
        fallos = 0;
        bloqueadoHasta = 0;
    }

    void arrancar() throws IOException {
        ServerSocket s = new ServerSocket();
        s.setReuseAddress(true);
        s.bind(new InetSocketAddress(puerto));
        socket = s;
        Thread t = new Thread(() -> {
            while (!s.isClosed()) {
                try {
                    Socket c = s.accept();
                    if (!cupo.tryAcquire()) {
                        cerrar(c);
                        continue;
                    }
                    hilos.execute(() -> {
                        try {
                            atender(c);
                        } finally {
                            cupo.release();
                            cerrar(c);
                        }
                    });
                } catch (IOException e) {
                    // Al parar se cierra el socket y se sale.
                }
            }
        }, "compartir-wifi");
        t.setDaemon(true);
        t.start();
    }

    void parar() {
        try {
            if (socket != null) socket.close();
        } catch (IOException ignored) {
        }
        hilos.shutdownNow();
    }

    private static void cerrar(Socket c) {
        try {
            c.close();
        } catch (IOException ignored) {
        }
    }

    // ---------- Peticiones ----------

    private static final class Peticion {
        String metodo;
        String ruta;
        String consulta = "";
        final Map<String, String> cabeceras = new HashMap<>();
        String cuerpo;

        String param(String nombre) {
            return parametro(consulta, nombre);
        }
    }

    static String parametro(String consulta, String nombre) {
        if (consulta == null) return null;
        for (String par : consulta.split("&")) {
            int i = par.indexOf('=');
            String k = i < 0 ? par : par.substring(0, i);
            if (k.equals(nombre)) return decodificar(i < 0 ? "" : par.substring(i + 1));
        }
        return null;
    }

    private static String decodificar(String s) {
        try {
            return URLDecoder.decode(s, "UTF-8");
        } catch (UnsupportedEncodingException | IllegalArgumentException e) {
            return "";
        }
    }

    private static String linea(InputStream in) throws IOException {
        StringBuilder sb = new StringBuilder();
        for (; ; ) {
            int b = in.read();
            if (b < 0) return sb.length() == 0 ? null : sb.toString();
            if (b == '\n') break;
            if (b != '\r') sb.append((char) b);
            if (sb.length() > 8192) throw new IOException("Línea demasiado larga");
        }
        return sb.toString();
    }

    private static Peticion leer(InputStream in) throws IOException {
        String primera = linea(in);
        if (primera == null) return null;
        String[] partes = primera.split(" ");
        if (partes.length < 2) return null;
        Peticion p = new Peticion();
        p.metodo = partes[0].toUpperCase(Locale.ROOT);
        String destino = partes[1];
        int q = destino.indexOf('?');
        p.ruta = decodificar(q < 0 ? destino : destino.substring(0, q));
        if (q >= 0) p.consulta = destino.substring(q + 1);
        for (int n = 0; n < 100; n++) {
            String l = linea(in);
            if (l == null || l.isEmpty()) break;
            int i = l.indexOf(':');
            if (i > 0) p.cabeceras.put(l.substring(0, i).trim().toLowerCase(Locale.ROOT), l.substring(i + 1).trim());
        }
        String largo = p.cabeceras.get("content-length");
        if (largo != null) {
            int n;
            try {
                n = Integer.parseInt(largo);
            } catch (NumberFormatException e) {
                return null;
            }
            if (n < 0 || n > 1_000_000) return null;
            byte[] b = new byte[n];
            int leidos = 0;
            while (leidos < n) {
                int r = in.read(b, leidos, n - leidos);
                if (r < 0) break;
                leidos += r;
            }
            p.cuerpo = new String(b, 0, leidos, "UTF-8");
        }
        return p;
    }

    /** ¿Viene de la red de casa (o del propio aparato)? */
    static boolean deCasa(InetAddress a) {
        if (a == null) return false;
        if (a.isLoopbackAddress() || a.isSiteLocalAddress() || a.isLinkLocalAddress()) return true;
        byte[] b = a.getAddress();
        return b.length == 16 && (b[0] & 0xfe) == 0xfc;
    }

    private void atender(Socket s) {
        try {
            if (!deCasa(s.getInetAddress())) return;
            s.setSoTimeout(30000);
            Peticion p = leer(s.getInputStream());
            if (p == null) return;
            OutputStream out = new BufferedOutputStream(s.getOutputStream(), 65536);
            String host = p.cabeceras.get("host");
            if (host == null || !HOST.matcher(host).matches()) {
                texto(out, 400, "text/plain; charset=utf-8", "Abre la dirección con la IP del aparato, como sale en la app.");
            } else {
                rutas(p, out);
            }
            out.flush();
        } catch (IOException | RuntimeException e) {
            // El otro aparato se ha ido (ha cerrado el vídeo o la página).
        }
    }

    private boolean dentro(Peticion p) {
        String g = p.cabeceras.get("cookie");
        if (g == null) return false;
        for (String parte : g.split(";")) {
            String t = parte.trim();
            if (t.startsWith(GALLETA + "=")) {
                String v = t.substring(GALLETA.length() + 1);
                if (MessageDigest.isEqual(v.getBytes(), pase.getBytes())) return true;
            }
        }
        return false;
    }

    private void rutas(Peticion p, OutputStream out) throws IOException {
        String ruta = p.ruta;
        if (ruta.equals("/entrar")) {
            entrar(p, out);
            return;
        }
        if (!dentro(p)) {
            if (ruta.startsWith("/api/")) json(out, 401, error("Escribe el PIN que sale en la app para entrar."));
            else paginaPin(out, 200, null);
            return;
        }
        if (!ruta.startsWith("/api/")) {
            archivo(p, out);
            return;
        }
        // Quien entra por la wifi puede ver, pero no tocar los datos del proveedor ni las cuentas.
        if (ruta.equals("/api/session")) {
            json(out, 200, "{\"authRequired\":false,\"admin\":false,\"compartida\":true}");
        } else if (ruta.equals("/api/logout")) {
            json(out, 200, "{\"ok\":true}");
        } else if (ruta.equals("/api/login") || ruta.startsWith("/api/users") || ruta.startsWith("/api/settings")) {
            json(out, 403, error(SOLO_EN_LA_APP));
        } else if (ruta.startsWith("/api/mando")) {
            mando(p, out);
        } else if (ruta.startsWith("/api/subs/")) {
            json(out, 404, error("Subtítulos no encontrados"));
        } else if (ruta.equals("/api/proxy")) {
            String t = p.param("t");
            String url = t == null ? null : direccionDe(t);
            if (url == null) json(out, 403, error("Enlace no válido"));
            else reenviar(url, p, out);
        } else if (VIDEO.matcher(ruta).matches()) {
            video(p, out);
        } else {
            String r = ruta + (p.consulta.isEmpty() ? "" : "?" + p.consulta);
            Respuesta res = motor.llamar(p.metodo, r, p.cuerpo);
            json(out, res.estado, res.cuerpo);
        }
    }

    // ---------- Ver en la tele ----------

    /** «Ver en la tele»: las teles abiertas desde aquí se apuntan y el móvil les manda qué poner (Mando). */
    private void mando(Peticion p, OutputStream out) throws IOException {
        String tele = p.param("tele");
        if (p.ruta.equals("/api/mando/teles") && "GET".equals(p.metodo)) {
            json(out, 200, Mando.teles());
        } else if (p.ruta.equals("/api/mando/espera") && "GET".equals(p.metodo)) {
            if (!Mando.idValido(tele)) json(out, 400, error("Tele no válida"));
            else {
                String ms = p.param("ms");
                try {
                    json(out, 200, Mando.escuchar(tele, p.param("nombre"), ms != null && ms.matches("\\d{1,4}") ? Long.parseLong(ms) : 0));
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }
        } else if (p.ruta.equals("/api/mando/estado") && "POST".equals(p.metodo)) {
            if (Mando.idValido(tele) && p.cuerpo != null) Mando.informar(tele, p.cuerpo);
            json(out, 200, "{\"ok\":true}");
        } else if (p.ruta.equals("/api/mando") && "POST".equals(p.metodo)) {
            if (!Mando.idValido(tele) || p.cuerpo == null) {
                json(out, 400, error("No se ha podido mandar a la tele. Vuelve a elegirlo."));
            } else if (!Mando.mandar(tele, p.cuerpo)) {
                json(out, 404, error("Esa tele ya no está abierta. Abre la app en la tele y vuelve a intentarlo."));
            } else {
                json(out, 200, "{\"ok\":true}");
            }
        } else {
            json(out, 404, error("No encontrado"));
        }
    }

    // ---------- PIN ----------

    private void entrar(Peticion p, OutputStream out) throws IOException {
        String escrito = "POST".equals(p.metodo) ? parametro(p.cuerpo, "pin") : p.param("pin");
        if (escrito == null) {
            paginaPin(out, 200, null);
            return;
        }
        String aviso;
        synchronized (this) {
            long ahora = System.currentTimeMillis();
            if (ahora < bloqueadoHasta) {
                aviso = Textos.t("Demasiados intentos. Espera un minuto y vuelve a probar.");
            } else if (MessageDigest.isEqual(escrito.trim().getBytes(), pin.getBytes())) {
                fallos = 0;
                aviso = null;
            } else {
                // Cinco intentos y a esperar un minuto: así no se puede probar PIN tras PIN.
                if (++fallos >= 5) {
                    fallos = 0;
                    bloqueadoHasta = ahora + 60_000;
                }
                aviso = Textos.t("Ese PIN no es. Míralo en la app, en «Compartir en la wifi».");
            }
        }
        if (aviso != null) {
            paginaPin(out, 403, aviso);
            return;
        }
        cabecera(out, 303, "text/plain; charset=utf-8", 0,
                "Location: /\r\nSet-Cookie: " + GALLETA + "=" + pase + "; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax\r\n");
    }

    private void paginaPin(OutputStream out, int estado, String aviso) throws IOException {
        String html = "<!DOCTYPE html><html lang=\"" + Textos.idioma() + "\"><head><meta charset=\"utf-8\">"
                + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
                + "<title>Teleteca IPTV</title><style>"
                + "html,body{margin:0;height:100%;background:#14100d;color:#f4ede7;font-family:sans-serif}"
                + "body{display:-webkit-box;display:-webkit-flex;display:flex;-webkit-box-align:center;-webkit-align-items:center;align-items:center;-webkit-box-pack:center;-webkit-justify-content:center;justify-content:center}"
                + "form{max-width:28rem;padding:2rem;text-align:center}h1{font-size:1.8rem;margin:0 0 1rem}"
                + "p{font-size:1.1rem;line-height:1.5;color:#cbbdb1;margin:0 0 1.2rem}"
                + "input{font-size:2.2rem;width:10rem;text-align:center;letter-spacing:.4em;padding:.4rem;border-radius:.5rem;border:.15rem solid #ff7a3d;background:#1f1814;color:#fff}"
                + "button{display:block;margin:1.2rem auto 0;font-size:1.3rem;padding:.7rem 2.4rem;border:0;border-radius:.5rem;background:#ff7a3d;color:#2a1006}"
                + "input:focus,button:focus{outline:.2rem solid #ffd34d;outline-offset:.15rem}.aviso{color:#ff9d9d}"
                + "</style></head><body><form method=\"post\" action=\"/entrar\">"
                + "<h1>Teleteca IPTV</h1>"
                + "<p>" + Textos.t("Escribe el PIN que sale en la app, en «Compartir en la wifi».") + "</p>"
                + (aviso == null ? "" : "<p class=\"aviso\" role=\"alert\">" + aviso + "</p>")
                + "<input name=\"pin\" type=\"tel\" inputmode=\"numeric\" maxlength=\"8\" autocomplete=\"off\" autofocus>"
                + "<button type=\"submit\">" + Textos.t("Entrar") + "</button>"
                + "</form></body></html>";
        texto(out, estado, "text/html; charset=utf-8", html);
    }

    // ---------- Archivos de la interfaz ----------

    private static final Map<String, String> TIPOS = new HashMap<>();

    static {
        TIPOS.put("html", "text/html; charset=utf-8");
        TIPOS.put("js", "text/javascript; charset=utf-8");
        TIPOS.put("mjs", "text/javascript; charset=utf-8");
        TIPOS.put("css", "text/css; charset=utf-8");
        TIPOS.put("json", "application/json");
        TIPOS.put("webmanifest", "application/manifest+json");
        TIPOS.put("svg", "image/svg+xml");
        TIPOS.put("png", "image/png");
        TIPOS.put("jpg", "image/jpeg");
        TIPOS.put("ico", "image/x-icon");
        TIPOS.put("woff2", "font/woff2");
        TIPOS.put("txt", "text/plain; charset=utf-8");
    }

    private void archivo(Peticion p, OutputStream out) throws IOException {
        if (!"GET".equals(p.metodo) && !"HEAD".equals(p.metodo)) {
            texto(out, 405, "text/plain; charset=utf-8", "");
            return;
        }
        String r = p.ruta.substring(1);
        if (r.isEmpty()) r = "index.html";
        if (r.contains("..") || r.contains("\\") || r.startsWith("/")) {
            texto(out, 404, "text/plain; charset=utf-8", "No encontrado");
            return;
        }
        InputStream in;
        try {
            in = archivos.abrir(r);
        } catch (IOException e) {
            in = null;
        }
        if (in == null) {
            texto(out, 404, "text/plain; charset=utf-8", "No encontrado");
            return;
        }
        try {
            int punto = r.lastIndexOf('.');
            String tipo = TIPOS.get(punto < 0 ? "" : r.substring(punto + 1).toLowerCase(Locale.ROOT));
            // Los archivos de assets/ llevan su huella en el nombre: no cambian nunca.
            String cache = r.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-cache";
            cabecera(out, 200, tipo == null ? "application/octet-stream" : tipo, -1, "Cache-Control: " + cache + "\r\n");
            if (!"HEAD".equals(p.metodo)) copiar(in, out);
        } finally {
            in.close();
        }
    }

    // ---------- Vídeo ----------

    private void video(Peticion p, OutputStream out) throws IOException {
        // Lo ya emitido (/api/archivo) lleva en la consulta de qué hora a qué hora.
        String src = p.ruta.startsWith("/api/archivo/") ? p.ruta + "?" + p.consulta : p.ruta;
        Respuesta d = motor.llamar("GET", "/direccion?src=" + URLEncoder.encode(src, "UTF-8"), null);
        String[] partes = d.estado == 200 && d.cuerpo != null ? d.cuerpo.split("\n", -1) : new String[0];
        if (partes.length == 0 || partes[0].isEmpty()) {
            json(out, 404, error("No se ha encontrado este canal, película o capítulo. Vuelve a la lista y elígelo otra vez."));
            return;
        }
        String alt = partes.length > 1 ? partes[1] : "";
        reenviar("hls".equals(p.param("f")) && !alt.isEmpty() ? alt : partes[0], p, out);
    }

    /**
     * Voz elegida (?voz=posición.valor-posición.valor…): bytes de la cabecera del vídeo que la página
     * pide cambiar para que el navegador solo vea esa voz (pistas.ts). Por orden, o vacío si no vale.
     */
    static TreeMap<Long, Integer> cambios(String voz) {
        TreeMap<Long, Integer> r = new TreeMap<>();
        if (voz == null || voz.length() > 4000 || !CAMBIOS.matcher(voz).matches()) return r;
        for (String c : voz.split("-")) {
            int punto = c.indexOf('.');
            int valor = Integer.parseInt(c.substring(punto + 1));
            if (valor < 256) r.put(Long.parseLong(c.substring(0, punto)), valor);
        }
        return r;
    }

    /** Posición del archivo por la que empieza la respuesta del proveedor. */
    private static long desde(int code, String contentRange) {
        if (code != 206 || contentRange == null) return 0;
        java.util.regex.Matcher m = DESDE.matcher(contentRange);
        return m.find() ? Long.parseLong(m.group(1)) : 0;
    }

    /** Tamaño que dice el proveedor, o -1. (getContentLength no llega a los vídeos de más de 2 GB.) */
    private static long largo(String v) {
        return v != null && v.matches("\\d{1,15}") ? Long.parseLong(v) : -1;
    }

    /** Número que ve el navegador en lugar de la dirección del proveedor. */
    private synchronized String numero(String url) {
        String n = numeros.get(url);
        if (n != null) return n;
        byte[] b = new byte[16];
        azar.nextBytes(b);
        n = hex(b);
        numeros.put(url, n);
        enlaces.put(n, url);
        return n;
    }

    /** La dirección de un número. Cuenta como usada: la lista de un directo se pide durante horas. */
    synchronized String direccionDe(String numero) {
        String url = enlaces.get(numero);
        if (url != null) numeros.get(url);
        return url;
    }

    private String proxy(String url) {
        return "/api/proxy?t=" + numero(url);
    }

    /** Reescribe una lista HLS para que todo (variantes, trozos, claves) pase por aquí. */
    String reescribir(String texto, String base) {
        StringBuilder sb = new StringBuilder();
        for (String l : texto.split("\r?\n", -1)) {
            String t = l.trim();
            if (t.isEmpty()) {
                sb.append(l);
            } else if (t.startsWith("#")) {
                java.util.regex.Matcher m = URI_ATTR.matcher(l);
                StringBuffer r = new StringBuffer();
                while (m.find()) {
                    m.appendReplacement(r, java.util.regex.Matcher.quoteReplacement("URI=\"" + proxy(absoluta(m.group(1), base)) + "\""));
                }
                m.appendTail(r);
                sb.append(r);
            } else {
                sb.append(proxy(absoluta(t, base)));
            }
            sb.append('\n');
        }
        return sb.toString();
    }

    private static String absoluta(String u, String base) {
        try {
            return new URL(new URL(base), u).toString();
        } catch (IOException e) {
            return u;
        }
    }

    private static HttpURLConnection abrir(String url, String rango, int espera) throws IOException {
        for (int i = 0; i < 6; i++) {
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15000);
            c.setReadTimeout(espera);
            c.setRequestProperty("User-Agent", "VLC/3.0.20 LibVLC/3.0.20");
            if (rango != null) c.setRequestProperty("Range", rango);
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

    private static boolean viva(String url) {
        try {
            HttpURLConnection c = abrir(url, null, 10000);
            int code = c.getResponseCode();
            c.disconnect();
            return code >= 200 && code < 300;
        } catch (IOException e) {
            return false;
        }
    }

    private void reenviar(String url, Peticion p, OutputStream out) throws IOException {
        String recordada;
        synchronized (sesiones) {
            recordada = sesiones.get(url);
        }
        if (recordada != null) {
            // Volver a la misma sesión en vez de abrir otra: el proveedor suele permitir una sola conexión.
            if (viva(recordada)) {
                redirigir(out, proxy(recordada));
                return;
            }
            synchronized (sesiones) {
                sesiones.remove(url);
            }
        }
        HttpURLConnection c;
        int code;
        try {
            c = abrir(url, p.cabeceras.get("range"), 60000);
            code = c.getResponseCode();
        } catch (IOException e) {
            json(out, 502, error("No se pudo conectar con el proveedor"));
            return;
        }
        try {
            if (code < 200 || code >= 300) {
                json(out, 502, error("El proveedor respondió " + code));
                return;
            }
            String fin = c.getURL().toString();
            String tipo = c.getContentType();
            boolean lista = (tipo != null && tipo.toLowerCase(Locale.ROOT).contains("mpegurl")) || MANIFIESTO.matcher(fin).find();
            if (lista && !fin.equals(url)) {
                // El proveedor ha mandado a la lista de una sesión concreta (Xtream lo hace así).
                synchronized (sesiones) {
                    sesiones.put(url, fin);
                }
                redirigir(out, proxy(fin));
                return;
            }
            InputStream in = c.getInputStream();
            if (lista) {
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                byte[] b = new byte[16384];
                for (int n; (n = in.read(b)) > 0 && buf.size() < 8_000_000; ) buf.write(b, 0, n);
                texto(out, 200, "application/vnd.apple.mpegurl", reescribir(buf.toString("UTF-8"), fin));
                return;
            }
            StringBuilder extra = new StringBuilder("Cache-Control: no-store\r\nX-Cambia-Voz: 1\r\n");
            for (String h : new String[]{"Content-Range", "Accept-Ranges"}) {
                String v = c.getHeaderField(h);
                if (v != null) extra.append(h).append(": ").append(v).append("\r\n");
            }
            long largo = largo(c.getHeaderField("Content-Length"));
            cabecera(out, code, tipo == null ? "application/octet-stream" : tipo, largo, extra.toString());
            if (!"HEAD".equals(p.metodo)) copiar(in, out, desde(code, c.getHeaderField("Content-Range")), cambios(p.param("voz")));
        } finally {
            // Al cerrar el vídeo en el otro aparato se corta también con el proveedor.
            c.disconnect();
        }
    }

    // ---------- Respuestas ----------

    private static void copiar(InputStream in, OutputStream out) throws IOException {
        copiar(in, out, 0, new TreeMap<>());
    }

    /** Copia cambiando algunos bytes por su posición en el archivo (el primero que se lee está en «pos»). */
    private static void copiar(InputStream in, OutputStream out, long pos, TreeMap<Long, Integer> cambios) throws IOException {
        byte[] b = new byte[65536];
        for (int n; (n = in.read(b)) > 0; ) {
            for (Map.Entry<Long, Integer> c : cambios.subMap(pos, pos + n).entrySet()) {
                b[(int) (c.getKey() - pos)] = c.getValue().byteValue();
            }
            pos += n;
            out.write(b, 0, n);
            if (in.available() == 0) out.flush();
        }
    }

    private static String razon(int estado) {
        switch (estado) {
            case 200: return "OK";
            case 206: return "Partial Content";
            case 302: return "Found";
            case 303: return "See Other";
            case 400: return "Bad Request";
            case 401: return "Unauthorized";
            case 403: return "Forbidden";
            case 404: return "Not Found";
            case 405: return "Method Not Allowed";
            case 502: return "Bad Gateway";
            default: return "Estado";
        }
    }

    private static void cabecera(OutputStream out, int estado, String tipo, long largo, String extra) throws IOException {
        StringBuilder sb = new StringBuilder();
        sb.append("HTTP/1.1 ").append(estado).append(' ').append(razon(estado)).append("\r\n");
        sb.append("Content-Type: ").append(tipo).append("\r\n");
        if (largo >= 0) sb.append("Content-Length: ").append(largo).append("\r\n");
        sb.append("X-Content-Type-Options: nosniff\r\n");
        sb.append("Connection: close\r\n");
        if (extra != null) sb.append(extra);
        sb.append("\r\n");
        out.write(sb.toString().getBytes("UTF-8"));
    }

    private static void texto(OutputStream out, int estado, String tipo, String cuerpo) throws IOException {
        byte[] b = cuerpo.getBytes("UTF-8");
        cabecera(out, estado, tipo, b.length, "Cache-Control: no-store\r\n");
        out.write(b);
    }

    private static void json(OutputStream out, int estado, String cuerpo) throws IOException {
        texto(out, estado, "application/json; charset=utf-8", cuerpo == null ? "null" : cuerpo);
    }

    private static void redirigir(OutputStream out, String a) throws IOException {
        cabecera(out, 302, "text/plain; charset=utf-8", 0, "Location: " + a + "\r\nCache-Control: no-store\r\n");
    }

    static String error(String mensaje) {
        StringBuilder sb = new StringBuilder("{\"error\":\"");
        for (char ch : mensaje.toCharArray()) {
            if (ch == '"' || ch == '\\') sb.append('\\').append(ch);
            else if (ch < 0x20) sb.append(String.format(Locale.ROOT, "\\u%04x", (int) ch));
            else sb.append(ch);
        }
        return sb.append("\"}").toString();
    }

    private String firma(String texto) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(clave, "HmacSHA256"));
            return hex(mac.doFinal(texto.getBytes("UTF-8")));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    static String hex(byte[] b) {
        StringBuilder sb = new StringBuilder();
        for (byte x : b) sb.append(String.format(Locale.ROOT, "%02x", x & 0xff));
        return sb.toString();
    }
}
