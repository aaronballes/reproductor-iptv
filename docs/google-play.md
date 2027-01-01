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

**La lista de lo que te toca, paso a paso y con casillas, está en [`google-play/lista.md`](google-play/lista.md).**
Aquí está el detalle de cada paso.

## 1. Probarla en un móvil

Abre en el móvil <https://github.com/aaronballes/reproductor-iptv/releases/download/app-prueba/teleteca-play-prueba.apk>
y acepta instalarla. Es la última versión de prueba. Se instala aparte de la de Downloader y todavía no
puede cobrar: el botón de comprar avisa de que no se puede abrir el pago.

**Desinstálala antes de instalar la de la tienda**: tienen el mismo identificador y distinta firma.
Por lo mismo, en un aparato no pueden estar a la vez la de Google Play y la de Amazon.

## 2. Cuenta de desarrollador

1. Google aprueba la cuenta personal (25 $, una sola vez) después de comprobar tu identidad y tu dirección.
2. En un ordenador, el inicio de Play Console enseña la tarea de comprobar que tienes un móvil Android. Escanea
   el código con un móvil con [Android 10 o posterior y sin root](https://support.google.com/googleplay/android-developer/answer/14316361),
   instala la app Google Play Console, entra con la misma cuenta y pulsa «Verificar».
3. **Comerciante o no.** Las cuentas nuevas lo tienen que declarar
   [nada más crearse](https://support.google.com/googleplay/android-developer/answer/17594752), en «Gestionar
   cuenta › Datos de la cuenta › Sobre ti». Lo decides tú. Google pone como señal de comerciante buscar
   beneficio de forma habitual, también con compras dentro de la app, y puede cerrar la cuenta a quien diga que
   no lo es sin serlo. Como vas a vender Premium, pregúntalo a un gestor antes de marcar «no comerciante».
4. Para cobrar, crea el perfil de pagos y añade tu banco. Google comprueba el banco con un ingreso pequeño y puede
   tardar [hasta cinco días](https://support.google.com/googleplay/android-developer/answer/13628312).

**Qué se verá en la ficha:** tu nombre legal, tu país y el correo de desarrollador. Si la app cobra, también tu
[dirección completa](https://support.google.com/googleplay/android-developer/answer/13628312). Si eres
comerciante, además [tu teléfono](https://support.google.com/googleplay/android-developer/answer/17594752): usa
uno que no te importe que sea público. Como comerciante piden también un enlace a las condiciones de la app;
hay un borrador en [`google-play/condiciones.md`](google-play/condiciones.md).

**Impuestos:** en las ventas de la Unión Europea, Google
[cobra y paga el IVA](https://support.google.com/googleplay/android-developer/answer/138000). Lo que tú ganes tienes
que declararlo; si hace falta darte de alta como autónomo, eso lo dice un gestor, no esta guía. Google se queda
una parte de cada venta: [la explica aquí](https://support.google.com/googleplay/android-developer/answer/16954621).

La política de privacidad y la lista de prueba se leen desde este repositorio: si pasa a privado, hay que
ponerlas antes en otra web y cambiar las direcciones en `apps/web/src/Ajustes.tsx` y `docs/google-play/ficha.md`.

## 3. Clave de firma (en Windows, una sola vez)

Hace falta una clave propia para subir versiones. No puede ser `firma.jks`, que está a la vista en el
repositorio. No hace falta esperar a que aprueben la cuenta.

### Preparar Java

Pulsa la tecla Windows, escribe `PowerShell` y ábrelo (no hace falta como administrador). Pega esto y pulsa Intro:

```powershell
winget install -e --id EclipseAdoptium.Temurin.21.JRE
```

Si pregunta por unas condiciones, escribe `Y` e Intro. Si Windows pide permiso, acéptalo. **Cierra PowerShell y
ábrelo otra vez**: hasta entonces no encuentra Java. Si dice que `winget` no existe, instala Java 21 (JRE, .msi)
desde <https://adoptium.net/temurin/releases/?version=21&package=jre&os=windows>, dejando todo como viene.

### Crear la clave con el guion (recomendado)

```powershell
Invoke-WebRequest -UseBasicParsing https://raw.githubusercontent.com/aaronballes/reproductor-iptv/main/scripts/clave-play.ps1 -OutFile "$env:TEMP\clave-play.ps1"
powershell -ExecutionPolicy Bypass -File "$env:TEMP\clave-play.ps1"
```

Pide inventar una contraseña (8 caracteres o más, **sin ñ, acentos ni espacios**) y repetirla. Al acabar tiene que
salir en verde «LA CLAVE ESTÁ BIEN», con su huella. La clave queda en `C:\Users\tu-usuario\teleteca-clave\play.jks`
y copiada en el portapapeles. El guion no manda nada a internet, no guarda la contraseña y, si ya
hay una clave, no la cambia: la comprueba y la copia otra vez.

| Si sale | Qué hacer |
|---|---|
| «404: Not Found» | El guion aún no está en `main`. Usa los comandos sueltos de abajo |
| «Falta Java» | Cierra PowerShell, ábrelo otra vez y repite. Si sigue, repite la instalación de Java |
| «Las dos contraseñas no son iguales» | No se ha creado nada: repite la segunda línea |
| «Esa no es la contraseña de esta clave» | Ya había una clave: escribe la contraseña de entonces |

### Crear la clave con comandos sueltos

Hace lo mismo sin el guion:

```powershell
New-Item -ItemType Directory -Force "$HOME\teleteca-clave"
cd "$HOME\teleteca-clave"
if (Test-Path play.jks) { "YA HAY UNA CLAVE: no sigas" } else { keytool -genkeypair -keystore play.jks -alias play -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Teleteca IPTV" }
```

Pide la contraseña dos veces. Aquí no se ve nada al escribir: es normal. Si escribes una ñ o un acento, falla con
«Password is not ASCII»: repite el comando con otra. Para comprobarla y copiarla:

```powershell
keytool -list -keystore play.jks -alias play
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\teleteca-clave\play.jks")) | Set-Clipboard
```

El primero pide la contraseña y tiene que enseñar `PrivateKeyEntry` y una huella. El segundo no enseña nada.

### Guardarla en GitHub

En [los secretos del repositorio](https://github.com/aaronballes/reproductor-iptv/settings/secrets/actions),
con «New repository secret», crea estos dos:

| Name | Secret |
|---|---|
| `PLAY_JKS_BASE64` | Ctrl+V (un texto muy largo de letras y números) |
| `PLAY_JKS_CLAVE` | La contraseña que has inventado |

GitHub no vuelve a enseñar un secreto. Si uno está mal, entra en él y escríbelo de nuevo.

**Comprueba que están bien:** en [Actions › Comprobar la clave de Google Play](https://github.com/aaronballes/reproductor-iptv/actions/workflows/clave-play.yml),
pulsa «Run workflow» dos veces. En menos de un minuto sale en verde con la misma huella que viste en tu ordenador,
o en rojo diciendo qué corregir. No publica nada. (Aparece cuando este cambio está en `main`.)

### Copia de seguridad

Copia `play.jks` a un USB y guarda la contraseña en un gestor de contraseñas o en papel. **No los subas al
repositorio ni los mandes por chat.** Si se pierde la clave, Google deja
[cambiarla por otra](https://support.google.com/googleplay/android-developer/answer/9842756); mientras tanto no
se pueden subir versiones.

## 4. Sacar el paquete firmado

1. En [Actions › App Fire TV (APK)](https://github.com/aaronballes/reproductor-iptv/actions/workflows/apk.yml),
   pulsa «Run workflow» sobre `main`. Tarda unos tres minutos. **También publica una versión nueva para los Fire TV.**
2. Entra en esa compilación. El resumen dice «Firmado: se puede subir a Google Play», con la versión y la huella.
   Si dice «Sin firmar», faltan los secretos del paso 3.
3. Abajo, en «Artifacts», descarga `google-play-firmado-1.N` (hay que haber entrado en GitHub). Es un zip: haz clic
   derecho, «Extraer todo», y dentro está `teleteca-google-play-1.N.aab`, que es lo que se sube. GitHub lo borra a los 90 días.

El número de versión es el de la compilación y Google no admite repetirlo. «Re-run» usa el mismo número: si
esa versión ya se subió, lanza una compilación nueva con «Run workflow».

## 5. Prueba interna

No necesita los 12 probadores ni la ficha terminada. Admite hasta 100 personas.

1. En Play Console, **Crear aplicación**: nombre «Teleteca IPTV», paquete `es.teleteca.app` (**no se puede
   cambiar después**), idioma español (España), aplicación, gratis, tu correo de contacto y las declaraciones.
2. **Probar y publicar › Pruebas › Pruebas internas**. En «Testers», crea una lista de correos con el tuyo
   (el de la cuenta de Google del móvil) y guárdala.
3. Crea una versión, sube el `.aab`, deja que Google cree la clave de firma de la app y publícala. Los avisos en
   amarillo no impiden publicarla; los errores en rojo sí.
4. Copia el enlace para participar, ábrelo en el móvil, acepta e instala desde Google Play. La primera vez el
   enlace [puede tardar unas horas](https://support.google.com/googleplay/android-developer/answer/9845334).

Si al subirlo dice que la clave no es la correcta, es que la primera versión se subió con otra: hay que pedir el
cambio de clave de subida, no crear otra app.

## 6. Premium

1. En **Monetizar con Play › Productos › Productos de pago único**, crea uno con el identificador exacto
   `premium`. El nombre y la descripción están en [`ficha.md`](google-play/ficha.md). Ponle una
   [opción de compra](https://support.google.com/googleplay/android-developer/answer/16430488) de tipo «Comprar», el
   precio con impuestos (la propuesta es 4,99 €, como en Amazon) y pulsa **Activar**. La app lee el precio de ahí.
2. Si pregunta si es «Contenido digital» o «Servicio»: como contenido digital no hay derecho a devolución en la UE;
   como servicio, el comprador tiene 14 días. Google aconseja
   [«Servicio» si hay dudas](https://support.google.com/googleplay/android-developer/answer/10463498). La app
   admite devoluciones: quita Premium sola.
3. Para comprar sin pagar, añade los correos de los probadores en **Gestionar cuenta › Ajustes de las aplicaciones
   de Play › Monetización › Pruebas de licencia**
   ([ayuda](https://support.google.com/googleplay/android-developer/answer/6062777)). Tu cuenta ya lo está. En la
   ventana de pago tiene que poner que es una compra de prueba: si no lo pone, **no compres**.

## 7. Prueba cerrada y publicación

1. **Ficha**: los textos están en [`google-play/ficha.md`](google-play/ficha.md). Las imágenes se generan
   con `npm run build -w apps/web` y `node scripts/play-imagenes.cjs carpeta`.
2. **Contenido de la aplicación**: las respuestas están en [`google-play/formularios.md`](google-play/formularios.md).
3. **Android TV**: en la configuración avanzada, pestaña «Formatos» (Form factors), añade Android TV. Necesita
   el banner y una captura de tele, y Google la revisa aparte. No hace falta un canal propio para la tele: vale el
   mismo paquete. Si te ofrece «canal dedicado», no lo marques, que
   [no tiene vuelta atrás](https://support.google.com/googleplay/android-developer/answer/13295490).
4. **Prueba cerrada**: las cuentas personales creadas después del 13 de noviembre de 2023 necesitan
   [12 personas apuntadas durante 14 días seguidos](https://support.google.com/googleplay/android-developer/answer/14151465).
   Quien se sale y vuelve a entrar empieza de cero. Apunta a 15 o más, por si alguna falla. Quien está en la prueba
   interna [no puede estar en la cerrada](https://support.google.com/googleplay/android-developer/answer/9845334)
   hasta que se salga de la interna.
5. **Producción**: después se pide el acceso con un cuestionario (respuestas preparadas en
   [`lista.md`](google-play/lista.md)). Google suele contestar en 7 días o menos.

## Fechas de Google que nos afectan

| Desde | Qué pide | Cómo estamos |
|---|---|---|
| 1-02-2027 | Las cuentas antiguas tienen que haber [declarado si son comerciantes](https://support.google.com/googleplay/android-developer/answer/17594752) | La tuya es nueva: se declara al crearla |
| 15-02-2027 | [Reducir el código](https://support.google.com/googleplay/android-developer/answer/18852573) en las apps con más de 10 MB de DEX | **Pendiente**: la app lleva unos 17 MB sin reducir. Cada compilación avisa mientras siga así |
| Abril de 2027 | [Plegables](https://developer.android.com/blog/posts/google-play-adaptive-quality-standards): llenar la pantalla sin franjas, no perder lo que se hace al girar o plegar, y 3 capturas de plegable | Pendiente de probar. El reproductor fuerza el horizontal |
| Agosto de 2027 | [Apuntar a Android 17](https://developer.android.com/blog/posts/google-play-adaptive-quality-standards) (API 37) | Pendiente: ahora apunta a Android 16, que es [lo que se pide hoy](https://support.google.com/googleplay/android-developer/answer/11926878). Con la 37 habrá que [declarar el uso de la red local](https://support.google.com/googleplay/android-developer/answer/18100766) |
| 2027, sin día | [Verificación de desarrollador](https://developer.android.com/developer-verification/guides): en los móviles y tabletas certificados costará más instalar apps sin registrar | La de Google Play [la registra Google](https://support.google.com/googleplay/android-developer/answer/16984799). La de Downloader se podrá registrar en Play Console. Que no afecte a los Fire TV, sin confirmar |

## Cómo está hecho

- `apps/android/app/src/play` y `src/descarga`: lo que cambia entre las dos (`Actualizador.java` y `Premium.java`).
- `apps/web/src/premium.ts` y `Premium.tsx`: qué se bloquea y la ventana de compra. Para bloquear algo se
  llama a `conPremium('motivo')`.
- `apps/android/comprobar.sh`: en cada compilación comprueba que la de Play no lleva el permiso para
  instalar apps, que apunta al Android que pide Google y que vale para teles. `comprobar-aab.sh` mira el paquete
  que se sube: versión, permisos y firma.
- `apps/android/clave-play.sh`: comprueba la clave de los secretos antes de compilar. Si se crea la clave con otro
  nombre que no sea `play`, va en un tercer secreto, `PLAY_JKS_ALIAS`.
- La prueba cuenta desde que se instala: desinstalar y volver a instalar la reinicia.
- Quien pide la devolución pierde Premium cuando Google lleva 3 días diciendo que no hay compra (así un fallo suelto
  de la tienda no se lo quita a quien sí pagó).
