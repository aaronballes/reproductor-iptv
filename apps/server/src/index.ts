import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { config } from './config.js';
import {
  getCatalog,
  getEpisodes,
  getFicha,
  listaEnUso,
  loadSourceSettings,
  publicListas,
  publicSource,
  quitarLista,
  setSource,
  SourceError,
  accountConnections,
  usarLista,
} from './source.js';
import { findChannels, horasArchivo, idsNuevos, sectionOf, urlArchivo, type ChannelQuery } from './catalogo.js';
import { getGuide, upcoming, type Programme } from './epg.js';
import { pipeUpstream, recentlyBusy, sinDirecciones, unseal } from './proxy.js';
import { accionValida, Buzon, estadoValido, idValido, nombreValido, ordenValida } from './mando.js';
import { probeAudio, readSubs, sendWithAudio, validSubKey } from './audio.js';
import {
  authenticate,
  createUser,
  deleteUser,
  issueSession,
  listUsers,
  loadUsers,
  readSession,
  setPassword,
  UserError,
  type SessionUser,
} from './users.js';

const app = Fastify({
  logger: { level: process.env.LOG_LEVEL || 'info' },
  // Detrás de Tailscale Funnel o Serve todos los visitantes llegan desde 127.0.0.1: sin esto, el bloqueo
  // por intentos fallidos dejaría fuera a todos a la vez.
  trustProxy: config.trustProxy ? ['127.0.0.1', '::1'] : false,
});
await app.register(cookie, { secret: config.secret });

const COOKIE = 'sesion';
const authRequired = Boolean(config.admin.password);
if (!authRequired) {
  app.log.warn('ADMIN_PASSWORD está vacío: nadie podrá cambiar el enlace con el proveedor desde la app.');
}
await loadUsers();
await loadSourceSettings();

function currentUser(raw?: string): SessionUser | null {
  if (!authRequired || !raw) return null;
  const r = app.unsignCookie(raw);
  return r.valid && r.value ? readSession(r.value) : null;
}

// Ver canales, películas y series no pide entrar: la app abre directamente en el inicio.
// Solo lo de administrador (el enlace con el proveedor y las cuentas) exige su sesión.
const ADMIN_PATHS = ['/api/users', '/api/settings'];

app.addHook('onRequest', async (req, reply) => {
  const path = req.url.split('?')[0];
  if (!ADMIN_PATHS.some((p) => path.startsWith(p))) return;
  if (!authRequired) {
    return reply.code(403).send({ error: 'Para cambiar esto, la app necesita una contraseña de administrador' });
  }
  const user = currentUser(req.cookies[COOKIE]);
  if (!user) return reply.code(401).send({ error: 'Hace falta la contraseña de administrador' });
  if (!user.admin) return reply.code(403).send({ error: 'Solo el administrador puede cambiar esto' });
});

// Lo que no se ha previsto: se explica sin detalles y se apunta sin direcciones, que llevan usuario y contraseña.
app.setErrorHandler((err: Error & { statusCode?: number }, req, reply) => {
  const code = err.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
  if (code < 500) return reply.code(code).send({ error: 'No se ha entendido la petición. Vuelve a intentarlo.' });
  req.log.error({ fallo: sinDirecciones(err.stack ?? String(err)) }, 'Error no previsto');
  return reply.code(500).send({ error: 'Algo ha fallado en la aplicación. Vuelve a intentarlo.' });
});

// La tele con Chromecast pide el vídeo desde su propia página (otro origen): se le deja leerlo.
// Solo el vídeo, que no pide sesión; nunca la API de administrar.
const VIDEO_PATHS = /^\/api\/(stream|archivo|series|proxy)(\/|\?|$)/;
app.addHook('onSend', async (req, reply, payload) => {
  if (req.method === 'GET' && VIDEO_PATHS.test(req.url)) reply.header('access-control-allow-origin', '*');
  return payload;
});

app.get('/api/session', async (req) => {
  const user = currentUser(req.cookies[COOKIE]);
  return { authRequired, admin: Boolean(user?.admin), ...listaEnUso() };
});

// Freno a los intentos de adivinar contraseñas: 5 fallos por IP y se bloquea 10 minutos.
const MAX_FAILS = 5;
const BLOCK_MS = 10 * 60_000;
const fails = new Map<string, { count: number; until: number }>();
setInterval(() => {
  const now = Date.now();
  for (const [ip, f] of fails) if (f.until < now) fails.delete(ip);
}, 60_000).unref();

