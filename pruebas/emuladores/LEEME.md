# Probar la app en emuladores

Instala la versión de Google Play en una tele con Android 14, otra con Android 9 y un móvil con Android 16, y la maneja
como una persona (en la tele, con las teclas del mando), contra el proveedor falso.

- **En GitHub:** Actions › «Emuladores de Android» › Run workflow (cuando el archivo esté en `main`). Unos 20 minutos.
  Cada comprobación sale en el registro con ✔ o ✘, y las fotos, en los artefactos `resultado-…`.
  Con «solo» = `serie` se prueba nada más el salto de capítulo (unos 15 minutos), y con «codigo», otra versión de la
  app (`app-v86`, por ejemplo) con las pruebas de esta rama.
- **En un ordenador** con el SDK de Android, `ffmpeg` y Node 22:
  `bash pruebas/emuladores/ejecutar.sh app-play-debug.apk 'system-images;android-34;android-tv;x86' tv_1080p`.
  Las fotos y registros quedan en `/tmp/emulador` (o en `$SALIDA`).

## Por qué se espera un minuto antes de empezar

El primer ensayo en la tele con Android 14 falló porque la app «se salía de la pantalla». No fallaba ella: la cerraba
Android. Recién estrenado el emulador, los servicios de Google se actualizan solos y se reinician, y Android cierra entonces a
toda app que esté usando sus tipos de letra:

    Killing …:es.teleteca.app: depends on provider com.google.android.gms/.fonts.provider.FontsProvider in dying proc

Se reproduce siempre con `ESPERA=0`. Quitar de la app los emojis de Google no lo evita, así que la petición no viene de ahí
(lo más probable es que la haga el navegador interno de Android). En una tele de verdad puede pasar alguna vez, justo cuando
se actualizan esos servicios: se vuelve al menú y, al abrir la app otra vez, todo sigue guardado.
