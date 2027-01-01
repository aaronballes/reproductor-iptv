package es.reproductor.iptv;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;

import java.io.IOException;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * «Compartir en la wifi» encendido: el servidor web de la app sigue funcionando aunque se cierre,
 * mientras el aparato esté encendido. Android exige enseñar una notificación mientras tanto.
 *
 * Las rutas de la API las resuelve una página de la app sin pantalla (el mismo código que usa la
 * app, con el proveedor guardado en este aparato).
 */
public class ServicioCompartir extends Service {
    static final String PARAR = "es.reproductor.iptv.PARAR_COMPARTIR";
    private static final String CANAL = "compartir";
    private static final int AVISO = 7;

    static volatile ServidorWifi servidor;
    static volatile String error;
    private static volatile ServicioCompartir actual;

    private Handler principal;
    private WebView web;
    private volatile CountDownLatch listo = new CountDownLatch(1);
    private final Map<String, Pendiente> pendientes = new ConcurrentHashMap<>();
    private final AtomicInteger siguiente = new AtomicInteger();
    private PowerManager.WakeLock despierto;
    private WifiManager.WifiLock wifi;

    private static final class Pendiente {
        final CountDownLatch hecho = new CountDownLatch(1);
        volatile ServidorWifi.Respuesta respuesta;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        actual = this;
        MainActivity.cargarIdioma(this);
        principal = new Handler(Looper.getMainLooper());
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel c = new NotificationChannel(CANAL, Textos.t("Compartir en la wifi"), NotificationManager.IMPORTANCE_LOW);
            c.setDescription(Textos.t("Aviso mientras la app se puede abrir desde otros aparatos de la wifi"));
            ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).createNotificationChannel(c);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // Android pide enseñar la notificación enseguida, también si se va a apagar.
        try {
            aPrimerPlano();
        } catch (RuntimeException e) {
            // Android 12 y siguientes no dejan seguir en segundo plano cuando es el sistema quien vuelve
            // a encenderlo tras cerrar la app. Se enciende al abrirla (Compartir.recuperar).
            error = Textos.t("Android no ha dejado encenderlo. Abre la app y vuelve a intentarlo.");
            stopSelf();
            return START_NOT_STICKY;
        }
        if (intent != null && PARAR.equals(intent.getAction())) {
            Compartir.prefs(this).edit().putBoolean("activo", false).apply();
            stopSelf();
            return START_NOT_STICKY;
        }
        if (servidor == null) {
            try {
                ServidorWifi s = new ServidorWifi(this::llamar, ruta -> getAssets().open(ruta),
                        Compartir.pin(this), Compartir.clave(this), ServidorWifi.PUERTO);
                s.arrancar();
                servidor = s;
                error = null;
            } catch (IOException e) {
                error = Textos.t("No se ha podido encender: otra app de este aparato está usando el puerto ")
                        + ServidorWifi.PUERTO + Textos.t(". Ciérrala o reinicia el aparato y vuelve a intentarlo.");
                Compartir.prefs(this).edit().putBoolean("activo", false).apply();
                stopSelf();
                return START_NOT_STICKY;
            }
            crearPagina();
            mantenerDespierto();
        }
        aPrimerPlano();
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        ServidorWifi s = servidor;
        servidor = null;
        if (s != null) s.parar();
        for (Pendiente p : pendientes.values()) p.hecho.countDown();
        pendientes.clear();
        if (web != null) {
            web.destroy();
            web = null;
        }
        if (despierto != null && despierto.isHeld()) despierto.release();
        if (wifi != null && wifi.isHeld()) wifi.release();
        if (actual == this) actual = null;
        super.onDestroy();
    }

    /** Vuelve a pintar la notificación (al cambiar el PIN). */
    static void avisar(Context c) {
        ServicioCompartir s = actual;
        if (s != null && servidor != null) s.principal.post(s::aPrimerPlano);
    }

    private void aPrimerPlano() {
        Notification n = notificacion();
        if (Build.VERSION.SDK_INT >= 34) startForeground(AVISO, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(AVISO, n);
    }

    @SuppressWarnings("deprecation")
    private Notification notificacion() {
        int inmutable = Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0;
        PendingIntent abrir = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class),
                PendingIntent.FLAG_UPDATE_CURRENT | inmutable);
        PendingIntent parar = PendingIntent.getService(this, 1, new Intent(this, ServicioCompartir.class).setAction(PARAR),
                PendingIntent.FLAG_UPDATE_CURRENT | inmutable);
        String dir = Compartir.direccion();
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CANAL) : new Notification.Builder(this);
        return b.setSmallIcon(R.drawable.ic_compartir)
                .setContentTitle(Textos.t("Compartiendo en la wifi"))
                .setContentText(dir.isEmpty() ? Textos.t("Este aparato no está conectado a ninguna red")
                        : dir + "  ·  PIN " + Compartir.pin(this))
                .setContentIntent(abrir)
                .setOngoing(true)
                .addAction(0, Textos.t("Dejar de compartir"), parar)
                .build();
    }

    /** Que no se duerma la wifi ni el procesador mientras alguien ve algo desde otro aparato. */
    @SuppressLint("WakelockTimeout")
    private void mantenerDespierto() {
        try {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            despierto = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "iptv:compartir");
            despierto.acquire();
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
            if (wm != null) {
                wifi = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "iptv:compartir");
                wifi.acquire();
            }
        } catch (RuntimeException ignored) {
            // Sin esto también funciona; solo puede cortarse si el aparato entra en reposo.
        }
    }

    // ---------- La página sin pantalla que resuelve la API ----------

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void crearPagina() {
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        WebViewAssetLoader assets = new WebViewAssetLoader.Builder()
                .addPathHandler("/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detalle) {
                // Android ha cerrado la página por falta de memoria. Sin esto cierra la app entera,
                // también el vídeo que se esté viendo: se vuelve a abrir solo la página.
                if (view != web) return true;
                listo = new CountDownLatch(1);
                for (Pendiente p : pendientes.values()) p.hecho.countDown();
                pendientes.clear();
                web.destroy();
                web = null;
                principal.postDelayed(() -> {
                    if (servidor != null && web == null) crearPagina();
                }, 1000);
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return MainActivity.local(assets, request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }
        });
        web.addJavascriptInterface(new Puente(), "IPTVServidor");
        web.layout(0, 0, 1, 1);
        // Misma dirección que la app: comparte con ella los datos del proveedor guardados.
        web.loadUrl("https://" + MainActivity.HOST + "/index.html");
    }

    private class Puente {
        @JavascriptInterface
        public void listo() {
            listo.countDown();
        }

        @JavascriptInterface
        public void responder(String id, int estado, String cuerpo) {
            Pendiente p = pendientes.remove(id);
            if (p == null) return;
            p.respuesta = new ServidorWifi.Respuesta(estado, cuerpo);
            p.hecho.countDown();
        }
    }

    /** Pasa una ruta de la API a la página y espera su respuesta (se llama desde el servidor, nunca en el hilo principal). */
    private ServidorWifi.Respuesta llamar(String metodo, String ruta, String cuerpo) throws IOException {
        if (!Premium.activo(this)) {
            return new ServidorWifi.Respuesta(403, ServidorWifi.error(
                    "Compartir en la wifi es una función Premium. Actívala en la app del aparato que comparte."));
        }
        try {
            if (!listo.await(30, TimeUnit.SECONDS)) throw new IOException("La app no ha arrancado");
            String id = String.valueOf(siguiente.incrementAndGet());
            Pendiente p = new Pendiente();
            pendientes.put(id, p);
            String js = "window.iptvServir&&window.iptvServir(" + JSONObject.quote(id) + "," + JSONObject.quote(metodo) + ","
                    + JSONObject.quote(ruta) + "," + (cuerpo == null ? "null" : JSONObject.quote(cuerpo)) + ")";
            principal.post(() -> {
                if (web != null) web.evaluateJavascript(js, null);
            });
            // La guía de programación puede tardar en cargarse la primera vez.
            if (!p.hecho.await(5, TimeUnit.MINUTES) || p.respuesta == null) {
                pendientes.remove(id);
                return new ServidorWifi.Respuesta(502, ServidorWifi.error("La app no ha respondido a tiempo. Vuelve a intentarlo."));
            }
            return p.respuesta;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException(e);
        }
    }
}
