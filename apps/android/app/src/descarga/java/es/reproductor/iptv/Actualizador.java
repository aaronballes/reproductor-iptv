package es.reproductor.iptv;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.os.Build;
import android.os.SystemClock;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Versiones nuevas de la app. Cada versión publicada en GitHub se llama app-vN, donde N es su
 * número de versión (versionCode). Si hay una mayor que la instalada, la página lo avisa y,
 * al pulsar «Actualizar», se descarga y se instala encima (Android pide confirmarlo).
 */
final class Actualizador {
    static final String ACCION_INSTALADO = "es.reproductor.iptv.INSTALADO";
    /** ¿La actualiza una tienda? Esta versión no: se actualiza sola. */
    static final boolean TIENDA = false;

    private static final String REPO = "aaronballes/reproductor-iptv";
    private static final String API = "https://api.github.com/repos/" + REPO + "/releases/latest";
    private static final String WEB = "https://github.com/" + REPO + "/releases/latest";
    private static final String APK = "https://github.com/" + REPO + "/releases/latest/download/reproductor-iptv.apk";

    interface Aviso {
        /** Estado para la página, en JSON: disponible, descargando o error. */
        void estado(String json);
    }

    private final Activity activity;
    private final Aviso aviso;
    private volatile String estado = "";
    private volatile boolean ocupado;
    /** Cuándo se miró por última vez (0: hay que mirar). */
    private volatile long mirado;
    private static final long CADA = 10 * 60_000L;

    Actualizador(Activity activity, Aviso aviso) {
        this.activity = activity;
        this.aviso = aviso;
    }

    /** Último estado conocido (vacío si no hay nada que decir). */
    String estado() {
        return estado;
    }

    private void avisar(String json) {
        estado = json;
        aviso.estado(json);
    }

    private static String json(String estado, String clave, String valor) {
        try {
            JSONObject o = new JSONObject().put("estado", estado);
            if (clave != null) o.put(clave, valor);
            return o.toString();
        } catch (Exception e) {
            return "";
        }
    }

    private int versionInstalada() {
        try {
            return activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0).versionCode;
        } catch (Exception e) {
            return Integer.MAX_VALUE;
        }
    }

    /**
     * Mira en GitHub en segundo plano, al abrir la app y cada vez que se vuelve a ella (al salir con
     * el botón de inicio de la tele sigue abierta por detrás). Sin conexión no dice nada.
     */
    void comprobar() {
        long ahora = SystemClock.elapsedRealtime();
        if (ocupado || (mirado != 0 && ahora - mirado < CADA)) return;
        mirado = ahora;
        mirar(false);
    }

    /** Botón «Buscar versión nueva» de Ajustes: mira ahora y siempre dice qué ha pasado. */
    void buscar() {
        if (ocupado) return;
        mirado = SystemClock.elapsedRealtime();
        aviso.estado(json("buscando", null, null));
        mirar(true);
    }

    private void mirar(boolean decirlo) {
        new Thread(() -> {
            int nueva = ultima();
            if (ocupado) return;
            if (nueva == 0) mirado = 0;
            if (nueva > versionInstalada()) avisar(json("disponible", "version", "1." + nueva));
            else if (decirlo) aviso.estado(json(nueva == 0 ? "sin-respuesta" : "al-dia", null, null));
        }).start();
    }

    /**
     * Número de la última versión publicada, o 0 si no se ha podido saber. Primero se mira a dónde lleva
     * el enlace de descarga; la API de GitHub solo contesta 60 veces por hora a cada conexión, y muchas
     * compañías de internet dan la misma a varias casas.
     */
    private static int ultima() {
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(WEB).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15000);
            c.setReadTimeout(15000);
            c.setRequestProperty("User-Agent", Descarga.UA);
            c.getResponseCode();
            String a = c.getHeaderField("Location");
            c.disconnect();
            int n = numero(a == null ? "" : a.substring(a.lastIndexOf('/') + 1));
            if (n > 0) return n;
        } catch (Exception ignored) {
            // Queda la API.
        }
        try {
            HttpURLConnection c = Descarga.abrir(API);
            if (c.getResponseCode() != 200) return 0;
            return numero(new JSONObject(leer(c.getInputStream())).optString("tag_name"));
        } catch (Exception e) {
            return 0;
        }
    }

    private static int numero(String etiqueta) {
        Matcher m = Pattern.compile("^app-v(\\d+)$").matcher(etiqueta);
        return m.find() ? Integer.parseInt(m.group(1)) : 0;
    }

    /** Descarga la versión nueva y se la da a Android para instalarla. */
    void actualizar() {
        if (ocupado) return;
        ocupado = true;
        avisar(json("descargando", null, null));
        new Thread(() -> {
            PackageInstaller.Session session = null;
            try {
                PackageInstaller pi = activity.getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams params =
                        new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                session = pi.openSession(pi.createSession(params));
                HttpURLConnection c = Descarga.abrir(APK);
                if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
                try (InputStream in = c.getInputStream(); OutputStream out = session.openWrite("app", 0, -1)) {
                    byte[] buf = new byte[65536];
                    for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
                    session.fsync(out);
                }
                Intent vuelta = new Intent(activity, MainActivity.class).setAction(ACCION_INSTALADO);
                int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                PendingIntent pend = PendingIntent.getActivity(activity, 7, vuelta, flags);
                session.commit(pend.getIntentSender());
                session.close();
            } catch (Exception e) {
                if (session != null) session.abandon();
                fallo(Textos.t("No se ha podido descargar la versión nueva. Revisa la conexión e inténtalo otra vez."));
            }
        }).start();
    }

    /** Respuesta de Android a la instalación (llega a MainActivity.onNewIntent). */
    void resultado(Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirmar = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirmar != null) {
                try {
                    activity.startActivity(confirmar.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    return;
                } catch (Exception ignored) {
                    // Se explica abajo cómo hacerlo a mano.
                }
            }
        }
        if (status == PackageInstaller.STATUS_SUCCESS) return;
        fallo(Textos.t("No se ha podido instalar la versión nueva. Si el Fire TV no lo deja, activa Ajustes › Mi Fire TV › Opciones para desarrolladores › Instalar apps desconocidas › Teleteca IPTV, o instálala con Downloader."));
    }

    private void fallo(String mensaje) {
        ocupado = false;
        avisar(json("error", "mensaje", mensaje));
    }

    private static String leer(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
        return out.toString("UTF-8");
    }
}
