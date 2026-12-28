# Teleteca IPTV

Aplicación web para ver los canales de una suscripción IPTV propia desde el navegador
(ordenador, móvil y tele), instalable como app (PWA).

> Estado: **fases 0–2 hechas** (lista de canales, buscador, favoritos, reproductor y cuentas de usuario).
> Incluye modo tele para manejarla con el mando, guía de programación, y películas y series si el
> proveedor las ofrece. También se instala como app en el móvil y el ordenador.

> [!WARNING]
> **Límite de conexiones del proveedor.** La mayoría de cuentas IPTV solo dejan ver **una cosa a
> la vez** (algunas, 2 o más). Esta app no lo puede saltar: si en otra casa o en otro aparato se
> está viendo algo con la misma cuenta, aquí no arrancará o se cortará. Cuando pasa, la app lo
> dice con un aviso («Tu cuenta del proveedor ya se está usando en otro aparato…») en vez de
> quedarse en negro, y en directo sigue intentándolo sola hasta que la cuenta quede libre.
> Para ver a la vez en dos sitios (por ejemplo, dos Fire TV en casas distintas) hace falta una
> cuenta que permita al menos 2 conexiones, o una cuenta por casa.

## Puesta en marcha

La aplicación tiene que estar funcionando en un ordenador de tu casa. La tele, el móvil y los
demás aparatos se conectan a ese ordenador por la wifi.

### La forma fácil

1. Descarga el código (botón verde **Code → Download ZIP** en GitHub) y descomprímelo.
2. Ejecuta el instalador:
   - **Windows:** doble clic en `iniciar.bat`.
   - **Mac:** doble clic en `iniciar.command` (la primera vez: clic derecho → Abrir).
   - **Linux:** `./iniciar.sh` en una terminal.
3. La primera vez te pregunta la contraseña de administrador y los datos de tu IPTV, descarga
   lo necesario y arranca. Las siguientes veces arranca directamente.
4. Al terminar muestra la dirección que hay que abrir en la tele o el móvil, del tipo
   `http://192.168.1.40:3000`. Al abrirla se ve el inicio, sin pedir usuario: **TV en directo**,
   **Series**, **Películas** y **Enlace**.
5. Si cambias de proveedor o te cambian el usuario o la contraseña, entra en **Enlace** con la
   contraseña de administrador: comprueba que los datos funcionan antes de guardarlos y carga
   la lista nueva al momento.

Mientras esa ventana esté abierta, la aplicación funciona; al cerrarla o apagar el ordenador,
se para. Si falta Node.js (el programa que la hace funcionar), el instalador de Windows intenta
instalarlo; en Mac y Linux se descarga de <https://nodejs.org> (versión 22 o superior).

Los datos del proveedor se cambian desde la app (**Enlace**). El resto de la
configuración está en el archivo `.env`; para empezar de cero, bórralo y vuelve a ejecutar el
instalador.

### En una Raspberry Pi, sin el ordenador encendido

Para tenerla funcionando siempre y abrirla desde cualquier wifi con un enlace fijo
(`https://iptv.tu-red.ts.net`), sin instalar nada en la tele ni en el móvil, sigue
[docs/raspberry-tailscale.md](docs/raspberry-tailscale.md). Un instalador
(`raspberry/instalar.sh`) lo deja todo listo: arranque automático y Tailscale Funnel.
Recuerda que el proveedor suele permitir **una sola conexión a la vez**: aunque la app se abra en
varios sitios, solo uno puede estar viendo algo.

### A mano o con Docker

Copia `.env.example` a `.env`, rellénalo y usa una de estas opciones:

```bash
# Con Docker
docker compose up -d --build

# Sin Docker (Node 22.9 o superior)
npm install
npm run build
npm start
```

Para desarrollar: `npm run dev` (interfaz en el puerto 5173, servidor en el 3000).
Para probar: `npm test` (usa un proveedor falso local; necesita `ffmpeg` y Playwright).

### Acceso y contraseña

- Ver canales, series y películas no pide usuario: cualquiera que abra la dirección de la app
  los ve. **No la dejes abierta a internet sin más**: quien tenga la dirección podría usar tu
  cuenta del proveedor (y muchas solo permiten una conexión a la vez). Para verla fuera de
  casa, mejor por una red privada como Tailscale.
