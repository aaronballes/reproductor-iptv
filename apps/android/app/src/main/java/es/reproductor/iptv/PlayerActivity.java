package es.reproductor.iptv;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.AlertDialog;
import android.app.PictureInPictureParams;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Rational;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.OptIn;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.ForwardingPlayer;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.TrackSelectionParameters;
import androidx.media3.common.Tracks;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.HttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy;
import androidx.media3.extractor.DefaultExtractorsFactory;
import androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory;
import androidx.media3.ui.PlayerControlView;
import androidx.media3.ui.PlayerView;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Reproductor de Android (ExoPlayer). Lee más formatos que el navegador (Dolby, HEVC, MKV) y deja
 * elegir voz y subtítulos con una lista propia, fácil con el mando (▼ en películas, OK en directo,
 * o el botón de menú). En directo, ▲▼ cambian de canal; en capítulos, al acabar uno empieza el
 * siguiente. Al volver le cuenta a la página qué se vio y por dónde iba.
 */
@OptIn(markerClass = UnstableApi.class)
public class PlayerActivity extends Activity {
    static final String DATOS = "datos";
    static final String CIERRE = "cierre";

    /** En pausa (o sin poder verse) la pantalla sigue encendida este rato; luego se apaga como siempre. */
    private static final long PANTALLA_EN_PAUSA = 5 * 60000L;

    /** Entre soltar un capítulo y pedir el siguiente. */
    private static final long ESPERA_AL_SALTAR = 800L;

    static final class Item {
        final String id;
        final String name;
        final String url;
        final boolean hls;
        /** El mismo canal pedido de otra forma (HLS), por si así no arranca. Vacío si no hay. */
        final String alt;
        /** Dirección en la app y tipo, para contarle al móvil qué se está viendo. */
        final String src;
        final String kind;

        Item(JSONObject o) {
            id = o.optString("id");
            name = o.optString("name");
            url = o.optString("url");
            hls = o.optBoolean("hls");
            alt = o.optString("alt");
            src = o.optString("src");
            kind = o.optString("kind");
        }
    }

    /** El reproductor abierto ahora: si se abre otro (desde el móvil o con la ventanita), se cierra este. */
    private static WeakReference<PlayerActivity> activa = new WeakReference<>(null);

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final List<Item> items = new ArrayList<>();
    /** Por dónde iba cada película o capítulo: id → {segundo, duración, terminado}. */
    private final Map<String, double[]> progreso = new LinkedHashMap<>();

    private ExoPlayer player;
    private PlayerView view;
    private TextView rotulo;
    private TextView aviso;
    /** Móvil: enviar a una tele con Chromecast (null si el aparato no puede). */
    private Enviar enviar;
    private ImageButton enviarBtn;
    /** Tele a la que se está enviando ahora, o null. */
    private String teleActual;
    /** Hay algún Chromecast en la wifi. */
    private boolean hayCast;
    /** Teles de la wifi con esta app abierta: {id, nombre}. */
    private final List<String[]> cercanas = new ArrayList<>();
    /** La que se ha elegido: la página le manda lo que se estaba viendo al cerrarse el reproductor. */
    private String[] irATele;
    private AlertDialog elegirTele;
    private boolean iniciandoEnvio;
    /** Por dónde iba la tele al dejar de enviar (ms), o -1. */
    private long posTele = -1;
    private boolean live;
    /** Móvil o tableta: se maneja con el dedo (los controles salen al tocar el vídeo). */
    private boolean tactil;
    /** Canal que se está viendo (directo) o canal elegido con ▲▼ que aún no se ha abierto. */
    private int actual;
    private int elegido;
    /** Botones del mando que se han empezado a pulsar aquí. */
    private final Set<Integer> pulsados = new HashSet<>();
    private final Oyente oyente = new Oyente();
    /** Se ha salido al menú de la tele o lo han parado desde el móvil: no sigue en pequeño. */
    private boolean saliendo;
    private boolean parado;
    /** Canal que se veía antes del actual (◀ o la tecla de canal anterior vuelve a él), o -1. */
    private int previo = -1;
    private final Reconexion reconexion = new Reconexion();
    /** Se ha cortado estando en pausa: se vuelve a conectar al seguir viendo, no antes. */
    private boolean cortadoEnPausa;
    /** El aparato se ha quedado sin red: se vuelve a conectar en cuanto vuelva. */
    private boolean esperandoRed;
    /** El vídeo se abre, pero este aparato no puede con su imagen (texto del aviso, o vacío). */
    private String sinImagen = "";
    /** Ya no se va a intentar más seguido: se le cuenta al móvil que mandó esto. */
    private boolean fallido;
    /** Temporizador para dormir: aviso en pantalla, se siguió viendo o se paró solo. */
    private boolean avisoSueno;
    private String temporizador = "";
    /** Se ha cerrado porque se abre otro reproductor: la página no vuelve a la lista. */
    private boolean reemplazado;
    /** Voz y subtítulos elegidos aquí (null si no se han tocado), para recordarlos en la página. */
    private String vozElegida;
    /** Los que se quieren al abrir, y si en este vídeo se ha elegido a mano una pista concreta. */
    private String vozPedida = "es";
    private String subsPedidos = "";
    private boolean vozAMano;
    private boolean subsAMano;
    private String subsElegidos;
    /** Lo de Premium (minimizar y enviar a la tele) se puede usar. */
    private boolean premium;
    /** Se ha tocado algo de Premium sin tenerlo: la página lo explica al cerrarse el reproductor. */
    private String pidePremium = "";
    /** Móvil: vuelve al canal que se veía antes (null en la tele, que tiene ◀). */
    private ImageButton anteriorBtn;
    private LinearLayout botones;
    private AlertDialog idiomas;
    private AlertDialog avisoPrograma;

    /** Aviso de que empieza un programa marcado en la guía, encima del vídeo. */
    private final Runnable mirarAvisos = new Runnable() {
        @Override
        public void run() {
            handler.postDelayed(this, 5000);
            // En la ventanita avisa la página, si está a la vista.
            if (enVentanita() || (avisoPrograma != null && avisoPrograma.isShowing())) return;
            Avisos.Aviso a = Avisos.toca(PlayerActivity.this);
            if (a == null) return;
            MainActivity.ejecutar("window.iptvAvisado && window.iptvAvisado(" + JSONObject.quote(a.id) + ")");
            avisoPrograma = new AlertDialog.Builder(PlayerActivity.this)
                    .setTitle(a.titulo)
                    .setMessage(a.texto())
                    // La página pone el canal: abre otro reproductor y este se cierra.
                    .setPositiveButton(Textos.t("Ver ahora"), (d, w) -> MainActivity.ejecutar(
                            "window.iptvAviso && window.iptvAviso(" + JSONObject.quote(a.id) + ")"))
                    .setNegativeButton(Textos.t("Cerrar"), null)
                    .create();
            avisoPrograma.show();
        }
    };

    /** Tele: cada segundo se apunta qué se ve y por dónde va, para el móvil que la maneja (Mando). */
    private final Runnable contar = new Runnable() {
        @Override
        public void run() {
            handler.postDelayed(this, 1000);
            if (player == null) return;
            int i = live ? actual : player.getCurrentMediaItemIndex();
            if (i < 0 || i >= items.size() || items.get(i).src.isEmpty()) return;
            Item it = items.get(i);
            long d = player.getDuration();
            int como = player.getPlaybackState();
            try {
                Mando.estadoLocal(new JSONObject()
                        .put("media", new JSONObject().put("id", it.id).put("name", it.name).put("kind", it.kind)
                                .put("src", it.src).put("live", live))
                        .put("t", live ? 0 : player.getCurrentPosition() / 1000)
                        .put("d", live || d == C.TIME_UNSET ? 0 : d / 1000)
                        .put("pausa", !player.getPlayWhenReady())
                        .put("cargando", como != Player.STATE_READY && como != Player.STATE_ENDED)
                        .put("error", como == Player.STATE_IDLE && (fallido || reconexion.reintentos() > 3))
                        .toString());
            } catch (JSONException ignored) {
                // No se cuenta esta vez.
            }
        }
    };

