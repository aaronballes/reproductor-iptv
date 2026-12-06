#!/usr/bin/env bash
# Convierte una Raspberry pequeña (por ejemplo una Pi Zero 2 W) en un repetidor para la casa
# donde hay una tele que no puede instalar Tailscale (Fire TV con Vega OS).
# La tele abre http://<IP de este repetidor>:3000 por la wifi de esa casa y el repetidor lo
# pasa, por Tailscale, a la app que funciona en la Raspberry principal.
# Uso:  bash repetidor.sh            (pregunta el nombre de la Raspberry principal; normalmente "iptv")
#       bash repetidor.sh iptv
set -euo pipefail
cd "$(dirname "$0")"
PUERTO=3000

paso() { printf '\n=== %s ===\n' "$1"; }
falla() { printf '\n%s\n' "$1" >&2; exit 1; }

[ "$(id -un)" = root ] && falla "Ejecútalo con tu usuario normal, sin sudo: ya pedirá la contraseña cuando haga falta."
[ -f repetidor.service ] || falla "Falta repetidor.service junto a este archivo. Copia los dos a la misma carpeta."

paso "1/3 Programas necesarios"
sudo apt-get update
sudo apt-get install -y socat curl ca-certificates

paso "2/3 Tailscale"
command -v tailscale >/dev/null || curl -fsSL https://tailscale.com/install.sh | sh
if ! tailscale status >/dev/null 2>&1; then
  echo "Abre en el móvil o el PC el enlace que sale abajo y entra con tu cuenta de Tailscale"
  echo "(la misma que en la Raspberry principal)."
  sudo tailscale up
fi

PRINCIPAL="${1:-}"
if [ -z "$PRINCIPAL" ]; then
  read -r -p "Nombre de la Raspberry principal en Tailscale [iptv]: " PRINCIPAL
  PRINCIPAL="${PRINCIPAL:-iptv}"
fi
# Se usa la IP de Tailscale (100.x.y.z): no cambia aunque cambie la de casa.
IP_PRINCIPAL="$(tailscale ip -4 "$PRINCIPAL" 2>/dev/null | head -n1 || true)"
[ -n "$IP_PRINCIPAL" ] || falla "No encuentro «$PRINCIPAL» en tu red de Tailscale. Mira el nombre exacto en
https://login.tailscale.com/admin/machines y vuelve a ejecutar:  bash repetidor.sh NOMBRE"
curl -s -o /dev/null --max-time 15 "http://$IP_PRINCIPAL:$PUERTO/" \
  || falla "La Raspberry principal ($IP_PRINCIPAL) no responde. Comprueba que está encendida y que la app funciona allí."

paso "3/3 Repetidor"
sed -e "s|@PUERTO@|$PUERTO|g" -e "s|@DESTINO@|$IP_PRINCIPAL:$PUERTO|g" repetidor.service \
  | sudo tee /etc/systemd/system/repetidor-iptv.service >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable repetidor-iptv
sudo systemctl restart repetidor-iptv
sleep 2
curl -s -o /dev/null --max-time 15 "http://127.0.0.1:$PUERTO/" \
  || falla "El repetidor no responde. Mira qué pasa con:  journalctl -u repetidor-iptv -n 50"

IP_CASA="$(hostname -I | awk '{print $1}')"
paso "Listo"
echo "En la tele de esta casa abre:   http://$IP_CASA:$PUERTO"
echo "Reserva esa IP para este aparato en el router, para que no cambie (ver la guía)."