- Solo **Enlace** (los datos del proveedor) pide contraseña: la de administrador de `.env`
  (`ADMIN_PASSWORD`). Si se deja vacía, el enlace no se puede cambiar desde la app.
- Tras 5 intentos fallidos desde una misma IP, se bloquea 10 minutos.
- Favoritos y "seguir viendo" se guardan en el navegador de cada aparato.
- Si la app va a ser accesible desde fuera de casa, ponla detrás de HTTPS (por ejemplo con
  Caddy o un túnel): sin él la contraseña viaja en claro.

### Instalarla como app (móvil y ordenador)

La app se puede instalar para que tenga su propio icono y se abra a pantalla completa, sin la
barra del navegador. Cuando el navegador lo permite aparece el botón **Instalar app** arriba;
si no, se hace desde su menú:

- **Android (Chrome):** menú ⋮ → **Instalar aplicación** (o «Añadir a pantalla de inicio»).
- **Windows (Chrome o Edge):** icono de instalar a la derecha de la barra de direcciones, o
  menú → **Instalar Teleteca IPTV**. Queda en el menú Inicio y se puede anclar a la barra de tareas.
- **iPhone/iPad (Safari):** botón Compartir → **Añadir a pantalla de inicio**.

Importante: los navegadores solo instalan la app de verdad si la dirección es segura, es decir,
`https://…` o `http://localhost:3000` en el mismo ordenador donde está funcionando. Con una
dirección de casa del tipo `http://192.168.1.40:3000`, el móvil solo crea un acceso directo que
abre el navegador normal. Para tenerla instalada en el móvil, ponla detrás de HTTPS (por ejemplo
con Caddy o un túnel, igual que para usarla fuera de casa).

### Inicio, buscador y perfiles

- **Buscar.** Arriba del inicio está el buscador: encuentra a la vez canales, películas y series
  por su nombre, sin importar tildes, mayúsculas ni el orden de las palabras. En la tele, OK en
  el cuadro abre el teclado y ▼ baja a los resultados.
- **Volver a…, Seguir viendo y Favoritos.** El inicio tiene un botón para volver al último canal,
  una fila con lo último que se ha visto (las películas y capítulos, con la barra de lo visto) y
  otra con los favoritos (la estrella de la lista).
- **Perfiles.** Arriba a la derecha del inicio se cambia de perfil. Cada persona tiene sus
  favoritos, lo que ha visto y por dónde va cada película. Con más de un perfil, al abrir la app
  pregunta «¿Quién va a ver?». Se guardan en cada aparato (el móvil y la tele tienen los suyos).
- **Móvil y tableta.** La misma app se adapta a la pantalla: en el móvil el vídeo va arriba y la
  lista debajo, con botones grandes para el dedo. La app para Android (la del Fire TV) también
  se instala en móviles y tabletas Android: ahí se maneja con el dedo, el vídeo se ve en
  horizontal y, en directo, se cambia de canal con los botones ⏮ ⏭ que salen al tocar la pantalla.

### Varias listas

En **Enlace** se pueden guardar varias listas, cada una con su nombre, y cambiar de una a otra. Se usa
una cada vez. Los favoritos y «Seguir viendo» de cada lista se conservan. En «Servidor» se puede pegar
el enlace completo del proveedor: el usuario y la contraseña se rellenan solos.

### Control parental

En **Ajustes** se pone un PIN de cuatro cifras y se eligen las categorías que lo piden. Lo bloqueado no
sale en el inicio, el buscador ni la guía. Vale para ese aparato: hay que ponerlo en cada uno.

### Guía de programación

Si el proveedor ofrece guía (formato XMLTV), la app la descarga sola: la de la cabecera de la
lista M3U (`url-tvg`) o la del servidor Xtream. Para usar otra, pon su dirección en
`IPTV_EPG_URL` en `.env` (también vale comprimida, `.xml.gz`).

- En la lista de canales, cada uno muestra el programa que se emite ahora y una barra de lo que lleva.
- Arriba aparece lo que echan en el canal actual, y el botón **Guía** abre su programación.
- En la tele, al cambiar de canal se ve qué echan ahora y después.

Los canales se buscan en la guía por su identificador (`tvg-id` o `epg_channel_id`) y, si no lo
tienen, por el nombre. La guía se renueva con la lista (`IPTV_REFRESH_HOURS`, sola cada pocas horas) y al cambiar de
proveedor. El servidor solo guarda en memoria desde dos horas
antes hasta dos días después (más atrás, en los canales que se pueden volver a ver).

