package es.reproductor.iptv;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONException;
import org.json.JSONObject;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.SocketException;
import java.security.SecureRandom;
import java.util.Collections;
import java.util.Locale;

/** «Compartir en la wifi»: encender, apagar y saber cómo está (para la página y la notificación). */
final class Compartir {
    private static final String PREFS = "compartir";
    private static final String ACTIVO = "activo";
    private static final String PIN = "pin";
    private static final String CLAVE = "clave";

    private Compartir() {}

    static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** ¿Lo dejó encendido quien usa el aparato? (Se vuelve a encender al reiniciar.) */
    static boolean pedido(Context c) {
        return prefs(c).getBoolean(ACTIVO, false);
    }

    static synchronized String pin(Context c) {
        SharedPreferences p = prefs(c);
        String pin = p.getString(PIN, null);
        if (pin == null) {
            pin = nuevoPinAlAzar();
            p.edit().putString(PIN, pin).apply();
        }
        return pin;
    }

    /** Clave para firmar la galleta de quien ya escribió el PIN. Se guarda: así no hay que repetirlo. */
    static synchronized byte[] clave(Context c) {
        SharedPreferences p = prefs(c);
        String hex = p.getString(CLAVE, null);
        if (hex == null) {
            byte[] b = new byte[32];
            new SecureRandom().nextBytes(b);
            hex = ServidorWifi.hex(b);
            p.edit().putString(CLAVE, hex).apply();
        }
        byte[] out = new byte[hex.length() / 2];
        for (int i = 0; i < out.length; i++) out[i] = (byte) Integer.parseInt(hex.substring(2 * i, 2 * i + 2), 16);
        return out;
    }

    private static String nuevoPinAlAzar() {
        return String.format(Locale.ROOT, "%04d", new SecureRandom().nextInt(10000));
    }

    static void activar(Context c, boolean si) {
        Context app = c.getApplicationContext();
        if (si && !Premium.activo(app)) return;
        prefs(app).edit().putBoolean(ACTIVO, si).apply();
        Intent i = new Intent(app, ServicioCompartir.class);
        if (si) {
            ServicioCompartir.error = null;
            arrancar(app, i);
        } else {
            app.stopService(i);
        }
    }

    /** Si estaba encendido y no funciona (al reiniciar el aparato o actualizar la app), se vuelve a encender. */
    static void recuperar(Context c) {
        if (pedido(c) && Premium.activo(c) && ServicioCompartir.servidor == null) arrancar(c.getApplicationContext(), new Intent(c, ServicioCompartir.class));
    }

    private static void arrancar(Context app, Intent i) {
        try {
            if (Build.VERSION.SDK_INT >= 26) app.startForegroundService(i);
            else app.startService(i);
        } catch (RuntimeException e) {
            ServicioCompartir.error = Textos.t("Android no ha dejado encenderlo. Abre la app y vuelve a intentarlo.");
        }
    }

    static String nuevoPin(Context c) {
        String pin = nuevoPinAlAzar();
        prefs(c).edit().putString(PIN, pin).commit();
        ServidorWifi s = ServicioCompartir.servidor;
        if (s != null) s.cambiarPin(pin);
        ServicioCompartir.avisar(c);
        return pin;
    }

    /** Dirección de este aparato en la red de casa (la wifi o el cable), o null si no está conectado. */
    static String ip() {
        String otra = null;
        try {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback()) continue;
                for (InetAddress a : Collections.list(n.getInetAddresses())) {
                    if (!(a instanceof Inet4Address) || !a.isSiteLocalAddress()) continue;
                    String nombre = n.getName();
                    if (nombre.startsWith("wlan") || nombre.startsWith("eth")) return a.getHostAddress();
                    if (otra == null) otra = a.getHostAddress();
                }
            }
        } catch (SocketException | RuntimeException ignored) {
        }
        return otra;
    }

    static String direccion() {
        String ip = ip();
        return ip == null ? "" : "http://" + ip + (ServidorWifi.PUERTO == 80 ? "" : ":" + ServidorWifi.PUERTO);
    }

    /** JSON para la página: {pedido, activo, direccion, pin, error}. */
    static String estado(Context c) {
        JSONObject o = new JSONObject();
        try {
            o.put("pedido", pedido(c));
            o.put("activo", ServicioCompartir.servidor != null);
            o.put("direccion", direccion());
            o.put("pin", pin(c));
            String e = ServicioCompartir.error;
            o.put("error", e == null ? "" : e);
        } catch (JSONException ignored) {
        }
        return o.toString();
    }
}
