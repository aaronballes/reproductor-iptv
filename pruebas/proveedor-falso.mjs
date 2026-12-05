// Proveedor IPTV de mentira para probar sin tocar ningún servicio real.
// Sirve una lista M3U, la API de Xtream Codes (usuario "u", contraseña "p") y vídeo de prueba:
// canales en directo, una película y una serie de dos capítulos (mp4 con saltos por rangos).
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const port = Number(process.env.FAKE_PORT || 4010);
const base = `http://127.0.0.1:${port}`;
const root = join(tmpdir(), 'iptv-proveedor-falso');
const live = join(root, 'live', 'u', 'p');

if (!existsSync(join(root, 'raw.ts'))) {
  mkdirSync(live, { recursive: true });
  const src = ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440'];
  const enc = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '50', '-c:a', 'aac'];
  execFileSync('ffmpeg', [...src, '-t', '12', ...enc, '-hls_time', '2', '-hls_list_size', '0',
    '-hls_segment_filename', join(live, 'seg%d.ts'), join(live, '101.m3u8')]);
  execFileSync('ffmpeg', [...src, '-t', '8', ...enc, '-f', 'mpegts', join(root, 'raw.ts')]);
}
const movie = join(root, 'pelicula.mp4');
if (!existsSync(movie)) {
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25',
    '-f', 'lavfi', '-i', 'sine=frequency=330', '-t', '30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    '-g', '25', '-c:a', 'aac', '-movflags', '+faststart', movie]);
}

// Película y capítulos: todos son el mismo mp4, servido con rangos como un proveedor real.
function sendMp4(req, res) {
  const size = statSync(movie).size;
  res.setHeader('content-type', 'video/mp4');
  res.setHeader('accept-ranges', 'bytes');
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (!m) {
    res.setHeader('content-length', size);
    return createReadStream(movie).pipe(res);
  }
  const start = m[1] ? Number(m[1]) : size - Number(m[2]);
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  res.statusCode = 206;
  res.setHeader('content-range', `bytes ${start}-${end}/${size}`);
  res.setHeader('content-length', end - start + 1);
  createReadStream(movie, { start, end }).pipe(res);
}

http.createServer((req, res) => {
  const u = new URL(req.url, base);
  if (u.pathname === '/player_api.php') {
    res.setHeader('content-type', 'application/json');
    if (u.searchParams.get('username') !== 'u' || u.searchParams.get('password') !== 'p') {
      return res.end(JSON.stringify({ user_info: { auth: 0 } }));
    }
    const action = u.searchParams.get('action');
    if (action === 'get_live_categories') {
      return res.end(JSON.stringify([
        { category_id: '1', category_name: 'Deportes' },
        { category_id: '2', category_name: 'Noticias' },
      ]));
    }
    if (action === 'get_live_streams') {
      return res.end(JSON.stringify([
        { stream_id: 101, name: 'Canal Uno HD', stream_icon: '', category_id: '1' },
        { stream_id: 101, name: 'Canal Dos', stream_icon: '', category_id: '2' },
        { stream_id: 999, name: 'Canal Roto', stream_icon: '', category_id: '2' },
      ]));
    }
    if (action === 'get_vod_categories') {
      return res.end(JSON.stringify([{ category_id: '10', category_name: 'Cine español' }]));
    }
    if (action === 'get_vod_streams') {
      return res.end(JSON.stringify([
        { stream_id: 201, name: 'Película de Prueba', stream_icon: '', category_id: '10', container_extension: 'mp4' },
      ]));
    }
    if (action === 'get_series_categories') {
      return res.end(JSON.stringify([{ category_id: '20', category_name: 'Dramas' }]));
    }
    if (action === 'get_series') {
      return res.end(JSON.stringify([{ series_id: 7, name: 'Serie de Prueba', cover: '', category_id: '20' }]));
    }
    if (action === 'get_series_info' && u.searchParams.get('series_id') === '7') {
      return res.end(JSON.stringify({
        info: { name: 'Serie de Prueba' },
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
  if (u.pathname === '/list.m3u') {
    return res.end(`#EXTM3U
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
  if (/^\/(movie|series)\/u\/p\/\d+\.mp4$/.test(u.pathname)) return sendMp4(req, res);
  const file = join(root, u.pathname);
  if (file.startsWith(root) && existsSync(file) && statSync(file).isFile()) {
    res.setHeader('content-type', file.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp2t');
    return createReadStream(file).pipe(res);
  }
  res.statusCode = 404;
  res.end('no existe');
}).listen(port, () => console.log(`Proveedor falso en ${base}`));
