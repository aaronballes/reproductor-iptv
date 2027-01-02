// Proveedor IPTV de mentira para probar sin tocar ningún servicio real.
// Sirve una lista M3U, la API de Xtream Codes (usuario "u", contraseña "p") y dos canales
// en directo (HLS y MPEG-TS) que no se acaban, como los de verdad, una película y una serie
// de dos capítulos (mp4 con saltos por rangos, dos voces y subtítulos en dos idiomas), un vídeo
// con audio en dos idiomas y una guía de programación XMLTV con horas relativas al momento en que se pide.
// Con /ocupada?si=1 hace como si la cuenta se estuviera usando en otra casa: rechaza los vídeos.
// Con /unica?si=6 solo deja ver un vídeo a la vez, y tarda 6 s en darse cuenta de que se ha soltado el anterior
// (/unica?si=no lo quita). /pedidos dice qué películas y capítulos se han pedido y si los ha dado.
import http from 'node:http';
import { execFileSync, spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const port = Number(process.env.FAKE_PORT || 4010);
const base = `http://127.0.0.1:${port}`;
// Con otro puerto, otra carpeta: así pueden funcionar dos a la vez.
const root = join(tmpdir(), port === 4010 ? 'iptv-proveedor-falso' : `iptv-proveedor-falso-${port}`);
const live = join(root, 'live', 'u', 'p');
mkdirSync(live, { recursive: true });

// Fuente de imagen y sonido de prueba al ritmo real (-re): así se comporta como un directo,
// que no se acaba nunca y va saliendo poco a poco.
const src = ['-loglevel', 'error', '-re', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440'];
const enc = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '50', '-c:a', 'aac'];

// Canal HLS en directo: lista con solo los últimos segmentos, que se va renovando.
for (const f of readdirSync(live)) rmSync(join(live, f));
const hls = spawn('ffmpeg', ['-y', ...src, ...enc, '-f', 'hls', '-hls_time', '2', '-hls_list_size', '5',
  '-hls_flags', 'delete_segments+temp_file', '-hls_segment_filename', join(live, 'seg%d.ts'), join(live, '101.m3u8')], { stdio: 'inherit' });
const stop = () => { hls.kill('SIGKILL'); process.exit(0); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);

// Canal MPEG-TS en directo: una conexión que no termina mientras el cliente siga conectado.
// Con "corteEn" el proveedor la corta a los pocos segundos, como hacen algunos de verdad.
function liveTs(res, corteEn = 0) {
  res.setHeader('content-type', 'video/mp2t');
  const ff = spawn('ffmpeg', [...src, ...enc, '-f', 'mpegts', 'pipe:1'], { stdio: ['ignore', 'pipe', 'inherit'] });
  ff.stdout.pipe(res);
  res.on('close', () => ff.kill('SIGKILL'));
  if (!corteEn) return;
  // Una vez cierra la conexión y la siguiente la deja abierta pero sin mandar nada más.
  const congela = ++cortes % 2 === 0;
  setTimeout(() => (congela ? ff.stdout.unpipe(res) : res.destroy()), corteEn * 1000);
}
let cortes = 0;

// Con dos voces, como muchas películas de verdad: español (la primera) e inglés.
// Y subtítulos en los dos idiomas a los 1, 12 y 25 segundos.
const peli = join(root, 'pelicula-2voces-subtitulos.mp4');
if (!existsSync(peli)) {
  const srt = (hola) => `1\n00:00:01,000 --> 00:00:03,000\n${hola} uno\n\n2\n00:00:12,000 --> 00:00:14,000\n${hola} doce\n\n` +
    `3\n00:00:25,000 --> 00:00:28,000\n${hola} veinticinco\n`;
  writeFileSync(join(root, 'es.srt'), srt('Hola'));
  writeFileSync(join(root, 'en.srt'), srt('Hello'));
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25',
    '-f', 'lavfi', '-i', 'sine=frequency=330', '-f', 'lavfi', '-i', 'sine=frequency=660',
    '-i', join(root, 'es.srt'), '-i', join(root, 'en.srt'), '-t', '30',
    '-map', '0:v', '-map', '1:a', '-map', '2:a', '-map', '3', '-map', '4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    '-g', '25', '-c:a', 'aac', '-c:s', 'mov_text', '-disposition:s', '0',
    '-metadata:s:a:0', 'language=spa', '-metadata:s:a:1', 'language=eng',
    '-metadata:s:s:0', 'language=spa', '-metadata:s:s:1', 'language=eng',
    '-movflags', '+faststart', peli]);
}

