package es.reproductor.iptv;

import android.app.Activity;
import android.graphics.Color;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.OptIn;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.ui.PlayerView;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Tele: el canal elegido, en pequeño al lado de la lista. Va encima del hueco que le deja la página
 * (App.tsx). Al pasar a pantalla completa el mismo reproductor cambia de pantalla, y al volver
 * también: así no se corta ni se abre otra conexión con el proveedor, que suele dejar solo una.
 */
@OptIn(markerClass = UnstableApi.class)
final class Pantallita {
    /** Lo que se espera a que la página recoja el canal al volver de pantalla completa. */
    private static final long ESPERA_VUELTA = 5000L;

    /** Un canal que pasa de una pantalla a otra sin dejar de verse. */
    static final class Traspaso {
        final ExoPlayer player;
        final String url;
        final boolean usandoAlt;

        Traspaso(ExoPlayer player, String url, boolean usandoAlt) {
            this.player = player;
            this.url = url;
            this.usandoAlt = usandoAlt;
        }
    }

    private static final Handler handler = new Handler(Looper.getMainLooper());
    /** El que devuelve el reproductor a pantalla completa, hasta que se recoge. */
    private static Traspaso vuelta;
    private static final Runnable olvidarVuelta = Pantallita::soltarVuelta;

    private final Activity pantalla;
    private final FrameLayout caja;
    private final PlayerView view;
    private final TextView aviso;
    private final Oyente oyente = new Oyente();
    private final Runnable reintentar = this::reintentar;
    private ExoPlayer player;
    /** El canal que hay que enseñar (null: ninguno) y si la pantalla de la app está a la vista. */
    private PlayerActivity.Item item;
    private String voz = "es";
    private String subtitulos = "";
    private boolean aLaVista;
    private final Reconexion reconexion = new Reconexion();
    /** El aparato se ha quedado sin red: se vuelve a conectar en cuanto vuelva. */
    private boolean esperandoRed;
    private final Runnable vigilar = this::vigilar;

