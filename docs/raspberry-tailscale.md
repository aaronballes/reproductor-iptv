# La app en una Raspberry Pi, con el mismo enlace desde todas partes (Tailscale)

Con esta guía la app vive en una Raspberry Pi encendida siempre en casa, sin necesitar el PC.
Desde la tele, el móvil o el PC, estés donde estés, se entra con **la misma dirección**, del tipo
`https://iptv.tu-red.ts.net`. Esa dirección solo funciona en tus aparatos: la Raspberry no queda
abierta a internet.

Se tarda una tarde. No hace falta saber programar: solo copiar y pegar órdenes.

**Por qué en casa y no en la nube:** el proveedor corta el vídeo cuando la conexión sale de un
servidor en la nube (lo comprobamos con Google Cloud Shell). La Raspberry usa la conexión de tu
casa, así que el proveedor la ve igual que si vieras la tele desde tu PC.

> **Importante: tu cuenta del proveedor admite una sola conexión a la vez.** Aunque la app se
> abra en todas partes, solo un aparato puede estar viendo algo en cada momento. Si se ve en una
> casa y se enciende en la otra, el proveedor corta una de las dos y la app muestra el aviso de
> «cuenta en uso». Poneos de acuerdo, o pide al proveedor una cuenta con dos conexiones.

---

## 0. Qué necesitas

| Cosa | Recomendación |
|---|---|
| Raspberry Pi | **Raspberry Pi 4 (2 GB o más)** o **Raspberry Pi 5**. Una Pi 3 o una Zero no tienen fuerza para cambiar la voz de las películas. |
| Fuente de alimentación | La oficial de tu modelo (la Pi 5 necesita la de 27 W). Las de móvil dan problemas raros. |
| Tarjeta microSD | 32 GB, clase A1 o A2 (SanDisk, Samsung…). |
| Conexión | Mejor **cable de red** al router que wifi: el vídeo va más fino. |
| Cuenta de Tailscale | Gratis en <https://tailscale.com>. Entra con Google, Microsoft o GitHub. |
| Caja con disipador | Recomendable: va a estar encendida siempre. |

## 1. Preparar la tarjeta (desde tu PC con Windows)

1. Descarga e instala **Raspberry Pi Imager**: <https://www.raspberrypi.com/software/>.
2. Mete la microSD en el PC y abre Raspberry Pi Imager.
3. **Dispositivo:** tu modelo de Raspberry. **Sistema operativo:** *Raspberry Pi OS (other)* →
   **Raspberry Pi OS Lite (64-bit)**. **Almacenamiento:** la microSD.
4. Cuando pregunte si quieres personalizar la configuración, di **Editar ajustes**:
   - **Nombre del equipo:** `iptv` (será parte de la dirección de la app).
   - **Usuario y contraseña:** los que quieras. Apúntalos.
   - **Wifi:** solo si no vas a usar cable.
   - **Zona horaria:** Europe/Madrid. **Teclado:** es.
   - Pestaña **Servicios:** activa **SSH** con contraseña.
5. Graba la tarjeta, métela en la Raspberry, conéctale el cable de red y enciéndela.
   Espera un par de minutos.

## 2. Entrar en la Raspberry desde el PC

1. En Windows abre **PowerShell** (botón Inicio → escribe «PowerShell»).
2. Escribe (cambiando `usuario` por el tuyo):

   ```powershell
   ssh usuario@iptv.local
   ```

3. La primera vez pregunta si te fías del equipo: escribe `yes`. Luego pide la contraseña
   (al escribirla no se ve nada; es normal).

Si dice que no encuentra `iptv.local`, busca la IP de la Raspberry en la página de tu router
(aparece como «iptv») y usa `ssh usuario@192.168.1.XX`.

Todo lo que sigue se escribe en esa ventana, que ya es la Raspberry.

## 3. Preparar Tailscale (en la web, 2 minutos)

Antes de instalar, entra en <https://login.tailscale.com/admin/dns> con tu cuenta y comprueba:

- **MagicDNS:** activado (lo está por defecto).
- **HTTPS Certificates:** pulsa **Enable**. Sin esto no hay dirección `https://`.

## 4. Descargar la app en la Raspberry

El repositorio es privado, así que primero hay que entrar en GitHub desde la Raspberry:

```bash
sudo apt update && sudo apt install -y gh git
gh auth login
```

Responde: **GitHub.com** → **HTTPS** → **Yes** (autenticar Git) → **Login with a web browser**.
Te da un código de 8 letras: ábrelo en el PC en <https://github.com/login/device>, pega el código
y acepta. Después:

```bash
gh repo clone aaronballes/reproductor-iptv
cd reproductor-iptv
```

## 5. Instalar todo de una vez

```bash
bash raspberry/instalar.sh
```

