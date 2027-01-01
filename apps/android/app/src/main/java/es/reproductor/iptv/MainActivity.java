package es.reproductor.iptv;

import android.annotation.SuppressLint;
import android.annotation.TargetApi;
import android.app.Activity;
import android.app.UiModeManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;

import java.lang.ref.WeakReference;
import java.util.Locale;

/**
 * Pantalla principal: la misma interfaz que la web, guardada dentro de la app.
 * La página no tiene servidor: lo que necesita del proveedor lo pide a /nativo/get,
 * que descarga la app desde este aparato (sin CORS y con la IP de casa).
 */
public class MainActivity extends Activity {
    static final String HOST = "appassets.androidplatform.net";
    private static final int REPRODUCTOR = 1;
    private static final int ARCHIVO = 2;
    private static final int NOTIFICACIONES = 3;

    /** La pantalla principal abierta ahora (el reproductor le avisa al pasar a la ventanita). */
    private static WeakReference<MainActivity> abierta = new WeakReference<>(null);

    /** Canal de la notificación tocada, hasta que la página lo recoge. */
    private volatile String avisoPendiente = "";
    private volatile boolean delante;
    private WebView web;
    /** Cuándo se abrió esta pantalla y si Android le ha cerrado la página (hay que volver a cargarla). */
    private final long creada = SystemClock.elapsedRealtime();
    private boolean paginaCaida;
    /** Tele: el canal en pequeño al lado de la lista (null en móviles y tabletas). */
    private Pantallita pantallita;
    /** El botón «atrás» se ha empezado a pulsar aquí. */
    private boolean atrasPulsado;
    private WebViewAssetLoader assets;
    private Actualizador actualizador;
    private Premium premium;
    /** Archivo que está eligiendo la página (copia de seguridad), si hay uno. */
    private ValueCallback<Uri[]> elegirArchivo;

    /** ¿Es una tele (Fire TV, Android TV) que se maneja con mando, y no un móvil o una tableta? */
    static boolean esTele(Context c) {
        UiModeManager ui = (UiModeManager) c.getSystemService(Context.UI_MODE_SERVICE);
        if (ui != null && ui.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION) return true;
        PackageManager pm = c.getPackageManager();
        return pm.hasSystemFeature("amazon.hardware.fire_tv")
                || pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
                || !pm.hasSystemFeature(PackageManager.FEATURE_TOUCHSCREEN);
    }

    /** Idioma de los textos de Android: el último que dijo la página o, antes de eso, el del aparato. */
    static void cargarIdioma(Context c) {
        String delAparato = Locale.getDefault().getLanguage().matches("es|ca|gl|eu") ? "es" : "en";
        Textos.poner(c.getSharedPreferences("idioma", MODE_PRIVATE).getString("app", delAparato));
    }