**Ver lo ya emitido.** Si el proveedor guarda lo que emite un canal (`tv_archive` en Xtream, `catchup` en
una lista M3U), la guía deja ir hacia atrás, hasta 7 días, y ver esos programas desde el principio. Los
canales que no lo guardan no enseñan nada de antes.

**Avisos.** En la guía, un programa que aún no ha empezado se puede marcar para que la app avise un
minuto antes. Los próximos se ven en el inicio. En la app para móviles llega una notificación aunque
esté cerrada (Android puede retrasarla algo); en el navegador y en la tele hay que tener la app abierta.

### Idioma de la app

Español o inglés. Sale en el del aparato y se cambia en **Ajustes**. Los textos están en
`apps/web/src/en.ts` y los de Android en `Textos.java`.

### En una Smart TV

1. Abre el navegador de la tele y entra en `http://<ip-del-equipo>:3000` (la tele y el
   servidor tienen que estar en la misma red, o el servidor ser accesible desde fuera).
2. Se abre en el inicio: elige con las flechas **TV en directo**, **Series** o **Películas**.
   «Atrás» desde la lista vuelve al inicio.
3. La app detecta la tele y activa sola el **modo tele**. Si no lo hace, pulsa el botón
   «Modo tele» de arriba (también sirve para probarlo en un ordenador).

| Mando | En la lista | Viendo un canal |
|---|---|---|
| ▲ ▼ | Moverse | Canal anterior / siguiente |
| OK | Ver el canal en pequeño; otra vez, a pantalla completa | Volver a la lista (en la app de Fire TV, idioma y opciones) |
| ▶ | Ir a la estrella de favorito | Volver a la lista |
| ◀ | Pantalla completa (en la app de Fire TV, ir al canal en pequeño; OK lo abre en grande) | Volver al canal que se veía antes |
| Canal + / − | Cambiar de canal | Cambiar de canal |
| Atrás | Subir a la categoría de canales; otra vez, al inicio | Volver a la lista, con el canal en pequeño |

Viendo una película o un capítulo se ven abajo la barra de progreso y el tiempo. ◀ ▶
retroceden y adelantan 10 segundos y Atrás vuelve a la lista. OK (o ▲ ▼) saca los botones
—pausa, idioma, subtítulos, ajustes y volver—, que se recorren con ◀ ▶ y se pulsan con OK;
Atrás los esconde. Viendo un
canal en directo que trae varios idiomas, ▶ cambia la voz. En la app de Fire TV, ▼ (películas),
OK (directo) o el botón ≡ del mando abren la lista de idioma y subtítulos. En una serie, Atrás vuelve de los capítulos a la
lista de series.

### Versiones para Google Play y Amazon

La app de Android tiene una segunda versión para Google Play (móvil, tableta y Android TV), con
funciones Premium de pago único. Cómo se prepara y se publica: [docs/google-play.md](docs/google-play.md).
Hay una tercera, igual, para la tienda de Amazon (Fire TV): [docs/amazon.md](docs/amazon.md).

### Sin servidor: «Compartir en la wifi» desde la app de Android

Si en casa hay un Fire TV (o un móvil Android) con la app instalada, otra tele que solo tiene
navegador (una Hisense VIDAA, por ejemplo), un móvil o un ordenador pueden verla sin servidor:

1. En la app, en el inicio, pulsa **Compartir en la wifi** y enciéndelo.
2. En el navegador del otro aparato escribe la dirección que sale (`http://192.168.x.x:8080`)
   y el **PIN** de 4 cifras. Con el móvil basta con apuntar la cámara al código QR.

La app hace de servidor: entrega la misma web y pide al proveedor lo que haga falta con los datos
guardados en ese aparato (el navegador del otro nunca los ve). Solo atiende a aparatos de la red de
casa, pide el PIN la primera vez y, desde el otro aparato, no se pueden cambiar los datos del
proveedor. Sigue funcionando con la app cerrada mientras el aparato esté encendido y en la wifi
(Android enseña un aviso mientras tanto). Cada vídeo usa una conexión de la cuenta del proveedor:
si solo permite una, no se pueden ver dos cosas a la vez.

