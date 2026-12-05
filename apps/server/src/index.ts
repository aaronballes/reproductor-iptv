import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyReply } from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { config } from './config.js';
import {
  getCatalog,
  getEpisodes,
  loadSourceSettings,
  publicSource,
  SECTIONS,
  setSource,
  SourceError,
  type Section,
} from './source.js';
import { pipeUpstream, unseal } from './proxy.js';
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
  // Detrás de un proxy con HTTPS, sin esto todos los visitantes comparten la IP del proxy y
  // el bloqueo por intentos fallidos dejaría fuera a todo el mundo a la vez.
  trustProxy: (_addr: string, hop: number) => hop < config.trustProxy,
});
await app.register(cookie, { secret: config.secret });

const COOKIE = 'sesion';
const authRequired = Boolean(config.admin.password);
if (!authRequired) {
  app.log.warn('ADMIN_PASSWORD está vacío: la app queda abierta, sin cuentas, a cualquiera que llegue a este puerto.');
}
await loadUsers();
await loadSourceSettings();

const OPEN_USER: SessionUser = { name: '', admin: false };

function currentUser(raw?: string): SessionUser | null {
  if (!authRequired) return OPEN_USER;
  if (!raw) return null;
  const r = app.unsignCookie(raw);
  return r.valid && r.value ? readSession(r.value) : null;
}

app.addHook('onRequest', async (req, reply) => {
  const path = req.url.split('?')[0];
  if (!path.startsWith('/api/') || path === '/api/login' || path === '/api/session') return;
  const user = currentUser(req.cookies[COOKIE]);
  if (!user) return reply.code(401).send({ error: 'No autorizado' });
  if (path.startsWith('/api/users') && !user.admin) {
    return reply.code(403).send({ error: 'Solo el administrador puede gestionar usuarios' });
  }
  if (path.startsWith('/api/settings') && !user.admin) {
    return reply.code(403).send({ error: 'Solo el administrador puede cambiar los datos del proveedor' });
  }
});

app.get('/api/session', async (req) => {
  const user = currentUser(req.cookies[COOKIE]);
  return { logged: Boolean(user), authRequired, user };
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
  const user = authRequired ? await authenticate(req.body?.username, req.body?.password) : null;
  if (!user) {
    const prev = f && f.until > now ? f.count : 0;
    fails.set(req.ip, { count: prev + 1, until: now + BLOCK_MS });
    return reply.code(401).send({ error: 'Usuario o contraseña incorrectos' });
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
app.get('/api/settings/source', async () => ({ source: publicSource() }));

app.put<{ Body: Record<string, unknown> }>('/api/settings/source', async (req, reply) => {
  try {
    const { total } = await setSource(req.body ?? {});
    return { source: publicSource(), total };
  } catch (err) {
    if (err instanceof SourceError) return reply.code(400).send({ error: err.message });
    throw err;
  }
});

const sectionOf = (v?: string): Section => (SECTIONS.includes(v as Section) ? (v as Section) : 'live');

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
    return { total: c.channels.length };
  } catch (err) {
    return reply.code(502).send({ error: (err as Error).message });
  }
});

app.get<{
  Querystring: { section?: string; category?: string; q?: string; ids?: string; offset?: string; limit?: string };
}>('/api/channels', async (req, reply) => {
  let c;
  try {
    c = await getCatalog();
  } catch (err) {
    return reply.code(502).send({ error: (err as Error).message });
  }
  const { category, ids } = req.query;
  const section = sectionOf(req.query.section);
  const q = (req.query.q ?? '').trim().toLowerCase();
  const offset = Math.max(0, Number(req.query.offset) || 0);
  const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));

  let list = c.channels.filter((ch) => ch.section === section);
  if (ids !== undefined) {
    const wanted = new Set(ids.split(',').filter(Boolean));
    list = list.filter((ch) => wanted.has(ch.id));
  }
  if (category) list = list.filter((ch) => ch.category === category);
  if (q) list = list.filter((ch) => ch.name.toLowerCase().includes(q));

  return {
    total: list.length,
    // La URL real no sale del servidor.
    items: list.slice(offset, offset + limit).map(({ url: _u, seriesId: _s, episodes: _e, ...pub }) => pub),
  };
});

// Canales en directo y películas.
app.get<{ Params: { id: string } }>('/api/stream/:id', async (req, reply) => {
  const c = await getCatalog().catch(() => null);
  const ch = c?.byId.get(req.params.id);
  if (!ch || ch.section === 'series') return reply.code(404).send({ error: 'Canal no encontrado' });
  return pipeUpstream(ch.url, req, reply);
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

app.get<{ Params: { id: string; ep: string } }>('/api/series/:id/:ep', async (req, reply) => {
  const s = await findSeries(req.params.id);
  const ep = s && (await getEpisodes(s).catch(() => [])).find((e) => e.id === req.params.ep);
  if (!ep) return reply.code(404).send({ error: 'Capítulo no encontrado' });
  return pipeUpstream(ep.url, req, reply);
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