app.post<{ Body: { username?: string; password?: string } }>('/api/login', async (req, reply) => {
  const now = Date.now();
  const f = fails.get(req.ip);
  if (f && f.count >= MAX_FAILS && f.until > now) {
    return reply.code(429).send({ error: 'Demasiados intentos. Espera unos minutos.' });
  }
  // Sin nombre de usuario se entiende que es el administrador (el enlace solo pide la contraseña).
  const user = authRequired ? await authenticate(req.body?.username || config.admin.user, req.body?.password) : null;
  if (!user) {
    const prev = f && f.until > now ? f.count : 0;
    fails.set(req.ip, { count: prev + 1, until: now + BLOCK_MS });
    return reply.code(401).send({ error: 'La contraseña no es correcta. Vuelve a escribirla.' });
  }
  fails.delete(req.ip);
  reply.setCookie(COOKIE, issueSession(user.name), {
    signed: true,
    httpOnly: true,
    sameSite: 'lax',
    secure: req.protocol === 'https',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });
  return { ok: true, user };
});

app.post('/api/logout', async (_req, reply) => {
  reply.clearCookie(COOKIE, { path: '/' });
  return { ok: true };
});

const userAction = async (reply: FastifyReply, action: () => Promise<void>) => {
  try {
    await action();
    return { users: listUsers() };
  } catch (err) {
    if (err instanceof UserError) return reply.code(400).send({ error: err.message });
    throw err;
  }
};

app.get('/api/users', async () => ({ users: listUsers() }));

app.post<{ Body: { username?: string; password?: string } }>('/api/users', (req, reply) =>
  userAction(reply, () => createUser(req.body?.username, req.body?.password)),
);

app.put<{ Params: { name: string }; Body: { password?: string } }>(
  '/api/users/:name/password',
  (req, reply) => userAction(reply, () => setPassword(req.params.name, req.body?.password)),
);

app.delete<{ Params: { name: string } }>('/api/users/:name', (req, reply) =>
  userAction(reply, () => deleteUser(req.params.name)),
);

// Datos del proveedor: la contraseña nunca se devuelve, solo si está puesta.
const fuentes = () => ({ source: publicSource(), listas: publicListas() });
app.get('/api/settings/source', async () => fuentes());

app.put<{ Body: Record<string, unknown> }>('/api/settings/source', async (req, reply) => {
  try {
    const { total } = await setSource(req.body ?? {});
    return { ...fuentes(), total };
  } catch (err) {
    if (err instanceof SourceError) return reply.code(400).send({ error: err.message });
    throw err;
  }
});

// Varias listas guardadas: usar otra o quitar una.
app.put<{ Body: { id?: string } }>('/api/settings/lista', async (req, reply) => {
  try {
    const { total } = await usarLista(String(req.body?.id ?? ''));
    return { ...fuentes(), total };
  } catch (err) {
    if (err instanceof SourceError) return reply.code(400).send({ error: err.message });
    throw err;
  }
});

app.delete<{ Querystring: { id?: string } }>('/api/settings/lista', async (req, reply) => {
  try {
    await quitarLista(String(req.query.id ?? ''));
    return fuentes();
  } catch (err) {
    if (err instanceof SourceError) return reply.code(400).send({ error: err.message });
    throw err;
  }
});

app.get<{ Querystring: { section?: string } }>('/api/categories', async (req, reply) => {
  try {
    const c = await getCatalog();
    const section = sectionOf(req.query.section);
    return { total: c.totals[section], totals: c.totals, categories: c.categories[section], loadedAt: c.loadedAt };
  } catch (err) {
    return reply.code(502).send({ error: (err as Error).message });
  }
});

app.post('/api/refresh', async (_req, reply) => {
  try {
    const c = await getCatalog(true);
    // La guía puede tardar en bajar: se renueva en segundo plano.
    void getGuide(true);
    return { total: c.channels.length };
  } catch (err) {
    return reply.code(502).send({ error: (err as Error).message });
  }
});

app.get<{ Querystring: ChannelQuery }>('/api/channels', async (req, reply) => {
  try {
    return findChannels(await getCatalog(), req.query);
  } catch (err) {
    return reply.code(502).send({ error: (err as Error).message });
  }
});

// Lo guardado en un aparato con los ids antiguos (la posición en la lista): qué es ahora cada uno.
app.get<{ Querystring: { viejos?: string } }>('/api/ids', async (req, reply) => {
  try {
    return { ids: idsNuevos(await getCatalog(), req.query.viejos ?? '') };
  } catch (err) {
    return reply.code(502).send({ error: (err as Error).message });
  }
});

