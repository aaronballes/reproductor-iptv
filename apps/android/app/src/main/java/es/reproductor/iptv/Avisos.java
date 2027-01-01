package es.reproductor.iptv;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.text.DateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;

/**
 * Avisos de programas marcados en la guía. Los guarda y enseña la página mientras se ve; con el vídeo a
 * pantalla completa los enseña PlayerActivity; y con la app cerrada, en móviles y tabletas, este
 * receptor pone una notificación (en las teles casi no se ven, así que allí no).
 */
public class Avisos extends BroadcastReceiver {
    static final String ACCION_VER = "es.reproductor.iptv.VER_AVISO";
    static final String CANAL = "canal";
    /** Manifest.permission.POST_NOTIFICATIONS. */
    static final String PERMISO = "android.permission.POST_NOTIFICATIONS";
    private static final String CANAL_ANDROID = "programas";
    /** Encima del vídeo se avisa un minuto antes; la notificación, dos (Android puede retrasarla algo). */
    private static final long ANTES_VIDEO = 60000L;
    private static final long ANTES = 120000L;
    /** Si se llega tarde (aparato apagado), pasado este rato ya no se avisa. */
    private static final long TARDE = 15 * 60000L;

    static final class Aviso {
        final String id;
        final String canal;
        final String titulo;
        final long start;

        Aviso(JSONObject o) {
            id = o.optString("id");
            canal = o.optString("canal");
            titulo = o.optString("titulo");
            start = o.optLong("start");
        }

        /** «Empieza a las 21:00 en La 1». */
        String texto() {
            return Textos.t(System.currentTimeMillis() < start ? "Empieza a las " : "Ha empezado a las ")
                    + DateFormat.getTimeInstance(DateFormat.SHORT).format(new Date(start)) + Textos.t(" en ") + canal;
        }
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("avisos", Context.MODE_PRIVATE);
    }

    private static List<Aviso> lista(Context c) {
        List<Aviso> out = new ArrayList<>();
        try {
            JSONArray l = new JSONArray(prefs(c).getString("lista", "[]"));
            for (int i = 0; i < l.length(); i++) {
                Aviso a = new Aviso(l.getJSONObject(i));
                if (!a.id.isEmpty() && a.start > System.currentTimeMillis() - TARDE) out.add(a);
            }
        } catch (JSONException ignored) {
            // Lista ilegible: como si no hubiera avisos.
        }
        return out;
    }

    /** Los que manda la página, que sustituyen a los que hubiera. */
    static synchronized void guardar(Context c, String json) {
        prefs(c).edit().putString("lista", json).apply();
        programar(c);
    }

    static boolean hay(Context c) {
        return !lista(c).isEmpty();
    }

    private static synchronized void quitar(Context c, Aviso quien) {
        JSONArray l = new JSONArray();
        for (Aviso a : lista(c)) {
            if (a.id.equals(quien.id) && a.start == quien.start) continue;
            try {
                l.put(new JSONObject().put("id", a.id).put("canal", a.canal).put("titulo", a.titulo).put("start", a.start));
            } catch (JSONException ignored) {
                // Textos y números: no puede fallar.
            }
        }
        prefs(c).edit().putString("lista", l.toString()).apply();
    }

    /** El que toca enseñar ahora encima del vídeo, o null. Ya no se vuelve a avisar de él. */
    static Aviso toca(Context c) {
        for (Aviso a : lista(c)) {
            if (a.start - ANTES_VIDEO > System.currentTimeMillis()) continue;
            quitar(c, a);
            return a;
        }
        return null;
    }

    /** Pide a Android que despierte a la app para el próximo aviso. */
    static void programar(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null || MainActivity.esTele(c)) return;
        PendingIntent pi = PendingIntent.getBroadcast(c, 0, new Intent(c, Avisos.class),
                PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
        am.cancel(pi);
        long ahora = System.currentTimeMillis();
        long proximo = Long.MAX_VALUE;
        for (Aviso a : lista(c)) {
            // Si faltan menos de dos minutos, dentro de uno: con la app a la vista avisa ella, pero puede cerrarse.
            if (a.start > ahora) proximo = Math.min(proximo, Math.max(a.start - ANTES, ahora + 60000L));
        }
        if (proximo == Long.MAX_VALUE) return;
        if (Build.VERSION.SDK_INT >= 23) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, proximo, pi);
        else am.set(AlarmManager.RTC_WAKEUP, proximo, pi);
    }

    @Override
    public void onReceive(Context c, Intent i) {
        repasar(c);
    }

    /** Enseña los que ya tocan (también al encender el aparato, si tocaban estando apagado) y programa el siguiente. */
    static void repasar(Context c) {
        if (MainActivity.esTele(c)) return;
        // Con la app a la vista avisa ella; aquí solo se deja puesto el siguiente.
        if (!MainActivity.aLaVista() && !PlayerActivity.aPantallaCompleta()) {
            for (Aviso a : lista(c)) {
                if (a.start - ANTES > System.currentTimeMillis()) continue;
                quitar(c, a);
                notificar(c, a);
            }
        }
        programar(c);
    }

    @SuppressWarnings("deprecation")
    private static void notificar(Context c, Aviso a) {
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(PERMISO) != PackageManager.PERMISSION_GRANTED) return;
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        MainActivity.cargarIdioma(c);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel canal = new NotificationChannel(CANAL_ANDROID, Textos.t("Avisos de programas"),
                    NotificationManager.IMPORTANCE_HIGH);
            canal.setDescription(Textos.t("Cuando va a empezar un programa que has marcado en la guía"));
            nm.createNotificationChannel(canal);
        }
        int cual = (a.id + a.start).hashCode();
        PendingIntent abrir = PendingIntent.getActivity(c, cual,
                new Intent(c, MainActivity.class).setAction(ACCION_VER).putExtra(CANAL, a.id),
                PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CANAL_ANDROID) : new Notification.Builder(c);
        nm.notify("programa", cual, b.setSmallIcon(R.drawable.ic_compartir)
                .setContentTitle(a.titulo)
                .setContentText(a.texto())
                .setContentIntent(abrir)
                .setAutoCancel(true)
                .build());
    }
}