El instalador hace esto, y avisa en cada paso:

1. Instala ffmpeg y Node.js 22.
2. Pregunta (solo la primera vez) la **contraseña de administrador** de la app y los **datos del
   proveedor**, igual que el instalador de Windows. Se guardan en el archivo `.env` de la Raspberry.
3. Crea el servicio `reproductor-iptv`: la app arranca sola al encender la Raspberry y vuelve a
   arrancar si se cae.
4. Instala Tailscale y te enseña un enlace: ábrelo en el PC o el móvil y entra con **tu cuenta de
   Tailscale**.
5. Publica la app en tu red de Tailscale con `https`.

Al final enseña las direcciones:

```
Desde cualquier aparato con Tailscale:   https://iptv.tu-red.ts.net
Desde la wifi de esta casa:              http://192.168.1.XX:3000
```

**Apunta la primera: es el enlace fijo** que vas a usar en todas partes. No cambia aunque cambie
la IP de casa ni aunque reinicies el router.

Último ajuste, para que la Raspberry no se desconecte de Tailscale a los 6 meses:
en <https://login.tailscale.com/admin/machines>, en la fila de **iptv**, menú **⋯** →
**Disable key expiry**.

## 6. Instalar Tailscale en cada aparato

En **todos** los aparatos se entra con **la misma cuenta de Tailscale** que usaste en la
Raspberry. Es lo más sencillo: son tus aparatos, aunque estén en otra casa.

### PC con Windows

1. Descarga Tailscale de <https://tailscale.com/download/windows> e instálalo.
2. Se abre el navegador para entrar: usa tu cuenta.
3. Abre `https://iptv.tu-red.ts.net` en Chrome o Edge. Como es `https`, puedes **instalarla como
   app** (icono de instalar a la derecha de la barra de direcciones).

### Móvil (Android o iPhone)

1. Instala **Tailscale** desde Google Play o la App Store y entra con tu cuenta.
2. Acepta el aviso de «conexión VPN» (es Tailscale; no cambia tu salida a internet).
3. Abre `https://iptv.tu-red.ts.net` en Chrome o Safari y, si quieres, **Añadir a pantalla de inicio**.

### Fire TV Stick (los que llevan Fire OS)

Tailscale **no está en la tienda de Amazon**; se instala con la app *Downloader*:

1. En el Fire TV: **Ajustes → Mi Fire TV → Opciones para desarrolladores** → activa
   **Instalar apps desconocidas** (si no ves «Opciones para desarrolladores», entra en
   **Acerca de** y pulsa 7 veces sobre el nombre del aparato).
2. Instala **Downloader** desde la tienda de Amazon, ábrelo y escribe esta dirección:
   `https://pkgs.tailscale.com/stable/#android` → descarga el **APK universal** e instálalo.
3. Abre Tailscale → **OK** → **Get Started** → acepta la VPN → **Log in**. Sale un código QR:
   escanéalo con el móvil y entra con tu cuenta.
4. Abre el navegador **Silk** (búscalo en la tienda si no lo tienes) y entra en
   `https://iptv.tu-red.ts.net`. Guárdalo en marcadores. La app pasa sola a **modo tele**.

Esta versión de Tailscale **no se actualiza sola**: de vez en cuando repite el paso 2.

### Fire TV Stick nuevos (Vega OS) ⚠️

Los Fire TV más recientes con **Vega OS** (por ejemplo el *Fire TV Stick 4K Select*) **no pueden
instalar Tailscale** de ninguna forma: no admiten instalar apps por fuera de la tienda y
Tailscale no tiene versión para ellos. Para saber cuál tienes: si *Downloader* no aparece en la
tienda o no deja instalar apps desconocidas, es Vega OS.

Para usarlo hace falta un aparato que haga de puente (router de viaje o repetidor): apartado 8.

## 7. La otra casa

- **Si allí el Fire TV lleva Fire OS:** haz el apartado 6 en ese Fire TV con tu misma cuenta y
  usa el mismo enlace. No hay que tocar nada en el router de ninguna de las dos casas.
- **Si allí el Fire TV lleva Vega OS:** pon un router de viaje o un repetidor (apartado 8).
- **Si quien vive allí quiere su propia cuenta de Tailscale** en vez de la tuya: en
  <https://login.tailscale.com/admin/machines>, en **iptv**, menú **⋯** → **Share…** y mándale la
  invitación. Esa persona entra con su cuenta y verá la Raspberry (solo esa, nada más de tu red).
  Con **Share**, la dirección que le funciona es la que aparece en *su* lista de aparatos de
  Tailscale (puede ser distinta de la tuya); si `https://` le da error, que use
  `http://<IP 100.x de iptv>:3000`, la IP que sale junto a «iptv» en su app de Tailscale.

