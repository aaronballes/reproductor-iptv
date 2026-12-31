# Respuestas para los formularios de Play Console

Lo que pregunta «Contenido de la aplicación» antes de publicar, ya contestado según lo que hace la app. La
**prueba interna no lo necesita**: es para la prueba cerrada y la publicación. Las pantallas pueden cambiar; si
una pregunta no está aquí o la app ha cambiado, no contestes de memoria: compruébalo antes. Quien firma las
respuestas es el titular de la cuenta.

| Apartado | Respuesta |
|---|---|
| Política de privacidad | `https://github.com/aaronballes/reproductor-iptv/blob/main/docs/privacidad.md` |
| Anuncios | No |
| Acceso a la aplicación | No hace falta usuario. En las instrucciones, pega el texto para revisores de [`ficha.md`](ficha.md) |
| Público objetivo | 18 años o más. No va dirigida a niños |
| Noticias | No es una app de noticias |
| Administración pública | No |
| Funciones financieras | Ninguna |
| Salud | Ninguna |
| ID de publicidad | No lo usa |
| Servicio en primer plano | Uso especial. Texto y vídeo en [`ficha.md`](ficha.md) |

## Clasificación de contenido

Categoría: la de aplicaciones que no son juegos, redes sociales ni comunicación («Todos los demás tipos de
aplicaciones», si aparece así).

- Violencia, sexo, lenguaje soez, drogas o apuestas dentro de la app: **no**. La app no trae contenido.
- Los usuarios hablan o comparten contenido entre ellos: **no**.
- Comparte la ubicación: **no**.
- Compras digitales: **sí**, Premium.
- Si pregunta por contenido de internet que no controla la app (navegador, vídeo de otros), contesta que **sí**
  y explica que reproduce la lista que añade el usuario.

## Seguridad de los datos

Google cuenta como «recoger» lo que sale del aparato, también lo que envían las librerías que lleva la app. No
cuenta lo que se queda en el aparato ni lo que el usuario manda a un servicio suyo que ni la app ni su autor ven
([explicación de Google](https://support.google.com/googleplay/android-developer/answer/10787469)).

| Pregunta | Respuesta | Por qué |
|---|---|---|
| ¿Recoge o comparte datos? | Sí | Solo por la librería de Chromecast |
| Tipo de datos | Actividad en la app › Interacciones con la app | [Cast lo describe así](https://developers.google.com/cast/docs/android_sender/data_disclosure) |
| ¿Se recogen o se comparten? | Se recogen; no se comparten | |
| ¿Es obligatorio? | Sí | Google no deja apagarlo |
| Para qué | Estadísticas | Uso y fallos de la librería |
| ¿Van cifrados? | Sí | Lo que recoge Cast va cifrado |
| ¿Se puede pedir que se borren? | No | Cast no lo permite |

Los datos del proveedor (dirección, usuario y contraseña) se guardan en el aparato y solo van al proveedor que
pone el usuario: el autor no los recibe. La tarjeta la ve Google Play, no la app. Google pide valorar aparte el
historial de compras: la app solo guarda en el aparato si Premium está comprado, así que no se declara.

## Imágenes

En los archivos del proyecto, `google-play/imagenes-ficha.zip`:

| Hueco | Archivos |
|---|---|
| Icono | `icono-512.png` |
| Gráfico destacado | `grafico-destacado.png` |
| Teléfono | `movil-1` a `movil-4` |
| Tableta de 7 y de 10 pulgadas | `tableta-1` a `tableta-4` |
| Android TV | `tele-1` a `tele-4` y `banner-tele.png` |
