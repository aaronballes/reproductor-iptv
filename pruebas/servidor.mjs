// Pruebas del servidor sin navegador: lectura de listas y guías (las usa también la app de Android),
// conexiones con el proveedor, recarga en segundo plano y lo que se escribe en el registro.
// Lleva su propio proveedor de mentira, que cuenta las conexiones de vídeo abiertas.
// Uso: node pruebas/servidor.mjs [carpeta con el servidor compilado]   (necesita npm run build)
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const dist = resolve(process.argv[2] || 'apps/server/dist');
const de = (f) => import(pathToFileURL(join(dist, f)).href);
const { loadCatalog, parseM3u, resumen } = await de('catalogo.js');
const { parseXmltv, upcoming } = await de('xmltv.js');

let fallos = 0;
let bien = 0;
const check = (que, ok, extra = '') => {
  if (ok) bien++;
  else fallos++;
  console.log(`${ok ? 'OK   ' : 'FALLO'} servidor: ${que}${ok || extra === '' ? '' : ` (${extra})`}`);
};
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const hasta = async (fn, ms = 5000) => {
  for (const fin = Date.now() + ms; Date.now() < fin; await espera(50)) if (await fn()) return true;
  return false;
};
const m3u = (texto) => loadCatalog({ kind: 'm3u', host: '', user: '', pass: '', m3u: 'http://x/l' }, async () => texto);

// ---------- Listas ----------

{
  const [a, b, c, d] = parseM3u(`#EXTM3U
#EXTINF:-1 tvg-id="x" group-title="Cine, drama",Tres anuncios, en las afueras
http://p/movie/u/p/1.mp4
#EXTINF:-1,Sin atributos, con coma
http://p/2.ts
#EXTINF:-1 tvg-name="El "raro", sí" group-title="Otros",Comillas rotas
http://p/3.ts
#EXTINF:-1 group-title="Series",Ana, la de al lado S01 E02
http://p/series/u/p/4.mp4
`);
  check('M3U: un nombre con comas sale entero', a.name === 'Tres anuncios, en las afueras' && b.name === 'Sin atributos, con coma', `${a.name} | ${b.name}`);
  check('M3U: la coma de una categoría o unas comillas rotas no estropean el nombre', a.category === 'Cine, drama' && c.name === 'Comillas rotas' && c.category === 'Otros', c.name);
  check('M3U: el nombre de una serie con comas sale entero', d.section === 'series' && d.name === 'Ana, la de al lado', d.name);
  const cat = await m3u('#EXTM3U\n#EXTINF:-1 group-title="Cine",Tres anuncios, en las afueras\nhttp://p/movie/u/p/1.mp4\n#EXTINF:-1 group-title="S",Ana, la de al lado S01 E02\nhttp://p/series/4.mp4\n');
  check('M3U: los nombres con comas conservan el id que ya tenían (favoritos)',
    cat.channels[0].id === `m${resumen('movie\nCine\nen las afueras')}` && cat.channels[1].id === `m${resumen('series\nS\nla de al lado')}`);
}
{
  const n = 20_000;
  const ini = Date.now();
  const cat = await m3u('#EXTM3U\n' + '#EXTINF:-1 group-title="A",-----\nhttp://p/x.ts\n'.repeat(n));
  const ms = Date.now() - ini;
  check('M3U: 20.000 entradas con el mismo nombre se leen en menos de 3 segundos', ms < 3000, `${ms} ms`);
  check('M3U: y cada una tiene su id', new Set(cat.channels.map((c) => c.id)).size === n && /_2$/.test(cat.channels[2].id));
}
{
  // Algunos paneles (PHP) dan las listas como objeto con números, con huecos o sin categorías.
  const r = {
    get_live_categories: { 1: { category_id: '1', category_name: 'Deportes' } },
    get_live_streams: { 0: { stream_id: 5, name: 'Uno', category_id: 1 }, 3: null, 4: { stream_id: 6, name: null, category_id: 9 } },
    get_vod_categories: false,
    get_vod_streams: [{ stream_id: 7, name: 'Peli' }, null, 'x'],
  };
  const src = { kind: 'xtream', host: 'http://p', user: 'u', pass: 'p', m3u: '' };
  const pide = (resp) => async (u) => JSON.stringify(resp[new URL(u).searchParams.get('action')] ?? {});
  const c = await loadCatalog(src, pide(r)).catch((e) => e);
  check('Xtream: listas dadas como objeto, con huecos o sin categorías', c.channels?.map((x) => `${x.id}:${x.name}:${x.category}`).join() ===
    'c5:Uno:Deportes,c6:Sin nombre:Sin categoría,p7:Peli:Sin categoría', c.message ?? c.channels.map((x) => x.id).join());
  const mal = await loadCatalog(src, async () => '{"user_info":{"auth":0}}').catch((e) => e);
  check('Xtream: una contraseña mala se sigue explicando', /usuario o la contraseña/.test(mal.message));
}

