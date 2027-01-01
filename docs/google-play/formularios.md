# Respuestas para los formularios de Play Console

Lo que pregunta «Contenido de la aplicación» ([Supervisar y mejorar › Política y programas](https://support.google.com/googleplay/android-developer/answer/9859455)),
ya contestado según lo que hace la app. La **prueba interna no lo necesita**; la cerrada y la publicación, sí. Las
pantallas pueden cambiar: si una pregunta no está aquí o la app ha cambiado, no contestes de memoria. Quien firma
las respuestas es el titular de la cuenta. Repasado con las páginas de Google el 1 de enero de 2027.

| Apartado | Respuesta |
|---|---|
| Política de privacidad | `https://github.com/aaronballes/reproductor-iptv/blob/main/docs/privacidad.md` |
| Anuncios | No |
| Acceso a la aplicación / datos de acceso | No hay usuario ni contraseña, pero sin una lista no se ve nada: elige que hacen falta instrucciones, ponles el nombre «Demo list» y pega en «Otras instrucciones» el texto para revisores de [`ficha.md`](ficha.md). Deja vacíos usuario y contraseña |
| Público objetivo | Solo «18 años o más» |
| Restringir a menores (casilla de esa pantalla) | Déjala sin marcar: la app no tiene contenido para adultos. Si la marcas, [los menores no la encuentran ni la instalan](https://support.google.com/googleplay/android-developer/answer/9867159) |
| Noticias | No es una app de noticias |
| Administración pública | No |
| Funciones financieras | Ninguna |
| Salud | Ninguna |
| ID de publicidad | No lo usa (el paquete no lleva el permiso `AD_ID`; está comprobado) |
| Servicio en primer plano | Uso especial. Texto y vídeo en [`ficha.md`](ficha.md) |
| Comerciante (en la cuenta y, si lo eres, también en la app) | Lo decides tú: [`google-play.md`](../google-play.md), paso 2. Enlace a las condiciones: [`condiciones.md`](condiciones.md), cuando las hayas leído |
| Permisos sensibles, red local, todos los archivos | No aplica. Si aparece uno de estos formularios, no lo rellenes: avisa a Claude |

## Clasificación de contenido

Pide un correo y una categoría: la de aplicaciones que no son juegos, redes sociales ni comunicación («Todos los
demás tipos de aplicaciones», si aparece así). Google
[no publica las preguntas](https://support.google.com/googleplay/android-developer/answer/9859655), así que los
textos exactos están **sin confirmar**. Mentir puede costar
[la retirada de la app](https://support.google.com/googleplay/android-developer/answer/9898843).

- Violencia, miedo, sexo, lenguaje soez, drogas o apuestas dentro de la app: **no**. La app no trae contenido.
- Los usuarios hablan o comparten contenido entre ellos: **no**.
- Comparte la ubicación: **no**.
- Compras digitales: **sí**, Premium. Ni cajas sorpresa ni monedas.
- Es un navegador o un buscador: **no**.
- Si pregunta por contenido de internet que no controla la app (vídeo de otros), contesta que **sí** y explica que
  reproduce la lista que añade el usuario.

Si la nota sale más alta de lo que esperabas, no cambies las respuestas para bajarla.

## Seguridad de los datos

Google cuenta como «recoger» lo que sale del aparato, también lo que envían las librerías que lleva la app. No
cuenta lo que se queda en el aparato ni los datos de la tarjeta que recoge Google Play
([explicación de Google](https://support.google.com/googleplay/android-developer/answer/10787469)).

| Pregunta | Respuesta | Por qué |
|---|---|---|
| ¿Recoge o comparte datos? | Sí | Solo por la librería de Chromecast |
| ¿Van cifrados todos los datos que se recogen? | Sí | Lo que recoge Cast [va cifrado](https://developers.google.com/cast/docs/android_sender/data_disclosure) |
| ¿Se puede crear una cuenta en la app? | No | La versión de Google Play no tiene cuentas |
| ¿Se puede pedir que se borren los datos? | No | Cast no lo permite |
| Tipos de datos | Actividad en la app › **Interacciones con la app**, e Información y rendimiento de la app › **Diagnósticos** | Cast recoge sus conexiones, datos del aparato y de la app, para medir y encontrar fallos |

En los dos tipos de datos: **se recogen**, **no se comparten**, no son «efímeros», son **obligatorios** (no se
pueden apagar) y el fin es **Estadísticas**. Google describe lo que recoge Cast, pero no dice qué casillas le
tocan: estas dos son nuestra lectura.

Lo que lleva la app, una por una:

| Librería | ¿Recoge algo? |
|---|---|
| Chromecast (`play-services-cast-framework`) | Sí, lo de arriba |
| `play-services-base`, `basement` y `tasks` | No, [según Google](https://developers.google.com/android/guides/play-data-disclosure) |
| Pagos de Google Play (`billing`) | Los datos de pago los recoge Google y no hay que declararlos. La app solo guarda en el aparato si Premium está comprado, así que el historial de compras no se declara |
| Vídeo (`media3`), `webkit`, `mediarouter`, `appcompat` | No llevan envío de datos conocido. Google no publica una página que lo diga: **sin confirmar** |

No hay publicidad, analítica, avisos de fallos propios ni inteligencia artificial. Los datos del proveedor (dirección,
usuario y contraseña) se guardan en el aparato y solo van al proveedor que pone el usuario: el autor no los recibe.
Que eso no cuente como «recoger» es nuestra lectura de las normas, porque ni el autor ni sus servidores los ven.

## Permisos, uno por uno

Ninguno de estos abre un formulario, salvo el de servicio en primer plano. Son los del paquete ya compilado: cada
compilación falla si aparece uno nuevo (`comprobar-aab.sh`).

| Permiso | Para qué | ¿Lo pide en pantalla? |
|---|---|---|
| `INTERNET`, `ACCESS_NETWORK_STATE` | Descargar la lista y los vídeos, y saber si hay conexión | No |
| `ACCESS_WIFI_STATE` | Mantener la wifi despierta mientras se comparte | No |
| `CHANGE_WIFI_MULTICAST_STATE` | Que la tele oiga al móvil que la busca en la wifi | No |
| `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SPECIAL_USE` | «Compartir en la wifi» con la app cerrada, con su aviso y botón de parar | No. **Se declara** |
| `RECEIVE_BOOT_COMPLETED` | Al encender el aparato, seguir compartiendo si el usuario lo dejó encendido y volver a programar sus avisos | No |
| `WAKE_LOCK` | Que el aparato no se duerma mientras comparte | No |
| `POST_NOTIFICATIONS` | Avisar de los programas marcados en la guía | Sí, al marcar el primero |
| `WRITE_EXTERNAL_STORAGE` (hasta Android 9) y `READ_EXTERNAL_STORAGE` (hasta Android 12) | Guardar y recuperar la copia de seguridad en Descargas | Sí, al usarla |
| `com.android.vending.BILLING` | Comprar Premium | No |
| `…DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` | Lo añade una librería de Android para proteger la app | No |

- **Conexiones sin cifrar** (`usesCleartextTraffic`): hace falta porque muchos proveedores solo dan `http://`. No hay
  formulario. Si el informe previo de Google avisa, no impide publicar. La política de privacidad lo dice.
- **Servicio en primer plano:** Google pide que lo
  [inicie el usuario o se note](https://support.google.com/googleplay/android-developer/answer/13392821), que se pueda
  parar y un vídeo. El vídeo tiene que enseñar al usuario encendiéndolo dentro de la app, no en los ajustes de Android.

## Calidad en Android TV

Lo que [mira Google](https://developer.android.com/docs/quality-guidelines/tv-app-quality) y cómo está:

| Punto | Estado |
|---|---|
| Banner de 320 × 180 con el nombre, e icono | Comprobado en el paquete |
| Aparece en el inicio de la tele y no exige pantalla táctil | Comprobado en cada compilación |
| Paquete AAB, y 64 bits y páginas de 16 KB | Es AAB y no lleva código nativo, así que cumple |
| Todo con el mando, «Atrás» llega al inicio, nada cortado en los bordes | Lo repasa una persona en una tele |
| OK pausa y reanuda; izquierda y derecha retroceden y avanzan (en películas y series) | Lo repasa una persona en una tele |
| El vídeo para al salir de la app y la pantalla no se apaga mientras se ve | Lo repasa una persona en una tele |
| Al menos una captura real de la tele y «Android TV» en la descripción | En la ficha |

## Para que no la rechacen por ser de IPTV

Google no prohíbe los reproductores de IPTV, pero sí las apps que
[animan a infringir derechos de autor](https://support.google.com/googleplay/android-developer/answer/18977446), por
ejemplo las de ver vídeo que dejan descargar copias sin permiso. Por eso:

- La app va vacía, lo dice en la ficha y no deja descargar vídeos. No añadas esa función.
- Nunca enseñes canales de verdad, logos ni carátulas ajenas en las capturas, el vídeo o las respuestas a reseñas.
- No des listas ni proveedores a nadie, tampoco a los probadores ni por correo. Para probar, usa la lista libre.
- No pongas nombres de canales, plataformas o competiciones en la ficha.
- «Xtream Codes» es el nombre de un servicio de IPTV. Quitarlo de la ficha baja el riesgo; dentro de la app puede quedarse.
- Si la rechazan, no subas otra versión a ciegas ni crees otra app: pásale a Claude el mensaje entero.

## Imágenes

En los archivos del proyecto, `google-play/imagenes-ficha.zip`:

| Hueco | Archivos |
|---|---|
| Icono | `icono-512.png` |
| Gráfico destacado | `grafico-destacado.png` |
| Teléfono | `movil-1` a `movil-4` |
| Tableta de 7 y de 10 pulgadas | `tableta-1` a `tableta-4` |
| Android TV | `tele-1` a `tele-4` y `banner-tele.png` |
