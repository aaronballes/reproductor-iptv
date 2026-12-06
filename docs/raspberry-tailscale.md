# La app en una Raspberry Pi, con el mismo enlace desde cualquier wifi (Tailscale Funnel)

Es lo mismo que ya haces con el PC y Tailscale, pero en una Raspberry Pi encendida siempre en
casa: el PC puede estar apagado. Se entra con un enlace del tipo `https://iptv.tu-red.ts.net`
desde cualquier aparato y cualquier wifi (la tele de la otra casa, el móvil, el PC), **sin
instalar nada en ellos**: solo se abre el enlace en el navegador.

Se tarda una tarde. No hace falta saber programar: solo copiar y pegar órdenes.

**Por qué en casa y no en la nube:** el proveedor corta el vídeo cuando la conexión sale de un
servidor en la nube (lo comprobamos con Google Cloud Shell). La Raspberry usa la conexión de tu
casa, así que el proveedor la ve igual que si vieras la tele desde tu PC.

> **Importante: tu cuenta del proveedor admite una sola conexión a la vez.** Aunque la app se
> abra en todas partes, solo un aparato puede estar viendo algo en cada momento. Si se ve en una
> casa y se enciende en la otra, el proveedor corta una de las dos y la app muestra el aviso de
> «cuenta en uso». Poneos de acuerdo, o pide al proveedor una cuenta con dos conexiones.

> **El enlace es público.** Igual que con el PC: quien lo tenga puede ver la tele con tu cuenta
> del proveedor. No lo compartas fuera de casa. Cambiar los datos del proveedor sí pide la
> contraseña de administrador.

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

Usa la misma cuenta de Tailscale que en el PC. Entra en <https://login.tailscale.com/admin/dns>
y comprueba que **HTTPS Certificates** está activado (si ya usas Funnel en el PC, lo estará).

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
   Tailscale** (la misma del PC).
5. Publica la app con **Tailscale Funnel**, como hiciste en el PC. Si sale otro enlace para
   activar Funnel, ábrelo y acepta.

Al final enseña las direcciones:

```
Desde cualquier aparato y cualquier wifi: https://iptv.tu-red.ts.net
Desde la wifi de esta casa (también):     http://192.168.1.XX:3000
```

**Apunta la primera: es el enlace fijo** que vas a usar en todas partes. No cambia aunque cambie
la IP de casa ni aunque reinicies el router.

Será distinto del que usabas con el PC (lleva el nombre `iptv` en vez del de tu PC). En la tele
y el móvil solo tienes que cambiar el marcador. Cuando la Raspberry funcione, quita Funnel del PC
para que no haya dos: en el PC, `tailscale funnel reset` (o apaga Tailscale en él).

Último ajuste, para que la Raspberry no se desconecte de Tailscale a los 6 meses:
en <https://login.tailscale.com/admin/machines>, en la fila de **iptv**, menú **⋯** →
**Disable key expiry**.

## 6. Abrirla en cada aparato

No hay que instalar nada: abre el enlace `https://iptv.tu-red.ts.net` en el navegador y guárdalo.

- **Fire TV (cualquiera, también los nuevos con Vega OS):** en el navegador **Silk**. La app pasa
  sola a **modo tele**. Guárdala en marcadores.
- **Móvil:** en Chrome o Safari; con **Añadir a pantalla de inicio** queda como una app.
- **PC:** en Chrome o Edge; con el icono de instalar de la barra de direcciones queda como app.

## 7. Uso diario y mantenimiento

| Para… | Escribe en la Raspberry (por `ssh`) |
|---|---|
| Ver si la app está funcionando | `systemctl status reproductor-iptv` |
| Ver los últimos mensajes de la app | `journalctl -u reproductor-iptv -n 50` |
| Reiniciar la app | `sudo systemctl restart reproductor-iptv` |
| Actualizar a la última versión | `cd ~/reproductor-iptv && bash raspberry/actualizar.sh` |
| Ver el enlace `https` | `tailscale funnel status` |
| Apagar la Raspberry sin estropear la tarjeta | `sudo poweroff` (espera a que se apague la luz verde) |

- **Cambiar de proveedor o de contraseña del proveedor:** desde la propia app, sección **Enlace**,
  con la contraseña de administrador. No hace falta entrar en la Raspberry.
- **Haz una copia del archivo `.env`** (tiene tu contraseña de administrador y los datos del
  proveedor). Desde PowerShell en el PC:
  `scp usuario@iptv.local:reproductor-iptv/.env .`  — y guárdala en un sitio seguro, nunca en GitHub.
- Si se va la luz, la Raspberry arranca sola y la app también, en un minuto.

## 8. Si algo no va

| Qué pasa | Qué hacer |
|---|---|
| El enlace `https://iptv…ts.net` no abre | Comprueba que la Raspberry está encendida y con internet. En ella: `tailscale funnel status`; si no sale el enlace, vuelve a lanzar `bash raspberry/instalar.sh`. |
| El instalador dice que no puede publicar la app | Falta activar **HTTPS Certificates** (apartado 3) o aceptar Funnel. Hazlo y vuelve a lanzar `bash raspberry/instalar.sh`. |
| La lista carga pero los canales no se ven | Prueba desde la wifi de casa (`http://192.168.1.XX:3000`). Si tampoco, mira `journalctl -u reproductor-iptv -n 50`; puede que otro aparato esté usando la cuenta. |
| «Cuenta en uso» | Otro aparato está viendo algo con la misma cuenta del proveedor (límite de una conexión). |
| Va a tirones fuera de casa | Depende de la subida de internet de la casa de la Raspberry (un canal HD pide 5–8 Mb/s de subida); mejor con cable de red. Funnel además tiene un límite de velocidad que Tailscale no publica: si con el PC te iba bien, con la Raspberry debería ir igual. |

---

### Qué no se ha podido probar todavía

Todo lo de esta guía está preparado sin tener acceso a una Raspberry real ni a tu cuenta de
Tailscale. Se ha comprobado que la app funciona con el proveedor de pruebas y que los scripts no
tienen errores de sintaxis, pero no se ha probado:

- El instalador `raspberry/instalar.sh` de principio a fin en una Raspberry Pi.
- Tailscale Funnel delante de la app en la Raspberry (sobre todo, que pase la IP real del
  visitante: si no lo hace, el bloqueo por contraseñas fallidas en «Enlace» afectaría a todos a
  la vez).
- Que el Fire TV con Vega OS tenga el navegador Silk.
