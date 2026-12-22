package es.reproductor.iptv;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.widget.Button;

import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Une con Android el envío directo del móvil a la tele: TeleCercana si este aparato es una tele con
 * la app a la vista, y BuscarTeles si es el móvil que manda.
 */
final class Cercanas {
    private static final ExecutorService red = Executors.newSingleThreadExecutor();
    private static final Handler pantalla = new Handler(Looper.getMainLooper());
    private static TeleCercana tele;
    private static BuscarTeles busca;
    private static WifiManager.MulticastLock antena;
    /** Pantallas de la app a la vista: con la app cerrada o la tele dormida no se puede poner nada. */
    private static int aLaVista;
    private static String nombreTele = "";

    private Cercanas() {
    }

    private static TeleCercana.Almacen almacen(Context c) {
        SharedPreferences p = c.getSharedPreferences("cercanas", Context.MODE_PRIVATE);
        return new TeleCercana.Almacen() {
            @Override
            public String leer(String clave) {
                return p.getString(clave, "");
            }

            @Override
            public void guardar(String clave, String valor) {
                p.edit().putString(clave, valor).apply();
            }
        };
    }

    /** Nombre que le ha puesto su dueño al aparato, o el que se diga. */
    private static String nombre(Context c, String otro) {
        String n = Build.VERSION.SDK_INT >= 25 ? Settings.Global.getString(c.getContentResolver(), "device_name") : null;
        return Mando.nombreValido(n == null || n.trim().isEmpty() ? otro : n);
    }

    // ---------- Móvil ----------

    private static synchronized BuscarTeles busca(Context c) {
        if (busca == null) {
            busca = new BuscarTeles(nombre(c, Build.MODEL), almacen(c.getApplicationContext()), TeleCercana.PUERTO);
        }
        return busca;
    }

    /** Las teles de Mando y, además, las de la wifi que tienen la app abierta. */
    static String teles(Context c) {
        return busca(c).unir(Mando.teles());
    }

    static boolean mandar(Context c, String id, String orden) {
        BuscarTeles b = busca(c);
        return b.conoce(id) ? b.mandar(id, orden) : Mando.mandar(id, orden);
    }

    // ---------- Tele ----------

    /** La página está lista para recibir (o ya no, con el nombre vacío). */
    static synchronized void soyTele(Context c, String nombre) {
        nombreTele = nombre;
        repasar(c.getApplicationContext());
    }

    /** Una pantalla de la app aparece o se va. */
    static synchronized void vista(Context c, boolean si) {
        aLaVista = Math.max(0, aLaVista + (si ? 1 : -1));
        repasar(c.getApplicationContext());
    }

    private static void repasar(Context c) {
        boolean abrir = aLaVista > 0 && !nombreTele.isEmpty();
        if (!abrir && tele == null) return;
        if (tele == null) {
            tele = new TeleCercana(nombre(c, nombreTele), almacen(c), new TeleCercana.Receptor() {
                @Override
                public void preguntar(String movil, TeleCercana.Respuesta r) {
                    pantalla.post(() -> dialogo(movil, r));
                }

                @Override
                public boolean mandar(String orden) {
                    return Mando.mandar(Mando.ESTA, orden);
                }

                @Override
                public String estado() {
                    return Mando.estadoLocal();
                }
            }, TeleCercana.PUERTO);
        }
        TeleCercana t = tele;
        if (abrir) t.nombre(nombre(c, nombreTele));
        red.execute(() -> {
            if (!abrir) {
                t.cerrar();
                escuchar(c, false);
                return;
            }
            try {
                t.abrir();
                escuchar(c, true);
            } catch (IOException e) {
                // El puerto está ocupado: queda el camino de «Compartir en la wifi».
            }
        });
    }

    /** Sin esto, algunos aparatos no oyen lo que se manda a toda la red. */
    private static void escuchar(Context c, boolean si) {
        if (antena == null) {
            WifiManager w = (WifiManager) c.getSystemService(Context.WIFI_SERVICE);
            if (w == null) return;
            antena = w.createMulticastLock("teleteca-tele");
            antena.setReferenceCounted(false);
        }
        if (si) antena.acquire();
        else if (antena.isHeld()) antena.release();
    }

    /** «¿Dejas que este móvil mande vídeos?», encima de lo que se esté viendo. */
    private static void dialogo(String movil, TeleCercana.Respuesta r) {
        Activity a = PlayerActivity.pantalla();
        if (a == null) a = MainActivity.pantalla();
        if (a == null) {
            r.dar(false);
            return;
        }
        AlertDialog d = new AlertDialog.Builder(a)
                .setTitle(Textos.t("Ver en la tele"))
                .setMessage(Textos.t("Este móvil quiere poner vídeos en esta tele: ") + movil
                        + Textos.t("\n\nPermítelo solo si es tuyo o de alguien de casa. No se volverá a preguntar."))
                .setPositiveButton(Textos.t("Permitir"), (x, b) -> r.dar(true))
                .setNegativeButton(Textos.t("No permitir"), (x, b) -> r.dar(false))
                .create();
        Runnable tarde = d::dismiss;
        // Atrás, el tiempo o cerrar la pantalla cuentan como «no» (si ya se contestó, no cambia nada).
        d.setOnDismissListener(x -> {
            pantalla.removeCallbacks(tarde);
            r.dar(false);
        });
        // Empieza en «No»: quien estaba pulsando OK en el mando no acepta sin querer.
        d.setOnShowListener(x -> {
            Button no = d.getButton(AlertDialog.BUTTON_NEGATIVE);
            if (no != null) no.requestFocus();
        });
        d.show();
        pantalla.postDelayed(tarde, TeleCercana.PREGUNTA_MS);
    }
}
