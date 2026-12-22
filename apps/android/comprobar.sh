#!/usr/bin/env bash
# Comprueba los APK ya hechos: que la versión de Google Play cumple lo que pide la tienda y que la
# de Downloader sigue pudiéndose actualizar sola. Uso: comprobar.sh descarga.apk play.apk
set -euo pipefail
aapt=$(ls -d "${ANDROID_HOME:?falta el SDK de Android}"/build-tools/*/aapt2 | sort -V | tail -1)
fallos=0
# ok "texto" si|no archivo patrón — «si» exige que aparezca el patrón y «no» que no aparezca.
ok() {
  local hay=no
  grep -qE "$4" <<<"$3" && hay=si
  if [ "$hay" = "$2" ]; then echo "✓ $1"; else
    echo "::error::$1. $(grep -E "$4" <<<"$3" | head -3 | tr '\n' ' ')"
    fallos=1
  fi
}
descarga=$("$aapt" dump badging "$1")
play=$("$aapt" dump badging "$2")

ok 'Downloader: mismo identificador de siempre' si "$descarga" "^package: name='es\.reproductor\.iptv'"
ok 'Downloader: puede instalar versiones nuevas' si "$descarga" 'REQUEST_INSTALL_PACKAGES'
ok 'Downloader: mantiene Android 14 como destino' si "$descarga" "^targetSdkVersion:'34'"
ok 'Play: identificador propio' si "$play" "^package: name='es\.reproductoriptv\.app'"
ok 'Play: sin permiso para instalar apps' no "$play" 'REQUEST_INSTALL_PACKAGES'
ok 'Play: destino Android 16 (API 36)' si "$play" "^targetSdkVersion:'36'"
ok 'Play: puede cobrar con Google Play' si "$play" 'com\.android\.vending\.BILLING'
ok 'Downloader: sin cobros' no "$descarga" 'com\.android\.vending\.BILLING'
ok 'Play: aparece en el inicio de Android TV' si "$play" '^leanback-launchable-activity'
ok 'Play: lleva banner para la tele' si "$("$aapt" dump xmltree --file AndroidManifest.xml "$2")" 'android:banner\(0x[0-9a-f]+\)=@0x7f'
# (screen.landscape no cuenta: todas las teles la tienen.)
ok 'Play: no exige pantalla táctil, wifi ni otra pieza que falte en teles' no "$play" \
  "uses(-implied)?-feature: name='android\.hardware\.(touchscreen|wifi|telephony|camera|location|microphone|screen\.portrait)'"
# Con código nativo habría que cumplir además los 64 bits y las páginas de 16 KB.
ok 'Las dos: sin código nativo' no "$(unzip -l "$1"; unzip -l "$2")" 'lib/.*\.so$'
ok 'Play: sin rastro del actualizador' no "$(unzip -p "$2" 'classes*.dex' | strings)" 'releases/latest/download'
exit $fallos