// ---------- Guía ----------

{
  const ahora = Date.now();
  const h = (ms) => new Date(ms).toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000';
  const prog = (id, t) => `<programme start="${h(ahora - 60e3)}" stop="${h(ahora + 60e3)}" channel="${id}"><title>${t}</title></programme>`;
  const canal = (id, n) => `<channel id="${id}"><display-name>${n}</display-name></channel>`;
  async function* trozos(s) {
    for (let i = 0; i < s.length; i += 97) yield s.slice(i, i + 97);
  }
  const mios = [{ epgId: 'UNO.es', name: 'Lo que sea' }, { epgId: '', name: 'Canal Dos HD' }];
  const sin = { dias: 0, canales: [] };
  const lee = async (xml) => ({ ...(await parseXmltv(trozos(xml), sin, ahora, mios)), url: '', loadedAt: 0 });
  const g = await lee(`<tv>${canal('uno.es', 'Uno')}${canal('dos.es', 'Canal Dos')}${canal('ajeno', 'Ajeno')}${prog('uno.es', 'A')}${prog('dos.es', 'B')}${prog('ajeno', 'C')}</tv>`);
  check('guía: encuentra los canales de la lista por número y por nombre', upcoming(g, mios[0], 1)[0]?.title === 'A' && upcoming(g, mios[1], 1)[0]?.title === 'B');
  check('guía: no guarda la de canales que no están en la lista', g.byId.size === 2, `${g.byId.size} canales`);
  const r = await lee(`<tv>${prog('dos.es', 'B')}${prog('ajeno', 'C')}${canal('dos.es', 'Canal Dos')}${canal('ajeno', 'Ajeno')}</tv>`);
  check('guía: funciona también si los canales vienen detrás de los programas', upcoming(r, mios[1], 1)[0]?.title === 'B' && r.byId.size === 1, `${r.byId.size} canales`);
}

// ---------- El servidor de verdad contra un proveedor de mentira ----------

const PROV = Number(process.env.SERV_PROVEEDOR || 5210);
const APP = Number(process.env.SERV_PUERTO || 5211);
const base = `http://127.0.0.1:${PROV}`;
const app = `http://127.0.0.1:${APP}`;
const abiertas = new Set();
let pedidas = 0;
const agentes = new Set();
let lista = 'bien';
let sesion = 'viva';
/** Respuesta que no se acaba nunca. */
const sinFin = (res, trozo = Buffer.alloc(1880, 0x47)) => {
  const t = setInterval(() => res.write(trozo), 50);
  res.on('close', () => clearInterval(t));
};
const proveedor = http.createServer((req, res) => {
  const p = req.url.split('?')[0];
  if (p === '/lista.m3u') {
    agentes.add(req.headers['user-agent'] ?? '');
    if (lista === 'colgada') return; // No contesta.
    return res.end(Buffer.from(`#EXTM3U url-tvg="ma lo/u5u4r10/cl4v3/guia.xml"
#EXTINF:-1 group-title="España",Señal
${base}/u5u4r10/cl4v3/directo.ts
#EXTINF:-1 group-title="España",Error
${base}/u5u4r10/cl4v3/error.ts
#EXTINF:-1 group-title="España",Sesión
${base}/u5u4r10/cl4v3/sesion.m3u8
#EXTINF:-1 group-title="España",Rara
${base}/u5u4r10/cl4v3/rara.m3u8
#EXTINF:-1 group-title="España",Engaña
${base}/u5u4r10/cl4v3/engana.m3u8
#EXTINF:-1 group-title="España",Página
${base}/u5u4r10/cl4v3/pagina.ts
`, 'latin1'));
  }
  pedidas++;
  abiertas.add(res);
  res.on('close', () => abiertas.delete(res));
  if (p.endsWith('/directo.ts')) {
    res.setHeader('content-type', 'video/mp2t');
    return sinFin(res);
  }
  if (p.endsWith('/error.ts')) {
    res.statusCode = 403;
    return sinFin(res, 'no ');
  }
  if (p.endsWith('/pagina.ts')) {
    res.setHeader('content-type', 'text/html');
    return res.end('<script>alert(1)</script>');
  }
  if (p.endsWith('/rara.m3u8')) return res.end('#EXTM3U\n#EXTINF:2,\nhttp://ma lo/u5u4r10/cl4v3/1.ts\n#EXTINF:2,\n2.ts\n');
  if (p.endsWith('/engana.m3u8')) return sinFin(res, Buffer.alloc(1_000_000, 0x47));
  if (p.endsWith('/sesion.m3u8')) {
    // La primera vez lleva a una sesión; cuando esa caduca, da el vídeo en directo.
    if (sesion === 'viva') {
      res.writeHead(302, { location: '/abierta/1.m3u8' });
      return res.end();
    }
    res.setHeader('content-type', 'video/mp2t');
    return sinFin(res);
  }
  if (p === '/abierta/1.m3u8') {
    if (sesion === 'viva') return res.end('#EXTM3U\n');
    return void setTimeout(() => {
      res.statusCode = 404;
      res.end();
    }, 1000);
  }
  res.statusCode = 404;
  res.end();
});
await new Promise((r) => proveedor.listen(PROV, '127.0.0.1', r));

