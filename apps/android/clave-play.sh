#!/usr/bin/env bash
# Saca de los secretos la clave de subida de Google Play y comprueba que sirve ANTES de compilar, para que
# un secreto mal copiado dé un aviso claro y no un error de Gradle. No enseña nunca la clave ni la contraseña.
# Uso: PLAY_JKS_BASE64=… PLAY_JKS_CLAVE=… [PLAY_JKS_ALIAS=play] clave-play.sh destino.jks
# Sin ninguno de los dos secretos no hace nada (el paquete sale sin firmar). Si todo va bien, escribe la
# huella SHA-256 del certificado, que es pública.
set -euo pipefail
destino=${1:?falta el archivo de destino}
base64=${PLAY_JKS_BASE64:-}
export PLAY_JKS_CLAVE=${PLAY_JKS_CLAVE:-}
alias=${PLAY_JKS_ALIAS:-play}
export LC_ALL=C
falla() { echo "::error title=Clave de Google Play::$1" >&2; exit 1; }

if [ -z "$base64" ] && [ -z "$PLAY_JKS_CLAVE" ]; then exit 0; fi
[ -n "$base64" ] || falla "Está el secreto PLAY_JKS_CLAVE pero falta PLAY_JKS_BASE64. Créalo, o borra el otro para compilar sin firmar."
[ -n "$PLAY_JKS_CLAVE" ] || falla "Está el secreto PLAY_JKS_BASE64 pero falta PLAY_JKS_CLAVE (la contraseña de la clave)."

umask 077
# Al pegar se cuelan saltos de línea o espacios: no estorban.
tr -d ' \r\n\t' <<<"$base64" | base64 -d >"$destino" 2>/dev/null \
  || falla "PLAY_JKS_BASE64 no se ha copiado entero o no es lo que hay que pegar. Vuelve a copiarlo y actualiza el secreto."

# keytool lee la contraseña de la variable: así no sale en la lista de procesos ni en el registro.
if ! lista=$(keytool -list -v -keystore "$destino" -storepass:env PLAY_JKS_CLAVE 2>&1); then
  if grep -qiE 'password was incorrect|password verification failed' <<<"$lista"; then
    falla "La contraseña de PLAY_JKS_CLAVE no es la de esta clave. Escríbela otra vez en el secreto, sin espacios ni saltos de línea."
  fi
  falla "PLAY_JKS_BASE64 no contiene un archivo de clave (play.jks) válido. Vuelve a copiarlo y actualiza el secreto."
fi
if ! datos=$(keytool -list -v -keystore "$destino" -storepass:env PLAY_JKS_CLAVE -alias "$alias" 2>&1); then
  falla "En el archivo de la clave no hay ninguna que se llame como dice PLAY_JKS_ALIAS. Lo normal es «play»: pon eso o borra ese secreto."
fi
# Firmar algo es la única forma de saber que la contraseña vale también para la clave de dentro.
keytool -certreq -keystore "$destino" -storepass:env PLAY_JKS_CLAVE -alias "$alias" >/dev/null 2>&1 </dev/null \
  || falla "La clave no se puede usar para firmar: la contraseña de dentro es distinta de la del archivo. Crea la clave como dice docs/google-play.md."

huella=$(sed -n 's/^.*SHA256: *//p' <<<"$datos" | head -1)
publica=$(keytool -list -v -keystore "$(dirname "$0")/app/firma.jks" -storepass reproductor-iptv 2>/dev/null | sed -n 's/^.*SHA256: *//p' | head -1)
[ -n "$huella" ] || falla "No se ha podido leer la huella de la clave."
[ "$huella" != "$publica" ] || falla "Es la clave firma.jks, que está a la vista en el repositorio. Para Google Play hace falta una clave propia."
# Google pide RSA de 2048 bits o más (support.google.com/googleplay/android-developer/answer/9842756) y que
# no caduque antes del 22 de octubre de 2033 (developer.android.com/studio/publish/app-signing).
bits=$(sed -n 's/^Subject Public Key Algorithm: *\([0-9]*\)-bit RSA.*/\1/p' <<<"$datos" | head -1)
[ "${bits:-0}" -ge 2048 ] || falla "Google pide una clave RSA de 2048 bits o más. Crea otra como dice docs/google-play.md."
fin=$(sed -n 's/^Valid from: .* until: //p' <<<"$datos" | head -1)
[ "$(date -d "$fin" +%s)" -gt "$(date -d '2033-10-23' +%s)" ] || falla "La clave caduca antes de lo que pide Google (octubre de 2033). Crea otra como dice docs/google-play.md."
echo "$huella"