// Vídeo HLS con el audio en dos idiomas (inglés, el de por defecto, y español) para comprobar
// que el reproductor escoge el del idioma de la app. Se sirve en /multiaudio/.
const multi = join(root, 'multiaudio');
if (!existsSync(join(multi, 'master.m3u8'))) {
  mkdirSync(multi, { recursive: true });
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=25',
    '-f', 'lavfi', '-i', 'sine=frequency=440', '-f', 'lavfi', '-i', 'sine=frequency=880', '-t', '30',
    '-map', '0:v', '-map', '1:a', '-map', '2:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-g', '50', '-c:a', 'aac', '-f', 'hls', '-hls_time', '2', '-hls_playlist_type', 'vod', '-master_pl_name', 'master.m3u8',
    '-var_stream_map', 'v:0,agroup:aud a:0,agroup:aud,language:eng,name:en,default:yes a:1,agroup:aud,language:spa,name:es',
    '-hls_segment_filename', join(multi, 's%v_%d.ts'), join(multi, 'p%v.m3u8')]);
}

// Carátula de las fichas de películas y series.
const portada = join(root, 'portada.png');
if (!existsSync(portada)) {
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x2563eb:s=200x300', '-frames:v', '1', portada]);
}

// Película y capítulos: todos son el mismo mp4, servido con rangos como un proveedor real.
function sendMp4(req, res) {
  const movie = latino ? peliLatino() : peli;
  const size = statSync(movie).size;
  res.setHeader('content-type', latino ? 'video/x-matroska' : 'video/mp4');
  res.setHeader('accept-ranges', 'bytes');
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (!m) {
    res.setHeader('content-length', size);
    return unica === null ? createReadStream(movie).pipe(res) : despacio(res, movie);
  }
  const start = m[1] ? Number(m[1]) : size - Number(m[2]);
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  res.statusCode = 206;
  res.setHeader('content-range', `bytes ${start}-${end}/${size}`);
  res.setHeader('content-length', end - start + 1);
  if (unica === null) createReadStream(movie, { start, end }).pipe(res);
  else despacio(res, movie, { start, end });
}

// Programa que se emite ahora (empezó hace 30 min) y el siguiente, por canal de la guía.
const GUIA = [
  { id: 'a', nombre: 'Canal HLS', ahora: 'Partido en directo', despues: 'Resumen de la jornada' },
  { id: 'b', nombre: 'Canal TS', ahora: 'Telediario', despues: 'El tiempo' },
  { id: 'uno.es', nombre: 'Canal Uno', ahora: 'Gran Premio', despues: 'Tertulia deportiva' },
  // Sin epg_channel_id en Xtream: se encuentra por el nombre.
  { id: 'dos.es', nombre: 'Canal Dos', ahora: 'Debate & actualidad', despues: 'Documental' },
];
function xmltv() {
  const t = (ms) => new Date(ms).toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000';
  // La misma hora escrita en otra zona horaria (+01:00), para probar la conversión.
  const t1 = (ms) => t(ms + 3_600_000).replace('+0000', '+0100');
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const ini = Date.now() - 30 * 60_000;
  const h = 3_600_000;
  return `<?xml version="1.0" encoding="UTF-8"?>
<tv generator-info-name="proveedor falso">
${GUIA.map((c) => `  <channel id="${c.id}"><display-name lang="es">${c.nombre}</display-name></channel>`).join('\n')}
${GUIA.map((c) => `  <programme start="${t(ini - 26 * h)}" stop="${t(ini - 25 * h)}" channel="${c.id}"><title>Lo de ayer</title></programme>
  <programme start="${t(ini - h)}" stop="${t(ini)}" channel="${c.id}"><title>Ya terminado</title></programme>
  <programme start="${t(ini)}" stop="${t(ini + h)}" channel="${c.id}"><title lang="es">${esc(c.ahora)}</title><desc lang="es">Descripción de ${esc(c.ahora)}.</desc></programme>
  <programme start="${t1(ini + h)}" stop="${t1(ini + 2 * h)}" channel="${c.id}"><title lang="es"><![CDATA[${c.despues}]]></title></programme>`).join('\n')}
</tv>
`;
}

