package es.reproductor.iptv;

import android.app.Activity;
import android.content.Context;
import android.view.ContextThemeWrapper;

import androidx.annotation.NonNull;
import androidx.mediarouter.app.MediaRouteChooserDialog;
import androidx.mediarouter.media.MediaRouteSelector;

import com.google.android.gms.cast.MediaInfo;
import com.google.android.gms.cast.MediaLoadRequestData;
import com.google.android.gms.cast.MediaMetadata;
import com.google.android.gms.cast.framework.CastContext;
import com.google.android.gms.cast.framework.CastSession;
import com.google.android.gms.cast.framework.CastState;
import com.google.android.gms.cast.framework.CastStateListener;
import com.google.android.gms.cast.framework.SessionManagerListener;
import com.google.android.gms.cast.framework.media.RemoteMediaClient;

/**
 * Enviar el vídeo a una tele con Chromecast o Google TV, desde el móvil o la tableta.
 * Solo funciona con los servicios de Google (los Fire TV no los tienen): si no están, no se ofrece.
 * La tele se conecta ella misma al proveedor; el móvil deja de ver para no gastar otra conexión.
 */
final class Enviar {
    /** Avisa de cambios: si hay teles a las que enviar y a cuál se está enviando (null si a ninguna). */
    interface Oyente {
        void cambio(boolean hayTeles, String tele);
    }

    /** Lo que hay que poner en la tele. */
    static final class Video {
        final String url;
        final String tipo;
        final String titulo;
        final boolean live;
        final long desdeMs;

        Video(String url, String tipo, String titulo, boolean live, long desdeMs) {
            this.url = url;
            this.tipo = tipo;
            this.titulo = titulo;
            this.live = live;
            this.desdeMs = desdeMs;
        }
    }

    private final Activity act;
    private final CastContext cast;
    private final Oyente oyente;
    private Video pendiente;
    /** Por dónde iba la tele al terminar el envío (ms), o -1. */
    private long ultima = -1;

    private final CastStateListener estado = new CastStateListener() {
        @Override
        public void onCastStateChanged(int s) {
            avisar();
        }
    };

    private final SessionManagerListener<CastSession> sesiones = new SessionManagerListener<CastSession>() {
        @Override public void onSessionStarting(@NonNull CastSession s) {}
        @Override public void onSessionStarted(@NonNull CastSession s, @NonNull String id) { empezar(s); }
        @Override public void onSessionStartFailed(@NonNull CastSession s, int error) { pendiente = null; avisar(); }
        @Override public void onSessionEnding(@NonNull CastSession s) { ultima = posicion(s); }
        @Override public void onSessionEnded(@NonNull CastSession s, int error) { avisar(); }
        @Override public void onSessionResuming(@NonNull CastSession s, @NonNull String id) {}
        @Override public void onSessionResumed(@NonNull CastSession s, boolean suspended) { avisar(); }
        @Override public void onSessionResumeFailed(@NonNull CastSession s, int error) { avisar(); }
        @Override public void onSessionSuspended(@NonNull CastSession s, int reason) {}
    };

    private Enviar(Activity act, CastContext cast, Oyente oyente) {
        this.act = act;
        this.cast = cast;
        this.oyente = oyente;
        cast.addCastStateListener(estado);
        cast.getSessionManager().addSessionManagerListener(sesiones, CastSession.class);
    }

    /** null si este aparato no puede enviar (sin servicios de Google, como los Fire TV). */
    @SuppressWarnings("deprecation")
    static Enviar crear(Activity act, Oyente oyente) {
        try {
            Enviar e = new Enviar(act, CastContext.getSharedInstance(act), oyente);
            e.avisar();
            return e;
        } catch (Throwable t) {
            return null;
        }
    }

    boolean hayTeles() {
        try {
            return cast.getCastState() != CastState.NO_DEVICES_AVAILABLE;
        } catch (Throwable t) {
            return false;
        }
    }

    /** Nombre de la tele a la que se está enviando, o null. */
    String tele() {
        CastSession s = cast.getSessionManager().getCurrentCastSession();
        if (s == null || !s.isConnected()) return null;
        String nombre = s.getCastDevice() != null ? s.getCastDevice().getFriendlyName() : "";
        return nombre == null || nombre.isEmpty() ? "la tele" : nombre;
    }

    /** Por dónde va la tele (ms), para seguir aquí al dejar de enviar. -1 si no se sabe. */
    long posicion() {
        return posicion(cast.getSessionManager().getCurrentCastSession());
    }

    private static long posicion(CastSession s) {
        RemoteMediaClient c = s == null ? null : s.getRemoteMediaClient();
        // Sin nada puesto en la tele, el cliente dice 0: no es por donde iba el vídeo.
        return c == null || c.getMediaInfo() == null ? -1 : c.getApproximateStreamPosition();
    }

    /** Por dónde iba la tele al acabar el envío, aunque no se haya dejado desde aquí. -1 si no se sabe. */
    long ultimaPosicion() {
        long p = ultima;
        ultima = -1;
        return p;
    }

    /** Pone el vídeo en la tele: si no hay ninguna conectada, deja elegir a cuál. */
    void enviar(Video v) {
        pendiente = v;
        CastSession s = cast.getSessionManager().getCurrentCastSession();
        if (s != null && s.isConnected()) {
            empezar(s);
            return;
        }
        MediaRouteSelector selector = cast.getMergedSelector();
        if (selector == null) return;
        Context tema = new ContextThemeWrapper(act, androidx.appcompat.R.style.Theme_AppCompat_NoActionBar);
        MediaRouteChooserDialog elegir = new MediaRouteChooserDialog(tema);
        elegir.setRouteSelector(selector);
        elegir.setTitle(Textos.t("¿A qué tele lo envías?"));
        elegir.show();
    }

    void dejar() {
        cast.getSessionManager().endCurrentSession(true);
    }

    void soltar() {
        cast.removeCastStateListener(estado);
        cast.getSessionManager().removeSessionManagerListener(sesiones, CastSession.class);
    }

    private void empezar(CastSession s) {
        Video v = pendiente;
        pendiente = null;
        RemoteMediaClient cliente = s.getRemoteMediaClient();
        if (v != null && cliente != null) {
            MediaMetadata datos = new MediaMetadata(v.live ? MediaMetadata.MEDIA_TYPE_GENERIC : MediaMetadata.MEDIA_TYPE_MOVIE);
            datos.putString(MediaMetadata.KEY_TITLE, v.titulo);
            MediaInfo info = new MediaInfo.Builder(v.url)
                    .setStreamType(v.live ? MediaInfo.STREAM_TYPE_LIVE : MediaInfo.STREAM_TYPE_BUFFERED)
                    .setContentType(v.tipo)
                    .setMetadata(datos)
                    .build();
            cliente.load(new MediaLoadRequestData.Builder()
                    .setMediaInfo(info)
                    .setAutoplay(true)
                    .setCurrentTime(v.live ? 0 : Math.max(0, v.desdeMs))
                    .build());
        }
        avisar();
    }

    private void avisar() {
        oyente.cambio(hayTeles(), tele());
    }
}