El plan gratuito de Tailscale (Personal) permite hasta 6 usuarios y aparatos sin límite.

## 8. Fire TV con Vega OS: router de viaje o repetidor

Como ese Fire TV no puede tener Tailscale, necesita a su lado un aparato que sí lo tenga y haga
de puente. Hay dos formas:

| | Router de viaje con Tailscale | Repetidor Raspberry |
|---|---|---|
| Para qué | Llevar el Fire TV a **cualquier wifi** (otra casa, hotel, amigos) | Una casa fija |
| Precio | 60–90 € | 20–40 € |
| Cambiar de wifi | Desde su página o su app del móvil, en un minuto | Hay que entrar por `ssh`: poco práctico |

**Si el Fire TV va a ir de una wifi a otra, mejor el router de viaje** (8.A).

**Antes de comprar nada:** comprueba que ese Fire TV tiene navegador. Busca **Silk** (o
«navegador») en su tienda. Si no hay ningún navegador, ninguna de las dos sirve: la app se abre
en un navegador.

### 8.A Router de viaje con Tailscale (para cualquier wifi)

Un router de viaje GL.iNet se conecta a la wifi del sitio donde estés y crea **su propia wifi**.
El Fire TV se conecta siempre a esa wifi del router, así que en la tele nunca hay que cambiar
nada; en cada sitio nuevo solo se le dice al router a qué wifi engancharse. Los que traen
Tailscale de serie son, por ejemplo, el **GL-MT3000 (Beryl AX)** o el **GL-A1300 (Slate Plus)**
([lista completa](https://docs.gl-inet.com/router/en/4/interface_guide/tailscale)).

1. Enchufa el router, conéctate a su wifi con el móvil y abre `http://192.168.8.1`
   (o la app **GL.iNet** del móvil). Ponle contraseña de administración.
2. **Internet → Repetidor:** elige la wifi del sitio y pon su contraseña.
3. **Aplicaciones → Tailscale:** actívalo, pulsa el enlace para entrar con **tu cuenta de
   Tailscale** y activa **IP Masquerading** (permite que los aparatos conectados al router,
   como el Fire TV, lleguen a la Raspberry).
4. En la Tailscale de la web, en el router: **⋯ → Disable key expiry**.
5. Conecta el Fire TV a la wifi del router (una sola vez).
6. Mira la **IP de Tailscale de la Raspberry principal**: aparece junto a «iptv» en
   <https://login.tailscale.com/admin/machines> y empieza por `100.`. En el Fire TV abre
   **Silk**, entra en `http://100.x.y.z:3000` y guárdalo en marcadores. (El nombre
   `iptv.….ts.net` puede no funcionar desde el Fire TV; la IP `100.…` sí, y no cambia.)

En cada sitio nuevo solo repites el paso 2. Si la wifi del sitio pide aceptar condiciones en una
página (hoteles), el router lo muestra al entrar en `http://192.168.8.1`.

### 8.B Repetidor Raspberry (casa fija)

Se pone en esa casa una Raspberry pequeña que tiene Tailscale y hace de puente: la tele abre la
app por la wifi de esa casa y el repetidor la trae de la Raspberry principal por Tailscale.

```
Fire TV (Vega OS) ──wifi de esa casa──▶ repetidor ──Tailscale──▶ Raspberry principal ──▶ proveedor
```

**Qué necesitas:** una **Raspberry Pi Zero 2 W** (unos 20 €) con su fuente de alimentación
(micro-USB, 2,5 A) y una microSD de 16–32 GB. Vale también cualquier otra Raspberry que tengas.
La Zero 2 W solo tiene wifi de 2,4 GHz: colócala cerca del router.

1. **Grabar la tarjeta** como en el apartado 1, con estos cambios: nombre del equipo
   `repetidor`, y rellena la **wifi de esa casa** (la Zero no tiene cable de red).
   Mejor prepárala en esa casa, o lleva apuntados el nombre y la contraseña de su wifi.
2. Enciéndela allí y entra desde un PC de esa casa: `ssh usuario@repetidor.local`.
3. Descarga el proyecto como en el apartado 4 (`gh auth login` y `gh repo clone …`).
4. Instala el repetidor (usa **la misma cuenta de Tailscale** que en la principal):

   ```bash
   cd reproductor-iptv
   bash raspberry/repetidor.sh iptv
   ```

   `iptv` es el nombre de la Raspberry principal en Tailscale. Al final enseña la dirección
   para la tele, del tipo `http://192.168.0.23:3000`.
5. **Fija esa IP en el router de esa casa** para que no cambie: en la página del router busca
   «DHCP», «Reserva de IP» o «IP estática» y asígnale siempre la misma a «repetidor».
   (Si no lo haces y un día cambia, la tele dejará de encontrarlo; con `ssh` y `hostname -I`
   se ve la nueva.)
6. En la Tailscale de la web (<https://login.tailscale.com/admin/machines>), en **repetidor**:
   **⋯ → Disable key expiry**, igual que con la principal.
7. En el Fire TV abre **Silk**, entra en `http://192.168.0.23:3000` (la que te dio) y guárdala
   en marcadores.

En esa tele la dirección es `http://…` (sin la «s»): es normal, el tramo que sale de casa va
cifrado por Tailscale. Desde el móvil o el PC de esa casa usa mejor el enlace `https://` con
Tailscale, como en el resto de sitios.

Cualquiera conectado a la wifi de esa casa podrá abrir la app, igual que pasa en la tuya. Para
entrar en **Enlace** desde allí, mejor hazlo con el enlace `https://` de Tailscale, así la
contraseña de administrador no viaja sin cifrar por esa wifi.

Para ver si el repetidor funciona: `systemctl status repetidor-iptv`. Si se cambia de nombre la
Raspberry principal, vuelve a ejecutar `bash raspberry/repetidor.sh NOMBRE-NUEVO`.

## 9. Uso diario y mantenimiento

| Para… | Escribe en la Raspberry (por `ssh`) |
|---|---|
| Ver si la app está funcionando | `systemctl status reproductor-iptv` |
| Ver los últimos mensajes de la app | `journalctl -u reproductor-iptv -n 50` |
| Reiniciar la app | `sudo systemctl restart reproductor-iptv` |
| Actualizar a la última versión | `cd ~/reproductor-iptv && bash raspberry/actualizar.sh` |
| Ver la dirección `https` | `tailscale serve status` |
| Apagar la Raspberry sin estropear la tarjeta | `sudo poweroff` (espera a que se apague la luz verde) |

- **Cambiar de proveedor o de contraseña del proveedor:** desde la propia app, sección **Enlace**,
  con la contraseña de administrador. No hace falta entrar en la Raspberry.
- **Haz una copia del archivo `.env`** (tiene tu contraseña de administrador y los datos del
  proveedor). Desde PowerShell en el PC:
  `scp usuario@iptv.local:reproductor-iptv/.env .`  — y guárdala en un sitio seguro, nunca en GitHub.
- Si se va la luz, la Raspberry arranca sola y la app también, en un minuto.

## 10. Si algo no va

| Qué pasa | Qué hacer |
|---|---|
| La dirección `https://iptv…ts.net` no abre | Comprueba que Tailscale está **conectado** en ese aparato (icono activo) y que la Raspberry está encendida. En la Raspberry: `tailscale status`. |
| El instalador dice que no puede crear la dirección `https` | Falta activar **HTTPS Certificates** (apartado 3). Actívalo y vuelve a lanzar `bash raspberry/instalar.sh`. |
| La lista carga pero los canales no se ven | Prueba desde la wifi de casa (`http://192.168.1.XX:3000`). Si tampoco, mira `journalctl -u reproductor-iptv -n 50`; puede que otro aparato esté usando la cuenta. |
| La tele del repetidor no abre la app | En esa casa, `ssh usuario@repetidor.local` y `systemctl status repetidor-iptv`. Comprueba que la IP no ha cambiado (`hostname -I`) y que la Raspberry principal está encendida. |
| «Cuenta en uso» | Otro aparato está viendo algo con la misma cuenta del proveedor (límite de una conexión). |
| Va a tirones fuera de casa | Depende de la subida de internet de la casa de la Raspberry (un canal HD pide 5–8 Mb/s de subida). Mejor con cable de red. |

---

### Qué no se ha podido probar todavía

Todo lo de esta guía está preparado sin tener acceso a una Raspberry real ni a tu cuenta de
Tailscale. Se ha comprobado que la app funciona con el proveedor de pruebas y que los scripts no
tienen errores de sintaxis, pero no se ha probado:

- El instalador `raspberry/instalar.sh` de principio a fin en una Raspberry Pi.
- `tailscale serve` delante de la app (sobre todo, que Tailscale pase la IP real del visitante:
  si no lo hace, el bloqueo por contraseñas fallidas en «Enlace» afectaría a todos a la vez).
- Tailscale en un Fire TV Stick concreto ni el rendimiento del vídeo entre las dos casas.
- El router de viaje GL.iNet con Tailscale (según su documentación, con *IP Masquerading* los
  aparatos conectados a él llegan a la red de Tailscale, pero no lo he podido comprobar).
- El repetidor en una Pi Zero 2 W real ni que el Fire TV con Vega OS tenga el navegador Silk
  (sí se ha probado que el repetidor, con `socat`, pasa la lista y el vídeo sin problemas).
