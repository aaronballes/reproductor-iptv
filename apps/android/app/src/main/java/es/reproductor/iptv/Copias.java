package es.reproductor.iptv;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Copia de seguridad de la app (perfiles, favoritos, ajustes y enlace con el proveedor) en la
 * carpeta Descargas del aparato, para pasarla a otro. Responde a la página con JSON:
 * {donde} o {texto} si va bien, {error} con un mensaje para el usuario si no.
 */
final class Copias {
    private static final String PREFIJO = "reproductor-iptv-copia";
    private static final int PERMISO = 7;

    private Copias() {
    }

    static String guardar(Activity a, String nombre, String texto) {
        if (nombre == null || !nombre.startsWith(PREFIJO) || !nombre.endsWith(".json") || nombre.contains("/")) {
            return error(Textos.t("Nombre de archivo no válido."));
        }
        byte[] datos = texto.getBytes(StandardCharsets.UTF_8);
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.MediaColumns.DISPLAY_NAME, nombre);
                cv.put(MediaStore.MediaColumns.MIME_TYPE, "application/json");
                cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                ContentResolver cr = a.getContentResolver();
                Uri u = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                if (u == null) return error(Textos.t("No se ha podido crear el archivo en Descargas."));
                try (OutputStream out = cr.openOutputStream(u)) {
                    if (out == null) return error(Textos.t("No se ha podido escribir el archivo en Descargas."));
                    out.write(datos);
                }
            } else {
                if (!permiso(a, Manifest.permission.WRITE_EXTERNAL_STORAGE)) {
                    return error(Textos.t("Acepta el permiso para guardar archivos y vuelve a pulsar «Guardar copia»."));
                }
                File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                if (!dir.isDirectory() && !dir.mkdirs()) return error(Textos.t("No se ha encontrado la carpeta Descargas."));
                try (OutputStream out = new FileOutputStream(new File(dir, nombre))) {
                    out.write(datos);
                }
            }
        } catch (Exception e) {
            return error(Textos.t("No se ha podido guardar la copia en Descargas. Comprueba que queda espacio."));
        }
        return json("donde", Textos.t("la carpeta Descargas (") + nombre + ")");
    }

    /** La copia más reciente de Descargas, o {error: "no-encontrada"} si no hay. */
    static String leer(Activity a) {
        if (Build.VERSION.SDK_INT <= 32 && !permiso(a, Manifest.permission.READ_EXTERNAL_STORAGE)) {
            return error(Textos.t("Acepta el permiso para leer archivos y vuelve a pulsar «Recuperar copia»."));
        }
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                ContentResolver cr = a.getContentResolver();
                Uri tabla = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                try (Cursor c = cr.query(tabla, new String[]{MediaStore.MediaColumns._ID},
                        MediaStore.MediaColumns.DISPLAY_NAME + " LIKE ?", new String[]{PREFIJO + "%"},
                        MediaStore.MediaColumns.DATE_MODIFIED + " DESC")) {
                    if (c != null && c.moveToFirst()) {
                        Uri u = Uri.withAppendedPath(tabla, String.valueOf(c.getLong(0)));
                        try (InputStream in = cr.openInputStream(u)) {
                            if (in != null) return json("texto", leerTodo(in));
                        }
                    }
                }
            }
            // Android antiguo (o una copia que se ha pasado a mano): se busca el archivo en la carpeta.
            File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
            File[] lista = dir.listFiles();
            File ultimo = null;
            if (lista != null) {
                for (File f : lista) {
                    if (f.getName().startsWith(PREFIJO) && f.getName().endsWith(".json") && f.canRead()
                            && (ultimo == null || f.lastModified() > ultimo.lastModified())) {
                        ultimo = f;
                    }
                }
            }
            if (ultimo == null) return error("no-encontrada");
            try (InputStream in = new FileInputStream(ultimo)) {
                return json("texto", leerTodo(in));
            }
        } catch (Exception e) {
            return error(Textos.t("No se ha podido leer la copia de Descargas."));
        }
    }

    private static boolean permiso(Activity a, String cual) {
        if (Build.VERSION.SDK_INT < 23) return true;
        if (a.checkSelfPermission(cual) == PackageManager.PERMISSION_GRANTED) return true;
        a.runOnUiThread(() -> a.requestPermissions(new String[]{cual}, PERMISO));
        return false;
    }

    private static String leerTodo(InputStream in) throws java.io.IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
        return out.toString("UTF-8");
    }

    private static String json(String clave, String valor) {
        try {
            return new JSONObject().put(clave, valor).toString();
        } catch (JSONException e) {
            return "{}";
        }
    }

    private static String error(String mensaje) {
        return json("error", mensaje);
    }
}