    /** Móvil: teles con esta app a las que se puede pasar el vídeo. */
    private final Runnable buscarCercanas = new Runnable() {
        @Override
        public void run() {
            handler.postDelayed(this, 3000);
            cercanas.clear();
            try {
                JSONArray l = new JSONObject(Cercanas.teles(PlayerActivity.this)).getJSONArray("teles");
                for (int i = 0; i < l.length(); i++) {
                    JSONObject o = l.getJSONObject(i);
                    cercanas.add(new String[]{o.getString("id"), o.getString("nombre")});
                }
            } catch (JSONException ignored) {
                // Ninguna.
            }
            verEnviar();
        }
    };

    private final Runnable avisarSueno = () -> {
        avisoSueno = true;
        mostrarAviso(Textos.t("La reproducción se parará en 1 minuto por el temporizador para dormir.\n")
                + (tactil ? Textos.t("Toca la pantalla para seguir viendo.") : Textos.t("Pulsa cualquier botón para seguir viendo.")));
    };
    private final Runnable apagarSueno = () -> {
        temporizador = "apagado";
        finish();
    };

    private final Runnable reintentar = this::reintentar;

    private void reintentar() {
        handler.removeCallbacks(reintentar);
        if (player == null || isFinishing() || teleActual != null) return;
        // En pausa (o si otra app se ha quedado con el sonido) no se pone a sonar solo.
        if (!player.getPlayWhenReady()) {
            cortadoEnPausa = true;
            return;
        }
        cortadoEnPausa = false;
        esperandoRed = false;
        reconexion.vigilarDeNuevo();
        if (live) player.seekToDefaultPosition();
        player.prepare();
    }

    /** Cada segundo: si el directo se ha quedado parado sin dar error, o ha vuelto la red, se reconecta. */
    private final Runnable vigilar = new Runnable() {
        @Override
        public void run() {
            handler.postDelayed(this, 1000);
            if (player == null || teleActual != null) return;
            if (esperandoRed) {
                if (hayRed(PlayerActivity.this)) reintentar();
                return;
            }
            if (live && reconexion.atascado(debeAvanzar(player), player.getCurrentPosition(), SystemClock.elapsedRealtime())) {
                player.stop();
                reconectar(null);
            }
        }
    };

    /** ¿Tendría que estar avanzando? (No está en pausa, callado por otra app ni esperando a reconectar.) */
    static boolean debeAvanzar(Player p) {
        int como = p.getPlaybackState();
        return p.getPlayWhenReady() && p.getPlaybackSuppressionReason() == Player.PLAYBACK_SUPPRESSION_REASON_NONE
                && (como == Player.STATE_BUFFERING || como == Player.STATE_READY);
    }

    private final Runnable soltarPantalla = () -> pantallaEncendida(false);

    /** Que no se apague la pantalla mientras se ve algo. */
    private void pantallaEncendida(boolean si) {
        handler.removeCallbacks(soltarPantalla);
        if (si) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        view.setKeepScreenOn(si);
    }

    private void soltarPantallaLuego() {
        handler.removeCallbacks(soltarPantalla);
        handler.postDelayed(soltarPantalla, PANTALLA_EN_PAUSA);
    }

    private final Runnable ocultarRotulo = () -> rotulo.setVisibility(View.GONE);
    private final Runnable abrirElegido = () -> {
        if (elegido != actual) {
            previo = actual;
            actual = elegido;
            abrirCanal();
        }
    };

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        // Solo un reproductor a la vez (el proveedor suele dejar una sola conexión).
        PlayerActivity viejo = activa.get();
        if (viejo != null && viejo != this && !viejo.isFinishing()) {
            viejo.reemplazado = true;
            viejo.finish();
        }
        activa = new WeakReference<>(this);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        int startAt = 0;
        String voz = "es";
        String subtitulos = "";
        try {
            JSONObject datos = new JSONObject(getIntent().getStringExtra(DATOS));
            live = datos.optBoolean("live");
            JSONArray list = datos.getJSONArray("items");
            for (int i = 0; i < list.length(); i++) items.add(new Item(list.getJSONObject(i)));
            actual = Math.max(0, Math.min(items.size() - 1, datos.optInt("start")));
            startAt = datos.optInt("startAt");
            int antes = datos.optInt("anterior", -1);
            if (antes >= 0 && antes < items.size() && antes != actual) previo = antes;
            if (!datos.optString("voz").isEmpty()) voz = datos.optString("voz");
            subtitulos = datos.optString("subtitulos");
            long apagarEn = datos.optLong("apagarEn");
            if (apagarEn > 0) {
                long falta = apagarEn - System.currentTimeMillis();
                handler.postDelayed(avisarSueno, Math.max(0, falta - 60000L));
                handler.postDelayed(apagarSueno, Math.max(0, falta));
            }
        } catch (JSONException | NullPointerException e) {
            items.clear();
        }
        if (items.isEmpty()) {
            finish();
            return;
        }
        handler.postDelayed(mirarAvisos, 5000);
        handler.postDelayed(vigilar, 1000);
        elegido = actual;
        tactil = !MainActivity.esTele(this);
        if (!tactil) handler.postDelayed(contar, 200);
        else handler.post(buscarCercanas);
        premium = Premium.activo(this);
        montarPantalla();
        if (tactil) pantallaCompleta();

        // Tele: si es el canal que se veía en pequeño al lado de la lista, sigue el mismo reproductor.
        Pantallita.Traspaso traspaso = tactil ? null : MainActivity.ceder(live ? items.get(actual).url : "");
        player = traspaso != null ? traspaso.player : crear(this, live);
        // Voz y subtítulos elegidos en Ajustes (español y sin subtítulos si no se ha elegido nada),
        // si el vídeo los trae. «sí» son unos subtítulos cualquiera.
        vozPedida = voz;
        subsPedidos = subtitulos;
        ponerPistas(player, voz, subtitulos);
        player.addListener(oyente);
        view.setPlayer(!live ? new ConCapitulos(player) : tactil && items.size() > 1 ? new ConCanales(player) : player);
        if (tactil) {
            iniciandoEnvio = true;
            enviar = Enviar.crear(this, this::cambioEnvio);
            iniciandoEnvio = false;
        }