    Pantallita(Activity pantalla, FrameLayout raiz) {
        this.pantalla = pantalla;
        caja = new FrameLayout(pantalla);
        caja.setBackgroundColor(Color.BLACK);
        caja.setVisibility(View.GONE);
        // El mando sigue siendo de la página.
        caja.setFocusable(false);
        caja.setDescendantFocusability(ViewGroup.FOCUS_BLOCK_DESCENDANTS);
        view = new PlayerView(pantalla);
        view.setUseController(false);
        view.setKeepScreenOn(true);
        view.setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING);
        caja.addView(view, new FrameLayout.LayoutParams(-1, -1));
        aviso = new TextView(pantalla);
        aviso.setTextColor(Color.WHITE);
        aviso.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        aviso.setGravity(Gravity.CENTER);
        aviso.setBackgroundColor(0xCC111827);
        int pad = Math.round(8 * pantalla.getResources().getDisplayMetrics().density);
        aviso.setPadding(pad * 2, pad, pad * 2, pad);
        aviso.setVisibility(View.GONE);
        caja.addView(aviso, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));
        raiz.addView(caja, new FrameLayout.LayoutParams(1, 1));
    }

    // ---------- Lo que pide la página ----------

    /** Pone ese canal (JSON con item, voz y subtitulos) o, vacío, lo quita. */
    void poner(String json) {
        PlayerActivity.Item nuevo = null;
        if (json != null && !json.isEmpty()) {
            try {
                JSONObject o = new JSONObject(json);
                nuevo = new PlayerActivity.Item(o);
                if (!o.optString("voz").isEmpty()) voz = o.optString("voz");
                subtitulos = o.optString("subtitulos");
            } catch (JSONException ignored) {
                // No vale: como si no hubiera.
            }
        }
        if (nuevo == null) {
            item = null;
            soltar();
            soltarVuelta();
            caja.setVisibility(View.GONE);
            return;
        }
        if (player != null && item != null && item.url.equals(nuevo.url)) return;
        item = nuevo;
        if (aLaVista) abrir();
    }

    /** Dónde va, en partes de la pantalla (0 a 1), y si la página tiene algo encima. */
    void sitio(String json) {
        try {
            JSONObject o = new JSONObject(json);
            View raiz = (View) caja.getParent();
            FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) caja.getLayoutParams();
            int w = raiz.getWidth();
            int h = raiz.getHeight();
            p.gravity = Gravity.TOP | Gravity.START;
            p.leftMargin = (int) Math.round(o.getDouble("x") * w);
            p.topMargin = (int) Math.round(o.getDouble("y") * h);
            p.width = Math.max(1, (int) Math.round(o.getDouble("w") * w));
            p.height = Math.max(1, (int) Math.round(o.getDouble("h") * h));
            caja.setLayoutParams(p);
            tapada = o.optBoolean("tapada");
            colocada = true;
            pintar();
        } catch (JSONException ignored) {
            // Se queda donde estaba.
        }
    }

    private boolean tapada;
    private boolean colocada;

    private void pintar() {
        // Tapada se sigue oyendo: solo se quita el vídeo de encima.
        caja.setVisibility(player == null || !colocada ? View.GONE : tapada ? View.INVISIBLE : View.VISIBLE);
        view.setVisibility(tapada ? View.INVISIBLE : View.VISIBLE);
    }

    // ---------- La app sale de la pantalla y vuelve ----------

    void alVerse() {
        aLaVista = true;
        if (item != null && player == null) abrir();
    }

    /** Al salir al menú de la tele se cierra: así no ocupa la conexión con el proveedor. */
    void alOcultarse() {
        aLaVista = false;
        soltar();
        // Y el que volvía de pantalla completa, si la página aún no lo había recogido: seguía sonando.
        soltarVuelta();
        pintar();
    }

    void cerrar() {
        item = null;
        soltar();
        soltarVuelta();
    }

    // ---------- De una pantalla a otra ----------

    /**
     * Se abre el reproductor a pantalla completa: se lleva el canal si es el mismo. Si es otra cosa,
     * se cierra lo de aquí (una sola conexión) y devuelve null.
     */
    Traspaso ceder(String url) {
        Traspaso t = null;
        if (player != null && item != null && item.url.equals(url)) {
            t = new Traspaso(player, url, reconexion.usandoAlt());
            desenganchar();
        } else {
            soltar();
        }
        item = null;
        pintar();
        soltarVuelta();
        return t;
    }

    /** El reproductor a pantalla completa se cierra y el canal sigue: lo recoge la página al pedirlo. */
    static void devolver(Traspaso t) {
        soltarVuelta();
        vuelta = t;
        handler.postDelayed(olvidarVuelta, ESPERA_VUELTA);
    }

    private static void soltarVuelta() {
        handler.removeCallbacks(olvidarVuelta);
        if (vuelta != null) vuelta.player.release();
        vuelta = null;
    }

    // ---------- Reproducción ----------

    private void abrir() {
        handler.removeCallbacks(reintentar);
        aviso.setVisibility(View.GONE);
        reconexion.abrir();
        esperandoRed = false;
        view.setKeepScreenOn(true);
        boolean abierto = false;
        if (vuelta != null) {
            handler.removeCallbacks(olvidarVuelta);
            Traspaso t = vuelta;
            vuelta = null;
            soltar();
            player = t.player;
            abierto = t.url.equals(item.url) && player.getPlaybackState() != Player.STATE_IDLE
                    && player.getPlaybackState() != Player.STATE_ENDED;
            if (abierto) reconexion.seguir(t.usandoAlt, player.getPlaybackState() == Player.STATE_READY, SystemClock.elapsedRealtime());
            player.addListener(oyente);
        } else if (player == null) {
            player = PlayerActivity.crear(pantalla, true);
            player.addListener(oyente);
        }
        PlayerActivity.ponerPistas(player, voz, subtitulos);
        view.setPlayer(player);
        pintar();
        if (!abierto) {
            player.setMediaItem(PlayerActivity.mediaItem(item, false));
            player.prepare();
        }
        player.setPlayWhenReady(true);
        handler.removeCallbacks(vigilar);
        handler.postDelayed(vigilar, 1000);
    }

    private void desenganchar() {
        handler.removeCallbacks(reintentar);
        handler.removeCallbacks(vigilar);
        aviso.setVisibility(View.GONE);
        player.removeListener(oyente);
        view.setPlayer(null);
        player = null;
    }

    private void soltar() {
        if (player == null) return;
        ExoPlayer p = player;
        desenganchar();
        p.release();
    }

    private void reintentar() {
        // Si otra app se ha quedado con el sonido, no se le quita.
        if (player == null || !player.getPlayWhenReady()) return;
        esperandoRed = false;
        reconexion.vigilarDeNuevo();
        player.seekToDefaultPosition();
        player.prepare();
    }

    /** Cada segundo: si el canal se ha quedado parado sin dar error, o ha vuelto la red, se reconecta. */
    private void vigilar() {
        handler.postDelayed(vigilar, 1000);
        if (player == null) return;
        if (esperandoRed) {
            if (PlayerActivity.hayRed(pantalla)) reintentar();
        } else if (reconexion.atascado(PlayerActivity.debeAvanzar(player), player.getCurrentPosition(), SystemClock.elapsedRealtime())) {
            player.stop();
            reconectar(null);
        }
    }

    private final class Oyente implements Player.Listener {
        @Override
        public void onPlaybackStateChanged(int state) {
            if (state == Player.STATE_READY) {
                reconexion.viendose(SystemClock.elapsedRealtime());
                aviso.setVisibility(View.GONE);
            } else if (state == Player.STATE_ENDED) {
                reconectar(null);
            }
        }

        @Override
        public void onPlayerError(@NonNull PlaybackException error) {
            if (error.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) reintentar();
            else reconectar(error);
        }
    }

    /** Como a pantalla completa (PlayerActivity), con avisos cortos. */
    private void reconectar(PlaybackException error) {
        if (player == null || item == null) return;
        handler.removeCallbacks(reintentar);
        if (!player.getPlayWhenReady()) {
            avisar(Textos.t("En pausa. Pulsa OK para seguir viéndolo."));
            return;
        }
        if (!PlayerActivity.hayRed(pantalla)) {
            esperandoRed = true;
            avisar(PlayerActivity.porQue(pantalla, error, true));
            return;
        }
        boolean yaVisto = reconexion.visto();
        switch (reconexion.fallo(PlayerActivity.cuentaOcupada(error), true, !item.alt.isEmpty(), SystemClock.elapsedRealtime())) {
            case OTRA_FORMA:
                player.setMediaItem(PlayerActivity.mediaItem(item, true));
                player.prepare();
                return;
            case PRONTO:
                if (yaVisto) avisar(Textos.t("Se ha cortado la señal. Volviendo a conectar…"));
                handler.postDelayed(reintentar, reconexion.espera());
                return;
            case TARDE:
                handler.postDelayed(reintentar, reconexion.espera());
                break;
            default:
                // Ya no se insiste: que la tele pueda apagar la pantalla.
                view.setKeepScreenOn(false);
        }
        avisar(PlayerActivity.porQue(pantalla, error, true) + "\n" + Textos.t("Prueba con otro de la lista."));
    }

    private void avisar(String texto) {
        aviso.setText(texto);
        aviso.setVisibility(View.VISIBLE);
    }
}
