// Imágenes de la ficha de Google Play (capturas de tele, móvil y tableta, gráfico destacado y banner,
// en español y, con «en-» delante, en inglés) y,
// con «amazon» detrás, las de la tienda de Amazon (tele en español y en inglés, icono y fondo).
// Uso: npm run build -w apps/web && node scripts/play-imagenes.cjs carpeta [amazon]
// (necesita Playwright con Chromium, el mismo de las pruebas).
// Google no admite canales ni carátulas de otros: todo lo que sale aquí es inventado.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');

const raiz = path.join(__dirname, '..');
const dist = path.join(raiz, 'apps/web/dist');
const salida = path.resolve(process.argv[2] || 'imagenes-play');
const paraAmazon = process.argv[3] === 'amazon';
fs.mkdirSync(salida, { recursive: true });

const PROVEEDOR = 'http://ejemplo.test';
const COLORES = [['#0ea5e9', '#1e3a8a'], ['#f97316', '#7f1d1d'], ['#22c55e', '#134e4a'], ['#a855f7', '#312e81'],
  ['#eab308', '#7c2d12'], ['#ec4899', '#4c1d95'], ['#14b8a6', '#1e293b'], ['#6366f1', '#0f172a']];
let CANALES = [
  ['Canal Sol', 'General', 'Mañanas al sol', 'Noticias del mediodía'],
  ['Norte Noticias', 'Noticias', 'Informativo de la mañana', 'La entrevista'],
  ['Órbita Deportes', 'Deportes', 'Resumen de la jornada', 'Tertulia deportiva'],
  ['Cine Faro', 'Cine', 'La casa del acantilado', 'Tarde de aventuras'],
  ['Mundo Azul', 'Documentales', 'Vida bajo el hielo', 'Bosques lejanos'],
  ['Peque Luna', 'Infantil', 'Los exploradores', 'Cuentos para dormir'],
  ['Ritmo Uno', 'Música', 'Conciertos en directo', 'Clásicos de siempre'],
  ['Cocina Abierta', 'Estilo de vida', 'Recetas de temporada', 'Pan en casa'],
];
let PELIS = ['El último faro', 'Marea alta', 'La ruta del viento', 'Noche en Orión', 'Verano sin mapas', 'El relojero', 'Bosque de cristal', 'Kilómetro cero'];
let SERIES = ['Puerto Niebla', 'Los del quinto', 'Código Lince', 'Tierra de sal', 'Medianoche', 'La academia', 'Isla Norte', 'Señales'];

