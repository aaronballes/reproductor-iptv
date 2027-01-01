# Publicar en la tienda de Amazon (Fire TV)

La tercera versión de la app de Android es para la Amazon Appstore. Es como la de Google Play (sin
usuario y contraseña, 7 días de prueba y un pago único), pero cobra Amazon. Sirve para los Fire TV con
Fire OS; los que llevan Vega OS necesitan otra app.

El APK se llama `teleteca-amazon.apk` y sale en cada versión, al lado del de Downloader:
`https://github.com/aaronballes/reproductor-iptv/releases/latest/download/teleteca-amazon.apk`

No hace falta crear una clave de firma: Amazon
[quita la nuestra y pone la suya](https://developer.amazon.com/docs/app-submission/understanding-submission.html).

## Pasos

1. **Cuenta.** Crea la [cuenta de desarrollador](https://developer.amazon.com/apps-and-games) (gratis) y
   rellena los datos de cobro y de impuestos.
2. **App.** En la consola de Amazon (My Apps), crea una app de Android llamada
   `Teleteca IPTV`.
3. **Clave pública.** Ya está puesta, en `apps/android/app/src/amazon/assets/`. No es secreta. Es la de
   esta app: si algún día se crea otra en la consola, hay que cambiarla por la que dé Amazon en «Policies
   and Compliance» › «Additional information» › «View public key». Sin la suya no se puede cobrar.
4. **Premium.** En In-App Items, crea uno de tipo *Entitlement* con el SKU exacto
   `es.teleteca.app.premium`, el precio y los textos de [`amazon/ficha.md`](amazon/ficha.md). La app lee
   el precio de ahí.
5. **Ficha.** Copia los textos de [`amazon/ficha.md`](amazon/ficha.md). La descripción principal tiene que
   ir [en inglés](https://developer.amazon.com/docs/policy-center/listing-promo.html); la española se
   añade como traducción. Las imágenes se generan con `npm run build -w apps/web` y
   `node scripts/play-imagenes.cjs carpeta amazon`.
6. **APK.** Súbelo y marca solo los Fire TV. En las instrucciones para probar, pega las de `ficha.md`.
7. **Probar antes de publicar.** Con [Live App Testing](https://developer.amazon.com/apps-and-games/blogs/2025/10/how-to-choose-the-right-tool-for-IAP-testing)
   la instalas en tu Fire TV desde la tienda y las compras no se cobran. Envía el producto Premium con
   «Submit to Test».
   Si el Fire TV usa la cuenta de Amazon de otra persona, prueba la compra como se explica abajo.
8. **Enviar.** Amazon la revisa. Si la rechaza, manda el motivo.

## Probar la compra sin la tienda

Con [App Tester](https://developer.amazon.com/docs/in-app-purchasing/iap-app-tester-user-guide), una app
gratuita de Amazon que hace de tienda. No depende de la cuenta del Fire TV ni cobra nada, pero necesita
un ordenador con `adb` en la misma red. El Appstore SDK solo le hace caso si el APK es de depuración:
por eso está aparte `teleteca-amazon-compras.apk`, en la versión de prueba `app-prueba`.

1. En el Fire TV: instala «Amazon App Tester» desde su tienda y activa Ajustes › Mi Fire TV › Opciones
   para desarrolladores › Depuración ADB.
2. En el ordenador, con la IP del Fire TV:

   ```
   adb connect IP:5555
   adb install -r teleteca-amazon-compras.apk
   adb shell appops set com.amazon.sdktestclient SYSTEM_ALERT_WINDOW allow
   adb push docs/amazon/amazon.sdktester.json /sdcard/amazon.sdktester.json
   adb shell setprop debug.amazon.sandboxmode debug
   adb shell am force-stop es.teleteca.app
   ```
3. Abre Teleteca, pulsa Premium y compra. Cierra la app, vuelve a abrirla y mira que siga activado.
4. Al acabar: `adb shell setprop debug.amazon.sandboxmode none`.

Esto prueba la app, pero no que el producto esté bien creado en la consola: comprueba a mano el SKU.

## Qué mirar en el Fire TV

Es parte de lo que [comprueba Amazon](https://developer.amazon.com/docs/app-testing/test-criteria):

- Se llega a todo con el mando, y desde el inicio «Atrás» sale de la app.
- Los botones de reproducir, pausa, avanzar y retroceder funcionan en una película.
- Con música puesta en otra app, al abrir un vídeo no suenan las dos.
- Al apagar la tele o cambiar de entrada el vídeo se para, y luego sigue donde estaba.
- «Comprar» abre la ventana de Amazon, y después de cerrar y abrir la app Premium sigue activado.

## Riesgos

- **Rechazo por ser de IPTV.** Las normas de Amazon no hablan de reproductores de IPTV, pero
  [prohíben ofrecer contenido pirata o enlazar a sitios que lo tengan](https://developer.amazon.com/docs/policy-center/restricted-content).
  Por eso la app va vacía, lo dice en la ficha y lleva una lista de prueba con vídeos libres. No la
  anuncies nunca con canales de pago ni con listas de terceros.
- **El repositorio tiene que seguir público**, porque de aquí salen la política de privacidad y la lista
  de prueba. Si pasa a privado hay que ponerlas antes en otra web.

## Cómo está hecho

- `apps/android/app/src/amazon`: `Premium.java` (el pago, con el Appstore SDK) y lo que añade al manifiesto.
- `apps/android/app/src/tienda`: lo común con la de Google Play (sin actualizador).
- `apps/android/comprobar.sh` revisa el APK en cada compilación y avisa si falta la clave pública.
- El identificador `es.teleteca.app` y el SKU no se pueden cambiar después de publicar.
- El número de versión es el de la compilación de GitHub. No hay que cambiar el nombre de
  `.github/workflows/apk.yml`: la cuenta empezaría de nuevo y Android no instala una versión con un número menor.
- Las compras se comprueban en el aparato, sin servidor propio que verifique los recibos con Amazon.
