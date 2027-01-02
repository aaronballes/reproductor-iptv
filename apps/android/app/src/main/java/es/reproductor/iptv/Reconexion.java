package es.reproductor.iptv;

/**
 * Qué hacer cuando un canal o una película se corta o no arranca: cuándo volver a intentarlo, cuándo
 * pedirlo de otra forma y cuándo dejarlo. También nota si un directo se ha quedado parado sin dar error.
 * La usan el reproductor a pantalla completa y el pequeño.
 *
 * Solo usa Java normal (nada de Android) para probarla con pruebas/PruebaReconexion.java.
 */
final class Reconexion {
    enum Paso {
        /** Otra vez dentro de un momento (espera). */
        PRONTO,
        /** Ya: el mismo canal pedido en HLS. */
        OTRA_FORMA,
        /** Se cuenta que no se puede y se vuelve a probar dentro de un rato (espera). */
        TARDE,
        /** No se insiste más. */
        NUNCA
    }

    static final int MAX_REINTENTOS = 6;
    static final int MAX_LENTOS = 10;
    static final long ESPERA_LENTA = 20000L;
    /** Al cambiar de canal el proveedor puede tardar en soltar la conexión anterior, que era nuestra. */
    private static final int MAX_OCUPADAS = 1;
    private static final long ESPERA_OCUPADA = 3000L;
    /** En películas y capítulos tarda más en soltarla: se prueba a los 3, 5 y 8 s, y luego cada 20. */
    private static final long[] ESPERAS_VIDEO = {3000L, 5000L, 8000L};
    /** Lo que tiene que verse seguido para olvidar los cortes: hay canales que dan 2 s y cortan, sin fin. */
    private static final long ESTABLE = 15000L;
    /** Lo que puede estar parado un directo: ya viéndose, o mientras se abre. */
    private static final long PARADO = 12000L;
    private static final long PARADO_AL_ABRIR = 30000L;

    private int reintentos;
    private int lentos;
    private int ocupadas;
    private boolean visto;
    private boolean usandoAlt;
    /** Desde cuándo se ve sin cortes, o -1. */
    private long desde = -1;
    private long ultimaPosicion = -1;
    private long quietoDesde = -1;
    private long espera;

    /** Se abre otro canal o vídeo (o se vuelve a pedir a mano): cuenta nueva. */
    void abrir() {
        reintentos = 0;
        lentos = 0;
        ocupadas = 0;
        visto = false;
        usandoAlt = false;
        desde = -1;
        vigilarDeNuevo();
    }

    /** Sigue un canal que ya estaba abierto en la otra pantalla. */
    void seguir(boolean alt, boolean viendose, long ahora) {
        abrir();
        usandoAlt = alt;
        if (viendose) viendose(ahora);
    }

    void viendose(long ahora) {
        visto = true;
        if (desde < 0) desde = ahora;
    }

    /** Se ha llegado a ver (si no, aún se está intentando abrir). */
    boolean visto() {
        return visto;
    }

    boolean usandoAlt() {
        return usandoAlt;
    }

    int reintentos() {
        return reintentos;
    }

    /** Milisegundos que hay que esperar tras PRONTO o TARDE. */
    long espera() {
        return espera;
    }

    /**
     * Se ha cortado o no ha arrancado.
     * @param ocupada el proveedor dice que la cuenta ya se está usando (en un vídeo, cualquier «no» suyo)
     * @param hayAlt  el canal se puede pedir también en HLS
     */
    Paso fallo(boolean ocupada, boolean live, boolean hayAlt, long ahora) {
        if (desde >= 0 && ahora - desde >= ESTABLE) {
            reintentos = 0;
            lentos = 0;
            ocupadas = 0;
        }
        desde = -1;
        vigilarDeNuevo();
        if (ocupada) {
            if (ocupadas < (live ? MAX_OCUPADAS : ESPERAS_VIDEO.length)) {
                espera = live ? ESPERA_OCUPADA : ESPERAS_VIDEO[ocupadas];
                ocupadas++;
                return Paso.PRONTO;
            }
            return tarde();
        }
        reintentos++;
        if (live && hayAlt && !visto && !usandoAlt && reintentos == 3) {
            // A la tercera se pide el mismo canal de otra forma (HLS), por si el fallo es ese.
            usandoAlt = true;
            return Paso.OTRA_FORMA;
        }
        if (reintentos > MAX_REINTENTOS) return live ? tarde() : Paso.NUNCA;
        espera = Math.min(1000L * reintentos, 5000L);
        return Paso.PRONTO;
    }

    private Paso tarde() {
        if (lentos >= MAX_LENTOS) return Paso.NUNCA;
        lentos++;
        espera = ESPERA_LENTA;
        return Paso.TARDE;
    }

    void vigilarDeNuevo() {
        ultimaPosicion = -1;
        quietoDesde = -1;
    }

    /**
     * Se mira cada segundo: true si el directo lleva demasiado sin avanzar. Solo cuenta ir hacia
     * delante: en HLS la posición retrocede cada vez que la lista del canal avanza, también parado.
     * @param debeAvanzar nadie lo ha pausado y no está ya esperando a reconectar
     */
    boolean atascado(boolean debeAvanzar, long posicion, long ahora) {
        boolean avanza = posicion > ultimaPosicion;
        ultimaPosicion = posicion;
        if (!debeAvanzar || avanza || quietoDesde < 0) {
            quietoDesde = ahora;
            return false;
        }
        return ahora - quietoDesde >= (desde >= 0 ? PARADO : PARADO_AL_ABRIR);
    }
}
