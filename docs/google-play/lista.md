# Lista para publicar en Google Play

De arriba abajo. **Tú**: lo haces tú, en la cuenta o con tu clave. **Claude**: se lo pides. Cada paso dice si se puede
hacer desde el móvil. El detalle está en [`google-play.md`](../google-play.md).

## Mientras esperas la aprobación de la cuenta

- [ ] **Tú, ordenador (10 min).** Crea la clave y guarda los dos secretos en GitHub → [paso 3](../google-play.md#3-clave-de-firma-en-windows-una-sola-vez)
- [ ] **Tú, móvil (1 min).** Actions › «Comprobar la clave de Google Play» › Run workflow. Tiene que salir en verde
- [ ] **Tú.** Copia de `play.jks` en un USB y la contraseña guardada
- [ ] **Tú, móvil.** Busca ya a los probadores con el mensaje de abajo. Necesitas 12; apunta a 15 o más
- [ ] **Tú.** Pregunta a un gestor si eres «comerciante» y si tienes que darte de alta. Decide qué teléfono será público
- [ ] **Tú, móvil.** Lee el [borrador de condiciones](condiciones.md) y di si vale
- [ ] **Claude.** Reducir el código de la app (Google lo pide desde el 15 de febrero de 2027)

## Cuando aprueben la cuenta (un rato, el mismo día)

- [ ] **Tú, ordenador y móvil.** Comprueba tu móvil Android con el código que sale en el inicio de Play Console
- [ ] **Tú.** Declara si eres comerciante. Crea el perfil de pagos y añade tu banco (puede tardar 5 días)
- [ ] **Tú, móvil.** Actions › «App Fire TV (APK)» › Run workflow sobre `main`. Espera al «Firmado: se puede subir»
- [ ] **Tú, ordenador.** Descarga `google-play-firmado-…` y extrae el zip
- [ ] **Tú, ordenador.** Crea la aplicación (paquete `es.teleteca.app`) y sube el `.aab` a la **prueba interna** → [paso 5](../google-play.md#5-prueba-interna)
- [ ] **Tú, móvil.** Desinstala la versión de prueba, abre el enlace e instala la de Google Play
- [ ] **Tú.** Crea el producto `premium` y añade tus probadores a «Pruebas de licencia» → [paso 6](../google-play.md#6-premium)
- [ ] **Tú, móvil.** Compra Premium (tiene que poner que es de prueba), cierra y abre la app, y mira que siga activado
- [ ] **Claude.** Arreglar lo que falle. Cada arreglo necesita otra compilación y otra subida

## Preparar la prueba cerrada (una hora, se puede hacer desde el móvil)

- [ ] **Tú.** Sube `servicio-wifi.mp4` a YouTube como «No listado»
- [ ] **Tú.** Rellena «Contenido de la aplicación» copiando de [`formularios.md`](formularios.md)
- [ ] **Tú.** Rellena la ficha y las imágenes copiando de [`ficha.md`](ficha.md)
- [ ] **Tú.** Añade Android TV en «Formatos», para que Google vaya revisando también la tele
- [ ] **Tú.** Crea la prueba cerrada, elige los países, añade los correos y envíala a revisión
- [ ] **Tú y quien estuviera en la prueba interna.** Salid de ella: si no, no contáis en la cerrada
- [ ] **Tú, móvil.** Cuando esté aprobada, manda el enlace con el segundo mensaje

## Los 14 días

- [ ] **Tú.** Apunta el día en que haya 12 personas dentro: **____**. Desde ahí, 14 días seguidos sin bajar de 12
- [ ] **Tú.** Pide opiniones los días 3, 7 y 12, y apunta lo que digan. Google pregunta por ello
- [ ] **Claude.** Corregir lo que cuenten y preparar versiones nuevas. Subir una versión nueva a la misma prueba es normal
- [ ] **Tú.** Mira en Play Console el informe previo al lanzamiento y los fallos, y pásaselos a Claude

## Producción

- [ ] **Tú y Claude.** Completa las respuestas de abajo con lo que haya pasado de verdad y pide el acceso. Google
      suele contestar [en 7 días o menos](https://support.google.com/googleplay/android-developer/answer/14151465)
- [ ] **Tú.** Si pide más pruebas, no cierres la prueba cerrada: pásale a Claude el mensaje
- [ ] **Tú.** Con el acceso, crea la versión de producción con el mismo paquete que se ha probado y publícala

## Mensaje para encontrar probadores

> ¡Hola! Estoy a punto de publicar en Google Play mi app, Teleteca IPTV: un reproductor de vídeo para móvil y Android
> TV. Google me pide 12 personas que la tengan instalada 14 días seguidos. ¿Me ayudas?
>
> Necesitas un móvil o una tele con Android. Es gratis y no te voy a pedir nada más que probarla un rato de vez en
> cuando y decirme qué te parece.
>
> Si te animas, mándame el correo de Gmail que usas en Google Play y te paso el enlace.

## Mensaje con el enlace

> ¡Gracias por ayudarme! Son dos minutos:
>
> 1. Abre este enlace en el móvil con tu cuenta (la del correo que me diste) y pulsa para participar: **[enlace]**
> 2. Espera unos minutos y pulsa el enlace de Google Play para instalarla.
> 3. Ábrela y pulsa «Añadir tu lista». En «Tipo» elige «Dirección de una lista M3U» y pega esta, que tiene vídeos libres de prueba:
>    https://raw.githubusercontent.com/aaronballes/reproductor-iptv/main/docs/google-play/lista-prueba.m3u
>
> **Importante: no te salgas de la prueba ni la desinstales hasta el día [fecha].** Si te sales, la cuenta empieza de cero.
>
> Ábrela algún rato esos días (un vídeo, favoritos, el buscador, enviar a la tele si puedes) y cuéntame por aquí qué no
> has entendido, qué ha fallado y qué echas de menos. Dime también qué móvil o tele tienes.

El día 3, el 7 y el 12:

> ¿Qué tal con la app? Dime una cosa que te haya gustado y una que cambiarías. ¿Se te ha cerrado o parado alguna vez?

Para apuntar lo que digan:

| Persona | Entró el día | Móvil o tele | Qué ha usado | Qué ha dicho | Qué se ha cambiado |
|---|---|---|---|---|---|
| | | | | | |

## Respuestas para pedir producción

Google dice [de qué va cada parte](https://support.google.com/googleplay/android-developer/answer/14151465); las
preguntas concretas vienen de [quien ya lo ha pedido](https://help.kajabi.com/articles/mobile-apps/branded-app/answer-googles-closed-beta-questionnaire)
y pueden cambiar. **Lo que va entre corchetes se rellena con lo que haya pasado.** No pongas nada que no sea verdad:
Google ve si los probadores han usado la app, y «todo perfecto, sin cambios» no ayuda.

| Pregunta | Respuesta preparada |
|---|---|
| ¿Cómo conseguiste probadores? | Se lo pedí a [familiares, amigos, compañeros…] por [WhatsApp…]. Participaron [N] personas con [modelos de móvil y tele] |
| ¿Fue fácil? | [La opción que sea verdad] |
| ¿Cómo usaron la app? | La abrieron [cada cuánto]. Usaron [televisión en directo, películas, buscador, favoritos, enviar a la tele…]. Lo que menos usaron: [ ] |
| ¿Qué opinaron y cómo lo recogiste? | Les pregunté por [WhatsApp] los días [3, 7 y 12]. Les gustó [ ]. Pidieron [ ]. Encontraron estos fallos: [ ] |
| ¿A quién va dirigida? | A adultos que ya tienen una lista de televisión por internet propia o de un servicio que tienen derecho a usar, y quieren verla en el móvil o en una tele con Android TV |
| ¿Qué aporta? | Reproduce la lista del usuario con buscador, favoritos, perfiles y guía de programación, manejable con el mando de la tele y con el dedo. No trae contenido, no tiene anuncios ni pide registro, y los datos se quedan en el aparato |
| ¿Cuántas instalaciones esperas el primer año? | [Tu estimación; en duda, el tramo más bajo] |
| ¿Qué cambiaste gracias a la prueba? | [Cada cambio, con la versión en que salió] |
| ¿Cómo decidiste que está lista? | Con [N] personas durante [N] días. Los fallos [ ] están corregidos desde la versión [ ]. En Play Console hay [N] cierres inesperados. Cada versión pasa además pruebas automáticas antes de publicarse |
| ¿Qué has hecho distinto esta vez? (solo si ya te dijeron que no) | [ ] |
