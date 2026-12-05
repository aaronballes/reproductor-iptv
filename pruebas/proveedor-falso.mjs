// Proveedor IPTV de mentira para probar sin tocar ningún servicio real.
// Sirve una lista M3U, la API de Xtream Codes (usuario "u", contraseña "p") y dos canales
// en directo (HLS y MPEG-TS) que no se acaban, como los de verdad.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const port = Number(process.env.FAKE_PORT || 4010);
const base = `http://127.0.0.1:${port}`;
const root = join(tmpdir(), 'iptv-proveedor-falso');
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
// Con "corteEn" el proveedor la cierra a los pocos segundos, como hacen algunos de verdad.
function liveTs(res, corteEn = 0) {
  res.setHeader('content-type', 'video/mp2t');
  const ff = spawn('ffmpeg', [...src, ...enc, '-f', 'mpegts', 'pipe:1'], { stdio: ['ignore', 'pipe', 'inherit'] });
  ff.stdout.pipe(res);
  res.on('close', () => ff.kill('SIGKILL'));
  if (corteEn) setTimeout(() => res.destroy(), corteEn * 1000);
}

// Como en Xtream Codes, pedir la lista HLS abre una sesión nueva: redirige a una dirección
// con un "token" y solo se sirve lo que se pida con un token válido.
const tokens = new Set();

const server = http.createServer((req, res) => {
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
  }
  if (u.pathname === '/list.m3u') {
    return res.end(`#EXTM3U
#EXTINF:-1 tvg-id="a" tvg-logo="" group-title="Deportes",Canal HLS
${base}/live/u/p/101.m3u8
#EXTINF:-1 tvg-id="b" group-title="Noticias, hoy",Canal TS
${base}/raw.ts
`);
  }
  if (u.pathname === '/raw.ts') return liveTs(res, 20);
  if (u.pathname === '/live/u/p/101.ts') return liveTs(res);
  if (u.pathname === '/live/u/p/101.m3u8') {
    const token = Math.random().toString(36).slice(2);
    tokens.add(token);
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
    res.setHeader('content-type', file.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp2t');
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
