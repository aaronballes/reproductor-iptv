set -u
export ANDROID_AVD_HOME=/tmp/avd; mkdir -p /tmp/avd /tmp/v
B=$ANDROID_HOME/cmdline-tools/latest/bin
yes | $B/sdkmanager "system-images;android-34;default;x86_64" emulator platform-tools >/dev/null 2>&1
echo no | $B/avdmanager create avd -n t -k "system-images;android-34;default;x86_64" -d pixel_5 >/dev/null
$ANDROID_HOME/emulator/emulator -avd t -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect >/tmp/emu.log 2>&1 &
adb=$ANDROID_HOME/platform-tools/adb
timeout 400 $adb wait-for-device
for i in $(seq 100); do [ "$($adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break; sleep 3; done
$adb root; sleep 4; $adb wait-for-device
cd /tmp/v
printf '1\n00:00:00,000 --> 00:01:50,000\nDEFAULT ENGLISH\n' > en.srt
printf '1\n00:00:00,000 --> 00:01:50,000\nSUBTITULO ESPANOL\n' > es.srt
mk(){ ffmpeg -loglevel error -y -f lavfi -i color=c=0x224466:s=640x360:r=10 -f lavfi -i sine=330 -i en.srt -i es.srt -t 120 -map 0:v -map 1:a -map 2 $2 -c:v libx264 -profile:v baseline -pix_fmt yuv420p -g 10 -c:a aac -c:s srt -metadata:s:a:0 language=spa -metadata:s:s:0 language=eng $3 -disposition:s:0 default $1; }
mk uno.mkv "" ""
mk dos.mkv "-map 3" "-metadata:s:s:1 language=spa"
python3 -m http.server 8099 >/dev/null 2>&1 &
abrir(){ # subtitulos archivo
  $adb shell am force-stop es.reproductor.iptv
  local d="{\"live\":false,\"start\":0,\"startAt\":0,\"voz\":\"es\",\"subtitulos\":\"$1\",\"items\":[{\"id\":\"a\",\"name\":\"Prueba\",\"src\":\"x\",\"kind\":\"file\",\"url\":\"http://10.0.2.2:8099/$2\",\"hls\":false},{\"id\":\"b\",\"name\":\"Dos\",\"src\":\"y\",\"kind\":\"file\",\"url\":\"http://10.0.2.2:8099/$2\",\"hls\":false}]}"
  $adb shell "am start -n es.reproductor.iptv/.PlayerActivity --es datos '$d'"
  sleep 14
}
foto(){ $adb exec-out screencap -p > /tmp/$1.png; ffmpeg -loglevel error -y -i /tmp/$1.png -vf scale=800:-1 -q:v 8 /tmp/$1.jpg; echo "FOTO $1 $(base64 -w0 /tmp/$1.jpg)"; }
grep -n "DATOS =" $GITHUB_WORKSPACE/apps/android/app/src/main/java/es/reproductor/iptv/PlayerActivity.java
$adb install -r /tmp/nuevo.apk
$adb shell settings put secure immersive_mode_confirmations confirmed
abrir "es" dos.mkv; foto con
$adb shell input tap 1170 300; sleep 1; $adb shell input tap 2123 997; sleep 2; foto lista
$adb shell uiautomator dump /sdcard/u.xml; $adb shell cat /sdcard/u.xml > u.xml
b=$(grep -oE 'text="[^"]*(Sin subt|No subt)[^>]*bounds="[^"]*"' u.xml | grep -oE '[0-9]+,[0-9]+' | tr ',\n' '  '); echo "BOUNDS $b"
set -- $b; $adb shell input tap $((($1+$3)/2)) $((($2+$4)/2)); sleep 6; foto quitados
$adb logcat -d | grep -A15 "FATAL EXCEPTION" | head -40
exit 0
