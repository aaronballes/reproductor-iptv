import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from './config.js';

/** Datos del proveedor. Llevan credenciales: solo viven en el servidor. */
export interface Source {
  kind: 'xtream' | 'm3u';
  host: string;
  user: string;
  pass: string;
  m3u: string;
}

/** Lo que puede ver el administrador en la pantalla de ajustes: nunca la contraseña. */
export interface PublicSource {
  kind: Source['kind'] | '';
  host: string;
  user: string;
  hasPass: boolean;
  /** Solo el principio de la dirección M3U: el resto suele llevar usuario y contraseña. */
  m3uSite: string;
  hasM3u: boolean;
}

export class SourceError extends Error {}

export interface Channel {
  id: string;
  name: string;
  logo: string;
  category: string;
  kind: 'hls' | 'mpegts';
  /** URL real del proveedor. Contiene credenciales: nunca se envía al navegador. */
  url: string;
}

interface Catalog {
  channels: Channel[];
  byId: Map<string, Channel>;
  categories: { name: string; count: number }[];
  loadedAt: number;
}

let catalog: Catalog | null = null;
let loading: Promise<Catalog> | null = null;
// Sube cada vez que cambia la fuente: una carga que empezó con la fuente anterior se descarta.
let generation = 0;

// ---------- Fuente: la guardada desde la app manda sobre la de .env ----------

const sourceFile = join(config.dataDir, 'fuente.json');
let saved: Source | null = null;

const fromEnv = (): Source => {
  const { host, user, pass } = config.xtream;
  return host && user && pass
    ? { kind: 'xtream', host, user, pass, m3u: '' }
    : { kind: 'm3u', host: '', user: '', pass: '', m3u: config.m3uUrl };
};

export const currentSource = (): Source => saved ?? fromEnv();

const isConfigured = (s: Source) => (s.kind === 'xtream' ? Boolean(s.host && s.user && s.pass) : Boolean(s.m3u));

export async function loadSourceSettings() {
  try {
    saved = JSON.parse(await readFile(sourceFile, 'utf8'));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
}

export function publicSource(): PublicSource {
  const s = currentSource();
  if (!isConfigured(s)) return { kind: '', host: '', user: '', hasPass: false, m3uSite: '', hasM3u: false };
  let m3uSite = '';
  try {
    if (s.m3u) m3uSite = new URL(s.m3u).origin;
  } catch {}
  return {
    kind: s.kind,
    host: s.kind === 'xtream' ? s.host : '',
    user: s.kind === 'xtream' ? s.user : '',
    hasPass: s.kind === 'xtream' && Boolean(s.pass),
    m3uSite: s.kind === 'm3u' ? m3uSite : '',
    hasM3u: s.kind === 'm3u' && Boolean(s.m3u),
  };
}

const isUrl = (v: string) => /^https?:\/\/[^\s/]+/i.test(v);

/**
 * Cambia la fuente desde la app. Antes de guardarla se prueba a descargar la lista:
 * si falla, se queda la anterior y se explica por qué.
 * Un campo secreto que llega vacío conserva el valor que ya había.
 */
export async function setSource(input: Record<string, unknown>): Promise<{ total: number }> {
  const text = (k: string) => String(input[k] ?? '').trim();
  const prev = currentSource();
  let next: Source;
  if (text('kind') === 'xtream') {
    const host = text('host').replace(/\/+$/, '');
    const user = text('user');
    const pass = text('pass') || (prev.kind === 'xtream' ? prev.pass : '');
    if (!isUrl(host)) throw new SourceError('La dirección del servidor tiene que empezar por http:// o https://');
    if (!user) throw new SourceError('Falta el usuario del proveedor');
    if (!pass) throw new SourceError('Falta la contraseña del proveedor');
    next = { kind: 'xtream', host, user, pass, m3u: '' };
  } else if (text('kind') === 'm3u') {
    const m3u = text('m3u') || (prev.kind === 'm3u' ? prev.m3u : '');
    if (!isUrl(m3u)) throw new SourceError('La dirección de la lista tiene que empezar por http:// o https://');
    next = { kind: 'm3u', host: '', user: '', pass: '', m3u };
  } else {
    throw new SourceError('Elige el tipo de proveedor: servidor con usuario o lista M3U');
  }
  if (text('host').length > 500 || text('user').length > 200 || text('pass').length > 200 || text('m3u').length > 2000) {
    throw new SourceError('Alguno de los datos es demasiado largo');
  }

  let fresh: Catalog;
  try {
    fresh = await load(next);
  } catch (err) {
    throw new SourceError(`No se han guardado los cambios: ${(err as Error).message}`);
  }
  await mkdir(config.dataDir, { recursive: true });
  const tmp = `${sourceFile}.tmp`;
  await writeFile(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
  await rename(tmp, sourceFile);
  saved = next;
  generation++;
  loading = null;
  catalog = fresh;
  return { total: fresh.channels.length };
}

const kindOf = (url: string): Channel['kind'] =>
  /\.m3u8?($|\?)/i.test(url) ? 'hls' : 'mpegts';

export function parseM3u(text: string): Omit<Channel, 'id'>[] {
  const out: Omit<Channel, 'id'>[] = [];
  let pending: { name: string; logo: string; category: string } | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('#EXTINF')) {
      const attr = (k: string) => line.match(new RegExp(`${k}="([^"]*)"`))?.[1] ?? '';
      const comma = line.lastIndexOf(',');
      pending = {
        name: (comma >= 0 ? line.slice(comma + 1).trim() : '') || attr('tvg-name') || 'Sin nombre',
        logo: attr('tvg-logo'),
        category: attr('group-title') || 'Sin categoría',
      };
    } else if (line && !line.startsWith('#') && pending) {
      out.push({ ...pending, url: line, kind: kindOf(line) });
      pending = null;
    }
  }
  return out;
}

