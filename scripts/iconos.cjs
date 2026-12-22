// Genera todos los iconos PNG a partir de apps/web/public/iconos/logo.svg.
// Uso: node scripts/iconos.cjs  (necesita Playwright con Chromium, el mismo de las pruebas).
// El SVG tiene un fondo (#fondo) y un dibujo (#dibujo): para los iconos que el sistema
// recorta (adaptable de Android, Apple) el fondo va a sangre y el dibujo algo más pequeño.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const raiz = path.join(__dirname, '..');
const svg = fs.readFileSync(path.join(raiz, 'apps/web/public/iconos/logo.svg'), 'utf8');
const web = (f) => path.join(raiz, 'apps/web/public/iconos', f);
const play = (f) => path.join(raiz, 'apps/android/app/src/play/res', f);
const res = (f) => path.join(raiz, 'apps/android/app/src/main/res', f);

// Variante del SVG: sin esquinas redondeadas y con el dibujo reducido a `escala`.
function aSangre(escala) {
  const m = (1 - escala) * 256;
  return svg
    .replace(/(<rect id="fondo"[^>]*?) rx="[^"]*"/, '$1')
    .replace(/<g id="dibujo"( transform="([^"]*)")?>/, (_, __, t) =>
      `<g transform="translate(${m} ${m}) scale(${escala})"><g id="dibujo"${t ? ` transform="${t}"` : ''}>`)
    .replace('</svg>', '</g></svg>');
}
const uri = (s) => 'data:image/svg+xml;base64,' + Buffer.from(s).toString('base64');

const iconos = [
  [web('favicon.png'), 64, svg],
  [web('icono-192.png'), 192, svg],
  [web('icono-512.png'), 512, svg],
  [web('icono-adaptable-512.png'), 512, aSangre(0.78)],
  [web('apple-touch-icon.png'), 180, aSangre(0.86)],
  [res('mipmap-xhdpi/ic_launcher.png'), 96, svg],
  [res('mipmap-xxhdpi/ic_launcher.png'), 144, svg],
  // Versión de Google Play: icono adaptable (Android enseña solo los dos tercios del centro).
  [play('drawable-xxxhdpi/ic_launcher_completo.png'), 432, aSangre(0.6)],
];

(async () => {
  const navegador = await chromium.launch();
  const pagina = await navegador.newPage({ deviceScaleFactor: 1 });
  for (const [destino, lado, s] of iconos) {
    await pagina.setViewportSize({ width: lado, height: lado });
    await pagina.setContent(`<body style="margin:0;background:transparent"><img src="${uri(s)}" width="${lado}" height="${lado}" style="display:block"></body>`);
    await pagina.screenshot({ path: destino, omitBackground: true });
  }
  // Banner de la Fire TV (320×180): fondo oscuro, logo y nombre.
  await pagina.setViewportSize({ width: 320, height: 180 });
  await pagina.setContent(`<body style="margin:0;width:320px;height:180px;display:flex;align-items:center;justify-content:center;
    background:linear-gradient(135deg,#17233f,#2a1d5c);color:#fff;font-family:Inter,'DejaVu Sans',Arial,sans-serif">
    <img src="${uri(svg)}" width="88" height="88"><div style="margin-left:14px;font-size:25px;font-weight:700;line-height:1.1">Reproductor<br>IPTV</div></body>`);
  await pagina.screenshot({ path: res('drawable-xhdpi/banner.png') });
  await navegador.close();
  console.log('Iconos generados.');
})();