### Ver en la tele: elegir en el móvil y que lo ponga la tele

Con la app abierta en la tele (en modo tele) y el móvil abierto con **el mismo enlace** (o con la app en
la misma wifi), se pulsa **📺 Ver en la tele**: está arriba en todas las pantallas, también en el inicio.
Si en el móvil se estaba viendo algo, sigue en la tele por donde iba. En la app del móvil, el icono de la
tele del reproductor a pantalla completa hace lo mismo.

Mientras el móvil está conectado:

- **Lo que se toque se ve en la tele**: otro canal, una película, un capítulo o algo del inicio. El móvil
  no reproduce nada (así solo la tele gasta la conexión del proveedor).
- **Abajo hay una barra fija en todas las pantallas** con lo que está pasando en la tele: abriendo,
  viéndose, en pausa, falta el permiso, no se puede abrir o la tele ya no contesta. Tiene la pausa, y al
  tocarla sale el mando entero: adelantar o retroceder, cambiar de canal, **Verlo en el móvil** (la tele
  para y se sigue aquí por donde iba) y **Parar la tele** (para y se desconecta).
- No se suelta la tele al volver al inicio, buscar o cerrar la app del móvil: al abrirla otra vez, la
  recupera si la tele sigue encendida.

También se puede mandar algo directamente, sin conectarse antes: con el botón **📺** de cada canal y de
cada capítulo, o con **Ver en la tele** en la ficha de una película o serie. La tele lo pone con la voz y
los subtítulos elegidos en el móvil. Si no hay ninguna tele abierta, explica cómo abrirla y, en cuanto
entra, lo elegido se pone solo. La app de la tele no se puede abrir desde el móvil: hay que dejarla
abierta. Si nadie ha tocado la tele, su navegador puede obligar a empezar sin sonido; se oye al pulsar OK
en el mando.

- Con el servidor (ordenador, Raspberry o Tailscale): la tele y el móvil con el enlace de siempre.
- Con la app en la tele (Fire TV o Android TV) y en el móvil, los dos en la misma wifi: abre la app en
  las dos y la tele sale sola en el móvil, sin direcciones ni PIN. La primera vez la tele pregunta si
  deja a ese móvil mandar vídeos; se elige **Permitir** con el mando y ya no lo pregunta más. Cada
  aparato usa su propia lista: la tele busca en la suya lo que se le manda. Si no sale, puede que el
  router no deje que los aparatos de la wifi se vean entre ellos (pasa en las redes de invitados).
- Con la app de Fire TV y el navegador del móvil: enciende **Compartir en la wifi** en el Fire TV y abre en el móvil la
  dirección que sale (o escanea el QR). El Fire TV lo pone al momento, aunque esté viendo otra cosa.
- Con una tele que solo tiene navegador (Hisense VIDAA): ábrela con la dirección de
  «Compartir en la wifi» del Fire TV o del móvil, y elige desde el móvil.

#### Teles Hisense (VIDAA) con el navegador

El navegador de las Hisense convierte siempre las flechas del mando en un puntero, y una página
web no puede cambiarlo (solo las apps instaladas en la tele reciben las flechas). Por eso, en
modo tele, la web se maneja también con el puntero como si fuera una app:

- lo que se señala se ilumina igual que con el foco de las flechas;
- al acercar el puntero al borde de arriba o de abajo de una lista, la lista se mueve sola;
- el botón **Atrás** del mando hace lo mismo que en la app (no sale de la página), y si llega
  como tecla (código 8 en Hisense) también;
- en **Ajustes** hay una «Prueba del mando» que dice si la tele manda flechas o mueve un puntero.

El idioma de las películas: el navegador pone siempre la primera voz del archivo. Con «Compartir en
la wifi» (sin ffmpeg), la app que comparte cambia unos bytes de la cabecera del vídeo para que solo
vea la elegida, así que **Idioma** también funciona. Vale para MKV y para MP4 con la cabecera al
principio; en los demás, el botón dice qué ocurre.

### Películas y series

Arriba de la lista hay tres pestañas: **Canales**, **Películas** y **Series**.

- Con Xtream Codes se cargan las películas y series del proveedor con sus categorías; los
  capítulos de una serie se piden al abrirla, separados por temporadas.