// El proveedor está en otra zona horaria (+2 h) y en ella quiere las horas de lo ya emitido.
const horaServidor = (ms) => new Date(ms + 2 * 3_600_000).toISOString().slice(0, 19).replace('T', ' ');
// Lo ya emitido que se ha pedido: «minutos hora».
const emitidos = [];
function grabado() {
  const f = join(root, 'grabado.ts');
  if (!existsSync(f)) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', peli, '-map', '0:v', '-map', '0:a:0', '-c', 'copy', '-f', 'mpegts', f]);
  return f;
}

// Como en Xtream Codes, pedir la lista HLS abre una sesión nueva: redirige a una dirección
// con un "token" y solo se sirve lo que se pida con un token válido.
const tokens = new Set();
let sesiones = 0;
// Con /latino?si=1 las películas traen la voz latina la primera y la castellana la segunda, las dos
// marcadas solo como español y con el nombre puesto, como hacen muchos proveedores.
let latino = false;
function peliLatino() {
  const f = join(root, 'pelicula-latino-castellano.mkv');
  if (!existsSync(f)) {
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', peli, '-map', '0:v', '-map', '0:a', '-c', 'copy',
      '-metadata:s:a:0', 'language=spa', '-metadata:s:a:0', 'title=Latino', '-metadata:s:a:1', 'language=spa', '-metadata:s:a:1', 'title=Castellano', f]);
  }
  return f;
}

// La cuenta se está usando en otro sitio: todas las conexiones ocupadas.
let ocupada = false;
// El canal roto tiene una copia en otra calidad que sí funciona.
let alternativa = false;
// El proveedor ha añadido un canal y una película al principio de su lista.
let crecida = false;
// Una sola conexión para películas y capítulos: segundos que tarda en quedar libre, o null si no hay límite.
let unica = null;
let abiertas = 0;
let libreDesde = 0;
const pedidos = [];