const datos = mkdtempSync(join(tmpdir(), 'iptv-servidor-'));
let registro = '';
const env = { ...process.env, DATA_DIR: datos, PORT: String(APP), IPTV_M3U_URL: `${base}/lista.m3u`, IPTV_REFRESH_HOURS: String(2 / 3600), ADMIN_PASSWORD: '', APP_PASSWORD: '', IPTV_XTREAM_HOST: '', IPTV_EPG_URL: '', LOG_LEVEL: 'info' };
const hijo = spawn(process.execPath, [join(dist, 'index.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
hijo.stdout.on('data', (b) => (registro += b));
hijo.stderr.on('data', (b) => (registro += b));
/** Empieza a ver algo y se va a los «ms». Devuelve el código, si llegó. */
const verYcerrar = async (ruta, ms, method = 'GET') => {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  let estado = 0;
  try {
    const r = await fetch(app + ruta, { signal: c.signal, method });
    estado = r.status;
    await r.arrayBuffer();
  } catch {
    // Se ha ido.
  }
  clearTimeout(t);
  return estado;
};
try {
  await hasta(() => fetch(`${app}/api/session`).then((r) => r.ok, () => false));
  const { items } = await (await fetch(`${app}/api/channels`)).json();
  const id = (n) => items.find((c) => c.name.startsWith(n))?.id;
  check('lista en la codificación antigua (Latin-1): las eñes y tildes salen bien', items[0].name === 'Señal' && items[0].category === 'España', items[0].name);
  check('pide la lista presentándose igual que al pedir el vídeo', [...agentes].every((a) => a.startsWith('VLC/')), [...agentes].join());

  await verYcerrar(`/api/stream/${id('Se')}`, 400);
  check('al cerrar un directo se corta la conexión con el proveedor', pedidas === 1 && (await hasta(() => abiertas.size === 0, 2000)), `${abiertas.size} abiertas`);
  await verYcerrar(`/api/stream/${id('Se')}`, 1500, 'HEAD');
  check('preguntar solo por las cabeceras no deja el directo abierto', await hasta(() => abiertas.size === 0, 2000), `${abiertas.size} abiertas`);
  const e = await verYcerrar(`/api/stream/${id('Error')}`, 3000);
  check('si el proveedor rechaza el vídeo se avisa y no queda la conexión abierta', e === 502 && (await hasta(() => abiertas.size === 0, 2000)), `${e}, ${abiertas.size} abiertas`);

  const ses = items.find((c) => c.name.startsWith('Ses')).id;
  await verYcerrar(`/api/stream/${ses}`, 1000);
  sesion = 'caducada';
  // El espectador se va mientras se comprueba si la sesión de antes sigue viva.
  await verYcerrar(`/api/stream/${ses}`, 300);
  await espera(2000);
  check('si el espectador se va antes de que empiece el vídeo no queda una conexión abierta', abiertas.size === 0, `${abiertas.size} abiertas`);
  for (const r of abiertas) r.destroy();

  const pag = await fetch(`${app}/api/stream/${id('Pág')}`);
  await pag.text();
  check('una página web que se haga pasar por vídeo no puede usar la app', /sandbox/.test(pag.headers.get('content-security-policy') ?? ''));
  const rara = await fetch(`${app}/api/stream/${id('Rara')}`);
  const texto = await rara.text();
  check('HLS: una dirección mal escrita no estropea las demás', rara.status === 200 && texto.split('/api/proxy?t=').length === 3, `${rara.status}`);
  const eng = await verYcerrar(`/api/stream/${id('Enga')}`, 8000);
  check('HLS: un vídeo que se anuncia como lista no llena la memoria', eng === 502 && (await hasta(() => abiertas.size === 0, 2000)), `${eng}`);

  await (await fetch(`${app}/api/epg?ids=${items[0].id}`)).json();
  const malo = await fetch(`${app}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' });
  check('los errores no previstos también se explican en español', malo.status === 400 && /vuelve a/i.test((await malo.json()).error ?? ''));
  check('el registro no lleva usuario ni contraseña del proveedor', /guía de programación/.test(registro) && !/u5u4r10|cl4v3/.test(registro),
    registro.split('\n').find((l) => /u5u4r10|cl4v3/.test(l))?.slice(0, 200) ?? 'sin aviso de la guía');

  // La lista ha caducado (2 s) y el proveedor no contesta: se sigue con la que hay, sin esperar.
  lista = 'colgada';
  await espera(2100);
  const ini = Date.now();
  const r = await fetch(`${app}/api/channels`, { signal: AbortSignal.timeout(4000) }).then((x) => x.json(), () => null);
  check('con la lista caducada y el proveedor parado, la app responde al momento con la que tiene', r?.items.length === 6 && Date.now() - ini < 1000, `${Date.now() - ini} ms`);
  lista = 'bien';
} finally {
  hijo.kill('SIGKILL');
  proveedor.closeAllConnections();
  proveedor.close();
  rmSync(datos, { recursive: true, force: true });
}

// ---------- Lo mismo dentro de la app de Android (nativo.ts, que usa el mismo código) ----------

{
  const { build } = await import('esbuild');
  const tmp = mkdtempSync(join(tmpdir(), 'iptv-nativo-'));
  const fuera = join(tmp, 'nativo.mjs');
  await build({ entryPoints: ['apps/web/src/nativo.ts'], bundle: true, format: 'esm', platform: 'neutral', outfile: fuera, logLevel: 'error' });
  const guardado = new Map([['iptv.fuente', JSON.stringify({ kind: 'm3u', m3u: 'http://p/lista' })]]);
  globalThis.localStorage = { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => guardado.set(k, v), removeItem: (k) => guardado.delete(k) };
  globalThis.window = { IPTVNativo: {}, setTimeout, clearTimeout, localStorage };
  const suelta = [];
  let cuelga = false;
  let canal = 'Señal';
  globalThis.fetch = (u) => {
    const r = () => new Response(Buffer.from(`#EXTM3U\n#EXTINF:-1 group-title="España",${canal}\nhttp://p/1.ts\n`, 'latin1'), { headers: {} });
    void u;
    return cuelga ? new Promise((ok) => suelta.push(() => ok(r()))) : Promise.resolve(r());
  };
  const reloj = Date.now;
  try {
    const { llamadaLocal } = await import(pathToFileURL(fuera).href);
    const nombre = async () => (await Promise.race([llamadaLocal('/api/channels'), espera(1000).then(() => null)]))?.items[0].name;
    const primero = await nombre();
    check('app de Android: las eñes de una lista Latin-1 salen bien', primero === 'Señal', primero);
    cuelga = true;
    canal = 'Nueva';
    Date.now = () => reloj() + 13 * 3_600_000;
    const caducada = await nombre();
    check('app de Android: con la lista caducada se responde al momento y se renueva por detrás', Boolean(caducada) && suelta.length === 1, `${caducada}, ${suelta.length}`);
    suelta.forEach((f) => f());
    await espera(100);
    check('app de Android: al terminar la recarga sale la lista nueva', (await nombre()) === 'Nueva');
  } finally {
    Date.now = reloj;
    rmSync(tmp, { recursive: true, force: true });
  }
}

console.log(`\nServidor: ${bien} bien, ${fallos} mal`);
process.exit(fallos ? 1 : 0);
