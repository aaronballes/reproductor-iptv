#!/usr/bin/env bash
# Lo importante de los registros: fallos de la app, procesos cerrados y qué pantalla ha ido delante.
d=$1
echo "== Fallos de la app (FATAL, ANR, página caída)"
grep -aE "FATAL EXCEPTION|ANR in|am_crash|am_anr|Render process|RenderProcessGone|Fatal signal" -A12 "$d/logcat.txt" | grep -aE "teleteca|reproductor|FATAL|chromium|WebView|am_crash|am_anr|Fatal signal" | cut -c1-260 | head -40
echo "== Procesos: app, WebView y avisos de memoria"
grep -aE "am_(proc_start|proc_died|proc_bound|kill|low_memory)|lowmemorykiller|WebViewUpdate|am_uid_stopped|Killing [0-9]+|Force stopping" "$d/logcat.txt" | grep -avE "Timing|SystemServiceManager" | grep -aE "teleteca|webview|WebView|low_memory|lowmemorykiller|Force stopping" | cut -c1-240 | head -40
echo "== Android ha cerrado la app: lo último de su proceso"
grep -a "am_kill.*es\.teleteca" "$d/logcat.txt" | sed 's/.*am_kill *: *\[[0-9]*,\([0-9]*\),.*/\1/' | head -3 | while read -r p; do
  echo "-- proceso $p"
  grep -aE "^[0-9-]+ [0-9:.]+ +$p |am_kill.*,$p," "$d/logcat.txt" | grep -a -B60 "am_kill.*,$p," | cut -c1-240
done
echo "== Pantalla delante"
grep -aE "wm_set_resumed_activity|am_set_resumed_activity|wm_finish_activity|am_finish_activity|wm_create_activity|ActivityTaskManager: START" "$d/logcat.txt" | cut -c1-240 | head -60
echo "== Por qué se ha cerrado la app otras veces"
grep -aE "reason=|description=|timestamp=" "$d/salidas.txt" | head -20
