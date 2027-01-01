// Imágenes de la ficha de Google Play (móvil, tableta, tele, icono, gráfico destacado y banner, en español y,
// con «en-» delante, en inglés) y, con «amazon» detrás, las de la tienda de Amazon (tele en los dos
// idiomas, icono y fondo). Por qué son estas y en este orden: docs/aso.md.
// Uso: npm run build -w apps/web && node scripts/play-imagenes.cjs carpeta [amazon]
// (necesita Playwright con Chromium, el mismo de las pruebas).
// Google no admite canales ni carátulas de otros: todo lo que sale aquí es inventado. La interfaz es la de
// verdad; lo único que se finge es lo que pone Android: el vídeo del canal en pequeño y la tele de la wifi.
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
// Siempre la misma hora: así las guías salen llenas y las capturas no cambian de una vez a otra.
const AHORA = Date.parse('2027-01-15T21:12:00+01:00');
// Nombre, categoría y lo que echa, empezando por lo de ahora.
let CANALES = [
  ['Canal Sol', 'General', 'La noche contigo', 'Noticias', 'Cine en casa', 'Madrugada'],
  ['Norte Noticias', 'Noticias', 'La entrevista', 'Informativo', 'El debate', 'Resumen del día'],
  ['Mundo Azul', 'Documentales', 'Vida bajo el hielo', 'Bosques lejanos', 'El río más largo', 'Volcanes'],
  ['Órbita Deportes', 'Deportes', 'Resumen de la jornada', 'Tertulia deportiva', 'Grandes finales', 'Montaña viva'],
  ['Cine Faro', 'Cine', 'La casa del acantilado', 'Noche de aventuras', 'El último tren', 'Cortos'],
  ['Peque Luna', 'Infantil', 'Los exploradores', 'Cuentos para dormir', 'Canciones', 'Nanas'],
  ['Ritmo Uno', 'Música', 'Conciertos en directo', 'Clásicos de siempre', 'Jazz de noche', 'Sesión larga'],
  ['Cocina Abierta', 'Estilo de vida', 'Recetas de temporada', 'Pan en casa', 'Mercados', 'De cuchara'],
  ['Historia Viva', 'Documentales', 'Ciudades perdidas', 'Castillos', 'La ruta de la seda', 'Inventos'],
  ['Serie Norte', 'Series', 'Puerto Niebla', 'Los del quinto', 'Tierra de sal', 'Señales'],
  ['Campo y Mar', 'Estilo de vida', 'Huertos urbanos', 'Pueblos de costa', 'Caminos', 'La vendimia'],
  ['Canal Luna', 'General', 'Gente corriente', 'Concurso de palabras', 'Última hora', 'Teletienda'],
];
let PELIS = ['El último faro', 'Marea alta', 'La ruta del viento', 'Noche en Orión', 'Verano sin mapas', 'El relojero', 'Bosque de cristal', 'Kilómetro cero',
  'La última ola', 'Cumbre blanca', 'Planeta Lira', 'Luces de ciudad', 'La guardiana', 'Viento norte', 'El paso helado', 'Nova'];
