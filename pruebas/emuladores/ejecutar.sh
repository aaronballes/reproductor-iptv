#!/usr/bin/env bash
# Prueba el APK en un emulador de Android: lo arranca, instala la app, pasa recorrido.mjs y guarda
# registros y fotos en $SALIDA. Uso: ejecutar.sh app.apk imagen-del-sistema [dispositivo]
# Necesita ANDROID_HOME con la imagen ya descargada, ffmpeg y Node 22. Ver LEEME.md.
set -u
cd "$(dirname "$0")/../.."
apk=$1 imagen=$2 aparato=${3:-}
export SALIDA=${SALIDA:-/tmp/emulador} ADB="$ANDROID_HOME/platform-tools/adb" ANDROID_AVD_HOME=/tmp/avd
herramientas="$ANDROID_HOME/cmdline-tools/latest/bin"
mkdir -p "$SALIDA" "$ANDROID_AVD_HOME"
echo no | "$herramientas/avdmanager" create avd -f -n prueba -k "$imagen" ${aparato:+-d "$aparato"} >/dev/null || exit 1
# La clave de adb tiene que existir antes de arrancar: si no, la tele con Android 14 rechaza la conexión.
"$ADB" start-server 2>/dev/null
"$ANDROID_HOME/emulator/emulator" -avd prueba -port 5554 -no-window -no-audio -no-boot-anim -no-snapshot \
  -gpu swiftshader_indirect -memory "${MEMORIA:-4096}" -cores 4 >"$SALIDA/emulador.log" 2>&1 &
pids=($!)
trap 'kill "${pids[@]}" 2>/dev/null' EXIT
timeout 180 "$ADB" wait-for-device || { "$ADB" devices; tail "$SALIDA/emulador.log"; exit 1; }
for _ in $(seq 100); do [ "$("$ADB" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break; sleep 2; done
"$ADB" root >/dev/null; sleep 3; "$ADB" wait-for-device
[ "$("$ADB" shell id -u | tr -d '\r')" = 0 ] && export ROOT=1
"$ADB" logcat -G 16M
"$ADB" logcat -b all -v threadtime >"$SALIDA/logcat.txt" 2>/dev/null & pids+=($!)
"$ADB" shell settings put secure immersive_mode_confirmations confirmed
"$ADB" shell settings put global stay_on_while_plugged_in 7

# Recién arrancado, Android abre y reinicia cosas por su cuenta (lanzador, tienda, WebView): se le
# deja terminar. Con ESPERA=0 se prueba sin esperar.
sleep "${ESPERA:-60}"
timeout 200 "$ADB" install -r -g "$apk" || exit 1

node pruebas/proveedor-falso.mjs >"$SALIDA/proveedor.log" 2>&1 & pids+=($!)
export PROVEEDOR=$!
"$ADB" reverse tcp:4010 tcp:4010
for _ in $(seq 60); do curl -s -o /dev/null http://127.0.0.1:4010/list.m3u && break; sleep 0.5; done

timeout "${LIMITE:-1200}" node pruebas/emuladores/recorrido.mjs
fallo=$?
"$ADB" shell dumpsys activity exit-info es.teleteca.app >"$SALIDA/salidas.txt" 2>&1
"$ADB" shell dumpsys meminfo es.teleteca.app >"$SALIDA/memoria.txt" 2>&1
"$ADB" shell 'cat /proc/meminfo; dumpsys webviewupdate' >"$SALIDA/sistema.txt" 2>&1
sleep 1
bash pruebas/emuladores/resumen.sh "$SALIDA"
exit $fallo