async function getText(url: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  } catch {
    throw new Error('No se ha podido conectar con el proveedor. Revisa la dirección del servidor y tu conexión.');
  }
  if (!res.ok) throw new Error(`El proveedor ha respondido con un error (${res.status}). Revisa los datos o inténtalo más tarde.`);
  return res.text();
}

const parseJson = (t: string) => {
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
};

async function loadXtream({ host, user, pass }: Source): Promise<Omit<Channel, 'id'>[]> {
  const api = (action: string) =>
    `${host}/player_api.php?username=${encodeURIComponent(user)}&password=${encodeURIComponent(pass)}&action=${action}`;
  const [cats, streams] = await Promise.all([
    getText(api('get_live_categories')).then(parseJson),
    getText(api('get_live_streams')).then(parseJson),
  ]);
  if (!Array.isArray(cats) || !Array.isArray(streams)) {
    throw new Error('El proveedor no ha aceptado el usuario o la contraseña. Revísalos.');
  }
  const catName = new Map<string, string>(
    cats.map((c: any) => [String(c.category_id), String(c.category_name)]),
  );
  return streams.map((s: any) => ({
    name: String(s.name ?? 'Sin nombre'),
    logo: String(s.stream_icon ?? ''),
    category: catName.get(String(s.category_id)) ?? 'Sin categoría',
    kind: 'hls' as const,
    url: `${host}/live/${encodeURIComponent(user)}/${encodeURIComponent(pass)}/${s.stream_id}.m3u8`,
  }));
}

async function load(source: Source): Promise<Catalog> {
  if (!isConfigured(source)) {
    throw new Error('Todavía no hay proveedor configurado. El administrador puede añadirlo en el botón "Proveedor".');
  }
  let items: Omit<Channel, 'id'>[];
  if (source.kind === 'xtream') items = await loadXtream(source);
  else {
    items = parseM3u(await getText(source.m3u));
    if (items.length === 0) throw new Error('La dirección no contiene una lista de canales válida. Revísala.');
  }

  const channels = items.map((c, i) => ({ ...c, id: String(i + 1) }));
  const counts = new Map<string, number>();
  for (const c of channels) counts.set(c.category, (counts.get(c.category) ?? 0) + 1);
  return {
    channels,
    byId: new Map(channels.map((c) => [c.id, c])),
    categories: [...counts].map(([name, count]) => ({ name, count })),
    loadedAt: Date.now(),
  };
}

export async function getCatalog(force = false): Promise<Catalog> {
  const stale = !catalog || Date.now() - catalog.loadedAt > config.refreshHours * 3_600_000;
  if (!force && !stale) return catalog!;
  if (!loading) {
    const gen = generation;
    const p: Promise<Catalog> = load(currentSource())
      .then((c) => (gen === generation ? (catalog = c) : catalog ?? c))
      .finally(() => {
        if (loading === p) loading = null;
      });
    loading = p;
  }
  try {
    return await loading;
  } catch (err) {
    // Si falla una recarga, se sigue sirviendo la lista anterior.
    if (catalog && !force) return catalog;
    throw err;
  }
}