// La ficha principal de Amazon es en inglés: el mismo contenido inventado, traducido.
let GENEROS_PELIS = ['Aventuras', 'Drama', 'Ciencia ficción'];
let GENEROS_SERIES = ['Misterio', 'Comedia', 'Drama'];
let ARGUMENTO = 'La farera de una isla sin nombre recibe una señal que nadie más puede ver. Una historia inventada para enseñar la ficha de la app.';
function enIngles() {
  CANALES = [
    ['Sun Channel', 'General', 'Sunny Mornings', 'Midday News'],
    ['North News', 'News', 'Morning Report', 'The Interview'],
    ['Orbit Sports', 'Sports', 'Matchday Highlights', 'Sports Talk'],
    ['Lighthouse Movies', 'Movies', 'The House on the Cliff', 'Adventure Afternoon'],
    ['Blue World', 'Documentaries', 'Life Under the Ice', 'Distant Forests'],
    ['Little Moon', 'Kids', 'The Explorers', 'Bedtime Stories'],
    ['Rhythm One', 'Music', 'Live Concerts', 'All-Time Classics'],
    ['Open Kitchen', 'Lifestyle', 'Seasonal Recipes', 'Homemade Bread'],
  ];
  PELIS = ['The Last Lighthouse', 'High Tide', 'The Wind Route', 'North of Orion', 'Summer Without Maps', 'The Watchmaker', 'Glass Forest', 'Kilometre Zero'];
  SERIES = ['Fog Harbour', 'The Fifth Floor', 'Lynx Code', 'Land of Salt', 'Midnight', 'The Academy', 'North Island', 'Signals'];
  GENEROS_PELIS = ['Adventure', 'Drama', 'Science fiction'];
  GENEROS_SERIES = ['Mystery', 'Comedy', 'Drama'];
  ARGUMENTO = 'The keeper of a nameless island’s lighthouse receives a signal nobody else can see. A made-up story to show the app’s detail page.';
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
// Cartel inventado: degradado, unas formas y el título.
function cartel(i, titulo) {
  const [a, b] = COLORES[i % COLORES.length];
  const lineas = titulo.split(' ').reduce((l, p) => {
    if (l.length && (l[l.length - 1] + ' ' + p).length <= 11) l[l.length - 1] += ` ${p}`;
    else l.push(p);
    return l;
  }, []);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600" viewBox="0 0 400 600">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
<rect width="400" height="600" fill="url(#g)"/><circle cx="${120 + (i * 47) % 180}" cy="170" r="${70 + (i * 13) % 40}" fill="#fff" opacity=".25"/>
<path d="M0 ${380 - (i * 17) % 60}L130 ${290 + (i * 23) % 50}L250 400L330 330L400 390V600H0z" fill="#000" opacity=".3"/>
${lineas.map((x, n) => `<text x="30" y="${560 - (lineas.length - 1 - n) * 52}" font-family="Inter,'DejaVu Sans',sans-serif" font-weight="700" font-size="46" fill="#fff">${esc(x)}</text>`).join('')}</svg>`;
}
const logoCanal = (i, n) => `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" rx="40" fill="${COLORES[i % 8][0]}"/>
<text x="100" y="130" text-anchor="middle" font-family="Inter,'DejaVu Sans',sans-serif" font-weight="700" font-size="88" fill="#fff">${n.split(' ').map((x) => x[0]).join('').slice(0, 2)}</text></svg>`;

const categorias = () => [...new Set(CANALES.map((c) => c[1]))];
const vods = (nombres, base, tipo) => nombres.map((name, i) => ({
  name, category_id: String(base + (i % 3)), [tipo === 'vod' ? 'stream_id' : 'series_id']: base * 10 + i,
  [tipo === 'vod' ? 'stream_icon' : 'cover']: `${PROVEEDOR}/${tipo}/${i}.svg`, container_extension: 'mp4', rating: '7.8',
  [tipo === 'vod' ? 'added' : 'last_modified']: String(Math.floor(Date.now() / 1000) - i * 86400),
}));
const generos = (base, n) => n.map((category_name, i) => ({ category_id: String(base + i), category_name }));

function responder(url) {
  const u = new URL(url);
  let m;
  if ((m = u.pathname.match(/^\/canal\/(\d+)\.svg$/))) return ['image/svg+xml', logoCanal(+m[1], CANALES[+m[1]][0])];
  if ((m = u.pathname.match(/^\/(vod|serie)\/(\d+)\.svg$/))) {
    return ['image/svg+xml', cartel(+m[2] + (m[1] === 'vod' ? 0 : 3), (m[1] === 'vod' ? PELIS : SERIES)[+m[2]])];
  }
  if (u.pathname === '/xmltv.php') {
    const h = (ms) => `${new Date(ms).toISOString().replace(/[-:T]/g, '').slice(0, 14)} +0000`;
    const ini = Date.now() - 35 * 60000;
    return ['application/xml', `<tv>${CANALES.map((c, i) => `<channel id="c${i}"><display-name>${esc(c[0])}</display-name></channel>`).join('')}${
      CANALES.map((c, i) => [c[2], c[3]].map((p, n) =>
        `<programme start="${h(ini + n * 5400000 - i * 240000)}" stop="${h(ini + (n + 1) * 5400000 - i * 240000)}" channel="c${i}"><title>${esc(p)}</title></programme>`).join('')).join('')}</tv>`];
  }
  const cats = categorias();
  const json = {
    get_live_categories: () => generos(1, cats),
    get_live_streams: () => CANALES.map((c, i) => ({ stream_id: 100 + i, name: c[0], stream_icon: `${PROVEEDOR}/canal/${i}.svg`, category_id: String(1 + cats.indexOf(c[1])), epg_channel_id: `c${i}` })),
    get_vod_categories: () => generos(20, GENEROS_PELIS),
    get_vod_streams: () => vods(PELIS, 20, 'vod'),
    get_series_categories: () => generos(30, GENEROS_SERIES),
    get_series: () => vods(SERIES, 30, 'serie'),
    get_vod_info: () => ({ info: { movie_image: `${PROVEEDOR}/vod/0.svg`, releasedate: '2024-05-10', duration_secs: 6480, rating: '7.8', genre: GENEROS_PELIS[0],
      plot: ARGUMENTO }, movie_data: {} }),
  }[u.searchParams.get('action')];
  return ['application/json', JSON.stringify(json ? json() : { user_info: { auth: 1, max_connections: '1', active_cons: '0', allowed_output_formats: ['m3u8'] } })];
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/json' };
const servidor = http.createServer((req, res) => {
  const f = path.join(dist, req.url === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(dist) || !fs.existsSync(f)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

(async () => {
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  const web = `http://127.0.0.1:${servidor.address().port}/`;
  const navegador = await chromium.launch();

  const abrir = async (tele, viewport, escala, locale = 'es-ES') => {
    const p = await (await navegador.newContext({ viewport, deviceScaleFactor: escala, isMobile: !tele, hasTouch: !tele, serviceWorkers: 'block', locale })).newPage();
    await p.addInitScript(({ esTele, host }) => {
      window.IPTVNativo = {
        reproducir: () => {}, actualizacion: () => '', actualizar: () => {}, esTele: () => esTele, tienda: () => true,
        premium: () => JSON.stringify({ comprado: true, hasta: 0, precio: '', pendiente: false, error: '' }),
      };
      localStorage.setItem('iptv.fuente', JSON.stringify({ kind: 'xtream', host, user: 'demo', pass: 'demo', m3u: '' }));
    }, { esTele: tele, host: PROVEEDOR });
    await p.route('**/nativo/get?**', (r) => {
      const [contentType, body] = responder(new URL(r.request().url()).searchParams.get('u'));
      return r.fulfill({ contentType, body });
    });
    await p.route(`${PROVEEDOR}/**`, (r) => {
      const [contentType, body] = responder(r.request().url());
      return r.fulfill({ contentType, body });
    });
    await p.goto(web);
    await p.waitForSelector('.home-novedades img');
    return p;
  };
  const foto = async (p, nombre) => {
    await p.waitForLoadState('networkidle');
    await p.waitForTimeout(400);
    await p.screenshot({ path: path.join(salida, `${nombre}.png`) });
  };
  const recorrido = async (p, pre) => {
    await foto(p, `${pre}-1-inicio`);
    await p.click('.home-tile-live');
    await p.waitForSelector('.channels .prog-title');
    await foto(p, `${pre}-2-directo`);
    await p.click('.home-btn');
    await p.click('.home-novedades .home-card');
    await p.waitForSelector('dialog.ficha h2');
    await foto(p, `${pre}-3-ficha`);
    await p.click('.ficha-cerrar');
    await p.click('.home-btn');
    await p.click('.home-search');
    await p.waitForSelector('input');
    await p.keyboard.type('no');
    await p.waitForTimeout(800);
    await foto(p, `${pre}-4-buscar`);
  };
  await recorrido(await abrir(true, { width: 1280, height: 720 }, 1.5), 'tele'); // 1920×1080
  const movilYTableta = async (pre = '', locale) => {
    await recorrido(await abrir(false, { width: 360, height: 640 }, 3, locale), `${pre}movil`); // 1080×1920
    await recorrido(await abrir(false, { width: 1280, height: 720 }, 1.5, locale), `${pre}tableta`); // 1920×1080
  };
  if (!paraAmazon) await movilYTableta();

  // Gráfico destacado (1024×500) y banner de la tele (1280×720), sin transparencia.
  const icono = (f, cambiar = (x) => x) =>
    `data:image/svg+xml;base64,${Buffer.from(cambiar(fs.readFileSync(path.join(raiz, 'apps/web/public/iconos', f), 'utf8'))).toString('base64')}`;
  // Amazon: icono de la tele (sin transparencia), fondo de la ficha (sin letras: Amazon pone encima
  // las suyas a la izquierda) e iconos del producto Premium.
  const imagenesAmazon = async () => {
    const hacer = async (nombre, width, height, html, omitBackground = false) => {
      const p = await navegador.newPage({ viewport: { width, height } });
      await p.setContent(`<body style="margin:0">${html}</body>`);
      await p.waitForLoadState('networkidle');
      await p.screenshot({ path: path.join(salida, `${nombre}.png`), omitBackground });
      await p.close();
    };
    await hacer('icono-tele', 1280, 720, `<div style="height:720px;display:flex;align-items:center;justify-content:center;background:#ff6b2c">
      <img src="${icono('logo.svg')}" width="420" height="420"><img src="${letras}" width="660" style="margin-left:36px"></div>`);
    await hacer('fondo', 1920, 1080, `<div style="height:1080px;position:relative;overflow:hidden;background:linear-gradient(100deg,#160d0a 35%,#7a2f12 75%,#ff6b2c)">
      <img src="${icono('logo.svg')}" width="760" height="760" style="position:absolute;right:120px;top:160px"></div>`);
    for (const lado of [114, 512]) {
      await hacer(`premium-${lado}`, lado, lado, `<img src="${icono('logo.svg')}" width="${lado}" height="${lado}" style="display:block">`, true);
    }
  };
  // Mismos colores que el banner de scripts/iconos.cjs: naranja y «IPTV» en oscuro.
  const letras = icono('nombre.svg', (x) => x.replace('#ff8a55', '#3a1606'));
  enIngles();
  await recorrido(await abrir(true, { width: 1280, height: 720 }, 1.5, 'en-US'), 'en-tele');
  if (paraAmazon) await imagenesAmazon();
  else await movilYTableta('en-', 'en-US');
  const [es, en] = ['Tu lista, en el móvil y en la tele', 'Your list, on your phone and TV'];
  for (const [nombre, width, height, logo, ancho, lema] of paraAmazon ? [] : [
    ['grafico-destacado', 1024, 500, 300, 520, es], ['banner-tele', 1280, 720, 400, 640, es],
    ['en-grafico-destacado', 1024, 500, 300, 520, en], ['en-banner-tele', 1280, 720, 400, 640, en]]) {
    const p = await navegador.newPage({ viewport: { width, height } });
    await p.setContent(`<body style="margin:0;height:${height}px;display:flex;align-items:center;justify-content:center;
      background:#ff6b2c;color:#3a1606;font-family:Inter,'DejaVu Sans',Arial,sans-serif">
      <img src="${icono('logo.svg')}" width="${logo}" height="${logo}"><div style="margin-left:${logo / 12}px">
      <img src="${letras}" width="${ancho}" style="display:block"><div style="font-size:${ancho / 19}px;font-weight:600;margin-top:${ancho / 26}px">${lema}</div></div></body>`);
    await p.screenshot({ path: path.join(salida, `${nombre}.png`) });
  }
  if (!paraAmazon) fs.copyFileSync(path.join(raiz, 'apps/web/public/iconos/icono-512.png'), path.join(salida, 'icono-512.png'));
  await navegador.close();
  servidor.close();
  console.log(`Imágenes en ${salida}`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
