# Publicar en Google Play y Android TV

La app de Android sale en dos versiones del mismo código:

| | Downloader (Fire TV) | Google Play |
|---|---|---|
| Identificador | `es.reproductor.iptv` | `es.reproductoriptv.app` |
| Se actualiza | Sola, desde GitHub | Desde la tienda |
| Al abrirla | Pide usuario y contraseña | Entra directamente |
| Premium | Todo desbloqueado | 7 días de prueba y un pago único |

El identificador de Google Play **no se puede cambiar** después de subir la primera versión.

## Antes de subir nada

1. Crea la [cuenta de desarrollador](https://play.google.com/console/signup) (25 $, una sola vez) y, para
   poder cobrar, el perfil de pagos.
2. Decide si el repositorio va a seguir público. La política de privacidad y la lista de prueba se leen
   desde aquí: si pasa a privado hay que ponerlas antes en otra web y cambiar las direcciones en
   `apps/web/src/Ajustes.tsx` y `docs/google-play/ficha.md`.

## Clave de firma

Hace falta una clave propia para subir versiones. No puede ser `firma.jks`, que está a la vista en el
repositorio. Con Java instalado se crea así:

```
keytool -genkeypair -v -keystore play.jks -alias play -keyalg RSA -keysize 4096 -validity 10000
```

Guarda `play.jks` y su contraseña en un sitio seguro y **no los subas al repositorio**. En GitHub, en
Settings › Secrets and variables › Actions, crea estos secretos:

| Secreto | Qué lleva |
|---|---|
| `PLAY_JKS_BASE64` | El archivo `play.jks` en base64. En PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("play.jks"))` |
| `PLAY_JKS_CLAVE` | La contraseña |
| `PLAY_JKS_ALIAS` | `play` |

Desde entonces, cada compilación de `main` deja el paquete ya firmado (`reproductor-iptv-play.aab`)
dentro de «reproductor-iptv-google-play», en la pestaña Actions. Sin los secretos sale sin firmar y
Google no lo acepta.

## En Play Console

1. Crea la app y sube el `.aab` a **Prueba interna**. Hasta que no hay una versión subida no deja crear productos.
2. **Premium**: en Monetizar con Play › Productos › Productos de pago único, crea uno con el identificador
   exacto `premium`, una opción de compra de tipo «Comprar» y el precio que quieras. Actívalo. La app lee
   el precio de ahí.
3. **Ficha**: los textos están en [`google-play/ficha.md`](google-play/ficha.md). Las imágenes se generan
   con `npm run build -w apps/web` y `node scripts/play-imagenes.cjs carpeta`.
4. **Contenido de la aplicación**:
   - Política de privacidad: `https://github.com/aaronballes/reproductor-iptv/blob/main/docs/privacidad.md`
   - Acceso a la aplicación y servicio en primer plano: textos en `ficha.md` (el servicio pide además un vídeo).
   - Anuncios: no tiene.
   - Seguridad de los datos: la app no envía nada a su autor. Antes de contestar, revisa lo que Google
     indica sobre sus propias librerías (Play Billing y Cast).
5. **Android TV**: en Configuración › Ajustes avanzados › Formatos, añade Android TV. Necesita el banner y
   al menos una captura de tele, y Google la revisa aparte.
6. **Prueba cerrada**: las cuentas personales nuevas necesitan 12 personas apuntadas durante 14 días
   seguidos antes de poder publicar para todos.

## Cómo está hecho

- `apps/android/app/src/play` y `src/descarga`: lo que cambia entre las dos (`Actualizador.java` y `Premium.java`).
- `apps/web/src/premium.ts` y `Premium.tsx`: qué se bloquea y la ventana de compra. Para bloquear algo se
  llama a `conPremium('motivo')`.
- `apps/android/comprobar.sh`: en cada compilación comprueba que la de Play no lleva el permiso para
  instalar apps, que apunta al Android que pide Google y que vale para teles.
- La prueba cuenta desde que se instala: desinstalar y volver a instalar la reinicia.
- Quien paga y luego pide la devolución pierde Premium la próxima vez que abra la app con conexión.