let SERIES = ['Puerto Niebla', 'Los del quinto', 'Código Lince', 'Tierra de sal', 'Medianoche', 'La academia', 'Isla Norte', 'Señales'];
let GENEROS_PELIS = ['Aventuras', 'Drama', 'Ciencia ficción'];
let GENEROS_SERIES = ['Misterio', 'Comedia', 'Drama'];
let ARGUMENTO = 'La farera de una isla sin nombre recibe una señal que nadie más puede ver. Para entenderla tendrá que apagar la luz por primera vez.';
let PERFILES = ['Ana', 'Leo', 'Abuela'];
let BUSQUEDA = 'no';
// Titular de cada captura del móvil: corto y por encima de la pantalla (ver docs/aso.md). «*»: es de Premium.
let TITULARES = {
  directo: 'Tus canales, con lo que echan ahora',
  inicio: 'Directo, películas y series de tu lista',
  guia: '*Guía de todos los canales',
  mando: '*Tu móvil, mando de la tele',
  ficha: 'Elige idioma y subtítulos',
  buscar: 'Busca en todo a la vez',
  perfiles: '*Un perfil para cada uno',
};
function enIngles() {
  CANALES = [
    ['Sun Channel', 'General', 'The Evening Show', 'News at Ten', 'Movie Night', 'Late Hours'],
    ['North News', 'News', 'The Interview', 'News Report', 'The Debate', 'Day in Review'],
    ['Blue World', 'Documentaries', 'Life Under the Ice', 'Distant Forests', 'The Longest River', 'Volcanoes'],
    ['Orbit Sports', 'Sports', 'Matchday Highlights', 'Sports Talk', 'Great Finals', 'Mountain Life'],
    ['Lighthouse Movies', 'Movies', 'The House on the Cliff', 'Adventure Night', 'The Last Train', 'Short Films'],
    ['Little Moon', 'Kids', 'The Explorers', 'Bedtime Stories', 'Songs', 'Lullabies'],
    ['Rhythm One', 'Music', 'Live Concerts', 'All-Time Classics', 'Night Jazz', 'Long Session'],
    ['Open Kitchen', 'Lifestyle', 'Seasonal Recipes', 'Homemade Bread', 'Markets', 'Slow Cooking'],
    ['Living History', 'Documentaries', 'Lost Cities', 'Castles', 'The Silk Road', 'Inventions'],
    ['Northern Series', 'Series', 'Fog Harbor', 'The Fifth Floor', 'Land of Salt', 'Signals'],
    ['Land and Sea', 'Lifestyle', 'City Gardens', 'Coastal Towns', 'Trails', 'Harvest Time'],
    ['Moon Channel', 'General', 'Everyday People', 'Word Quiz', 'Last Call', 'Night Shop'],
  ];
  PELIS = ['The Last Lighthouse', 'High Tide', 'The Wind Route', 'North of Orion', 'Summer Without Maps', 'The Watchmaker', 'Glass Forest', 'Mile Zero',
    'The Last Wave', 'White Summit', 'Planet Lyra', 'City Lights Out', 'The Keeper', 'North Wind', 'The Frozen Pass', 'Nova'];
  SERIES = ['Fog Harbor', 'The Fifth Floor', 'Lynx Code', 'Land of Salt', 'Midnight', 'The Academy', 'North Island', 'Signals'];
  GENEROS_PELIS = ['Adventure', 'Drama', 'Science fiction'];
  GENEROS_SERIES = ['Mystery', 'Comedy', 'Drama'];
  ARGUMENTO = 'The keeper of a nameless island’s lighthouse receives a signal nobody else can see. To understand it, she must turn off the light for the first time.';
  PERFILES = ['Anna', 'Leo', 'Grandma'];
  BUSQUEDA = 'nor';
  TITULARES = {
    directo: 'Your channels, with what’s on now',
    inicio: 'Live TV, movies and series from your list',
    guia: '*A guide to all your channels',
    mando: '*Your phone is the TV remote',
    ficha: 'Choose language and subtitles',
    buscar: 'Search everything at once',
    perfiles: '*A profile for each person',
  };
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
// Lo que se «ve» en el canal y en el gráfico destacado: un paisaje de hielo inventado.
const ESCENA = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900">
<defs><linearGradient id="c" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#0b1f4b"/><stop offset=".6" stop-color="#1f6f9c"/><stop offset="1" stop-color="#f7b58a"/></linearGradient>
<linearGradient id="m" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#2b7fa6"/><stop offset=".25" stop-color="#0e4a74"/><stop offset="1" stop-color="#04152e"/></linearGradient>
<linearGradient id="h" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#6fc3de" stop-opacity=".75"/><stop offset="1" stop-color="#0e4a74" stop-opacity="0"/></linearGradient>
<filter id="b" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="26"/></filter></defs>
<rect width="1600" height="540" fill="url(#c)"/>
<g filter="url(#b)" fill="none" stroke-linecap="round"><path d="M-50 190C300 60 520 300 860 150S1400 60 1700 170" stroke="#4ade80" stroke-width="58" opacity=".55"/><path d="M-50 260C320 150 620 360 980 220S1450 160 1700 240" stroke="#22d3ee" stroke-width="40" opacity=".45"/></g>
<circle cx="1290" cy="395" r="58" fill="#ffe9cf"/>
${Array.from({ length: 46 }, (_, i) => `<circle cx="${(i * 397) % 1600}" cy="${(i * 131) % 300}" r="${1 + (i % 3)}" fill="#fff" opacity="${0.35 + (i % 4) * 0.15}"/>`).join('')}
<path d="M0 520L140 440L260 490L420 400L560 500L700 455L860 520H0zM1010 520L1180 455L1290 500L1430 430L1600 500V540H1010z" fill="#14507a" opacity=".75"/>
<rect y="520" width="1600" height="380" fill="url(#m)"/>
<path d="M470 524L560 300L640 250L700 170L790 290L870 320L990 524z" fill="#e8f8ff"/><path d="M700 170L790 290L770 524H990L870 320L790 290z" fill="#9fd6ea"/><path d="M560 300L640 250L610 400L640 524H470z" fill="#c9ecf7"/><path d="M640 250L700 170L690 330L610 400z" fill="#fff"/>
<path d="M440 530L560 760L690 850L820 790L1010 530z" fill="url(#h)"/>
<path d="M1130 548L1180 470L1230 500L1290 548z" fill="#dff4fb"/><path d="M1230 500L1290 548H1215z" fill="#9fd6ea"/>
<g stroke="#bfe9f5" stroke-width="5" stroke-linecap="round" opacity=".45"><path d="M120 590H300M1080 600H1400M220 650H330M1240 650H1500M60 720H240M1120 730H1260"/></g>
<path d="M214 640C236 590 232 560 186 528C236 528 262 544 274 574C288 544 316 530 364 532C316 562 310 592 330 640z" fill="#04152e"/>
<path d="M170 642C220 626 330 626 378 642" stroke="#dff4fb" stroke-width="7" fill="none" stroke-linecap="round"/></svg>`;
// Dibujos de los carteles inventados: faro, mar, montaña, planeta y ciudad.
const DIBUJOS = [
  '<path d="M0 470Q200 400 400 450V600H0z" fill="#000" opacity=".4"/><path d="M180 430L195 190H245L260 430z" fill="#fff" opacity=".92"/><path d="M190 270H250L253 320H187z" fill="#000" opacity=".3"/><path d="M188 190H252V160H188zM195 160L220 130L245 160z" fill="#1c1917"/><path d="M245 165L400 90V230zM195 165L0 110V215z" fill="#fff6c2" opacity=".4"/>',
  '<circle cx="270" cy="190" r="72" fill="#fff" opacity=".75"/><path d="M0 330Q100 280 200 330T400 330V600H0z" fill="#fff" opacity=".25"/><path d="M0 390Q100 340 200 390T400 390V600H0z" fill="#000" opacity=".3"/><path d="M110 330H230L210 362H130zM165 325V230L220 318z" fill="#fff"/>',
  '<circle cx="110" cy="150" r="48" fill="#fff" opacity=".7"/><path d="M0 430L120 250L210 360L300 210L400 380V600H0z" fill="#000" opacity=".35"/><path d="M300 210L262 274L292 262L312 286L336 270z" fill="#fff" opacity=".9"/><path d="M0 600V450Q200 380 400 470V600z" fill="#000" opacity=".3"/>',
  '<circle cx="210" cy="230" r="104" fill="#fff" opacity=".35"/><ellipse cx="210" cy="230" rx="180" ry="34" fill="none" stroke="#fff" stroke-width="12" opacity=".8" transform="rotate(-18 210 230)"/><g fill="#fff"><circle cx="60" cy="90" r="4"/><circle cx="330" cy="70" r="5"/><circle cx="350" cy="360" r="4"/><circle cx="90" cy="370" r="5"/></g>',
  '<circle cx="290" cy="130" r="42" fill="#fff" opacity=".7"/><path d="M30 600V260H110V600zM125 600V180H215V600zM230 600V300H300V600zM315 600V230H380V600z" fill="#000" opacity=".42"/><g fill="#ffe9a8"><path d="M145 210h18v22h-18zM178 250h18v22h-18zM145 300h18v22h-18zM50 290h16v22H50zM80 340h16v22H80zM250 330h16v22h-16zM335 260h16v22h-16zM335 340h16v22h-16z"/></g>',
];
// Cartel inventado: degradado, un dibujo y el título.
function cartel(i, titulo) {
  const [a, b] = COLORES[i % COLORES.length];
  const lineas = titulo.split(' ').reduce((l, p) => {
    if (l.length && (l[l.length - 1] + ' ' + p).length <= 11) l[l.length - 1] += ` ${p}`;
    else l.push(p);
    return l;
  }, []);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600" viewBox="0 0 400 600">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset=".55" stop-opacity="0"/><stop offset="1" stop-opacity=".55"/></linearGradient></defs>
<rect width="400" height="600" fill="url(#g)"/>${DIBUJOS[i % DIBUJOS.length]}<rect width="400" height="600" fill="url(#s)"/>
${lineas.map((x, n) => `<text x="30" y="${560 - (lineas.length - 1 - n) * 52}" font-family="Inter,'DejaVu Sans',sans-serif" font-weight="700" font-size="46" fill="#fff">${esc(x)}</text>`).join('')}</svg>`;
}
const logoCanal = (i, n) => `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" rx="40" fill="${COLORES[i % 8][0]}"/>
<text x="100" y="130" text-anchor="middle" font-family="Inter,'DejaVu Sans',sans-serif" font-weight="700" font-size="88" fill="#fff">${n.split(' ').map((x) => x[0]).join('').slice(0, 2)}</text></svg>`;

