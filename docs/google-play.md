# Publicar en Google Play y Android TV

La app de Android sale en tres versiones del mismo código. Aquí, la de Downloader y la de Google Play; la
de Amazon está en [`amazon.md`](amazon.md).

| | Downloader (Fire TV) | Google Play |
|---|---|---|
| Identificador | `es.reproductor.iptv` | `es.teleteca.app` |
| Se actualiza | Sola, desde GitHub | Desde la tienda |
| Al abrirla | Pide usuario y contraseña | Entra directamente |
| Premium | Todo desbloqueado | 7 días de prueba y un pago único |

El identificador de Google Play **no se puede cambiar** después de subir la primera versión.

Orden: probarla en un móvil, cuenta de desarrollador, clave de firma, prueba interna, precio de
Premium y, al final, la prueba cerrada con 12 personas.

## 1. Probarla en un móvil

Abre en el móvil <https://github.com/aaronballes/reproductor-iptv/releases/download/app-prueba/teleteca-play-prueba.apk>
y acepta instalarla. Es la última versión de prueba. Se instala aparte de la de Downloader y todavía no
puede cobrar: el botón de comprar avisa de que no se puede abrir el pago.

**Desinstálala antes de instalar la de la tienda**: tienen el mismo identificador y distinta firma.
Por lo mismo, en un aparato no pueden estar a la vez la de Google Play y la de Amazon.

## 2. Cuenta de desarrollador

1. Crea la [cuenta](https://play.google.com/console/signup) de tipo personal (25 $, una sola vez). Google
   pide comprobar tu identidad y tu dirección.
2. Con la app «Google Play Console» en un móvil Android, entra con esa cuenta y haz la comprobación del
   aparato. Hace falta para publicar.
3. Para cobrar, crea el perfil de pagos.

**Tu nombre legal, tu país y el correo de desarrollador se ven en la ficha. Si la app cobra, también tu
dirección completa** ([lo explica Google](https://support.google.com/googleplay/android-developer/answer/13628312)).

La política de privacidad y la lista de prueba se leen desde este repositorio: si pasa a privado, hay que
ponerlas antes en otra web y cambiar las direcciones en `apps/web/src/Ajustes.tsx` y `docs/google-play/ficha.md`.

## 3. Clave de firma (en Windows)

Hace falta una clave propia para subir versiones. No puede ser `firma.jks`, que está a la vista en el
repositorio. En PowerShell:

```powershell
winget install EclipseAdoptium.Temurin.21.JRE
```

Cierra PowerShell, ábrelo otra vez y sigue:

```powershell
mkdir "$HOME\teleteca-clave"
cd "$HOME\teleteca-clave"
keytool -genkeypair -keystore play.jks -alias play -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Teleteca IPTV"
```

Pide inventar una contraseña y repetirla (al escribir no se ve nada: es normal). Después, esto deja la
clave copiada en el portapapeles, lista para pegar:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\teleteca-clave\play.jks")) | Set-Clipboard
```

En [los secretos del repositorio](https://github.com/aaronballes/reproductor-iptv/settings/secrets/actions),
con «New repository secret», crea estos tres:

| Secreto | Qué lleva |
|---|---|
| `PLAY_JKS_BASE64` | Lo que hay en el portapapeles (pegar) |
| `PLAY_JKS_CLAVE` | La contraseña que has inventado |
| `PLAY_JKS_ALIAS` | `play` |

Guarda una copia de `play.jks` y su contraseña (un gestor de contraseñas o un USB). **No los subas al
repositorio ni los mandes por chat.** Si algún día se pierden, Google deja cambiar esta clave por otra.

## 4. Sacar el paquete firmado

1. En [Actions › App Fire TV (APK)](https://github.com/aaronballes/reproductor-iptv/actions/workflows/apk.yml),
   pulsa «Run workflow» sobre `main`. Tarda unos minutos. También publica una versión nueva para los Fire TV.
2. Entra en esa compilación y, abajo, descarga «reproductor-iptv-google-play». Es un zip: dentro está
   `reproductor-iptv-play.aab`, que es lo que se sube.

Sin los secretos sale sin firmar y Google no lo acepta. Cada subida necesita una compilación nueva.

## 5. Prueba interna

No necesita los 12 probadores ni tener la ficha terminada: vale con tu propio correo y admite hasta 100.

1. En Play Console, **Crear aplicación**: nombre «Teleteca IPTV», paquete `es.teleteca.app` (**no se puede
   cambiar después**), idioma español (España), aplicación, gratis, tu correo de contacto y las declaraciones.
2. **Probar y publicar › Pruebas › Pruebas internas**. En «Testers», crea una lista de correos con el tuyo
   (el de la cuenta de Google del móvil) y guárdala.
3. Crea una versión, sube `reproductor-iptv-play.aab`, deja que Google gestione la firma de la app y publícala.
4. Copia el enlace para participar, ábrelo en el móvil, acepta e instala desde Google Play. La primera vez el
   enlace puede tardar unas horas en funcionar.

## 6. Premium

1. En Monetizar con Play › Productos › Productos de pago único, crea uno con el identificador exacto
   `premium`, una opción de compra de tipo «Comprar» y el precio (en Amazon es 4,99 €). Actívalo. La app lee el precio
   de ahí. Hasta que no hay una versión subida no deja crearlo.
2. Para comprar sin que se cobre, añade el correo del móvil en la configuración de la cuenta, en
   **Prueba de licencias** (la cuenta de desarrollador ya lo está).

## 7. Antes de publicar para todos

1. **Ficha**: los textos están en [`google-play/ficha.md`](google-play/ficha.md). Las imágenes se generan
   con `npm run build -w apps/web` y `node scripts/play-imagenes.cjs carpeta`.
2. **Contenido de la aplicación**:
   - Política de privacidad: `https://github.com/aaronballes/reproductor-iptv/blob/main/docs/privacidad.md`
   - Acceso a la aplicación y servicio en primer plano: textos en `ficha.md` (el servicio pide además un vídeo).
   - Anuncios: no tiene.
   - Seguridad de los datos: la app no envía nada a su autor. Antes de contestar, revisa lo que Google
     indica sobre sus propias librerías (Play Billing y Cast).
3. **Android TV**: en Configuración › Ajustes avanzados › Formatos, añade Android TV. Necesita el banner y
   al menos una captura de tele, y Google la revisa aparte.
4. **Prueba cerrada**: las cuentas personales nuevas necesitan 12 personas apuntadas durante 14 días
   seguidos antes de poder publicar para todos.

## Cómo está hecho

- `apps/android/app/src/play` y `src/descarga`: lo que cambia entre las dos (`Actualizador.java` y `Premium.java`).
- `apps/web/src/premium.ts` y `Premium.tsx`: qué se bloquea y la ventana de compra. Para bloquear algo se
  llama a `conPremium('motivo')`.
- `apps/android/comprobar.sh`: en cada compilación comprueba que la de Play no lleva el permiso para
  instalar apps, que apunta al Android que pide Google y que vale para teles.
- La prueba cuenta desde que se instala: desinstalar y volver a instalar la reinicia.
- Quien paga y luego pide la devolución pierde Premium la próxima vez que abra la app con conexión.