// Guía de programación de varios canales: lo que se emite ahora y lo siguiente. Con «desde» (ms),
// también lo ya emitido desde entonces en los canales que lo guardan.
app.get<{ Querystring: { ids?: string; limit?: string; desde?: string } }>('/api/epg', async (req) => {
  const c = await getCatalog().catch(() => null);
  const g = c && (await getGuide());
  const guide: Record<string, Programme[]> = {};
  if (!c || !g) return { available: false, guide };
  const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 2));
  const desde = Math.min(Date.now(), Number(req.query.desde) || Date.now());
  const ids = (req.query.ids ?? '').split(',').filter(Boolean).slice(0, 500);
  for (const id of ids) {
    const ch = c.byId.get(id);
    const list = ch && ch.section === 'live' ? upcoming(g, ch, limit, ch.archivo ? desde : undefined) : [];
    if (list.length) guide[id] = list;
  }
  return { available: true, guide };
});

// Canales en directo y películas.
// Con ?f=hls se pide la versión HLS de un directo (para navegadores sin MPEG-TS, como el iPhone).
// En películas y capítulos, con ?audio=N se pide la voz N (y con &t=S, desde el segundo S);
// con &sub=N&k=CLAVE, también los subtítulos N, que se recogen en /api/subs/CLAVE.
app.get<{ Params: { id: string }; Querystring: VodQuery & { f?: string } }>('/api/stream/:id', async (req, reply) => {
  const c = await getCatalog().catch(() => null);
  const ch = c?.byId.get(req.params.id);
  if (!ch || ch.section === 'series') return reply.code(404).send({ error: 'Canal no encontrado' });
  if (ch.section === 'movie' && req.query.audio) return withAudio(ch.url, req, reply);
  return pipeUpstream(req.query.f === 'hls' && ch.hlsUrl ? ch.hlsUrl : ch.url, req, reply);
});

// Lo que un canal ya ha emitido, entre dos horas (ms), si el proveedor lo guarda. Con &t=S, desde ese
// segundo, y con &f=hls, en HLS.
app.get<{ Params: { id: string }; Querystring: { desde?: string; hasta?: string; t?: string; f?: string } }>('/api/archivo/:id', async (req, reply) => {
  const c = await getCatalog().catch(() => null);
  const ch = c?.byId.get(req.params.id);
  const h = horasArchivo(ch, req.query);
  if (!ch || !h) return reply.code(404).send({ error: 'El proveedor ya no guarda ese programa' });
  return pipeUpstream(urlArchivo(ch, h.desde, h.hasta, req.query.f === 'hls'), req, reply);
});

// Voces y subtítulos que trae una película.
app.get<{ Params: { id: string } }>('/api/stream/:id/audio', async (req, reply) => {
  const c = await getCatalog().catch(() => null);
  const ch = c?.byId.get(req.params.id);
  if (!ch || ch.section !== 'movie') return reply.code(404).send({ error: 'Película no encontrada' });
  return probeAudio(ch.url);
});

interface VodQuery {
  audio?: string;
  t?: string;
  sub?: string;
  k?: string;
}

function withAudio(url: string, req: FastifyRequest<{ Querystring: VodQuery }>, reply: FastifyReply) {
  const track = Number(req.query.audio);
  const from = Number(req.query.t ?? 0);
  const sub = req.query.sub === undefined ? -1 : Number(req.query.sub);
  if (!Number.isInteger(track) || track < 0 || track > 50 || !(from >= 0)) {
    return reply.code(400).send({ error: 'Voz no válida' });
  }
  if (!Number.isInteger(sub) || sub < -1 || sub > 50 || (sub >= 0 && !validSubKey(req.query.k))) {
    return reply.code(400).send({ error: 'Subtítulos no válidos' });
  }
  return sendWithAudio(url, { track, from, sub, subKey: req.query.k }, reply);
}

// Subtítulos que van saliendo de una película o capítulo, a partir del número "from".
app.get<{ Params: { key: string }; Querystring: { from?: string } }>('/api/subs/:key', async (req, reply) => {
  const r = validSubKey(req.params.key) ? readSubs(req.params.key, Number(req.query.from) || 0) : null;
  if (!r) return reply.code(404).send({ error: 'Subtítulos no encontrados' });
  reply.header('cache-control', 'no-store');
  return r;
});

async function findSeries(id: string) {
  const c = await getCatalog().catch(() => null);
  const s = c?.byId.get(id);
  return s && s.section === 'series' ? s : null;
}

app.get<{ Params: { id: string } }>('/api/series/:id', async (req, reply) => {
  const s = await findSeries(req.params.id);
  if (!s) return reply.code(404).send({ error: 'Serie no encontrada' });
  try {
    const episodes = await getEpisodes(s);
    return { episodes: episodes.map(({ url: _u, ...pub }) => pub) };
  } catch {
    return reply.code(502).send({ error: 'No se pudieron cargar los capítulos de esta serie' });
  }
});

