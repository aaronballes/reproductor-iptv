#!/usr/bin/env bash
# Comprueba el paquete de Google Play (.aab), el mismo que se sube: contenido, versión, permisos y firma.
# Uso: comprobar-aab.sh paquete.aab bundletool.jar versión [huella SHA-256 con la que tiene que ir firmado]
# Sin huella tiene que ir sin firmar. Si hay GITHUB_STEP_SUMMARY, deja ahí un resumen para leerlo desde el móvil.
set -euo pipefail
aab=$1 bundletool=$2 version=$3 huella=${4:-}
aqui=$(cd "$(dirname "$0")" && pwd)
export LC_ALL=C.UTF-8
fallos=0
ok() { # ok "texto" orden…
  local texto=$1; shift
  if "$@" >/dev/null; then echo "✓ $texto"; else echo "::error::Falla: $texto"; fallos=1; fi
}
con() { grep -qE -- "$1" <<<"$manifiesto"; }
sin() { ! grep -qE -- "$1" <<<"$manifiesto"; }

ok 'AAB: bundletool lo da por válido' java -jar "$bundletool" validate --bundle="$aab"
manifiesto=$(java -jar "$bundletool" dump manifest --bundle="$aab")
archivos=$(unzip -l "$aab")

ok 'AAB: identificador es.teleteca.app' con ' package="es\.teleteca\.app"'
ok "AAB: número de versión $version" con " android:versionCode=\"$version\""
ok "AAB: nombre de versión 1.$version" con " android:versionName=\"1\.$version\""
ok 'AAB: destino Android 16 (API 36)' con ' android:targetSdkVersion="36"'
ok 'AAB: no es una versión de depuración' sin ' android:debuggable="true"'
ok 'AAB: aparece en el inicio de Android TV' con 'android\.intent\.category\.LEANBACK_LAUNCHER'
ok 'AAB: lleva la interfaz' grep -q ' base/assets/index\.html$' <<<"$archivos"
ok 'AAB: sin código nativo' test -z "$(grep '\.so$' <<<"$archivos")"

# Una librería nueva puede traer permisos sin avisar. Si cambia la lista, hay que repasar los formularios de
# Play Console (docs/google-play/formularios.md) antes de subirlo, y luego cambiarla aquí.
esperados='android.permission.ACCESS_NETWORK_STATE
android.permission.ACCESS_WIFI_STATE
android.permission.CHANGE_WIFI_MULTICAST_STATE
android.permission.FOREGROUND_SERVICE
android.permission.FOREGROUND_SERVICE_SPECIAL_USE
android.permission.INTERNET
android.permission.POST_NOTIFICATIONS
android.permission.READ_EXTERNAL_STORAGE
android.permission.RECEIVE_BOOT_COMPLETED
android.permission.WAKE_LOCK
android.permission.WRITE_EXTERNAL_STORAGE
com.android.vending.BILLING
es.teleteca.app.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION'
permisos=$(grep -o '<uses-permission[^>]*>' <<<"$manifiesto" | sed -n 's/.*android:name="\([^"]*\)".*/\1/p' | sort -u)
ok 'AAB: los permisos son los declarados' test "$permisos" = "$esperados"
diff <(echo "$esperados") <(echo "$permisos") | sed -n 's/^< /  falta: /p;s/^> /  sobra: /p' || true

# Firma. «jarsigner -verify» comprueba que cada archivo sigue como se firmó.
sha() { sed -n 's/^.*SHA256: *//p' | head -1; }
publica=$(keytool -list -v -keystore "$aqui/app/firma.jks" -storepass reproductor-iptv 2>/dev/null | sha)
firmado=$(keytool -printcert -jarfile "$aab" 2>/dev/null | sha || true)
verificacion=$(jarsigner -verify "$aab" 2>/dev/null || true)
entero() { grep -q '^jar verified' <<<"$verificacion"; }
if [ -n "$huella" ]; then
  ok 'AAB: firmado, y sin tocar después' entero
  ok 'AAB: la firma es la de tu clave de subida' test "$firmado" = "$huella"
  ok 'AAB: la firma no es la pública del repositorio' test "$firmado" != "$publica"
  estado='**Firmado: se puede subir a Google Play.**'
else
  ok 'AAB: sin firmar, porque no hay clave en los secretos' test -z "$firmado"
  estado='**Sin firmar: Google Play no lo acepta.** Es lo normal en las propuestas de cambios y mientras no estén los secretos (docs/google-play.md, paso 3).'
fi

# Desde el 15-02-2027 Google pide reducir el código a las apps con más de 10 MB de DEX
# (support.google.com/googleplay/android-developer/answer/18852573).
dex=$(awk '$4 ~ /^base\/dex\/.*\.dex$/ {t += $1} END {printf "%.1f", t / 1048576}' <<<"$archivos")
echo "Código (DEX): $dex MB"
aviso=''
if awk "BEGIN {exit !($dex > 10)}" && ! grep -q 'com\.android\.tools\.build\.obfuscation/proguard\.map' <<<"$archivos"; then
  aviso="Lleva $dex MB de código sin reducir. Desde el 15 de febrero de 2027 Google puede limitar las apps que pasan de 10 MB sin reducirlo."
  echo "::warning title=Código sin reducir::$aviso"
fi

[ "$fallos" = 0 ] || estado='**No lo subas: hay comprobaciones que fallan.** Están en el registro de la compilación.'
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "## Paquete de Google Play: versión 1.$version"
    echo
    echo "$estado"
    echo
    echo '| Dato | Valor |'
    echo '|---|---|'
    echo '| Identificador | `es.teleteca.app` |'
    echo "| Número de versión | $version |"
    echo "| Tamaño | $(du -h "$aab" | cut -f1) |"
    echo "| Código (DEX) | $dex MB |"
    echo "| Huella SHA-256 de la firma | ${firmado:-sin firmar} |"
    echo "| Permisos | $(sed 's/.*\.//' <<<"$permisos" | paste -sd, | sed 's/,/, /g') |"
    if [ -n "$aviso" ]; then echo; echo "Aviso: $aviso"; fi
  } >>"$GITHUB_STEP_SUMMARY"
fi
exit $fallos