const categorias = () => [...new Set(CANALES.map((c) => c[1]))];
const vods = (nombres, base, tipo) => nombres.map((name, i) => ({
  name, category_id: String(base + (i % 3)), [tipo === 'vod' ? 'stream_id' : 'series_id']: base * 10 + i,
  [tipo === 'vod' ? 'stream_icon' : 'cover']: `${PROVEEDOR}/${tipo}/${i}.svg`, container_extension: 'mp4', rating: String((6.4 + ((i * 7 + base) % 22) / 10).toFixed(1)),
  [tipo === 'vod' ? 'added' : 'last_modified']: String(Math.floor(AHORA / 1000) - i * 86400),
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
    const programas = CANALES.map((c, i) => {
      // Cada canal, con programas de distinta duración, para que se vea una parrilla de verdad.
      let desde = Math.floor(AHORA / 3600000) * 3600000 - [0, 30, 15, 45, 25, 10][i % 6] * 60000;
      return c.slice(2).map((p, n) => {
        const ini = desde;
        desde += [75, 50, 95, 60, 40][(i * 2 + n * 3) % 5] * 60000;
        if (!n && desde < AHORA + 600000) desde = AHORA + 1080000;
        return `<programme start="${h(ini)}" stop="${h(desde)}" channel="c${i}"><title>${esc(p)}</title></programme>`;
      }).join('');
    });
    return ['application/xml', `<tv>${CANALES.map((c, i) => `<channel id="c${i}"><display-name>${esc(c[0])}</display-name></channel>`).join('')}${programas.join('')}</tv>`];
  }
  const cats = categorias();
  const json = {
    get_live_categories: () => generos(1, cats),
    get_live_streams: () => CANALES.map((c, i) => ({ stream_id: 100 + i, name: c[0], stream_icon: `${PROVEEDOR}/canal/${i}.svg`, category_id: String(1 + cats.indexOf(c[1])), epg_channel_id: `c${i}` })),
    get_vod_categories: () => generos(20, GENEROS_PELIS),
    get_vod_streams: () => vods(PELIS, 20, 'vod'),
    get_series_categories: () => generos(30, GENEROS_SERIES),
    get_series: () => vods(SERIES, 30, 'serie'),
    get_vod_info: () => ({ info: { movie_image: `${PROVEEDOR}/vod/0.svg`, releasedate: '2024-05-10', duration_secs: 6480, rating: '8.4', genre: GENEROS_PELIS[0],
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

// Lo que en la app pone Android, para la página: aquí nada se reproduce ni sale a la red.
function puente({ esTele, host, amazon, perfiles, escena }) {
  const tele = { id: 'tele-del-salon', nombre: 'Android TV', estado: '' };
  window.conTele = false;
  const compartir = () => JSON.stringify({ pedido: false, activo: false, direccion: '', pin: '', error: '' });
  window.IPTVNativo = {
    // Se abre el reproductor de Android y se vuelve a la lista: queda apuntado lo que se ha visto.
    reproducir: (json) => {
      const r = JSON.parse(json);
      const { id } = r.items[r.start];
      setTimeout(() => window.iptvNativoCerrado(JSON.stringify({ last: id, progress: r.live ? [] : [{ id, t: 2652, d: 6480, done: false }] })), 50);
    },
    actualizacion: () => '', actualizar: () => {}, esTele: () => esTele, tienda: () => true,
    premium: () => JSON.stringify({ tienda: amazon ? 'amazon' : 'google', comprado: true, hasta: 0, precio: '', pendiente: false, error: '' }),
    estadoCompartir: compartir, compartir, nuevoPin: compartir,
    mandoSoyTele: () => {},
    mandoTeles: () => JSON.stringify({ teles: window.conTele ? [tele] : [] }),
    mandoMandar: (_, orden) => {
      const o = JSON.parse(orden);
      if (o.media) tele.estado = JSON.stringify({ media: o.media, t: 2652, d: 6480, pausa: false });
      return true;
    },
  };
  // El vídeo del canal en pequeño lo pinta Android encima del hueco que le deja la página (Pantallita.java).
  if (esTele) {
    const video = document.createElement('img');
    video.src = escena;
    video.style.cssText = 'position:fixed;display:none;object-fit:contain;background:#000;z-index:9;pointer-events:none';
    let puesto = false;
    let libre = false;
    const pintar = () => (video.style.display = puesto && libre ? 'block' : 'none');
    window.IPTVNativo.pantallita = (json) => {
      puesto = Boolean(json);
      pintar();
    };
    window.IPTVNativo.sitioPantallita = (json) => {
      const s = JSON.parse(json);
      document.body.appendChild(video);
      for (const [css, v, u] of [['left', s.x, 'vw'], ['top', s.y, 'vh'], ['width', s.w, 'vw'], ['height', s.h, 'vh']]) video.style[css] = v * 100 + u;
      libre = !s.tapada;
      pintar();
    };
  }
  localStorage.setItem('iptv.fuente', JSON.stringify({ kind: 'xtream', host, user: 'demo', pass: 'demo', m3u: '' }));
  localStorage.setItem('iptv.perfiles', JSON.stringify(perfiles.map((nombre, color) => ({ id: color ? `p${color}` : 'principal', nombre, color }))));
  if (!sessionStorage.getItem('iptv.perfil')) sessionStorage.setItem('iptv.perfil', 'principal');
}

(async () => {
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  const web = `http://127.0.0.1:${servidor.address().port}/`;
  const navegador = await chromium.launch();
  const dato = (svg) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  const icono = (f, cambiar = (x) => x) => dato(cambiar(fs.readFileSync(path.join(raiz, 'apps/web/public/iconos', f), 'utf8')));
  // Mismos colores que el banner de scripts/iconos.cjs: naranja y «IPTV» en oscuro.
  const letras = icono('nombre.svg', (x) => x.replace('#ff8a55', '#3a1606'));

  const abrir = async (tele, viewport, escala, locale) => {
    const p = await (await navegador.newContext({
      viewport, deviceScaleFactor: escala, isMobile: !tele, hasTouch: !tele, serviceWorkers: 'block', locale, timezoneId: 'Europe/Madrid',
    })).newPage();
    p.setDefaultTimeout(15000);
    await p.clock.setSystemTime(AHORA);
    await p.addInitScript(puente, { esTele: tele, host: PROVEEDOR, amazon: paraAmazon, perfiles: PERFILES, escena: dato(ESCENA) });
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
  /** Una imagen hecha con HTML, del tamaño justo. */
  const hacer = async (nombre, width, height, html, omitBackground = false) => {
    const p = await navegador.newPage({ viewport: { width, height } });
    await p.setContent(`<body style="margin:0;font-family:Inter,'DejaVu Sans',Arial,sans-serif">${html}</body>`);
    await p.waitForLoadState('networkidle');
    await p.screenshot({ path: path.join(salida, `${nombre}.png`), omitBackground });
    await p.close();
  };

  /**
   * Las pantallas de un aparato, en el orden de la ficha. En el móvil llevan un titular encima; en
   * tableta y tele no: Google pide capturas sin texto añadido.
   */
  const recorrido = async (p, pre, aparato) => {
    const fotos = [];
    const foto = async (que) => {
      await p.waitForLoadState('networkidle');
      await p.waitForTimeout(900);
      fotos.push([que, await p.screenshot()]);
    };
    const inicio = () => p.click('.home-btn').then(() => p.waitForSelector('.home-tile-live'));

    // Unos favoritos y una película a medias, puestos como los pondría cualquiera.
    await p.click('.home-tile-live');
    await p.waitForSelector('.channels .prog-title');
    for (const n of [1, 3, 7]) await p.click(`.channels > li:nth-child(${n}) .fav`);
    if (aparato === 'movil') {
      await p.evaluate(() => (document.querySelector('.channels').scrollTop = 0));
      await foto('directo');
    }
    for (const n of [5, 3, 2]) {
      await inicio();
      await p.click(`.home-novedades .home-card:nth-child(${n})`);
      await p.click('.ficha-ver');
      await p.waitForTimeout(600);
    }
    await inicio();
    await p.click('.home-tile-live');
    await p.waitForSelector('.channels .prog-title');
    await p.click('.channels > li:nth-child(3) .channel');
    await p.waitForTimeout(600);
    // En el móvil y la tableta el vídeo lo pone el reproductor de Android a pantalla completa: no es de la página.
    if (aparato === 'tele') await foto('directo');

    await inicio();
    await foto('inicio');
    await p.click('.home-guia');
    await p.waitForSelector('.pa-prog.ahora');
    if (aparato === 'tele') await p.keyboard.press('ArrowDown');
    await foto('guia');
    await inicio();
    await p.click('.home-novedades .home-card');
    await p.waitForSelector('dialog.ficha h2');
    await foto('ficha');
    await p.click('.ficha-cerrar');
    if (aparato === 'tableta') {
      await p.click('.channels.cats > li:first-child .channel');
      await p.waitForSelector('.carteles img');
      await foto('peliculas');
    }
    await inicio();
    await p.click('.home-search');
    await p.waitForSelector('input');
    await p.keyboard.type(BUSQUEDA);
    await p.waitForTimeout(800);
    await foto('buscar');

    await inicio();
    if (aparato !== 'tele') {
      await p.evaluate(() => (window.conTele = true));
      await p.click('.home-tile-movie');
      await p.click('.channels.cats > li:first-child .channel');
      await p.click('.carteles > li:first-child .channel');
      await p.waitForTimeout(5500); // La app mira cada pocos segundos qué teles hay.
      await p.click('.ficha-tele');
      await p.click('.barra-tele-abrir');
      await p.waitForSelector('.mando-barra');
      await foto('mando');
      await p.click('.mando-tele .close');
      await p.click('.barra-tele-abrir');
      await p.click('.mando-parar');
      await p.waitForSelector('.barra-tele', { state: 'detached' });
      await inicio();
    }
    if (aparato !== 'tableta') {
      await p.click('.perfil-btn');
      await p.waitForSelector('.perfil-card');
      await foto('perfiles');
    }
    await p.context().close();

    const orden = ['directo', 'inicio', 'guia', 'mando', 'peliculas', 'ficha', 'buscar', 'perfiles'].filter((q) => fotos.some(([f]) => f === q));
    for (const [que, png] of fotos) {
      const nombre = `${pre}-${orden.indexOf(que) + 1}-${que}`;
      if (aparato !== 'movil') {
        fs.writeFileSync(path.join(salida, `${nombre}.png`), png);
        continue;
      }
      // El titular ocupa menos del 20 % de la imagen; debajo, la pantalla entera.
      const premium = TITULARES[que][0] === '*';
      await hacer(nombre, 1080, 1920, `<div style="height:1920px;overflow:hidden;text-align:center;background:linear-gradient(160deg,#ff6b2c,#c2410c)">
        <div style="height:336px;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:0 70px;color:#fff">
          ${premium ? '<span style="font-size:32px;font-weight:700;background:#3a1606;border-radius:30px;padding:8px 28px;margin-bottom:16px">Premium</span>' : ''}
          <strong style="font-size:${premium ? 68 : 76}px;line-height:1.12;font-weight:800;text-wrap:balance">${TITULARES[que].replace('*', '')}</strong></div>
        <img src="data:image/png;base64,${png.toString('base64')}" style="display:block;margin:0 auto;width:864px;height:1536px;border-radius:36px;box-shadow:0 20px 60px rgba(58,22,6,.55)"></div>`);
    }
  };

  const marca = (width, height, logo, ancho, lema) => `<div style="height:${height}px;display:flex;align-items:center;justify-content:center;background:#ff6b2c;color:#3a1606">
    <img src="${icono('logo.svg')}" width="${logo}" height="${logo}"><div style="margin-left:${logo / 12}px"><img src="${letras}" width="${ancho}" style="display:block">
    ${lema ? `<div style="font-size:${ancho / 19}px;font-weight:600;margin-top:${ancho / 26}px">${lema}</div>` : ''}</div></div>`;

  for (const [pre, locale] of [['', 'es-ES'], ['en-', 'en-US']]) {
    if (pre) enIngles();
    await recorrido(await abrir(true, { width: 1280, height: 720 }, 1.5, locale), `${pre}tele`, 'tele'); // 1920×1080
    if (paraAmazon) continue;
    await recorrido(await abrir(false, { width: 405, height: 720 }, 8 / 3, locale), `${pre}movil`, 'movil'); // 1080×1920
    await recorrido(await abrir(false, { width: 1280, height: 720 }, 1.5, locale), `${pre}tableta`, 'tableta'); // 1920×1080
    const lema = pre ? 'Your list, on your phone and TV' : 'Tu lista, en el móvil y en la tele';
    await hacer(`${pre}banner-tele`, 1280, 720, marca(1280, 720, 400, 640, lema));
    // Google pide que enseñe la app y no repita el icono: el nombre, el lema y una pantalla de verdad.
    const pantalla = fs.readFileSync(path.join(salida, `${pre}tele-1-directo.png`)).toString('base64');
    await hacer(`${pre}grafico-destacado`, 1024, 500, `<div style="height:500px;position:relative;overflow:hidden;background:linear-gradient(120deg,#ff6b2c 45%,#c2410c)">
      <div style="position:absolute;left:500px;top:84px;width:747px;height:356px;overflow:hidden;border-radius:16px;box-shadow:0 16px 50px rgba(58,22,6,.6)"><img src="data:image/png;base64,${pantalla}" style="display:block;width:747px;margin:-50px 0 0 -26px"></div>
      <div style="position:absolute;left:72px;top:150px;width:390px;color:#3a1606"><img src="${letras}" width="390" style="display:block">
      <div style="font-size:33px;line-height:1.25;font-weight:700;margin-top:22px;text-wrap:balance">${lema}</div></div></div>`);
  }
  if (paraAmazon) {
    // Icono de la tele: todo dentro de los 882×448 del centro, lo que Amazon no recorta nunca.
    await hacer('icono-tele', 1280, 720, marca(1280, 720, 330, 510));
    // Fondo: sin letras ni logotipo, con lo importante a la derecha (Amazon escribe a la izquierda).
    await hacer('fondo', 1920, 1080, `<div style="height:1080px;position:relative;overflow:hidden;background:#160d0a">
      <img src="${dato(ESCENA)}" style="position:absolute;right:-490px;top:0;height:1080px"><div style="position:absolute;left:0;top:0;right:0;bottom:0;background:linear-gradient(90deg,#160d0a 26%,rgba(22,13,10,.45) 42%,rgba(22,13,10,0) 56%)"></div></div>`);
    for (const lado of [114, 512]) {
      await hacer(`premium-${lado}`, lado, lado, `<img src="${icono('logo.svg')}" width="${lado}" height="${lado}" style="display:block">`, true);
    }
  } else {
    // Google redondea él las esquinas: el cuadrado va entero. (El
    // píxel redondeado es para que salga un PNG de 32 bits, como piden.)
    await hacer('icono-512', 512, 512, `<div style="background:#ff6b2c;height:512px;border-radius:1px"><img src="${icono('logo.svg')}" width="512" height="512" style="display:block"></div>`, true);
  }
  await navegador.close();
  servidor.close();
  console.log(`Imágenes en ${salida}`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
