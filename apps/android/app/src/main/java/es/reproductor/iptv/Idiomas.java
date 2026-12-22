package es.reproductor.iptv;

import java.util.regex.Pattern;

/**
 * Distingue el español castellano del latino por el código y el nombre de cada pista. Muchos vídeos
 * marcan las dos voces solo como «spa» y lo dicen en el nombre («Latino», «Castellano»), que
 * ExoPlayer no mira al elegir. Son las mismas reglas que en apps/web/src/i18n.ts.
 *
 * Solo usa Java normal (nada de Android) para probarlo con pruebas/PruebaWifi.java.
 */
final class Idiomas {
    static final String LATINO = "es-419";

    private static final int I = Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE;
    private static final Pattern ESPANOL = Pattern.compile("^(es|spa|esp)\\b|spanish|español|espanol", I);
    private static final Pattern ES_LATINO = Pattern.compile("latino|latam|hispanoam|iberoam", I);
    private static final Pattern ES_LATINO_CODIGO = Pattern.compile(
            "^(es[-_](419|mx|ar|co|cl|pe|ve|us|la|pr|uy|ec|bo|cr|cu|do|gt|hn|ni|pa|py|sv)|lat|la|esla)$", I);
    private static final Pattern ES_LATINO_NOMBRE = Pattern.compile("latin|\\blat\\b|m[eé]xi[ck]", I);
    private static final Pattern ES_CASTELLANO = Pattern.compile("^es[-_]es$|castellano|castilian", I);
    private static final Pattern ES_CASTELLANO_NOMBRE = Pattern.compile("\\bcast?\\b|spain|espa[ñn]a|europ", I);
    private static final Pattern NOMBRE_CORTO = Pattern.compile("^(lat|cas)\\b", I);

    private Idiomas() {
    }

    /** "latino", "castellano" o "" si no lo dice; null si la pista no es en español. */
    private static String cualEspanol(String codigo, String nombre) {
        if (ES_LATINO_CODIGO.matcher(codigo).find() || ES_LATINO.matcher(nombre).find()) return "latino";
        if (ES_CASTELLANO.matcher(codigo).find() || ES_CASTELLANO.matcher(nombre).find()) return "castellano";
        boolean sinCodigo = codigo.isEmpty() || "und".equals(codigo);
        boolean esp = ESPANOL.matcher(codigo).find()
                || (sinCodigo && (ESPANOL.matcher(nombre).find() || NOMBRE_CORTO.matcher(nombre).find()));
        if (!esp) return null;
        if (ES_LATINO_NOMBRE.matcher(nombre).find()) return "latino";
        return ES_CASTELLANO_NOMBRE.matcher(nombre).find() ? "castellano" : "";
    }

    /** Idioma de una pista para recordarlo en la página ("es", "es-419", "en"…), o vacío si no se sabe. */
    static String de(String codigo, String nombre) {
        String c = codigo == null ? "" : codigo.toLowerCase(java.util.Locale.ROOT);
        String esp = cualEspanol(c, nombre == null ? "" : nombre);
        if (esp != null) return "latino".equals(esp) ? LATINO : "es";
        int guion = c.indexOf('-');
        return guion > 0 ? c.substring(0, guion) : c;
    }

    /**
     * Cuánto se parece una pista al español que se quiere: 3 si dice que es ese, 2 si solo dice
     * «español», 1 si es el otro y 0 si no es español (o si no se quiere español: decide ExoPlayer).
     */
    static int puntos(String codigo, String nombre, String quiere) {
        if (!"es".equals(quiere) && !LATINO.equals(quiere)) return 0;
        String esp = cualEspanol(codigo == null ? "" : codigo.toLowerCase(java.util.Locale.ROOT), nombre == null ? "" : nombre);
        if (esp == null) return 0;
        if (esp.isEmpty()) return 2;
        return esp.equals(LATINO.equals(quiere) ? "latino" : "castellano") ? 3 : 1;
    }
}