/** Un trozo del vídeo poco a poco, como por internet: la conexión sigue abierta mientras se ve. */
function despacio(res, file, opciones = {}) {
  abiertas++;
  const porSegundo = statSync(file).size / 20;
  const f = createReadStream(file, { ...opciones, highWaterMark: Math.ceil(porSegundo / 4) });
  f.on('data', (trozo) => {
    f.pause();
    res.write(trozo);
    setTimeout(() => f.resume(), 250);
  });
  f.on('end', () => res.end());
  res.on('close', () => {
    f.destroy();
    abiertas--;
    libreDesde = Date.now() + (unica || 0) * 1000;
  });
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, base);
  if (u.pathname === '/alternativa') {
    alternativa = u.searchParams.get('si') === '1';
    return res.end(String(alternativa));
  }
  if (u.pathname === '/crecida') {
    crecida = u.searchParams.get('si') === '1';
    return res.end(String(crecida));
  }
  if (u.pathname === '/latino') {
    latino = u.searchParams.get('si') === '1';
    return res.end(String(latino));
  }
  if (u.pathname === '/ocupada') {
    ocupada = u.searchParams.get('si') === '1';
    return res.end(String(ocupada));
  }
  if (u.pathname === '/unica') {
    unica = u.searchParams.get('si') === 'no' ? null : Number(u.searchParams.get('si'));
    return res.end(String(unica));
  }
  if (u.pathname === '/pedidos') return res.end(JSON.stringify({ abiertas, pedidos }));
  if (unica !== null && /^\/(movie|series)\//.test(u.pathname)) {
    const libre = abiertas === 0 && Date.now() >= libreDesde;
    pedidos.push({ id: u.pathname.match(/(\d+)\.\w+$/)?.[1], dado: libre });
    if (!libre) {
      res.statusCode = 403;
      return res.end('max connections reached');
    }
  }
  // Como un proveedor de verdad sin conexiones libres: rechaza cualquier vídeo.
  if (ocupada && /^\/(live|movie|series|hls)\/|^\/raw\.ts$/.test(u.pathname)) {
    res.statusCode = 403;
    return res.end('max connections reached');
  }
  if (u.pathname === '/player_api.php' || u.pathname === '/xmltv.php') {
    res.setHeader('content-type', 'application/json');
    if (u.searchParams.get('username') !== 'u' || u.searchParams.get('password') !== 'p') {
      return res.end(JSON.stringify({ user_info: { auth: 0 } }));
    }
    const action = u.searchParams.get('action');
    if (u.pathname === '/xmltv.php') {
      res.setHeader('content-type', 'application/xml');
      return res.end(xmltv());
    }
    if (!action) {
      // Datos de la cuenta: con qué formatos se pueden ver los directos.
      return res.end(JSON.stringify({ user_info: { auth: 1, active_cons: ocupada ? '1' : '0', max_connections: '1', allowed_output_formats: ['m3u8', 'ts'] },
        server_info: { timestamp_now: Math.floor(Date.now() / 1000), time_now: horaServidor(Date.now()) } }));
    }
    if (action === 'get_live_categories') {
      return res.end(JSON.stringify([
        { category_id: '1', category_name: 'Deportes' },
        { category_id: '2', category_name: 'Noticias' },
      ]));
    }
    if (action === 'get_live_streams') {
      return res.end(JSON.stringify((crecida ? [{ stream_id: 50, name: 'Canal Recién Llegado', stream_icon: '', category_id: '1' }] : []).concat([
        { stream_id: 101, name: 'Canal Uno HD', stream_icon: '', category_id: '1', epg_channel_id: 'uno.es', tv_archive: 1, tv_archive_duration: '2' },
        { stream_id: 101, name: 'Canal Dos', stream_icon: '', category_id: '2' },
        { stream_id: 999, name: 'Canal Roto', stream_icon: '', category_id: '2' },
      ]).concat(alternativa ? [{ stream_id: 101, name: 'Canal Roto FHD', stream_icon: '', category_id: '2' }] : [])));
    }
    if (action === 'get_vod_categories') {
      return res.end(JSON.stringify([{ category_id: '10', category_name: 'Cine español' }]));
    }
    if (action === 'get_vod_streams') {
      return res.end(JSON.stringify((crecida ? [{ stream_id: 202, name: 'Aventura Nueva', stream_icon: `${base}/no-existe.png`, category_id: '10', container_extension: 'mp4', added: '1765930000', rating: '9.1' }] : []).concat([
        { stream_id: 201, name: 'Película de Prueba', stream_icon: '', category_id: '10', container_extension: 'mp4', added: '1764930000' },
      ])));
    }
    if (action === 'get_vod_info' && u.searchParams.get('vod_id') === '201') {
      return res.end(JSON.stringify({
        info: {
          movie_image: `${base}/portada.png`, backdrop_path: [`${base}/portada.png`],
          plot: 'Una película inventada para probar la ficha.', releasedate: '2021-03-05',
          duration_secs: 6720, duration: '01:52:00', rating: '7.4', genre: 'Drama, Comedia',
          director: 'Ana López', cast: 'Actor Uno, Actriz Dos',
        },
        movie_data: { stream_id: 201, name: 'Película de Prueba', container_extension: 'mp4' },
      }));
    }
    if (action === 'get_series_categories') {
      return res.end(JSON.stringify([{ category_id: '20', category_name: 'Dramas' }]));
    }
    if (action === 'get_series') {
      return res.end(JSON.stringify([{ series_id: 7, name: 'Serie de Prueba', cover: '', category_id: '20', last_modified: '1764940000' }]));
    }
    if (action === 'get_series_info' && u.searchParams.get('series_id') === '7') {
      return res.end(JSON.stringify({
        info: {
          name: 'Serie de Prueba', cover: `${base}/portada.png`, plot: 'Una serie inventada con dos temporadas.',
          releaseDate: '2019-10-01', rating: '8', genre: 'Drama', episode_run_time: '45', cast: 'Actriz Tres',
        },
        episodes: {
          1: [
            { id: '302', episode_num: 2, title: 'El regreso', season: 1, container_extension: 'mp4' },
            { id: '301', episode_num: 1, title: 'El comienzo', season: 1, container_extension: 'mp4' },
          ],
          2: [{ id: '303', episode_num: 1, title: 'Nueva temporada', season: 2, container_extension: 'mp4' }],
        },
      }));
    }
  }
  // Lista M3U de un panel Xtream: como muchas reales, solo trae los canales en directo.
  if (u.pathname === '/get.php') {
    if (u.searchParams.get('username') !== 'u' || u.searchParams.get('password') !== 'p') {
      res.statusCode = 403;
      return res.end('');
    }
    return res.end(`#EXTM3U
#EXTINF:-1 tvg-id="uno" group-title="Deportes",Canal Uno HD
${base}/live/u/p/101.ts
`);
  }
  if (u.pathname === '/list.m3u') {
    return res.end(`#EXTM3U url-tvg="${base}/guia.xml.gz"
#EXTINF:-1 tvg-id="a" tvg-logo="" group-title="Deportes",Canal HLS
${base}/live/u/p/101.m3u8
#EXTINF:-1 tvg-id="b" group-title="Noticias, hoy",Canal TS
${base}/raw.ts
#EXTINF:-1 group-title="Cine",Película M3U
${base}/movie/u/p/201.mp4
#EXTINF:-1 group-title="Series",Serie M3U S01 E02
${base}/series/u/p/302.mp4
#EXTINF:-1 group-title="Series",Serie M3U S01 E01
${base}/series/u/p/301.mp4
`);
  }
  if (u.pathname === '/guia.xml.gz') {
    // Comprimida y sin decirlo en las cabeceras, como hacen muchos proveedores.
    res.setHeader('content-type', 'application/octet-stream');
    return res.end(gzipSync(xmltv()));
  }
  if (/^\/(movie|series)\/u\/p\/\d+\.mp4$/.test(u.pathname)) return sendMp4(req, res);
  // Lo ya emitido (catch-up): /timeshift/u/p/MINUTOS/AAAA-MM-DD:HH-MM/101.ts, en la hora del servidor.
  const emitido = u.pathname.match(/^\/timeshift\/u\/p\/(\d+)\/(\d{4}-\d\d-\d\d:\d\d-\d\d)\/101\.ts$/);
  if (emitido) {
    emitidos.push(`${emitido[1]} ${emitido[2]}`);
    res.setHeader('content-type', 'video/mp2t');
    return createReadStream(grabado()).pipe(res);
  }
  if (u.pathname === '/emitidos') return res.end(JSON.stringify(emitidos));
  // Para la prueba: cuántas sesiones HLS se han abierto.
  if (u.pathname === '/sesiones') return res.end(String(sesiones));
  if (u.pathname === '/raw.ts') return liveTs(res, 20);
  if (u.pathname === '/live/u/p/101.ts') return liveTs(res);
  if (u.pathname === '/live/u/p/101.m3u8') {
    const token = Math.random().toString(36).slice(2);
    tokens.add(token);
    sesiones++;
    res.writeHead(302, { location: `/hls/${token}/101.m3u8` });
    return res.end();
  }
  const sesion = u.pathname.match(/^\/hls\/([^/]+)\/([^/]+)$/);
  if (sesion) {
    const file = join(live, sesion[2]);
    if (!tokens.has(sesion[1]) || !existsSync(file)) {
      res.statusCode = tokens.has(sesion[1]) ? 404 : 403;
      return res.end();
    }
    res.setHeader('content-type', file.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp2t');
    return createReadStream(file).pipe(res);
  }
  const file = join(root, u.pathname);
  if (file.startsWith(root) && existsSync(file) && statSync(file).isFile()) {
    res.setHeader('content-type', file.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : file.endsWith('.png') ? 'image/png' : 'video/mp2t');
    return createReadStream(file).pipe(res);
  }
  res.statusCode = 404;
  res.end('no existe');
});

// Se empieza a escuchar cuando el directo HLS ya tiene segmentos.
const ready = setInterval(() => {
  if (!existsSync(join(live, '101.m3u8'))) return;
  clearInterval(ready);
  server.listen(port, () => console.log(`Proveedor falso en ${base}`));
}, 200);