- Con una lista M3U, las entradas con `/movie/` en la dirección o que son archivos de vídeo
  (`.mp4`, `.mkv`…) van a Películas, y las que tienen `/series/` y un nombre del tipo
  `S01 E02` se agrupan como capítulos de su serie.
- El vídeo pasa por el servidor igual que los canales, así que tampoco aquí ve el navegador
  tus credenciales. Se puede adelantar y retroceder.
- Lo reproduce el propio navegador: algunos archivos con formatos que el navegador no admite
  (por ejemplo sonido AC3/DTS o vídeo HEVC en algunos aparatos) pueden verse sin sonido o no
  verse.
- **Voz (idioma del audio).** Si una película o capítulo trae varias voces, se elige arriba a
  la derecha del vídeo o, en la tele, con ▼ mientras se ve. Por defecto se pone la voz en
  español, y cada aparato recuerda la última que eligiste. Chrome, Edge y el navegador de la
  Fire TV no saben cambiar la voz de un archivo, así que lo hace el servidor con **ffmpeg**:
  hay que tenerlo instalado en el equipo donde corre la app (en Windows: `winget install
  Gyan.FFmpeg` y volver a abrir la app; con Docker ya viene). Sin ffmpeg todo funciona igual
  pero se oye la voz que trae el archivo por defecto. Al cambiar de voz, el audio se pasa a
  AAC (así también suenan las películas con sonido AC3/DTS) y adelantar tarda un par de
  segundos más, porque el servidor vuelve a empezar desde ese punto.
- **Castellano y latino.** Se eligen por separado. Se distinguen por el código (`es-ES`, `es-419`,
  `es-MX`…) o por el nombre de la pista («Castellano», «Latino», «LAT»…). Si el vídeo solo pone
  «español», no se puede saber cuál es; y si falta la elegida, se pone la otra.
- **Subtítulos.** Si el archivo los trae, se eligen igual que la voz: arriba a la derecha del
  vídeo o, en la tele, con ▲ mientras se ve (sin subtítulos → cada idioma → sin subtítulos; para
  volver a la lista, «Atrás»). Por defecto van apagados y cada aparato recuerda la última
  elección. También los saca el servidor con **ffmpeg**, del mismo vídeo que ya está mandando,
  así que no gastan otra conexión con el proveedor. Solo valen los subtítulos de texto (SRT, ASS,
  los de los mp4…); los de imagen de algunos Blu-ray no se pueden mostrar.

Funciona con el navegador de teles Samsung (Tizen), LG (webOS), Android TV / Google TV y
Fire TV. Se genera una versión del código para navegadores antiguos (Chrome 53 en adelante,
aproximadamente teles de 2018 o posteriores). En algunas teles el botón «Atrás» lo captura el
propio navegador y sale de la página: en ese caso usa OK o las flechas.

Todavía no es una app instalable desde la tienda de la tele; se usa desde su navegador.

## 1. Qué hará

- Cargar los canales de la IPTV (lista **M3U** o cuenta **Xtream Codes**).
- Listado por categorías, buscador y favoritos.
- Reproductor con cambio rápido de canal, pantalla completa y "seguir viendo".
- Guía de programación (EPG, formato XMLTV) si el proveedor la ofrece.
- Películas y series (VOD) si la cuenta las incluye — fase posterior.
- Sin usuario para ver; contraseña de administrador solo para el enlace con el proveedor. Las credenciales de la IPTV nunca llegan al navegador.

## 2. Arquitectura

```
Navegador (React PWA)  ──►  Servidor propio (Node)  ──►  Proveedor IPTV
   lista, EPG, vídeo         API + proxy de vídeo         M3U / Xtream / XMLTV
```

Hace falta un servidor intermedio, no basta con una web estática, por tres motivos:

1. **CORS y contenido mixto**: casi todos los proveedores sirven por `http://` y sin cabeceras
   CORS, así que un navegador en una página `https://` no puede reproducirlos directamente.
2. **Credenciales**: usuario y contraseña van dentro de las URLs de los canales; el servidor
   las guarda y el navegador solo ve identificadores internos.
3. **Tamaño**: las listas suelen tener miles de entradas y el EPG decenas de MB; el servidor
   los descarga, procesa y cachea una vez, y entrega al navegador solo lo que pide.

### Tecnologías

