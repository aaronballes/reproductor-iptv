// Proveedor IPTV de mentira para probar sin tocar ningún servicio real.
// Sirve una lista M3U, la API de Xtream Codes (usuario "u", contraseña "p"), vídeo de prueba
// y una guía de programación XMLTV con horas relativas al momento en que se pide.
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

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
${GUIA.map((c) => `  <programme start="${t(ini - h)}" stop="${t(ini)}" channel="${c.id}"><title>Ya terminado</title></programme>
  <programme start="${t(ini)}" stop="${t(ini + h)}" channel="${c.id}"><title lang="es">${esc(c.ahora)}</title><desc lang="es">Descripción de ${esc(c.ahora)}.</desc></programme>
  <programme start="${t1(ini + h)}" stop="${t1(ini + 2 * h)}" channel="${c.id}"><title lang="es"><![CDATA[${c.despues}]]></title></programme>`).join('\n')}
</tv>
`;
}

http.createServer((req, res) => {
  const u = new URL(req.url, base);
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
    if (action === 'get_live_categories') {
      return res.end(JSON.stringify([
        { category_id: '1', category_name: 'Deportes' },
        { category_id: '2', category_name: 'Noticias' },
      ]));
    }
    if (action === 'get_live_streams') {
      return res.end(JSON.stringify([
        { stream_id: 101, name: 'Canal Uno HD', stream_icon: '', category_id: '1', epg_channel_id: 'uno.es' },
        { stream_id: 101, name: 'Canal Dos', stream_icon: '', category_id: '2' },
        { stream_id: 999, name: 'Canal Roto', stream_icon: '', category_id: '2' },
      ]));
    }
  }
  if (u.pathname === '/list.m3u') {
    return res.end(`#EXTM3U url-tvg="${base}/guia.xml.gz"
#EXTINF:-1 tvg-id="a" tvg-logo="" group-title="Deportes",Canal HLS
${base}/live/u/p/101.m3u8
#EXTINF:-1 tvg-id="b" group-title="Noticias, hoy",Canal TS
${base}/raw.ts
`);
  }
  if (u.pathname === '/guia.xml.gz') {
    // Comprimida y sin decirlo en las cabeceras, como hacen muchos proveedores.
    res.setHeader('content-type', 'application/octet-stream');
    return res.end(gzipSync(xmltv()));
  }
  const file = join(root, u.pathname);
  if (file.startsWith(root) && existsSync(file) && statSync(file).isFile()) {
    res.setHeader('content-type', file.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp2t');
    return createReadStream(file).pipe(res);
  }
  res.statusCode = 404;
  res.end('no existe');
}).listen(port, () => console.log(`Proveedor falso en ${base}`));
