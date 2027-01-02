package es.reproductor.iptv;

/**
 * Prueba de Reconexion.java (la app de Android) sin Android: cortes, cuenta ocupada, canales que
 * cortan cada poco y directos parados sin dar error. Sale con error si algo falla.
 */
public final class PruebaReconexion {
    private static int bien;

    private static void es(Object hay, Object espera, String que) {
        if (!String.valueOf(hay).equals(String.valueOf(espera))) throw new AssertionError(que + ": esperaba " + espera + " y hay " + hay);
        bien++;
    }

    public static void main(String[] args) {
        Reconexion r = new Reconexion();
        r.abrir();
        // No arranca: a la tercera se prueba en HLS, y tras seis se deja para cada 20 s, diez veces.
        String pasos = "";
        for (int i = 0; i < 18; i++) pasos += r.fallo(false, true, true, i * 1000L).name().charAt(0);
        es(pasos, "PPOPPPTTTTTTTTTTNN", "pasos de un canal que no arranca");
        r.abrir();
        es(r.usandoAlt(), false, "al abrir otro canal se empieza por su forma normal");
        es(r.fallo(false, true, false, 0) + " " + r.espera(), "PRONTO 1000", "primer corte");
        es(r.fallo(false, true, false, 0) + " " + r.espera(), "PRONTO 2000", "segundo corte");

        // Una película no insiste sin fin.
        r.abrir();
        for (int i = 0; i < 6; i++) es(r.fallo(false, false, false, 0), "PRONTO", "corte de una película");
        es(r.fallo(false, false, false, 0), "NUNCA", "película que no se abre");

        // Cuenta ocupada: la primera vez puede ser nuestra propia conexión anterior.
        r.abrir();
        es(r.fallo(true, true, true, 0) + " " + r.espera(), "PRONTO 3000", "ocupada al cambiar de canal");
        es(r.fallo(true, true, true, 0) + " " + r.espera(), "TARDE 20000", "ocupada de verdad");

        // Al saltar de capítulo el proveedor puede tardar en soltar el anterior: se espera sin rendirse.
        r.abrir();
        String esperas = "";
        for (int i = 0; i < 14; i++) esperas += r.fallo(true, false, false, 0).name().charAt(0) + (r.espera() / 1000 + " ");
        es(esperas.trim(), "P3 P5 P8 T20 T20 T20 T20 T20 T20 T20 T20 T20 T20 N20", "capítulo con la cuenta ocupada");
        r.abrir();
        es(r.fallo(true, false, false, 0) + " " + r.espera(), "PRONTO 3000", "otro capítulo empieza de cero");

        // Un canal que da 2 s y corta no se pide sin parar; uno que corta cada minuto, sí y enseguida.
        r.abrir();
        long ahora = 0;
        Reconexion.Paso p = null;
        for (int i = 0; i < 7; i++) {
            r.viendose(ahora);
            p = r.fallo(false, true, false, ahora += 2000);
        }
        es(p, "TARDE", "canal que corta cada 2 s");
        r.abrir();
        for (int i = 0; i < 50; i++) {
            r.viendose(ahora);
            p = r.fallo(false, true, false, ahora += 60000);
            es(p + " " + r.espera(), "PRONTO 1000", "canal que corta cada minuto");
        }

        // Parado sin error: 12 s si ya se veía, 30 s si se está abriendo.
        es(parado(true, 0), 12, "directo que se queda parado");
        es(parado(false, 0), 30, "directo que no llega a abrirse");
        // En HLS la posición retrocede al avanzar la lista del canal: también está parado.
        es(parado(true, -1000), 12, "directo HLS parado");
        // Viéndose bien en HLS: avanza 1 s por segundo y cada 6 s la lista lo lleva 6 s atrás.
        r.abrir();
        r.viendose(0);
        long pos = 30000;
        for (int s = 1; s <= 300; s++) {
            pos += s % 6 == 0 ? -5000 : 1000;
            es(r.atascado(true, pos, s * 1000L), false, "directo HLS sano");
        }
        // En pausa no cuenta.
        for (int s = 301; s <= 400; s++) es(r.atascado(false, pos, s * 1000L), false, "en pausa");
        System.out.println("✔ Reconexión del reproductor de Android: " + bien + " comprobaciones");
    }

    private static int parado(boolean viendose, long paso) {
        Reconexion r = new Reconexion();
        r.abrir();
        if (viendose) r.viendose(0);
        long pos = 50000;
        for (int s = 0; s < 100; s++) if (r.atascado(true, pos += paso, s * 1000L)) return s;
        return -1;
    }
}