        if (live && traspaso != null && player.getPlaybackState() != Player.STATE_IDLE
                && player.getPlaybackState() != Player.STATE_ENDED) {
            reconexion.seguir(traspaso.usandoAlt, player.getPlaybackState() == Player.STATE_READY, SystemClock.elapsedRealtime());
            player.setPlayWhenReady(true);
            rotuloCanal();
            oyente.onTracksChanged(player.getCurrentTracks());
        } else if (live) {
            abrirCanal();
        } else {
            List<MediaItem> list = new ArrayList<>();
            for (Item it : items) list.add(mediaItem(it, false));
            player.setMediaItems(list, actual, startAt > 0 ? startAt * 1000L : C.TIME_UNSET);
            player.prepare();
            player.setPlayWhenReady(true);
            mostrarRotulo(items.get(actual).name, tactil
                    ? Textos.t("Toca la pantalla para pausar, avanzar o elegir voz y subtítulos")
                    : Textos.t("OK pausa · ◀▶ 10 s · ▼ idioma y subtítulos · ▲ menú · Atrás volver"), 5000);
        }
    }

    /** El reproductor, igual a pantalla completa que en pequeño (Pantallita). */
    static ExoPlayer crear(Context c, boolean live) {
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
                .setUserAgent(Descarga.UA)
                .setAllowCrossProtocolRedirects(true)
                .setConnectTimeoutMs(15000)
                .setReadTimeoutMs(30000);
        DefaultExtractorsFactory extractors = new DefaultExtractorsFactory()
                .setConstantBitrateSeekingEnabled(true)
                .setTsExtractorFlags(DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES);
        DefaultMediaSourceFactory fuentes = new DefaultMediaSourceFactory(http, extractors);
        if (!live) fuentes.setLoadErrorHandlingPolicy(new SinInsistir());
        return new ExoPlayer.Builder(c)
                .setRenderersFactory(new DefaultRenderersFactory(c).setEnableDecoderFallback(true))
                .setMediaSourceFactory(fuentes)
                .setLoadControl(new DefaultLoadControl.Builder().setTargetBufferBytes(memoriaDeVideo(c)).build())
                // Que no suene a la vez que otra app (al volver de la música, por ejemplo), y que se
                // pare al apagar la tele, cambiarla de entrada o quitar los auriculares. Amazon lo prueba.
                .setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(C.USAGE_MEDIA)
                        .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
                        .build(), true)
                .setHandleAudioBecomingNoisy(true)
                .build();
    }

    /**
     * Películas y capítulos: si el proveedor dice que no (cuenta ocupada, casi siempre), ExoPlayer no lo
     * vuelve a pedir por su cuenta varias veces seguidas. De cuándo se insiste se encarga Reconexion.
     */
    private static final class SinInsistir extends DefaultLoadErrorHandlingPolicy {
        @Override
        public long getRetryDelayMsFor(LoadErrorInfo fallo) {
            return rechazado(fallo.exception) ? C.TIME_UNSET : super.getRetryDelayMsFor(fallo);
        }
    }

    /**
     * Cuánto vídeo se guarda por adelantado. ExoPlayer llega a 140 MB, que en los aparatos con poca
     * memoria (un Fire TV de 1 GB) es casi toda la que Android deja a la app: un canal en 4K la agotaba.
     */
    private static int memoriaDeVideo(Context c) {
        ActivityManager am = (ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE);
        int megas = am == null ? 128 : am.getMemoryClass();
        return Math.max(24, Math.min(128, megas / 4)) * 1024 * 1024;
    }

    /** Voz y subtítulos preferidos ('' sin subtítulos, «sí» unos cualquiera). */
    static void ponerPistas(ExoPlayer player, String voz, String subtitulos) {
        TrackSelectionParameters.Builder pistas = player.getTrackSelectionParameters().buildUpon()
                .setPreferredAudioLanguage(voz);
        // Sin subtítulos hay que apagarlos: si no se pide ninguno, ExoPlayer pone los que el archivo
        // marca «por defecto» (en MKV, todos los que no digan lo contrario).
        if (subtitulos.isEmpty()) pistas.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true);
        else if ("sí".equals(subtitulos)) pistas.setSelectUndeterminedTextLanguage(true).setPreferredTextLanguage("und");
        // Con un idioma elegido, tampoco valen los de otro idioma por venir marcados así.
        else pistas.setPreferredTextLanguage(subtitulos).setIgnoredTextSelectionFlags(C.SELECTION_FLAG_DEFAULT);
        player.setTrackSelectionParameters(pistas.build());
    }

    private void montarPantalla() {
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        view = new PlayerView(this);
        view.setShowSubtitleButton(true);
        view.setKeepScreenOn(true);
        // Mientras carga sale la rueda: con una señal lenta la pantalla se quedaba en negro sin más.
        view.setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING);
        view.setControllerShowTimeoutMs(4000);
        if (live) {
            // Móvil: los botones ⏮ ⏭ de siempre, a los lados de la pausa, cambian de canal.
            boolean canales = tactil && items.size() > 1;
            view.setShowNextButton(canales);
            view.setShowPreviousButton(canales);
            view.setShowFastForwardButton(false);
            view.setShowRewindButton(false);
            // Tele: los controles solo salen con OK, no solos al abrir o si falla el canal.
            if (!tactil) view.setControllerAutoShow(false);
        }
        view.setControllerVisibilityListener((PlayerView.ControllerVisibilityListener) visibility -> {
            if (visibility == View.VISIBLE && !live) mostrarRotulo(items.get(player.getCurrentMediaItemIndex()).name, "", 4000);
            else if (visibility == View.VISIBLE && tactil) mostrarRotulo(items.get(elegido).name, "", 4000);
            pintarBotones();
        });
        if (tactil) {
            // Sin animación, los controles se van de una vez y a la par que los botones de arriba.
            PlayerControlView controles = view.findViewById(androidx.media3.ui.R.id.exo_controller);
            if (controles != null) controles.setAnimationEnabled(false);
        }
        // El botón de subtítulos abre nuestra lista: lo que se elige en la de ExoPlayer no se recordaba
        // y al siguiente vídeo volvían a salir.
        View subsBtn = view.findViewById(androidx.media3.ui.R.id.exo_subtitle);
        if (subsBtn != null) subsBtn.setOnClickListener(v -> elegirIdioma());
        root.addView(view, new FrameLayout.LayoutParams(-1, -1));

        rotulo = new TextView(this);
        rotulo.setTextColor(Color.WHITE);
        rotulo.setTextSize(TypedValue.COMPLEX_UNIT_SP, tactil ? 18 : 22);
        rotulo.setBackground(fondo());
        int pad = dp(16);
        rotulo.setPadding(pad, pad / 2, pad, pad / 2);
        FrameLayout.LayoutParams lr = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.START);
        // En el móvil, sin llegar a los botones de arriba a la derecha.
        if (tactil) lr.setMargins(dp(24), dp(16), dp(24 + 3 * 48 + 16), 0);
        else lr.setMargins(dp(32), dp(24), dp(32), 0);
        root.addView(rotulo, lr);

        aviso = new TextView(this);
        aviso.setTextColor(Color.WHITE);
        aviso.setTextSize(TypedValue.COMPLEX_UNIT_SP, tactil ? 15 : 20);
        aviso.setGravity(Gravity.CENTER);
        aviso.setBackground(fondo());
        aviso.setPadding(pad * 2, tactil ? pad / 2 : pad, pad * 2, tactil ? pad / 2 : pad);
        aviso.setVisibility(View.GONE);
        FrameLayout.LayoutParams la = new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER);
        la.setMargins(dp(64), 0, dp(64), 0);
        if (tactil) {
            // En el móvil, debajo de los botones del centro: con un canal que falla hay que poder cambiar.
            la.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
            la.setMargins(dp(24), 0, dp(24), dp(80));
        }
        root.addView(aviso, la);

        if (tactil) {
            // Arriba a la derecha y solo con los controles a la vista: el canal de antes, enviar a la
            // tele (con esta app o Chromecast, solo si hay alguna) y minimizar (el vídeo sigue en una ventanita).
            botones = new LinearLayout(this);
            botones.setOrientation(LinearLayout.HORIZONTAL);
            anteriorBtn = boton(R.drawable.ic_canal_antes, "Volver al canal que veías antes", this::irAlAnterior);
            enviarBtn = boton(R.drawable.ic_enviar, "Enviar a la tele", this::enviarATele);
            enviarBtn.setVisibility(View.GONE);
            if (puedeVentanita()) boton(R.drawable.ic_minimizar, "Minimizar", this::minimizar);
            else boton(R.drawable.ic_volver, "Volver a la lista", this::minimizar);
            FrameLayout.LayoutParams le = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.END);
            le.setMargins(0, dp(16), dp(24), 0);
            root.addView(botones, le);
            pintarBotones();
        }

        setContentView(root);
    }

    /** Botón de arriba a la derecha: solo el icono, como los demás controles del vídeo. */
    private ImageButton boton(int icono, String texto, Runnable alTocar) {
        ImageButton b = new ImageButton(this);
        b.setImageResource(icono);
        GradientDrawable circulo = new GradientDrawable();
        circulo.setShape(GradientDrawable.OVAL);
        circulo.setColor(Color.WHITE);
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x40FFFFFF), null, circulo));
        ponerTexto(b, texto);
        b.setOnClickListener(v -> alTocar.run());
        botones.addView(b, new LinearLayout.LayoutParams(dp(48), dp(48)));
        return b;
    }

    /** Lo que hace el botón: lo dice el lector de pantalla y sale al dejar el dedo encima. */
    private static void ponerTexto(ImageButton b, String texto) {
        b.setContentDescription(Textos.t(texto));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) b.setTooltipText(Textos.t(texto));
    }

    /** Los botones de arriba salen y se van con los controles (y se quedan mientras se envía a la tele). */
    private void pintarBotones() {
        if (botones == null) return;
        boolean ver = !enVentanita() && (view.isControllerFullyVisible() || teleActual != null);
        botones.setVisibility(ver ? View.VISIBLE : View.GONE);
        anteriorBtn.setVisibility(live && previo >= 0 ? View.VISIBLE : View.GONE);
    }

    /** Fondo de los rótulos: en el móvil, con las esquinas redondeadas. */
    private GradientDrawable fondo() {
        GradientDrawable g = new GradientDrawable();
        g.setColor(0xCC111827);
        if (tactil) g.setCornerRadius(dp(10));
        return g;
    }

    /**
     * Móvil, en directo: para los controles del vídeo siempre hay «siguiente» y «anterior», y son los
     * canales de la lista.
     */
    private final class ConCanales extends ForwardingPlayer {
        ConCanales(Player p) {
            super(p);
        }

        @Override
        public Player.Commands getAvailableCommands() {
            return super.getAvailableCommands().buildUpon()
                    .addAll(COMMAND_SEEK_TO_NEXT, COMMAND_SEEK_TO_PREVIOUS)
                    .build();
        }

        @Override
        public boolean isCommandAvailable(int command) {
            return command == COMMAND_SEEK_TO_NEXT || command == COMMAND_SEEK_TO_PREVIOUS || super.isCommandAvailable(command);
        }

        @Override
        public void seekToNext() {
            cambiarCanal(1);
        }

        @Override
        public void seekToPrevious() {
            cambiarCanal(-1);
        }
    }

    /**
     * Películas y capítulos: ⏭ y ⏮ sueltan la conexión del capítulo que se ve antes de pedir el otro
     * (ExoPlayer pide el nuevo sin esperar, y muchos proveedores solo dejan una), y ▶ tras un fallo
     * empieza de cero los intentos.
     */
    private final class ConCapitulos extends ForwardingPlayer {
        ConCapitulos(Player p) {
            super(p);
        }

        @Override
        public void seekToNext() {
            if (!saltar(1)) super.seekToNext();
        }

        @Override
        public void seekToPrevious() {
            // Como siempre: con el capítulo empezado, primero vuelve a su principio.
            if (getCurrentPosition() > getMaxSeekToPreviousPosition() || !saltar(-1)) super.seekToPrevious();
        }

        @Override
        public void prepare() {
            intentarAhora();
        }
    }

    /** Pasa a otro capítulo. false si no hay o se está viendo en la tele. */
    private boolean saltar(int paso) {
        if (player == null || isFinishing() || teleActual != null) return false;
        int i = player.getCurrentMediaItemIndex() + paso;
        if (i < 0 || i >= items.size()) return false;
        apuntar(false);
        player.stop();
        player.seekTo(i, C.TIME_UNSET);
        olvidarFallos();
        player.setPlayWhenReady(true);
        mostrarRotulo(items.get(i).name, "", 5000);
        // Un momento para que el proveedor note que se ha soltado el anterior (y por si se pulsa varias veces).
        handler.postDelayed(reintentar, ESPERA_AL_SALTAR);
        return true;
    }

    /** Se pide a mano: cuenta nueva de intentos y sin esperar. */
    private void intentarAhora() {
        olvidarFallos();
        reintentar();
    }

    private void olvidarFallos() {
        handler.removeCallbacks(reintentar);
        reconexion.abrir();
        cortadoEnPausa = false;
        esperandoRed = false;
        sinImagen = "";
        fallido = false;
        ocultarAviso();
    }

    /** Cambios en el envío a la tele: se para aquí al empezar y se sigue aquí al dejarlo. */
    private void cambioEnvio(boolean hayTeles, String tele) {
        if (iniciandoEnvio || !premium) tele = null;
        boolean antes = teleActual != null;
        teleActual = tele;
        hayCast = hayTeles;
        verEnviar();
        if (enviarBtn != null) {
            enviarBtn.setImageResource(tele != null ? R.drawable.ic_enviando : R.drawable.ic_enviar);
            ponerTexto(enviarBtn, tele != null ? "Dejar de enviar" : "Enviar a la tele");
        }
        pintarBotones();
        if (player == null || isFinishing()) return;
        if (tele != null && !antes) {
            // La tele se conecta ella al proveedor: aquí se para para no gastar otra conexión.
            apuntar(false);
            handler.removeCallbacks(reintentar);
            player.stop();
            mostrarAviso(Textos.t("Se está viendo en «") + tele + Textos.t("».\nToca el icono de la tele, arriba a la derecha, para seguir viendo aquí."));
        } else if (tele == null && antes) {
            aviso.setVisibility(View.GONE);
            // Si el envío lo ha cortado la tele, se sigue por donde iba ella.
            if (posTele < 0 && enviar != null) posTele = enviar.ultimaPosicion();
            if (!live && posTele >= 0) player.seekTo(posTele);
            posTele = -1;
            if (live) player.seekToDefaultPosition();
            player.prepare();
            player.setPlayWhenReady(true);
        }
    }

    private void verEnviar() {
        if (enviarBtn == null) return;
        enviarBtn.setVisibility(hayCast || teleActual != null || !cercanas.isEmpty() ? View.VISIBLE : View.GONE);
    }

    /** Sigue en una tele con esta app: se cierra aquí y la página se lo manda. */
    private void pasarA(String[] tele) {
        irATele = tele;
        finish();
    }

    private void elegirTele() {
        List<String[]> teles = new ArrayList<>(cercanas);
        List<String> nombres = new ArrayList<>();
        for (String[] t : teles) nombres.add(t[1]);
        if (hayCast) nombres.add("Chromecast");
        elegirTele = new AlertDialog.Builder(this)
                .setTitle(Textos.t("Ver en la tele"))
                .setItems(nombres.toArray(new String[0]), (d, n) -> {
                    if (n < teles.size()) pasarA(teles.get(n));
                    else enviarAChromecast();
                })
                .setNegativeButton(Textos.t("Cerrar"), null)
                .create();
        elegirTele.show();
    }

    /** Botón «Enviar a la tele»: pone en la tele lo que se está viendo (o deja de enviar). */
    private void enviarATele() {
        if (player == null) return;
        if (!premium) {
            pidePremium = "tele";
            finish();
            return;
        }
        if (teleActual != null) {
            posTele = enviar.posicion();
            enviar.dejar();
            return;
        }
        if (cercanas.size() == 1 && !hayCast) pasarA(cercanas.get(0));
        else if (!cercanas.isEmpty()) elegirTele();
        else enviarAChromecast();
    }

    private void enviarAChromecast() {
        if (enviar == null || player == null) return;
        Enviar.Video v = videoParaTele(live ? actual : player.getCurrentMediaItemIndex(), live ? 0 : player.getCurrentPosition());
        if (v != null) enviar.enviar(v);
    }

    private Enviar.Video videoParaTele(int i, long desdeMs) {
        if (i < 0 || i >= items.size()) return null;
        Item it = items.get(i);
        String hls = "application/x-mpegURL";
        if (live) {
            if (!it.alt.isEmpty()) return new Enviar.Video(it.alt, hls, it.name, true, 0);
            if (it.hls) return new Enviar.Video(it.url, hls, it.name, true, 0);
            mostrarRotulo(Textos.t("Este canal no se puede enviar a la tele"),
                    Textos.t("Chromecast solo admite canales en HLS y tu proveedor lo da en otro formato."), 6000);
            return null;
        }
        String u = it.url.toLowerCase();
        String tipo = it.hls ? hls : u.matches(".*\\.mkv(\\?.*)?$") ? "video/x-matroska"
                : u.matches(".*\\.webm(\\?.*)?$") ? "video/webm" : "video/mp4";
        return new Enviar.Video(it.url, tipo, it.name, false, desdeMs);
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    static MediaItem mediaItem(Item it, boolean alt) {
        MediaItem.Builder b = new MediaItem.Builder()
                .setUri(alt ? it.alt : it.url)
                .setMediaId(it.id)
                .setMediaMetadata(new MediaMetadata.Builder().setTitle(it.name).build());
        if (alt || it.hls) b.setMimeType(MimeTypes.APPLICATION_M3U8);
        return b.build();
    }

    private void abrirCanal() {
        // Un botón pulsado justo al cerrarse: el reproductor ya no está aquí.
        if (player == null || isFinishing()) return;
        pintarBotones();
        if (teleActual != null && enviar != null) {
            // Se está viendo en la tele: el canal nuevo se pone allí.
            Enviar.Video v = videoParaTele(actual, 0);
            if (v != null) enviar.enviar(v);
            mostrarRotulo(items.get(actual).name, Textos.t("En «") + teleActual + Textos.t("»"), 4000);
            return;
        }
        olvidarFallos();
        Item it = items.get(actual);
        player.setMediaItem(mediaItem(it, false));
        player.prepare();
        player.setPlayWhenReady(true);
        rotuloCanal();
    }

    private void rotuloCanal() {
        String ayuda = items.size() < 2 ? ""
                : tactil ? Textos.t("Toca la pantalla para cambiar de canal")
                : previo >= 0 ? Textos.t("▲▼ cambiar de canal · ◀ canal anterior · OK idioma y opciones · Atrás volver")
                : Textos.t("▲▼ cambiar de canal · OK idioma y opciones · Atrás volver");
        mostrarRotulo(items.get(actual).name, ayuda, 4000);
    }

    /** Cambio de canal: el nombre sale al momento, pero se abre al dejar de pulsar (una sola conexión). */
    private void cambiarCanal(int paso) {
        if (items.size() < 2) return;
        elegido = (elegido + paso + items.size()) % items.size();
        mostrarRotulo(items.get(elegido).name, "", 4000);
        handler.removeCallbacks(abrirElegido);
        handler.postDelayed(abrirElegido, 600);
    }

    /** Vuelve al canal que se veía antes, como el botón de la tele (y otra vez, al de después). */
    private void irAlAnterior() {
        if (previo < 0 || previo >= items.size()) return;
        handler.removeCallbacks(abrirElegido);
        int ahora = actual;
        actual = previo;
        elegido = previo;
        previo = ahora;
        abrirCanal();
    }

    private void mostrarRotulo(String titulo, String ayuda, int ms) {
        rotulo.setText(ayuda == null || ayuda.isEmpty() ? titulo : titulo + "\n" + ayuda);
        rotulo.setVisibility(View.VISIBLE);
        handler.removeCallbacks(ocultarRotulo);
        handler.postDelayed(ocultarRotulo, ms);
    }

    private void mostrarAviso(String texto) {
        aviso.setText(texto);
        aviso.setVisibility(View.VISIBLE);
    }

    private void ocultarAviso() {
        // El aviso del temporizador se queda hasta que se pulse algo o se pare.
        if (avisoSueno) return;
        aviso.setVisibility(View.GONE);
    }

    private final class Oyente implements Player.Listener {
        @Override
        public void onPlaybackStateChanged(int state) {
            if (state == Player.STATE_READY) {
                reconexion.viendose(SystemClock.elapsedRealtime());
                fallido = false;
                pantallaEncendida(true);
                if (!player.getPlayWhenReady()) soltarPantallaLuego();
                if (sinImagen.isEmpty()) ocultarAviso();
                else if (!avisoSueno) mostrarAviso(sinImagen);
            } else if (state == Player.STATE_ENDED && live) {
                // El proveedor ha cerrado el directo (algunos lo hacen cada minuto): se vuelve a conectar.
                reconectar(null);
            } else if (state == Player.STATE_ENDED) {
                apuntar(true);
                finish();
            }
        }

        @Override
        public void onPlayWhenReadyChanged(boolean seguir, int reason) {
            if (seguir) {
                pantallaEncendida(true);
                if (cortadoEnPausa) reintentar();
            } else soltarPantallaLuego();
        }

        @Override
        public void onTracksChanged(@NonNull Tracks tracks) {
            avisarFormato(tracks);
            if (!vozAMano) afinarEspanol(tracks, C.TRACK_TYPE_AUDIO, vozElegida != null ? vozElegida : vozPedida);
            if (!subsAMano) afinarEspanol(tracks, C.TRACK_TYPE_TEXT, subsElegidos != null ? subsElegidos : subsPedidos);
        }

        @Override
        public void onMediaItemTransition(MediaItem item, int reason) {
            vozAMano = false;
            subsAMano = false;
            if (live || reason != Player.MEDIA_ITEM_TRANSITION_REASON_AUTO) return;
            // Ha terminado un capítulo y empieza el siguiente solo.
            int i = player.getCurrentMediaItemIndex();
            if (i > 0) progreso.put(items.get(i - 1).id, new double[]{0, 0, 1});
            mostrarRotulo(items.get(i).name, "", 5000);
        }

        @Override
        public void onPlayerError(@NonNull PlaybackException error) {
            if (error.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) {
                player.seekToDefaultPosition();
                player.prepare();
                return;
            }
            reconectar(error);
        }
    }

    /**
     * ExoPlayer no da error si el aparato no puede con la imagen (HEVC, por ejemplo) o con el sonido
     * (Dolby): pone lo demás y deja la pantalla en negro o el vídeo mudo. Se cuenta qué pasa.
     */
    private void avisarFormato(Tracks tracks) {
        if (tracks.isEmpty()) return;
        boolean habia = !sinImagen.isEmpty();
        boolean imagen = !tracks.containsType(C.TRACK_TYPE_VIDEO) || tracks.isTypeSupported(C.TRACK_TYPE_VIDEO, true);
        sinImagen = imagen ? "" : Textos.t("Este aparato no puede mostrar la imagen de este vídeo: viene en un formato que no admite.\n")
                + (live ? otroCanal() : Textos.t("Prueba en otro aparato o elige otra versión."));
        if (!imagen) {
            if (!avisoSueno) mostrarAviso(sinImagen);
            return;
        }
        if (habia) ocultarAviso();
        if (tracks.containsType(C.TRACK_TYPE_AUDIO) && !tracks.isTypeSupported(C.TRACK_TYPE_AUDIO, true)) {
            mostrarRotulo(Textos.t("Sin sonido"),
                    Textos.t("Este aparato no admite el formato de sonido de este vídeo (suele ser Dolby)."), 8000);
        }
    }

    private String otroCanal() {
        return tactil ? Textos.t("Toca la pantalla para probar otro canal o vuelve atrás.")
                : Textos.t("Prueba otro canal con ▲▼ o vuelve con Atrás.");
    }

    private void reconectar(PlaybackException error) {
        if (player == null || isFinishing()) return;
        handler.removeCallbacks(reintentar);
        if (!player.getPlayWhenReady()) {
            // En pausa el proveedor suele cerrar la conexión: se vuelve a pedir al seguir viendo.
            cortadoEnPausa = true;
            return;
        }
        if (!hayRed(this)) {
            esperandoRed = true;
            mostrarAviso(porQue(this, error, live) + Textos.t("\nSeguirá sola cuando vuelva la conexión."));
            return;
        }
        // En un vídeo, un «no» del proveedor suele ser que aún cuenta la conexión del anterior.
        boolean ocupada = cuentaOcupada(error) || (!live && rechazado(error));
        Item it = items.get(actual);
        Reconexion.Paso paso = reconexion.fallo(ocupada, live, !it.alt.isEmpty(), SystemClock.elapsedRealtime());
        fallido = paso == Reconexion.Paso.TARDE || paso == Reconexion.Paso.NUNCA;
        switch (paso) {
            case OTRA_FORMA:
                mostrarAviso(Textos.t("Probando otra forma de conectar con el canal…"));
                player.setMediaItem(mediaItem(it, true));
                player.prepare();
                return;
            case PRONTO:
                mostrarAviso(ocupada ? Textos.t("Esperando a que tu proveedor deje libre la conexión…")
                        : live ? Textos.t("Se ha cortado la señal. Volviendo a conectar…")
                        : Textos.t("Se ha cortado el vídeo. Volviendo a conectar…"));
                handler.postDelayed(reintentar, reconexion.espera());
                return;
            case TARDE:
                // En vez de rendirse, se vuelve a probar sola dentro de un rato.
                mostrarAviso(porQue(this, error, live) + Textos.t("\nSe volverá a intentar sola en 20 segundos. ")
                        + (live ? otroCanal() : ""));
                handler.postDelayed(reintentar, reconexion.espera());
                return;
            default:
                mostrarAviso(porQue(this, error, live) + "\n" + (live ? otroCanal()
                        : tactil ? Textos.t("Toca la pantalla y pulsa ▶ para volver a intentarlo.")
                        : Textos.t("Pulsa OK para volver a intentarlo o vuelve con Atrás.")));
                soltarPantallaLuego();
        }
    }

    /** ¿Está conectado a alguna red? (Si no se sabe, se da por hecho que sí.) */
    @SuppressWarnings("deprecation")
    static boolean hayRed(Context c) {
        try {
            ConnectivityManager cm = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return true;
            NetworkInfo n = cm.getActiveNetworkInfo();
            return n != null && n.isConnected();
        } catch (RuntimeException e) {
            return true;
        }
    }

    /** Por qué no se ve, dicho para quien lo está viendo. */
    static String porQue(Context c, PlaybackException error, boolean live) {
        if (!hayRed(c)) return Textos.t("Este aparato no tiene conexión. Revisa la wifi o el cable.");
        if (cuentaOcupada(error)) {
            return Textos.t("Tu cuenta del proveedor ya se está usando en otro aparato.\n")
                    + Textos.t("Cierra la app en el otro aparato o espera a que terminen.");
        }
        int http = codigoHttp(error);
        if (http == 401 || http == 403) {
            return Textos.t("Tu proveedor no deja abrirlo: puede que no entre en tu suscripción, que haya caducado o que la cuenta se esté usando en otro aparato.");
        }
        if (http == 404 || http == 410) {
            return live ? Textos.t("Tu proveedor no está dando este canal ahora mismo.") : Textos.t("Este vídeo ya no está en tu proveedor.");
        }
        int cual = error == null ? 0 : error.errorCode;
        if (cual == PlaybackException.ERROR_CODE_DECODER_INIT_FAILED
                || cual == PlaybackException.ERROR_CODE_DECODING_FORMAT_EXCEEDS_CAPABILITIES
                || cual == PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED) {
            return Textos.t("Este aparato no puede con el formato de este vídeo.");
        }
        return live ? Textos.t("No se puede ver este canal ahora mismo.") : Textos.t("No se ha podido abrir este vídeo.");
    }

    /** El proveedor dice que la cuenta ya se está usando en otro sitio. */
    static boolean cuentaOcupada(Throwable error) {
        int code = codigoHttp(error);
        return code == 429 || code == 458 || code == 509;
    }

    /** El proveedor no lo da ahora: la cuenta está en uso (muchos lo dicen con un 403) o no tiene permiso. */
    static boolean rechazado(Throwable error) {
        int code = codigoHttp(error);
        return code == 401 || code == 403 || cuentaOcupada(error);
    }

    private static int codigoHttp(Throwable e) {
        for (Throwable t = e; t != null; t = t.getCause()) {
            if (t instanceof HttpDataSource.InvalidResponseCodeException) {
                return ((HttpDataSource.InvalidResponseCodeException) t).responseCode;
            }
        }
        return 0;
    }

    /** Apunta por dónde va la película o el capítulo actual. */
    private void apuntar(boolean terminado) {
        if (live || player == null || player.getMediaItemCount() == 0) return;
        int i = player.getCurrentMediaItemIndex();
        if (i < 0 || i >= items.size()) return;
        long dur = player.getDuration();
        // No ha llegado a abrirse: que no borre por dónde se iba.
        if (!terminado && dur == C.TIME_UNSET && player.getCurrentPosition() < 1000) return;
        double d = dur == C.TIME_UNSET ? 0 : dur / 1000.0;
        double t = terminado ? d : player.getCurrentPosition() / 1000.0;
        boolean done = terminado || (d > 0 && t >= d * 0.95);
        progreso.put(items.get(i).id, new double[]{t, d, done ? 1 : 0});
    }

    /** Móvil o tableta: el vídeo ocupa toda la pantalla, sin barras de Android (vuelven al deslizar desde el borde). */
    @SuppressWarnings("deprecation")
    private void pantallaCompleta() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && tactil) pantallaCompleta();
    }

    /** Durante el aviso del temporizador, cualquier botón o toque sigue viendo (sin temporizador). */
    private boolean seguirViendo() {
        if (!avisoSueno) return false;
        avisoSueno = false;
        temporizador = "cancelado";
        handler.removeCallbacks(apagarSueno);
        ocultarAviso();
        return true;
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent e) {
        if (e.getAction() == MotionEvent.ACTION_DOWN && seguirViendo()) return true;
        return super.dispatchTouchEvent(e);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        // Ya se está cerrando: el reproductor puede haber vuelto a la lista.
        if (isFinishing()) return true;
        int key = e.getKeyCode();
        boolean down = e.getAction() == KeyEvent.ACTION_DOWN;
        boolean controles = view != null && view.isControllerFullyVisible();
        if (down && seguirViendo()) return true;
        // Soltar un botón que se pulsó en la lista (el OK que ha abierto el vídeo) no cuenta: hacía
        // salir los controles, y con ellos a la vista ▲▼ no cambiaban de canal.
        if (down) pulsados.add(key);
        else if (e.getAction() == KeyEvent.ACTION_UP && !pulsados.remove(key)) return true;

        if (key == KeyEvent.KEYCODE_BACK) {
            if (!down) return true;
            if (controles) view.hideController();
            else finish();
            return true;
        }
        // Botón de menú del mando (≡): idioma y subtítulos, en directo y en películas.
        if (key == KeyEvent.KEYCODE_MENU) {
            if (down && e.getRepeatCount() == 0) elegirIdioma();
            return true;
        }
        if (live && !controles && hayIdiomas()
                && (key == KeyEvent.KEYCODE_DPAD_CENTER || key == KeyEvent.KEYCODE_ENTER)) {
            // En directo OK abre el idioma si el canal trae varios (si no, las opciones de siempre).
            if (down && e.getRepeatCount() == 0) elegirIdioma();
            return true;
        }
        if (!live && !controles && key == KeyEvent.KEYCODE_DPAD_DOWN && hayIdiomas()) {
            if (down && e.getRepeatCount() == 0) elegirIdioma();
            return true;
        }
        if (live) {
            // Con el mando de la tele, ▲▼ cambian siempre de canal, también con los controles a la vista.
            boolean flechas = !controles || !tactil;
            boolean arriba = key == KeyEvent.KEYCODE_CHANNEL_UP || (flechas && key == KeyEvent.KEYCODE_DPAD_UP);
            boolean abajo = key == KeyEvent.KEYCODE_CHANNEL_DOWN || (flechas && key == KeyEvent.KEYCODE_DPAD_DOWN);
            if (arriba || abajo) {
                if (down && controles) view.hideController();
                if (down) cambiarCanal(arriba ? -1 : 1);
                return true;
            }
            boolean anterior = key == KeyEvent.KEYCODE_LAST_CHANNEL || (!controles && key == KeyEvent.KEYCODE_DPAD_LEFT);
            if (anterior && previo >= 0) {
                if (down && e.getRepeatCount() == 0) irAlAnterior();
                return true;
            }
        } else if (!controles && player != null) {
            if (key == KeyEvent.KEYCODE_DPAD_LEFT || key == KeyEvent.KEYCODE_DPAD_RIGHT) {
                if (down) {
                    long to = player.getCurrentPosition() + (key == KeyEvent.KEYCODE_DPAD_LEFT ? -10000 : 10000);
                    player.seekTo(Math.max(0, to));
                    view.showController();
                }
                return true;
            }
            if (key == KeyEvent.KEYCODE_DPAD_CENTER || key == KeyEvent.KEYCODE_ENTER) {
                if (down && e.getRepeatCount() == 0 && player.getPlaybackState() == Player.STATE_IDLE && player.getPlayWhenReady()) {
                    // No se pudo abrir: OK lo vuelve a intentar.
                    intentarAhora();
                } else if (down) {
                    player.setPlayWhenReady(!player.getPlayWhenReady());
                    view.showController();
                }
                return true;
            }
        }
        return super.dispatchKeyEvent(e);
    }

    @Override
    public void finish() {
        apuntar(false);
        // Nada de lo pendiente (cambio de canal, avisos, reconexión) debe llegar ya cerrado.
        handler.removeCallbacksAndMessages(null);
        // Tele: al volver a la lista, el canal sigue en pequeño a su lado sin volver a conectar.
        String enMarcha = live && !items.isEmpty() ? items.get(actual).url : "";
        boolean sigue = live && !tactil && player != null && !reemplazado && !saliendo && !parado && temporizador.isEmpty();
        // Se vuelve a mitad de cambiar de canal: vale el último que se ha elegido.
        if (sigue) actual = elegido;
        JSONObject out = new JSONObject();
        try {
            String last = "";
            if (!items.isEmpty()) {
                int i = live || player == null ? actual : player.getCurrentMediaItemIndex();
                if (i >= 0 && i < items.size()) last = items.get(i).id;
            }
            out.put("last", last);
            JSONArray list = new JSONArray();
            for (Map.Entry<String, double[]> p : progreso.entrySet()) {
                JSONObject o = new JSONObject();
                o.put("id", p.getKey());
                o.put("t", p.getValue()[0]);
                o.put("d", p.getValue()[1]);
                o.put("done", p.getValue()[2] > 0);
                list.put(o);
            }
            out.put("progress", list);
            out.put("temporizador", temporizador);
            if (reemplazado) out.put("reemplazado", true);
            if (parado) out.put("parado", true);
            if (irATele != null) out.put("tele", irATele[0]).put("teleNombre", irATele[1]);
            if (!pidePremium.isEmpty()) out.put("premium", pidePremium);
            if (vozElegida != null) out.put("voz", vozElegida);
            if (subsElegidos != null) out.put("subtitulos", subsElegidos);
        } catch (JSONException ignored) {
            // Sin datos que devolver: la página vuelve a la lista igualmente.
        }
        setResult(RESULT_OK, new Intent().putExtra(CIERRE, out.toString()));
        if (idiomas != null && idiomas.isShowing()) idiomas.dismiss();
        if (avisoPrograma != null && avisoPrograma.isShowing()) avisoPrograma.dismiss();
        if (elegirTele != null && elegirTele.isShowing()) elegirTele.dismiss();
        // Se suelta ya la conexión con el proveedor (por si se está abriendo otro vídeo).
        if (sigue) {
            player.removeListener(oyente);
            view.setPlayer(null);
            Pantallita.devolver(new Pantallita.Traspaso(player, enMarcha, reconexion.usandoAlt()));
            player = null;
        } else if (player != null) player.stop();
        if (!tactil) Mando.estadoLocal("");
        if (activa.get() == this) activa = new WeakReference<>(null);
        super.finish();
    }

    /**
     * Móvil o tableta: al salir con el botón de inicio, el vídeo sigue en una ventanita (mini
     * reproductor de Android) mientras se usa otra cosa. En la tele no existe: se cierra como antes.
     */
    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (tactil && premium) entrarEnVentanita();
    }

    private boolean puedeVentanita() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
    }

    private boolean enVentanita() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && isInPictureInPictureMode();
    }

    /** La pantalla del vídeo, si está abierta. */
    static Activity pantalla() {
        return abierto() ? activa.get() : null;
    }

    /** ¿Hay un vídeo abierto (a pantalla completa o en la ventanita)? */
    static boolean abierto() {
        PlayerActivity p = activa.get();
        return p != null && !p.isFinishing();
    }

    /** Lo que se toca en el móvil que hace de mando (JSON {accion, valor}, ver Mando). */
    static void accion(String json) {
        PlayerActivity p = activa.get();
        if (p == null || p.isFinishing() || p.player == null) return;
        try {
            JSONObject o = new JSONObject(json);
            long ms = o.optLong("valor") * 1000;
            switch (o.optString("accion")) {
                case "pausa":
                    p.player.setPlayWhenReady(false);
                    break;
                case "seguir":
                    p.player.setPlayWhenReady(true);
                    break;
                case "parar":
                    p.parado = true;
                    p.finish();
                    break;
                default:
                    if (p.live) return;
                    long a = "ir".equals(o.optString("accion")) ? ms : p.player.getCurrentPosition() + ms;
                    long d = p.player.getDuration();
                    p.player.seekTo(Math.max(0, d == C.TIME_UNSET ? a : Math.min(a, d - 1000)));
            }
        } catch (JSONException ignored) {
            // No vale: no se hace nada.
        }
    }

    /** Lo que se ha elegido lo pone la tele: aquí se deja de ver (la página ya sabe qué viene después). */
    static void soltar() {
        PlayerActivity p = activa.get();
        if (p == null || p.isFinishing()) return;
        p.reemplazado = true;
        p.finish();
    }

    /** ¿Se está viendo el vídeo a pantalla completa? Entonces avisa él de los programas. */
    static boolean aPantallaCompleta() {
        PlayerActivity p = activa.get();
        return p != null && !p.isFinishing() && !p.enVentanita();
    }

    /** Pasa el vídeo a la ventanita. false si el aparato no lo deja. */
    private boolean entrarEnVentanita() {
        if (!puedeVentanita() || player == null) return false;
        try {
            return enterPictureInPictureMode(new PictureInPictureParams.Builder()
                    .setAspectRatio(new Rational(16, 9))
                    .build());
        } catch (IllegalStateException | IllegalArgumentException ignored) {
            // El aparato no lo deja: se cierra al salir, como en la tele.
            return false;
        }
    }

    /**
     * Botón «Minimizar» del móvil: el vídeo sigue en una ventanita y se vuelve a la lista para
     * elegir otra cosa. Si el aparato no tiene ventanita, se vuelve a la lista sin más.
     */
    private void minimizar() {
        if (!premium && puedeVentanita()) pidePremium = "mini";
        if (!premium || !entrarEnVentanita()) finish();
    }

    // ---------- Idioma (voz) y subtítulos ----------

    /** ¿Trae varias voces o algún subtítulo para elegir? */
    private boolean hayIdiomas() {
        if (player == null) return false;
        int voces = 0;
        for (Tracks.Group g : player.getCurrentTracks().getGroups()) {
            for (int i = 0; i < g.length; i++) {
                if (!g.isTrackSupported(i)) continue;
                if (g.getType() == C.TRACK_TYPE_AUDIO) voces++;
                else if (g.getType() == C.TRACK_TYPE_TEXT) return true;
            }
        }
        return voces > 1;
    }

    /** «Español», «Inglés (Dolby)», o lo que diga el vídeo. */
    private static String nombrePista(Format f, int n, String sinNombre) {
        String idioma = "";
        String lang = f.language == null ? "" : f.language;
        if (!lang.isEmpty() && !"und".equals(lang)) {
            idioma = Locale.forLanguageTag(lang).getDisplayLanguage(Textos.region());
            if (idioma.equalsIgnoreCase(lang)) idioma = lang;
            if (!idioma.isEmpty()) idioma = idioma.substring(0, 1).toUpperCase(Textos.region()) + idioma.substring(1);
        }
        String label = f.label == null ? "" : f.label.trim();
        if (idioma.isEmpty()) return label.isEmpty() ? sinNombre + " " + n : label;
        if (label.isEmpty() || label.equalsIgnoreCase(idioma)) return idioma;
        return idioma + " (" + label + ")";
    }

    /**
     * Castellano o latino: ExoPlayer elige por el código de idioma, que muchas veces es el mismo en
     * las dos voces. Si otra pista va mejor con lo elegido (por su nombre), se pone esa.
     */
    private void afinarEspanol(Tracks tracks, int tipo, String quiere) {
        if (player == null || quiere == null || quiere.isEmpty()) return;
        TrackSelectionOverride mejor = null;
        int puntos = 0;
        int puesta = 0;
        for (Tracks.Group g : tracks.getGroups()) {
            if (g.getType() != tipo) continue;
            for (int i = 0; i < g.length; i++) {
                if (!g.isTrackSupported(i)) continue;
                Format f = g.getTrackFormat(i);
                int p = Idiomas.puntos(f.language, f.label, quiere);
                if (g.isTrackSelected(i)) puesta = Math.max(puesta, p);
                if (p <= puntos) continue;
                puntos = p;
                mejor = new TrackSelectionOverride(g.getMediaTrackGroup(), i);
            }
        }
        if (mejor == null || puntos <= puesta) return;
        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon().setOverrideForType(mejor).build());
    }

    /**
     * Lista de voces y subtítulos que se maneja con ▲▼ y OK (el menú de ExoPlayer es difícil de
     * alcanzar con el mando). La opción elegida se recuerda para los siguientes vídeos.
     */
    private void elegirIdioma() {
        if (player == null) return;
        if (idiomas != null && idiomas.isShowing()) return;
        final List<String> nombres = new ArrayList<>();
        final List<Runnable> acciones = new ArrayList<>();
        boolean haySubs = false;
        boolean subsPuestos = false;
        int voces = 0;
        int subs = 0;
        for (Tracks.Group g : player.getCurrentTracks().getGroups()) {
            if (g.getType() != C.TRACK_TYPE_AUDIO) continue;
            for (int i = 0; i < g.length; i++) {
                if (!g.isTrackSupported(i)) continue;
                final Format f = g.getTrackFormat(i);
                final TrackSelectionOverride o = new TrackSelectionOverride(g.getMediaTrackGroup(), i);
                final String nombre = nombrePista(f, ++voces, Textos.t("Voz"));
                nombres.add((g.isTrackSelected(i) ? "● " : "    ") + Textos.t("Voz: ") + nombre);
                acciones.add(() -> {
                    vozAMano = true;
                    TrackSelectionParameters.Builder b = player.getTrackSelectionParameters().buildUpon()
                            .setOverrideForType(o);
                    String corto = Idiomas.de(f.language, f.label);
                    if (!corto.isEmpty()) {
                        b.setPreferredAudioLanguage(corto);
                        vozElegida = corto;
                    }
                    player.setTrackSelectionParameters(b.build());
                    mostrarRotulo(Textos.t("Voz: ") + nombre, "", 3000);
                });
            }
        }
        if (voces < 2) {
            nombres.clear();
            acciones.clear();
        }
        int antesDeSubs = nombres.size();
        for (Tracks.Group g : player.getCurrentTracks().getGroups()) {
            if (g.getType() != C.TRACK_TYPE_TEXT) continue;
            for (int i = 0; i < g.length; i++) {
                if (!g.isTrackSupported(i)) continue;
                haySubs = true;
                if (g.isTrackSelected(i)) subsPuestos = true;
                final Format f = g.getTrackFormat(i);
                final TrackSelectionOverride o = new TrackSelectionOverride(g.getMediaTrackGroup(), i);
                final String nombre = nombrePista(f, ++subs, Textos.t("Subtítulos"));
                nombres.add((g.isTrackSelected(i) ? "● " : "    ") + Textos.t("Subtítulos: ") + nombre);
                acciones.add(() -> {
                    subsAMano = true;
                    String corto = Idiomas.de(f.language, f.label);
                    TrackSelectionParameters.Builder b = player.getTrackSelectionParameters().buildUpon()
                            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
                            .setOverrideForType(o);
                    if (corto.isEmpty() || "und".equals(corto)) {
                        b.setSelectUndeterminedTextLanguage(true).setIgnoredTextSelectionFlags(0);
                        subsElegidos = "sí";
                    } else {
                        b.setPreferredTextLanguage(corto).setIgnoredTextSelectionFlags(C.SELECTION_FLAG_DEFAULT);
                        subsElegidos = corto;
                    }
                    player.setTrackSelectionParameters(b.build());
                    mostrarRotulo(Textos.t("Subtítulos: ") + nombre, "", 3000);
                });
            }
        }
        if (haySubs) {
            nombres.add(antesDeSubs, (subsPuestos ? "    " : "● ") + Textos.t("Sin subtítulos"));
            acciones.add(antesDeSubs, () -> {
                player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                        .clearOverridesOfType(C.TRACK_TYPE_TEXT)
                        .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                        .build());
                subsAMano = true;
                subsElegidos = "";
                mostrarRotulo(Textos.t("Sin subtítulos"), "", 3000);
            });
        }
        if (nombres.isEmpty()) {
            mostrarRotulo(Textos.t("Idioma"), Textos.t("Este vídeo solo trae una voz y no tiene subtítulos."), 4000);
            return;
        }
        idiomas = new AlertDialog.Builder(this)
                .setTitle(Textos.t("Idioma y subtítulos"))
                .setItems(nombres.toArray(new String[0]), (d, which) -> {
                    if (which >= 0 && which < acciones.size()) acciones.get(which).run();
                })
                .setNegativeButton(Textos.t("Cerrar"), null)
                .create();
        idiomas.show();
    }

    @Override
    public void onPictureInPictureModeChanged(boolean enVentana, Configuration nueva) {
        super.onPictureInPictureModeChanged(enVentana, nueva);
        if (view == null) return;
        // En la ventanita no caben los controles ni los rótulos.
        view.setUseController(!enVentana);
        if (enVentana) {
            rotulo.setVisibility(View.GONE);
            view.hideController();
            if (idiomas != null && idiomas.isShowing()) idiomas.dismiss();
        } else {
            view.showController();
        }
        pintarBotones();
        // La lista de la app vuelve a verse detrás de la ventanita para elegir otra cosa.
        MainActivity.ejecutar("window.iptvNativoMinimizado && window.iptvNativoMinimizado(" + enVentana + ")");
    }

    @Override
    protected void onStart() {
        super.onStart();
        Cercanas.vista(this, true);
    }

    @Override
    protected void onStop() {
        Cercanas.vista(this, false);
        super.onStop();
        // Al salir al menú del Fire TV se cierra el vídeo: así no ocupa la conexión con el proveedor.
        if (!isFinishing()) {
            saliendo = true;
            finish();
        }
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (enviar != null) enviar.soltar();
        if (player != null) {
            player.release();
            player = null;
        }
        super.onDestroy();
    }
}
