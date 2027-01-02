#!/usr/bin/env bash
# Compila, arranca un proveedor falso y dos servidores (Xtream con cuentas, M3U abierto)
# y pasa la prueba de navegador (e2e.cjs). A la vez, con su propio proveedor y sus servidores
# (Xtream y uno sin lista), pasa mejoras.cjs. Necesita ffmpeg y Playwright con Chromium.
set -euo pipefail
cd "$(dirname "$0")/.."
export NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost
tmp=$(mktemp -d)
pids=()
trap 'kill "${pids[@]}" 2>/dev/null || true; rm -rf "$tmp"' EXIT

node pruebas/traducciones.cjs
# Los cobros (Google Play y Amazon) contra tiendas de mentira, si hay Java.
if command -v javac >/dev/null 2>&1; then
  bash pruebas/premium.sh >"$tmp/premium-java.txt" || { cat "$tmp/premium-java.txt"; exit 1; }
  cat "$tmp/premium-java.txt"
fi
npm run build >/dev/null
# Listas, guías y conexiones, sin navegador (con sus propios puertos: 5210 y 5211).
node pruebas/servidor.mjs
node pruebas/teles-antiguas.cjs
node pruebas/proveedor-falso.mjs >"$tmp/proveedor.log" 2>&1 & pids+=($!)
env -u IPTV_M3U_URL DATA_DIR="$tmp/a" PORT=3100 ADMIN_USER=admin ADMIN_PASSWORD=adminadmin \
  IPTV_XTREAM_HOST=http://127.0.0.1:4010 IPTV_XTREAM_USER=u IPTV_XTREAM_PASS=p \
  node apps/server/dist/index.js >"$tmp/xtream.log" 2>&1 & pids+=($!)
env -u IPTV_XTREAM_HOST -u ADMIN_PASSWORD -u APP_PASSWORD DATA_DIR="$tmp/b" PORT=3101 \
  IPTV_M3U_URL=http://127.0.0.1:4010/list.m3u \
  node apps/server/dist/index.js >"$tmp/m3u.log" 2>&1 & pids+=($!)

env FAKE_PORT=4020 node pruebas/proveedor-falso.mjs >"$tmp/proveedor2.log" 2>&1 & pids+=($!)
env -u IPTV_M3U_URL DATA_DIR="$tmp/c" PORT=3110 ADMIN_USER=admin ADMIN_PASSWORD=adminadmin \
  IPTV_XTREAM_HOST=http://127.0.0.1:4020 IPTV_XTREAM_USER=u IPTV_XTREAM_PASS=p \
  node apps/server/dist/index.js >"$tmp/xtream2.log" 2>&1 & pids+=($!)
env -u IPTV_XTREAM_HOST -u IPTV_M3U_URL DATA_DIR="$tmp/d" PORT=3111 ADMIN_USER=admin ADMIN_PASSWORD=adminadmin \
  node apps/server/dist/index.js >"$tmp/vacio.log" 2>&1 & pids+=($!)

# «Compartir en la wifi»: el servidor de la app de Android (Java normal, sin Android), si hay Java.
puertos="4010 3100 3101 4020 3110 3111"
if command -v javac >/dev/null 2>&1; then
  # Cortes y reconexión del reproductor de Android.
  javac -nowarn -d "$tmp/reconexion" apps/android/app/src/main/java/es/reproductor/iptv/Reconexion.java pruebas/PruebaReconexion.java
  java -Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 -cp "$tmp/reconexion" es.reproductor.iptv.PruebaReconexion
  javac -nowarn -d "$tmp/java" apps/android/app/src/main/java/es/reproductor/iptv/ServidorWifi.java apps/android/app/src/main/java/es/reproductor/iptv/Mando.java apps/android/app/src/main/java/es/reproductor/iptv/Textos.java apps/android/app/src/main/java/es/reproductor/iptv/Idiomas.java apps/android/app/src/main/java/es/reproductor/iptv/TeleCercana.java apps/android/app/src/main/java/es/reproductor/iptv/BuscarTeles.java pruebas/PruebaWifi.java 2>/dev/null
  export WIFI_PUERTO=3102 WIFI_MOTOR=3199 WIFI_PIN=2468
  java -cp "$tmp/java" es.reproductor.iptv.PruebaWifi "$WIFI_PUERTO" apps/web/dist "http://127.0.0.1:$WIFI_MOTOR/" "$WIFI_PIN" \
    >"$tmp/wifi.log" 2>&1 & pids+=($!)
  puertos="$puertos $WIFI_PUERTO"
fi

for port in $puertos; do
  for _ in $(seq 50); do
    curl -s -o /dev/null "http://127.0.0.1:$port/" && break
    sleep 0.2
  done
done
export NODE_PATH="${NODE_PATH:-$(npm root -g)}"
node pruebas/mejoras.cjs >"$tmp/mejoras.txt" 2>&1 & mejoras=$!
node pruebas/premium.cjs >"$tmp/premium.txt" 2>&1 & premium=$!
fallo=0
node pruebas/e2e.cjs || fallo=1
wait "$mejoras" || fallo=1
cat "$tmp/mejoras.txt"
wait "$premium" || fallo=1
cat "$tmp/premium.txt"
[ "$fallo" = 0 ] || { tail -n 20 "$tmp"/*.log; exit 1; }
