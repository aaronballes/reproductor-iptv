#!/usr/bin/env bash
# Instala el Reproductor IPTV en una Raspberry Pi (Raspberry Pi OS de 64 bits) para que
# arranque solo al encenderla, y la publica con Tailscale Funnel en una dirección https fija
# que se abre desde cualquier aparato y cualquier wifi.
# Uso, desde la carpeta del proyecto:  bash raspberry/instalar.sh
# Se puede repetir sin problema: lo que ya está hecho se salta.
set -euo pipefail
cd "$(dirname "$0")/.."
CARPETA="$(pwd)"
USUARIO="$(id -un)"

paso() { printf '\n=== %s ===\n' "$1"; }
falla() { printf '\n%s\n' "$1" >&2; exit 1; }

[ "$USUARIO" = root ] && falla "Ejecútalo con tu usuario normal, sin sudo: ya pedirá la contraseña cuando haga falta."
[ "$(uname -m)" = aarch64 ] || falla "Hace falta Raspberry Pi OS de 64 bits (este sistema es $(uname -m)). Vuelve a grabar la tarjeta eligiendo la versión de 64 bits."

paso "1/5 Programas necesarios (git, ffmpeg)"
sudo apt-get update
sudo apt-get install -y git ffmpeg curl ca-certificates

paso "2/5 Node.js 22"
# Hace falta la 22.9 o superior; Debian trae una más antigua, así que se usa NodeSource.
if ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=9)?0:1)' 2>/dev/null; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
else
  echo "Ya está instalado Node.js $(node -v)."
fi

paso "3/5 La aplicación"
# La primera vez pregunta la contraseña de administrador y los datos del proveedor.
node iniciar.mjs --preparar
mkdir -p data
# Detrás de Tailscale Funnel la app debe fiarse de la IP que este le pasa.
grep -q '^TRUST_PROXY=' .env || printf '\n# Va detrás de Tailscale Serve en este mismo equipo.\nTRUST_PROXY=1\n' >> .env
PUERTO="$(sed -n 's/^PORT=\([0-9]*\).*/\1/p' .env | head -n1)"
PUERTO="${PUERTO:-3000}"

paso "4/5 Arranque automático"
sed -e "s|@USUARIO@|$USUARIO|g" -e "s|@CARPETA@|$CARPETA|g" -e "s|@NODE@|$(command -v node)|g" raspberry/reproductor-iptv.service \
  | sudo tee /etc/systemd/system/reproductor-iptv.service >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable reproductor-iptv
sudo systemctl restart reproductor-iptv
for _ in $(seq 30); do
  curl -s -o /dev/null "http://127.0.0.1:$PUERTO/" && break
  sleep 1
done
curl -s -o /dev/null "http://127.0.0.1:$PUERTO/" \
  || falla "La app no ha arrancado. Mira qué pasa con:  journalctl -u reproductor-iptv -n 50"
echo "La app funciona y arrancará sola cada vez que se encienda la Raspberry."

paso "5/5 Tailscale"
command -v tailscale >/dev/null || curl -fsSL https://tailscale.com/install.sh | sh
if ! tailscale status >/dev/null 2>&1; then
  echo "Abre en el móvil o el PC el enlace que sale abajo y entra con tu cuenta de Tailscale."
  sudo tailscale up
fi
# Funnel publica https://<nombre>.<tu-red>.ts.net en internet: se abre desde cualquier aparato
# y cualquier wifi sin instalar nada en él. La primera vez puede pedir activarlo con un enlace.
echo "Si sale un enlace para activar Funnel, ábrelo en el PC o el móvil y acepta."
if ! sudo tailscale funnel --bg "$PUERTO"; then
  falla "Tailscale no ha podido publicar la app. Activa «HTTPS Certificates» en
https://login.tailscale.com/admin/dns, acepta Funnel si te lo pide y vuelve a ejecutar este instalador."
fi

NOMBRE="$(tailscale status --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).Self.DNSName.replace(/\.$/,"")))')"
IP_CASA="$(hostname -I | awk '{print $1}')"
paso "Listo"
echo "Desde cualquier aparato y cualquier wifi: https://$NOMBRE"
echo "Desde la wifi de esta casa (también):     http://$IP_CASA:$PUERTO"
echo "Para actualizar la app más adelante:      bash raspberry/actualizar.sh"