    /** La interfaz guardada en la app y las descargas al proveedor que pide (/nativo/get). */
    static WebResourceResponse local(WebViewAssetLoader assets, Uri u) {
        if (!HOST.equals(u.getHost())) return null;
        if ("/nativo/get".equals(u.getPath())) return Descarga.get(u.getQueryParameter("u"));
        return assets.shouldInterceptRequest(u);
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        abierta = new WeakReference<>(this);
        cargarIdioma(this);
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        FrameLayout raiz = new FrameLayout(this);
        raiz.addView(web, new FrameLayout.LayoutParams(-1, -1));
        if (esTele(this)) pantallita = new Pantallita(this, raiz);
        setContentView(conMargenes(raiz));

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        // Los logotipos de los canales suelen venir por http://.
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

        assets = new WebViewAssetLoader.Builder()
                .addPathHandler("/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return local(assets, request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // La app solo muestra su propia interfaz.
                return !HOST.equals(request.getUrl().getHost());
            }

            /**
             * La página va en un proceso aparte, y Android lo puede cerrar si falta memoria. Si no se
             * atiende, cierra también la app, aunque se esté viendo un canal: se vuelve a cargar.
             */
            @TargetApi(Build.VERSION_CODES.O)
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detalle) {
                // Recién abierta: volver a cargarla acabaría igual una y otra vez.
                if (SystemClock.elapsedRealtime() - creada < 10_000) return false;
                paginaCaida = true;
                // Con un canal a pantalla completa se espera a volver, para no cortarlo.
                // Se deja acabar antes a la página caída: en Android 9, la nueva salía en negro si no.
                view.postDelayed(() -> {
                    if (delante && !isFinishing()) recreate();
                }, 1000);
                return true;
            }
        });
        // «Elegir archivo…» de la copia de seguridad: el explorador de archivos del aparato, si tiene.
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (elegirArchivo != null) elegirArchivo.onReceiveValue(null);
                elegirArchivo = callback;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try {
                    startActivityForResult(Intent.createChooser(i, Textos.t("Elige la copia de seguridad")), ARCHIVO);
                } catch (ActivityNotFoundException e) {
                    elegirArchivo = null;
                    callback.onReceiveValue(null);
                }
                return true;
            }
        });
        actualizador = new Actualizador(this, json -> runOnUiThread(() -> web.evaluateJavascript(
                "window.iptvActualizacion && window.iptvActualizacion(" + JSONObject.quote(json) + ")", null)));
        premium = new Premium(this, json -> ejecutar(
                "window.iptvPremium && window.iptvPremium(" + JSONObject.quote(json) + ")"));
        web.addJavascriptInterface(pantallita != null ? new PuenteTele() : new Puente(), "IPTVNativo");
        // «Compartir en la wifi» encendido pero parado (Android cerró la app): se vuelve a encender.
        Compartir.recuperar(this);
        // Si se vuelve desde la lista de apps recientes, la notificación ya se atendió en su día.
        if (saved == null && (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0) abrirAviso(getIntent());
        web.requestFocus();
        if (saved != null) web.restoreState(saved);
        else web.loadUrl("https://" + HOST + "/index.html");
    }

    /**
     * Desde Android 15 la app ocupa toda la pantalla, también debajo de las barras, la cámara y el
     * teclado: se deja ese hueco para que no tapen nada. (Solo si la app se hizo para esos Android.)
     */
    private View conMargenes(View contenido) {
        if (Build.VERSION.SDK_INT < 35 || getApplicationInfo().targetSdkVersion < 35) return contenido;
        FrameLayout caja = new FrameLayout(this);
        caja.setBackgroundColor(Color.BLACK);
        caja.addView(contenido, new FrameLayout.LayoutParams(-1, -1));
        caja.setOnApplyWindowInsetsListener((v, huecos) -> {
            Insets i = huecos.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
        });
        return caja;
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    /** Lo que la página puede pedir a la app. */
    private class Puente {
        @JavascriptInterface
        public void reproducir(String json) {
            runOnUiThread(() -> {
                Intent i = new Intent(MainActivity.this, PlayerActivity.class);
                i.putExtra(PlayerActivity.DATOS, json);
                startActivityForResult(i, REPRODUCTOR);
            });
        }

        /** Si hay versión nueva de la app (JSON con su estado) o vacío. */
        @JavascriptInterface
        public String actualizacion() {
            return actualizador.estado();
        }

        @JavascriptInterface
        public void actualizar() {
            actualizador.actualizar();
        }

        /** Mira ahora si hay versión nueva y lo cuenta (iptvActualizacion). */
        @JavascriptInterface
        public void buscarActualizacion() {
            actualizador.buscar();
        }

        /** Versión instalada, para Ajustes. */
        @JavascriptInterface
        public String version() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (PackageManager.NameNotFoundException e) {
                return "";
            }
        }

        /** ¿Es la versión de una tienda, Google Play o Amazon? (No pide usuario y contraseña y la actualiza la tienda.) */
        @JavascriptInterface
        public boolean tienda() {
            return Actualizador.TIENDA;
        }

        /** Premium (JSON de Premium.estado), o vacío si esta versión lo lleva todo desbloqueado. */
        @JavascriptInterface
        public String premium() {
            return premium.estado();
        }

        /** Abre el pago de la tienda (Google Play o Amazon). */
        @JavascriptInterface
        public void comprarPremium() {
            premium.comprar();
        }

        /** «Ya lo he comprado»: pregunta a la tienda y dice qué ha encontrado. */
        @JavascriptInterface
        public void restaurarPremium() {
            premium.restaurar();
        }

        /** La página se pone en modo tele (mando) o en modo táctil (móvil y tableta). */
        @JavascriptInterface
        public boolean esTele() {
            return MainActivity.esTele(MainActivity.this);
        }

        /** Guarda la copia de seguridad en la carpeta Descargas. */
        @JavascriptInterface
        public String guardarCopia(String nombre, String texto) {
            return Copias.guardar(MainActivity.this, nombre, texto);
        }

        /** Lee la última copia de seguridad de la carpeta Descargas. */
        @JavascriptInterface
        public String leerCopia() {
            return Copias.leer(MainActivity.this);
        }

        /** «Compartir en la wifi»: cómo está (JSON {pedido, activo, direccion, pin, error}). */
        @JavascriptInterface
        public String estadoCompartir() {
            return Compartir.estado(MainActivity.this);
        }

        /** Enciende o apaga «Compartir en la wifi» y dice cómo queda. */
        @JavascriptInterface
        public String compartir(boolean activar) {
            Compartir.activar(MainActivity.this, activar);
            return Compartir.estado(MainActivity.this);
        }

        /** «Ver en la tele»: teles con la app abierta, por «Compartir en la wifi» o en la misma red (JSON {teles}). */
        @JavascriptInterface
        public String mandoTeles() {
            return Cercanas.teles(MainActivity.this);
        }

        /** Manda a una tele lo que tiene que poner (JSON {media}). false si ya no está abierta. */
        @JavascriptInterface
        public boolean mandoMandar(String tele, String orden) {
            boolean mandada = Cercanas.mandar(MainActivity.this, tele, orden);
            // El vídeo de este aparato (en la ventanita) se cierra: el proveedor suele dejar una sola conexión.
            if (mandada && !Mando.ESTA.equals(tele)) runOnUiThread(PlayerActivity::soltar);
            return mandada;
        }

        /**
         * Este aparato (una tele) recibe lo que le manden desde el móvil (de app a app o por
         * «Compartir en la wifi»), también con el vídeo a pantalla completa. Con el nombre vacío deja de recibirlo.
         */
        @JavascriptInterface
        public void mandoSoyTele(String nombre) {
            if (nombre == null || nombre.isEmpty()) {
                Mando.soyTele("", null);
                Cercanas.soyTele(MainActivity.this, "");
                return;
            }
            Mando.soyTele(nombre, orden -> {
                // Pausar, adelantar o parar va directo al reproductor; lo demás lo pone la página.
                if (Mando.esAccion(orden)) runOnUiThread(() -> PlayerActivity.accion(orden));
                else ejecutar("window.iptvOrden && window.iptvOrden(" + JSONObject.quote(orden) + ")");
            });
            Cercanas.soyTele(MainActivity.this, nombre);
        }

        /** Tele: lo que ha pedido el móvil no está en la lista de este aparato (para que lo diga el móvil). */
        @JavascriptInterface
        public void mandoFallo(String nombre) {
            Mando.fallo(nombre);
        }

        /** Móvil: cierra el vídeo de aquí antes de mandarlo a la tele (dirá por dónde iba). true si había uno. */
        @JavascriptInterface
        public boolean mandoSoltar() {
            if (!PlayerActivity.abierto()) return false;
            runOnUiThread(PlayerActivity::soltar);
            return true;
        }

        /** Idioma de la app ('es' o 'en'), para los textos que pone Android. */
        @JavascriptInterface
        public void idioma(String id) {
            Textos.poner(id);
            getSharedPreferences("idioma", MODE_PRIVATE).edit().putString("app", Textos.idioma()).apply();
        }

        /** Programas de los que hay que avisar (JSON), para hacerlo también con la app cerrada. */
        @JavascriptInterface
        public void avisos(String json) {
            Avisos.guardar(MainActivity.this, json);
            runOnUiThread(MainActivity.this::permisoDeAvisos);
        }

        /** Canal del aviso con el que se ha abierto la app (o vacío). Solo lo dice una vez. */
        @JavascriptInterface
        public String avisoPendiente() {
            String id = avisoPendiente;
            avisoPendiente = "";
            return id;
        }

        /** PIN nuevo: los aparatos que ya habían entrado tendrán que escribirlo. */
        @JavascriptInterface
        public String nuevoPin() {
            Compartir.nuevoPin(MainActivity.this);
            return Compartir.estado(MainActivity.this);
        }
    }

    /** Lo que además puede pedir en una tele. */
    private class PuenteTele extends Puente {
        /** Pone un canal en pequeño al lado de la lista (JSON), o lo quita si viene vacío. */
        @JavascriptInterface
        public void pantallita(String json) {
            runOnUiThread(() -> pantallita.poner(json));
        }

        /** Dónde va, en partes de la pantalla (JSON {x, y, w, h, tapada}). */
        @JavascriptInterface
        public void sitioPantallita(String json) {
            runOnUiThread(() -> pantallita.sitio(json));
        }
    }

    /** Se abre el reproductor a pantalla completa: recoge el canal que se veía en pequeño, si es el mismo. */
    static Pantallita.Traspaso ceder(String url) {
        MainActivity m = abierta.get();
        return m == null || m.pantallita == null ? null : m.pantallita.ceder(url);
    }

    /** Android 13 y siguientes: las notificaciones se piden la primera vez que se pone un aviso. */
    private void permisoDeAvisos() {
        if (Build.VERSION.SDK_INT < 33 || esTele(this) || !Avisos.hay(this)) return;
        if (checkSelfPermission(Avisos.PERMISO) == PackageManager.PERMISSION_GRANTED) return;
        SharedPreferences p = getSharedPreferences("avisos", MODE_PRIVATE);
        if (p.getBoolean("pedido", false)) return;
        p.edit().putBoolean("pedido", true).apply();
        requestPermissions(new String[]{Avisos.PERMISO}, NOTIFICACIONES);
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permisos, int[] dados) {
        super.onRequestPermissionsResult(request, permisos, dados);
        if (request != NOTIFICACIONES || dados.length == 0 || dados[0] == PackageManager.PERMISSION_GRANTED) return;
        Toast.makeText(this, Textos.t("Sin permiso para las notificaciones, solo podremos avisarte con la app abierta."),
                Toast.LENGTH_LONG).show();
    }

    /** Se ha tocado la notificación de un programa: la página pone su canal (ahora o en cuanto cargue). */
    private void abrirAviso(Intent i) {
        String id = Avisos.ACCION_VER.equals(i.getAction()) ? i.getStringExtra(Avisos.CANAL) : null;
        if (id != null) avisoPendiente = id;
    }

    /** ¿Se está viendo la pantalla principal? Entonces avisa la página. */
    static boolean aLaVista() {
        MainActivity m = abierta.get();
        return m != null && m.delante;
    }

    /** Ejecuta algo en la página de la pantalla principal, si está abierta (desde cualquier hilo). */
    static void ejecutar(String js) {
        MainActivity m = abierta.get();
        if (m == null || m.isDestroyed()) return;
        m.runOnUiThread(() -> {
            if (!m.isDestroyed()) m.web.evaluateJavascript(js, null);
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (Actualizador.ACCION_INSTALADO.equals(intent.getAction())) actualizador.resultado(intent);
        abrirAviso(intent);
        ejecutar("window.iptvAviso && (function (id) { if (id) window.iptvAviso(id); })(IPTVNativo.avisoPendiente())");
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == ARCHIVO) {
            if (elegirArchivo != null) {
                Uri u = result == RESULT_OK && data != null ? data.getData() : null;
                elegirArchivo.onReceiveValue(u != null ? new Uri[]{u} : null);
                elegirArchivo = null;
            }
            return;
        }
        if (request != REPRODUCTOR) return;
        String cierre = data != null ? data.getStringExtra(PlayerActivity.CIERRE) : null;
        if (cierre == null) cierre = "{\"last\":\"\",\"progress\":[]}";
        web.evaluateJavascript(
                "window.iptvNativoCerrado && window.iptvNativoCerrado(" + JSONObject.quote(cierre) + ")", null);
        web.requestFocus();
    }

    /** El botón "atrás" del mando no llega a la página: se le pregunta si lo gestiona ella. */
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        if (e.getKeyCode() == KeyEvent.KEYCODE_BACK) {
            if (e.getAction() == KeyEvent.ACTION_DOWN) {
                if (e.getRepeatCount() == 0) atrasPulsado = true;
            } else if (e.getAction() == KeyEvent.ACTION_UP) {
                // Al cerrar el vídeo con «atrás», aquí solo llega que se ha soltado el botón: no
                // cuenta, o de la lista se pasaría de largo hasta el inicio.
                boolean entera = atrasPulsado && !e.isCanceled();
                atrasPulsado = false;
                if (!entera) return true;
                web.evaluateJavascript("window.iptvAtras ? window.iptvAtras() : false", v -> {
                    if (!"true".equals(v)) finish();
                });
            }
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    /** La pantalla principal, si está abierta. */
    static Activity pantalla() {
        MainActivity m = abierta.get();
        return m == null || m.isFinishing() || m.isDestroyed() ? null : m;
    }

    @Override
    protected void onStart() {
        super.onStart();
        Cercanas.vista(this, true);
        if (pantallita != null) pantallita.alVerse();
    }

    @Override
    protected void onStop() {
        Cercanas.vista(this, false);
        atrasPulsado = false;
        if (pantallita != null) pantallita.alOcultarse();
        super.onStop();
    }

    @Override
    protected void onPause() {
        delante = false;
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (paginaCaida) {
            recreate();
            return;
        }
        delante = true;
        web.onResume();
        actualizador.comprobar();
        // Una compra puede confirmarse con la app en segundo plano.
        premium.repasar();
    }

    @Override
    protected void onDestroy() {
        if (abierta.get() == this) {
            abierta = new WeakReference<>(null);
            Mando.soyTele("", null);
            Cercanas.soyTele(this, "");
        }
        if (pantallita != null) pantallita.cerrar();
        premium.cerrar();
        web.destroy();
        super.onDestroy();
    }
}