| Pieza | Elección | Motivo |
|---|---|---|
| Frontend | React + Vite + TypeScript | Rápido de desarrollar, buen soporte PWA |
| Vídeo | `hls.js` (HLS) y `mpegts.js` (MPEG-TS) | Cubren los dos formatos habituales en IPTV |
| Backend | Node + Fastify + TypeScript | Mismo lenguaje en todo el proyecto, buen streaming |
| Datos | Memoria + `localStorage` | Lista y guía se cachean en el servidor; favoritos y último canal, en el navegador |
| Conversión (opcional) | `ffmpeg` | Cambiar la voz de películas y series; y si algún canal usa un códec que el navegador no admite |
| Despliegue | Docker Compose | Un solo comando en un mini PC, Raspberry Pi, NAS o VPS |

El vídeo pasa por el servidor, así que **no sirve un hosting gratuito tipo Vercel/Netlify**:
tiene que ser una máquina propia o un VPS con ancho de banda suficiente.

## 3. Estructura prevista

```
/
├── apps/
│   ├── server/     API, proxy de vídeo, importación de lista y EPG
│   └── web/        Interfaz React (PWA)
├── pruebas/        Proveedor falso y prueba de navegador
├── .claude/agents/ Equipo de agentes del proyecto (ver CLAUDE.md)
├── iniciar.*       Instalador y arranque en un paso (.bat, .command, .sh)
├── docker-compose.yml
├── .env.example    Plantilla de configuración (sin datos reales)
└── README.md
```

## 4. Fases

| Fase | Entregable | Se da por buena cuando… |
|---|---|---|
| 0 ✅ | Esqueleto del proyecto, Docker, configuración por `.env` | `docker compose up` abre una página vacía con login |
| 1 ✅ | Importar la lista y mostrar canales por categoría con buscador | Se ven todos los canales de la cuenta con su logo |
| 2 ✅ | Reproductor (HLS + MPEG-TS) a través del proxy | Se reproduce un canal en Chrome, Safari de iPhone y Android |
| 3 (parcial) | Favoritos ✅, último canal visto ✅, cambio rápido | Se puede usar a diario sin pasar por la lista completa |
| 4 ✅ | Guía de programación (EPG) | Cada canal muestra "ahora" y "después" |
| 5 ✅ | Mando/teclado para tele ✅, PWA instalable ✅ | Se instala en el móvil y se maneja con las flechas |
| 6 | Películas y series (VOD), si la cuenta las tiene | Catálogo con carátulas y reanudación |

Las fases 0–2 son el producto mínimo; a partir de ahí cada una es independiente.

## 5. Riesgos conocidos

- **Límite de conexiones**: muchas cuentas permiten 1 sola reproducción simultánea. Con varios
  usuarios viendo a la vez canales distintos, el proveedor puede cortar a alguno. La app no
  reparte las conexiones, pero sí avisa: con Xtream pregunta al proveedor cuántas conexiones hay
  abiertas y cuántas permite; con una lista M3U lo deduce de la respuesta del proveedor (códigos
  429, 458 o 509), así que algún proveedor puede cortar sin que la app lo sepa distinguir.
- **Códecs**: canales en HEVC/H.265 o audio AC3 no se reproducen en todos los navegadores;
  para esos habría que convertir con `ffmpeg`, lo que consume CPU.
- **Bloqueos del proveedor**: algunos restringen por IP o por tipo de cliente; puede hacer falta
  que el servidor esté en la misma red de casa.
- **Seguridad**: las credenciales viven solo en el servidor: en `.env` o, si se cambian desde la
  app, en `data/fuente.json` (los dos ignorados por git, y el segundo manda sobre el primero).
  La contraseña del proveedor nunca se envía al navegador, ni siquiera al administrador.

## 6. Datos que necesito para empezar

1. **Formato de la IPTV**: ¿URL de lista M3U, o servidor + usuario + contraseña (Xtream Codes)?
2. **Dónde la vas a ver**: ordenador, móvil, Smart TV / Android TV…
3. **Dónde se alojará**: ¿tienes un equipo siempre encendido en casa (mini PC, Raspberry, NAS) o
   prefieres un VPS?
4. **Alcance**: ¿solo canales en directo, o también películas y series?
5. **Usuarios**: ¿solo tú o más personas?

## 7. Uso previsto

Pensado para una suscripción IPTV de la que seas titular. El proyecto es solo un reproductor:
no incluye ni distribuye listas ni contenidos.
