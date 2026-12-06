#!/usr/bin/env bash
# Descarga la última versión del Reproductor IPTV y reinicia el servicio.
# Uso, desde la carpeta del proyecto:  bash raspberry/actualizar.sh
set -euo pipefail
cd "$(dirname "$0")/.."
git pull --ff-only
npm install --no-fund --no-audit
npm run build
sudo systemctl restart reproductor-iptv
echo "Actualizada. Si algo va mal:  journalctl -u reproductor-iptv -n 50"