// Ficha de una película o serie: carátula, sinopsis, año, duración y valoración si el proveedor las da.
app.get<{ Params: { id: string } }>('/api/ficha/:id', async (req, reply) => {
  const c = await getCatalog().catch(() => null);
  const ch = c?.byId.get(req.params.id);
  if (!ch || ch.section === 'live') return reply.code(404).send({ error: 'Película o serie no encontrada' });
  try {
    return { ficha: await getFicha(ch) };
  } catch {
    return reply.code(502).send({ error: 'El proveedor no ha dado los datos de esta película o serie. Inténtalo más tarde.' });
  }
});

async function findEpisode(id: string, epId: string) {
  const s = await findSeries(id);
  return s ? (await getEpisodes(s).catch(() => [])).find((e) => e.id === epId) : undefined;
}

app.get<{ Params: { id: string; ep: string }; Querystring: VodQuery }>('/api/series/:id/:ep', async (req, reply) => {
  const ep = await findEpisode(req.params.id, req.params.ep);
  if (!ep) return reply.code(404).send({ error: 'Capítulo no encontrado' });
  if (req.query.audio) return withAudio(ep.url, req, reply);
  return pipeUpstream(ep.url, req, reply);
});

// Voces y subtítulos que trae un capítulo.
app.get<{ Params: { id: string; ep: string } }>('/api/series/:id/:ep/audio', async (req, reply) => {
  const ep = await findEpisode(req.params.id, req.params.ep);
  if (!ep) return reply.code(404).send({ error: 'Capítulo no encontrado' });
  return probeAudio(ep.url);
});

// Si un vídeo no arranca o se corta: ¿es porque la cuenta del proveedor ya se está usando
// en otro sitio? Solo da números, nunca datos de la cuenta.
app.get('/api/conexiones', async (_req, reply) => {
  reply.header('cache-control', 'no-store');
  const c = await accountConnections();
  const full = (c !== null && c.active >= c.max) || recentlyBusy();
  return { full, active: c?.active ?? null, max: c?.max ?? null };
});

// «Ver en la tele»: las teles abiertas en modo tele se apuntan aquí y el móvil les manda qué poner.
const buzon = new Buzon();
const OTRA_VEZ = 'Esa tele ya no está abierta. Abre la app en la tele y vuelve a intentarlo.';

app.get('/api/mando/teles', async (_req, reply) => {
  reply.header('cache-control', 'no-store');
  return { teles: buzon.lista() };
});

app.get<{ Querystring: { tele?: string; nombre?: string; ms?: string } }>('/api/mando/espera', async (req, reply) => {
  reply.header('cache-control', 'no-store');
  if (!idValido(req.query.tele)) return reply.code(400).send({ error: 'Tele no válida' });
  const ms = Math.min(10_000, Math.max(0, Number(req.query.ms) || 0));
  const orden = await buzon.escuchar(req.query.tele, nombreValido(req.query.nombre), ms, (fn) => reply.raw.on('close', fn));
  return { orden: orden ? JSON.parse(orden) : null };
});

app.post<{ Querystring: { tele?: string } }>('/api/mando/estado', async (req, reply) => {
  if (!idValido(req.query.tele)) return reply.code(400).send({ error: 'Tele no válida' });
  buzon.informar(req.query.tele, estadoValido(req.body));
  return { ok: true };
});

app.post<{ Querystring: { tele?: string } }>('/api/mando', async (req, reply) => {
  const orden = ordenValida(req.body) ?? accionValida(req.body);
  if (!idValido(req.query.tele) || !orden) return reply.code(400).send({ error: 'No se ha podido mandar a la tele. Vuelve a elegirlo.' });
  if (!buzon.mandar(req.query.tele, JSON.stringify(orden))) return reply.code(404).send({ error: OTRA_VEZ });
  return { ok: true };
});

app.get<{ Querystring: { t?: string } }>('/api/proxy', async (req, reply) => {
  const url = req.query.t ? unseal(req.query.t) : null;
  if (!url) return reply.code(403).send({ error: 'Enlace no válido' });
  return pipeUpstream(url, req, reply);
});

// En producción el mismo servidor entrega la interfaz ya compilada.
const webDist = fileURLToPath(new URL('../../web/dist', import.meta.url));
if (existsSync(webDist)) {
  await app.register(fastifyStatic, { root: webDist });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'No encontrado' });
    return reply.sendFile('index.html');
  });
}

try {
  await app.listen({ port: config.port, host: '0.0.0.0' });
} catch (err) {
  if ((err as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw err;
  console.error(`El puerto ${config.port} ya está en uso: ¿la aplicación ya está abierta en otra ventana?`);
  process.exit(1);
}
