#!/usr/bin/env bash
# Prueba los dos Premium.java (Google Play y Amazon) tal cual están, contra tiendas de mentira
# (pruebas/premium-falso). Necesita javac; no se compra nada. Lo lanza probar.sh.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
src=${PREMIUM_SRC:-apps/android/app/src}
fallo=0
for tienda in play:Play amazon:Amazon; do
  carpeta=${tienda%%:*} clase=PruebaPremium${tienda##*:}
  if ! javac -nowarn -encoding UTF-8 -d "$tmp/$carpeta" -sourcepath "pruebas/premium-falso:$src/$carpeta/java:$src/tienda/java:$src/main/java" \
    "pruebas/$clase.java" 2>"$tmp/javac.txt"; then cat "$tmp/javac.txt"; exit 1; fi
  java -Dstdout.encoding=UTF-8 -cp "$tmp/$carpeta" "es.reproductor.iptv.$clase" 2>/dev/null || fallo=1
done
exit $fallo
