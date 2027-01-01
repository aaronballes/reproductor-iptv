package es.reproductor.iptv;

import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Textos que pone Android (reproductor, avisos y página del PIN), en el idioma elegido en la app. Se
 * escriben en español y aquí está su traducción al inglés. Solo usa Java normal: lo necesita ServidorWifi.
 */
final class Textos {
    private static final Map<String, String> EN = new HashMap<>();
    private static volatile boolean ingles;

    private Textos() {
    }

    /** 'en' en inglés; cualquier otra cosa, en español. */
    static void poner(String idioma) {
        ingles = "en".equals(idioma);
    }

    static String idioma() {
        return ingles ? "en" : "es";
    }

    /** Para el nombre de los idiomas de voces y subtítulos. */
    static Locale region() {
        return ingles ? Locale.ENGLISH : new Locale("es");
    }

    static String t(String es) {
        String en = ingles ? EN.get(es) : null;
        return en == null ? es : en;
    }

    static {
        EN.put("La reproducción se parará en 1 minuto por el temporizador para dormir.\n",
                "Playback will stop in 1 minute because of the sleep timer.\n");
        EN.put("Toca la pantalla para seguir viendo.", "Tap the screen to keep watching.");
        EN.put("Pulsa cualquier botón para seguir viendo.", "Press any button to keep watching.");
        EN.put("Toca la pantalla para pausar, avanzar o elegir voz y subtítulos",
                "Tap the screen to pause, seek or choose audio and subtitles");
        EN.put("OK pausa · ◀▶ 10 s · ▼ idioma y subtítulos · ▲ menú · Atrás volver",
                "OK pause · ◀▶ 10 s · ▼ language and subtitles · ▲ menu · Back exit");
        EN.put("Prueba con otro de la lista.", "Try another one from the list.");
        EN.put("Minimizar", "Minimize");
        EN.put("Empieza a las ", "Starts at ");
        EN.put("Ha empezado a las ", "Started at ");
        EN.put(" en ", " on ");
        EN.put("Ver ahora", "Watch now");
        EN.put("Avisos de programas", "Programme reminders");
        EN.put("Cuando va a empezar un programa que has marcado en la guía",
                "When a programme you marked in the guide is about to start");
        EN.put("Sin permiso para las notificaciones, solo podremos avisarte con la app abierta.",
                "Without permission for notifications, we can only remind you while the app is open.");
        EN.put("Volver a la lista", "Back to the list");
        EN.put("Dejar de enviar", "Stop casting");
        EN.put("Enviar a la tele", "Cast to TV");
        EN.put("Se está viendo en «", "Playing on “");
        EN.put("».\nToca el icono de la tele, arriba a la derecha, para seguir viendo aquí.",
                "”.\nTap the TV icon at the top right to keep watching here.");
        EN.put("Este canal no se puede enviar a la tele", "This channel can’t be cast to the TV");
        EN.put("Chromecast solo admite canales en HLS y tu proveedor lo da en otro formato.",
                "Chromecast only supports HLS channels and your provider uses another format.");
        EN.put("En «", "On “");
        EN.put("»", "”");
        EN.put("Toca la pantalla para cambiar de canal", "Tap the screen to change channel");
        EN.put("Volver al canal que veías antes", "Back to the last channel");
        EN.put("▲▼ cambiar de canal · ◀ canal anterior · OK idioma y opciones · Atrás volver",
                "▲▼ change channel · ◀ last channel · OK language and options · Back exit");
        EN.put("▲▼ cambiar de canal · OK idioma y opciones · Atrás volver",
                "▲▼ change channel · OK language and options · Back exit");
        EN.put("Tu cuenta del proveedor ya se está usando en otro aparato.\n",
                "Your provider account is already in use on another device.\n");
        EN.put("Cierra la app en el otro aparato o espera a que terminen.",
                "Close the app on the other device or wait until they finish.");
        EN.put("Probando otra forma de conectar con el canal…", "Trying another way to connect to the channel…");
        EN.put("No se ha podido abrir este vídeo.", "This video couldn’t be opened.");
        EN.put("Toca la pantalla y pulsa ▶ para volver a intentarlo.", "Tap the screen and press ▶ to try again.");
        EN.put("Pulsa OK para volver a intentarlo o vuelve con Atrás.", "Press OK to try again or Back to exit.");
        EN.put("Esperando a que tu proveedor deje libre la conexión…", "Waiting for your provider to free up the connection…");
        EN.put("Este aparato no tiene conexión. Revisa la wifi o el cable.", "This device is offline. Check the Wi-Fi or the cable.");
        EN.put("\nSeguirá sola cuando vuelva la conexión.", "\nIt will resume when the connection is back.");
        EN.put("Tu proveedor no deja abrirlo: puede que no entre en tu suscripción, que haya caducado o que la cuenta se esté usando en otro aparato.",
                "Your provider won’t open it: it may not be in your subscription, the subscription may have expired, or the account may be in use on another device.");
        EN.put("Tu proveedor no está dando este canal ahora mismo.", "Your provider isn’t offering this channel right now.");
        EN.put("En pausa. Pulsa OK para seguir viéndolo.", "Paused. Press OK to keep watching.");
        EN.put("Este vídeo ya no está en tu proveedor.", "Your provider no longer has this video.");
        EN.put("Este aparato no puede con el formato de este vídeo.", "This device can’t play this video’s format.");
        EN.put("Este aparato no puede mostrar la imagen de este vídeo: viene en un formato que no admite.\n",
                "This device can’t show the picture of this video: it uses an unsupported format.\n");
        EN.put("Prueba en otro aparato o elige otra versión.", "Try another device or choose another version.");
        EN.put("Sin sonido", "No sound");
        EN.put("Este aparato no admite el formato de sonido de este vídeo (suele ser Dolby).",
                "This device doesn’t support this video’s audio format (usually Dolby).");
        EN.put("Toca la pantalla para probar otro canal o vuelve atrás.", "Tap the screen to try another channel or go back.");
        EN.put("Prueba otro canal con ▲▼ o vuelve con Atrás.", "Try another channel with ▲▼ or press Back.");
        EN.put("No se puede ver este canal ahora mismo.", "This channel can’t be watched right now.");
        EN.put("\nSe volverá a intentar sola en 20 segundos. ", "\nIt will retry automatically in 20 seconds. ");
        EN.put("Se ha cortado la señal. Volviendo a conectar…", "The signal dropped. Reconnecting…");
        EN.put("Se ha cortado el vídeo. Volviendo a conectar…", "The video stopped. Reconnecting…");
        EN.put("Voz", "Audio");
        EN.put("Voz: ", "Audio: ");
        EN.put("Subtítulos", "Subtitles");
        EN.put("Subtítulos: ", "Subtitles: ");
        EN.put("Sin subtítulos", "No subtitles");
        EN.put("Idioma", "Language");
        EN.put("Este vídeo solo trae una voz y no tiene subtítulos.",
                "This video has a single audio track and no subtitles.");
        EN.put("Idioma y subtítulos", "Language and subtitles");
        EN.put("Cerrar", "Close");
        EN.put("¿A qué tele lo envías?", "Which TV do you want to cast to?");
        EN.put("Android no ha dejado encenderlo. Abre la app y vuelve a intentarlo.",
                "Android didn’t allow it to start. Open the app and try again.");
        EN.put("Elige la copia de seguridad", "Choose the backup");
        EN.put("Ver en la tele", "Watch on TV");
        EN.put("Este móvil quiere poner vídeos en esta tele: ", "This phone wants to play videos on this TV: ");
        EN.put("\n\nPermítelo solo si es tuyo o de alguien de casa. No se volverá a preguntar.",
                "\n\nOnly allow it if it’s yours or belongs to someone at home. You won’t be asked again.");
        EN.put("Permitir", "Allow");
        EN.put("No permitir", "Don’t allow");
        EN.put("Compartir en la wifi", "Share over Wi-Fi");
        EN.put("Aviso mientras la app se puede abrir desde otros aparatos de la wifi",
                "Shown while the app can be opened from other devices on the Wi-Fi");
        EN.put("No se ha podido encender: otra app de este aparato está usando el puerto ",
                "Couldn’t start: another app on this device is using port ");
        EN.put(". Ciérrala o reinicia el aparato y vuelve a intentarlo.",
                ". Close it or restart the device and try again.");
        EN.put("Compartiendo en la wifi", "Sharing over Wi-Fi");
        EN.put("Este aparato no está conectado a ninguna red", "This device isn’t connected to any network");
        EN.put("Dejar de compartir", "Stop sharing");
        EN.put("Nombre de archivo no válido.", "Invalid file name.");
        EN.put("No se ha podido crear el archivo en Descargas.", "The file couldn’t be created in Downloads.");
        EN.put("No se ha podido escribir el archivo en Descargas.", "The file couldn’t be written to Downloads.");
        EN.put("Acepta el permiso para guardar archivos y vuelve a pulsar «Guardar copia».",
                "Allow access to save files and press “Save backup” again.");
        EN.put("No se ha encontrado la carpeta Descargas.", "The Downloads folder wasn’t found.");
        EN.put("No se ha podido guardar la copia en Descargas. Comprueba que queda espacio.",
                "The backup couldn’t be saved to Downloads. Check that there’s free space.");
        EN.put("la carpeta Descargas (", "the Downloads folder (");
        EN.put("Acepta el permiso para leer archivos y vuelve a pulsar «Recuperar copia».",
                "Allow access to read files and press “Restore backup” again.");
        EN.put("No se ha podido leer la copia de Descargas.", "The backup in Downloads couldn’t be read.");
        EN.put("No se ha podido descargar la versión nueva. Revisa la conexión e inténtalo otra vez.",
                "The new version couldn’t be downloaded. Check your connection and try again.");
        EN.put("No se ha podido conectar con Google Play. Revisa la conexión y vuelve a intentarlo.",
                "Couldn’t connect to Google Play. Check your connection and try again.");
        EN.put("Google Play no puede cobrar en este aparato. Abre Play Store, mira que tengas una cuenta puesta, un método de pago y la tienda al día, y vuelve a intentarlo.",
                "Google Play can’t take payments on this device. Open the Play Store, check that you’re signed in, have a payment method and the store is up to date, then try again.");
        EN.put("Google Play no ofrece Premium ahora mismo para tu cuenta o tu país. Vuelve a intentarlo más tarde.",
                "Google Play isn’t offering Premium for your account or country right now. Try again later.");
        EN.put("Mirado ahora mismo: el pago sigue sin confirmar.",
                "Checked just now: the payment still isn’t confirmed.");
        EN.put("Google Play dice que Premium ya está comprado, pero todavía no lo confirma. Espera un minuto y pulsa «Ya lo he comprado».",
                "Google Play says Premium has already been bought but hasn’t confirmed it yet. Wait a minute and press “I already bought it”.");
        EN.put("No hay ninguna compra de Premium en la cuenta de Google Play de este aparato. Si lo compraste con otra cuenta, ponla en Play Store y vuelve a intentarlo.",
                "There’s no Premium purchase in this device’s Google Play account. If you bought it with another account, switch to it in the Play Store and try again.");
        EN.put("Amazon no ha contestado. Revisa la conexión y que este aparato tenga tu cuenta de Amazon, y vuelve a intentarlo.",
                "Amazon didn’t answer. Check your connection and that this device is signed in to your Amazon account, then try again.");
        EN.put("Amazon no ofrece Premium ahora mismo para tu cuenta o tu país. Vuelve a intentarlo más tarde.",
                "Amazon isn’t offering Premium for your account or country right now. Try again later.");
        EN.put("Amazon dice que Premium ya está comprado, pero todavía no lo confirma. Espera un minuto y pulsa «Ya lo he comprado».",
                "Amazon says Premium has already been bought but hasn’t confirmed it yet. Wait a minute and press “I already bought it”.");
        EN.put("Amazon todavía no tiene aprobada la compra. Si un adulto la aprueba, Premium se activará al volver a abrir la app.",
                "Amazon hasn’t got the purchase approved yet. If an adult approves it, Premium will turn on when you open the app again.");
        EN.put("No hay ninguna compra de Premium en la cuenta de Amazon de este aparato. Si lo compraste con otra cuenta, ponla en los ajustes del aparato y vuelve a intentarlo.",
                "There’s no Premium purchase in this device’s Amazon account. If you bought it with another account, switch to it in the device settings and try again.");
        EN.put("Amazon no ha podido abrir el pago. Revisa la conexión y que este aparato tenga tu cuenta de Amazon, y vuelve a intentarlo.",
                "Amazon couldn’t open the payment. Check your connection and that this device is signed in to your Amazon account, then try again.");
        EN.put("No se ha podido completar la compra y no se ha activado Premium. Vuelve a intentarlo en un momento.",
                "The purchase couldn’t be completed and Premium wasn’t activated. Try again in a moment.");
        EN.put("Escribe el PIN que sale en la app, en «Compartir en la wifi».",
                "Enter the PIN shown in the app, under “Share over Wi-Fi”.");
        EN.put("Entrar", "Enter");
        EN.put("Demasiados intentos. Espera un minuto y vuelve a probar.",
                "Too many attempts. Wait a minute and try again.");
        EN.put("Ese PIN no es. Míralo en la app, en «Compartir en la wifi».",
                "Wrong PIN. Check it in the app, under “Share over Wi-Fi”.");
        EN.put("No se ha podido instalar la versión nueva. Si el Fire TV no lo deja, activa Ajustes › Mi Fire TV › Opciones para desarrolladores › Instalar apps desconocidas › Teleteca IPTV, o instálala con Downloader.",
                "The new version couldn’t be installed. If Fire TV blocks it, turn on Settings › My Fire TV › Developer options › Install unknown apps › Teleteca IPTV, or install it with Downloader.");
    }
}
