# Textos para la ficha de Google Play

## Nombre (máximo 30 caracteres)

Teleteca IPTV

## Descripción breve (máximo 80 caracteres)

Reproduce tu propia lista IPTV en el móvil y en Android TV. No incluye canales.

## Descripción completa

Teleteca IPTV es un reproductor para ver la lista que ya tienes, en el móvil, la tableta y Android TV.

IMPORTANTE: la app no incluye canales, películas, series ni listas, y no los vende ni los recomienda. Tienes que añadir tu propia lista M3U o los datos de Xtream Codes de un servicio que tengas derecho a usar.

GRATIS
• TV en directo, películas y series de tu lista
• Buscador, favoritos y «Seguir viendo»
• Idioma del audio y subtítulos, si el vídeo los trae
• Lo que echan ahora en cada canal, si tu lista tiene guía
• Pensada para el mando en Android TV y para el dedo en el móvil
• En español y en inglés

PREMIUM (un solo pago, sin suscripción)
• Varios perfiles, cada uno con sus favoritos
• Ver en la tele: Chromecast, mandar el vídeo del móvil a la app de la tele, usar el móvil como mando y compartir en la wifi
• Guía de programación completa
• Avisos cuando empieza un programa y ver los ya emitidos, si tu proveedor los guarda
• Varias listas y control parental con PIN
• Mini reproductor, ver más tarde y copia de seguridad

Los primeros 7 días tienes todo Premium sin pagar, y al acabar no se cobra nada.

SIN ANUNCIOS NI REGISTRO
Los datos de tu lista se guardan solo en tu aparato.

## Categoría

Reproductores y editores de vídeo

## Instrucciones para los revisores de Google (en inglés)

Se pegan en Play Console, en «Acceso a la aplicación».

> This app is a media player only. It ships with no channels, playlists or content. No account or login is needed.
>
> To test it with openly licensed Blender Foundation videos:
> 1. Open the app and press "Add your list".
> 2. In "Type", choose "M3U list address".
> 3. Enter this address in "List address" and press "Save":
>    https://raw.githubusercontent.com/aaronballes/reproductor-iptv/main/docs/google-play/lista-prueba.m3u
> 4. On the home screen, open "Live TV" or "Movies".
>
> The app is in English or Spanish, following the device language.
>
> All Premium features are unlocked for the first 7 days after installation.

## Servicio en primer plano (tipo «uso especial»)

Play Console pide explicar para qué es y un vídeo corto grabado con el móvil: abrir la app, pulsar
**Compartir en la wifi**, encenderlo y abrir la dirección desde otro aparato.

> The user turns on "Share over Wi-Fi" ("Compartir en la wifi") to open the player from the browser of another device on the same home network, protected by a PIN. The foreground service keeps that local web server running while the other device is playing video. If it were deferred or interrupted, playback on the other device would stop. It starts only after the user turns it on, shows a persistent notification with a stop button, and no other service type covers a local web server.
